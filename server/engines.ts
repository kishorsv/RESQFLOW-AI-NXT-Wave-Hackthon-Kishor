import { v4 as uuidv4 } from 'uuid';
import type {
  Allocation,
  AllocationLineItem,
  DataMode,
  FreshnessStatus,
  Incident,
  InventoryStock,
  PredictionRecord,
  PriorityBreakdown,
  ReliefRequest,
  RiskAssessment,
  RiskBand,
  RiskFactorValue,
  RouteResult,
  Severity,
  Warehouse,
  WeatherObservation,
} from '../src/shared/types.ts';
import { store } from './store.ts';

// ============================================================================
// 1. GEOSPATIAL ENGINE (Haversine, Bounding Box, Radius, Duplicate Proximity)
// ============================================================================

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function validateCoordinates(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function detectPossibleDuplicates(
  candidate: { type: string; lat: number; lng: number; title: string; mode: DataMode },
  existingIncidents: Incident[]
): string[] {
  const windowMs = 24 * 60 * 60 * 1000; // 24 hours
  const now = Date.now();
  const titleWords = new Set(
    candidate.title
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 3)
  );

  return existingIncidents
    .filter((inc) => {
      if (inc.mode !== candidate.mode) return false;
      if (inc.status === 'resolved' || inc.status === 'archived') return false;
      const distKm = haversineKm(candidate.lat, candidate.lng, inc.lat, inc.lng);
      const timeDiff = Math.abs(now - new Date(inc.reportedAt).getTime());
      const incWords = inc.title.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      const overlap = incWords.filter((w) => titleWords.has(w)).length;
      return (inc.type === candidate.type && distKm <= 12 && timeDiff <= windowMs) || (distKm <= 4 && overlap >= 2);
    })
    .map((i) => i.id);
}

export function findNearestWarehouses(lat: number, lng: number, mode: DataMode, limit = 5) {
  return store.state.warehouses
    .filter((w) => w.mode === mode)
    .map((w) => ({
      warehouse: w,
      distanceKm: haversineKm(lat, lng, w.lat, w.lng),
      stockItems: store.state.inventory.filter((inv) => inv.warehouseId === w.id && inv.mode === mode).length,
      totalAvailableUnits: store.state.inventory
        .filter((inv) => inv.warehouseId === w.id && inv.mode === mode)
        .reduce((acc, item) => acc + item.availableQty, 0),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

// ============================================================================
// 2. DATA FRESHNESS ENGINE
// ============================================================================

export function computeFreshness(timestampIso: string | null, limitSeconds: number): FreshnessStatus {
  if (!timestampIso) return 'missing';
  const ageSec = (Date.now() - new Date(timestampIso).getTime()) / 1000;
  if (ageSec <= limitSeconds) return 'fresh';
  if (ageSec <= limitSeconds * 2) return 'delayed';
  return 'stale';
}

// ============================================================================
// 3. WEATHER & ENVIRONMENTAL INTELLIGENCE (Real Open-Meteo API + Resilience)
// ============================================================================

const WMO_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function evaluateWeatherTriggers(obs: {
  rainfallMm: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  temperatureC: number | null;
}): { triggers: string[]; classification: RiskBand; explanation: string } {
  const triggers: string[] = [];
  let score = 10;

  const rain = Math.max(obs.rainfallMm ?? 0, obs.precipitationMm ?? 0);
  if (rain >= 30) {
    triggers.push(`Extreme rainfall rule crossed (${rain.toFixed(1)} mm/hr >= 30 mm/hr system threshold)`);
    score += 55;
  } else if (rain >= 10) {
    triggers.push(`Heavy rainfall rule crossed (${rain.toFixed(1)} mm/hr >= 10 mm/hr system threshold)`);
    score += 32;
  } else if (rain >= 2.5) {
    triggers.push(`Moderate precipitation detected (${rain.toFixed(1)} mm/hr)`);
    score += 15;
  }

  const wind = obs.windSpeedKmh ?? 0;
  if (wind >= 75) {
    triggers.push(`Severe storm wind rule crossed (${wind.toFixed(1)} km/h >= 75 km/h system threshold)`);
    score += 40;
  } else if (wind >= 45) {
    triggers.push(`High wind advisory threshold (${wind.toFixed(1)} km/h >= 45 km/h)`);
    score += 22;
  }

  const temp = obs.temperatureC ?? 25;
  if (temp >= 42) {
    triggers.push(`Extreme heat rule crossed (${temp.toFixed(1)}°C >= 42°C system threshold)`);
    score += 35;
  } else if (temp >= 38) {
    triggers.push(`Heat stress advisory (${temp.toFixed(1)}°C >= 38°C)`);
    score += 18;
  }

  const band = scoreToRiskBand(Math.min(100, score));
  const explanation =
    triggers.length > 0
      ? `Rule-based environmental triggers active (system thresholds, not official met-agency declarations): ${triggers.join('; ')}.`
      : 'Current meteorological readings are within nominal system thresholds.';

  return { triggers, classification: band, explanation };
}

export async function fetchLiveWeather(lat: number, lng: number, locationName: string): Promise<WeatherObservation> {
  const freshnessLimit = store.state.settings.weatherFreshnessSeconds;
  // Check recent fresh cached observation within ~2km
  const cached = store.state.weatherObservations.find(
    (w) =>
      haversineKm(w.lat, w.lng, lat, lng) < 2 &&
      computeFreshness(w.fetchTimestamp, freshnessLimit) === 'fresh'
  );
  if (cached) {
    return {
      ...cached,
      freshnessStatus: computeFreshness(cached.fetchTimestamp, freshnessLimit),
    };
  }

  const started = Date.now();
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(
    4
  )}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m&hourly=temperature_2m,precipitation,wind_speed_10m&forecast_days=1&timezone=auto`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) throw new Error(`Open-Meteo HTTP ${resp.status}`);
      const json = (await resp.json()) as any;
      const cur = json.current || {};
      const hourly = json.hourly || {};
      const forecastSummary: { time: string; tempC: number; precipMm: number; windKmh: number }[] = [];
      const times: string[] = hourly.time || [];
      for (let i = 0; i < Math.min(times.length, 12); i += 2) {
        forecastSummary.push({
          time: times[i],
          tempC: Number(hourly.temperature_2m?.[i] ?? 0),
          precipMm: Number(hourly.precipitation?.[i] ?? 0),
          windKmh: Number(hourly.wind_speed_10m?.[i] ?? 0),
        });
      }

      const rainfallMm = typeof cur.rain === 'number' ? cur.rain : null;
      const precipitationMm = typeof cur.precipitation === 'number' ? cur.precipitation : null;
      const windSpeedKmh = typeof cur.wind_speed_10m === 'number' ? cur.wind_speed_10m : null;
      const temperatureC = typeof cur.temperature_2m === 'number' ? cur.temperature_2m : null;

      const evalRes = evaluateWeatherTriggers({ rainfallMm, precipitationMm, windSpeedKmh, temperatureC });
      const fetchTimestamp = new Date().toISOString();

      const obs: WeatherObservation = {
        id: uuidv4(),
        provider: 'Open-Meteo',
        sourceType: 'live_api',
        locationName,
        lat,
        lng,
        temperatureC,
        feelsLikeC: typeof cur.apparent_temperature === 'number' ? cur.apparent_temperature : null,
        rainfallMm,
        precipitationMm,
        windSpeedKmh,
        windDirectionDeg: typeof cur.wind_direction_10m === 'number' ? cur.wind_direction_10m : null,
        humidityPct: typeof cur.relative_humidity_2m === 'number' ? cur.relative_humidity_2m : null,
        condition: WMO_CODES[Number(cur.weather_code)] || 'Observed Conditions',
        severeTriggers: evalRes.triggers,
        riskClassification: evalRes.classification,
        explanation: evalRes.explanation,
        dataTimestamp: cur.time ? new Date(cur.time).toISOString() : fetchTimestamp,
        fetchTimestamp,
        freshnessLimitSeconds: freshnessLimit,
        freshnessStatus: 'fresh',
        forecastSummary,
      };

      store.state.weatherObservations.unshift(obs);
      if (store.state.weatherObservations.length > 60) {
        store.state.weatherObservations.length = 60;
      }
      store.updateIntegrationHealth('int-weather', {
        status: 'healthy',
        lastSuccessAt: fetchTimestamp,
        lastError: null,
        latencyMs: Date.now() - started,
      });
      store.save();
      return obs;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
    }
  }

  // Graceful fallback to last stored observation (explicitly marked stale!)
  store.updateIntegrationHealth('int-weather', {
    status: 'degraded',
    lastError: lastErr instanceof Error ? lastErr.message : 'Weather provider timeout',
  });

  const lastKnown = store.state.weatherObservations.find((w) => haversineKm(w.lat, w.lng, lat, lng) < 25);
  if (lastKnown) {
    return {
      ...lastKnown,
      sourceType: 'cached_fallback',
      freshnessStatus: 'stale',
      explanation: `Provider unreachable; showing last cached observation from ${lastKnown.fetchTimestamp} (STALE).`,
    };
  }

  const now = new Date().toISOString();
  return {
    id: uuidv4(),
    provider: 'Open-Meteo (Unavailable)',
    sourceType: 'cached_fallback',
    locationName,
    lat,
    lng,
    temperatureC: null,
    feelsLikeC: null,
    rainfallMm: null,
    precipitationMm: null,
    windSpeedKmh: null,
    windDirectionDeg: null,
    humidityPct: null,
    condition: 'DATA NOT AVAILABLE',
    severeTriggers: [],
    riskClassification: 'Guarded',
    explanation: 'Weather provider unreachable and no prior cached observation exists for this location.',
    dataTimestamp: now,
    fetchTimestamp: now,
    freshnessLimitSeconds: freshnessLimit,
    freshnessStatus: 'outage',
    forecastSummary: [],
  };
}

// ============================================================================
// 4. DETERMINISTIC RISK INTELLIGENCE ENGINE (0–100, Transparent & Auditable)
// ============================================================================

export function scoreToRiskBand(score: number): RiskBand {
  if (score >= 80) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 40) return 'Elevated';
  if (score >= 20) return 'Guarded';
  return 'Low';
}

const SEVERITY_BASE: Record<Severity, number> = {
  low: 25,
  medium: 52,
  high: 76,
  critical: 95,
};

export function computeDeterministicRisk(
  incident: Incident,
  weather: WeatherObservation | null
): RiskAssessment {
  const modeInventory = store.state.inventory.filter((i) => i.mode === incident.mode);
  const shortageCount = modeInventory.filter((i) => i.availableQty < i.minStock).length;
  const openRequests = store.state.reliefRequests.filter(
    (r) => r.incidentId === incident.id && r.status !== 'closed' && r.status !== 'delivered'
  );

  const missingFactors: string[] = [];

  // 1. Incident Severity (0–100)
  const severityNorm = SEVERITY_BASE[incident.severity];

  // 2. Environmental Risk (Weather Rainfall + Wind + Temp)
  let envNorm: number | null = null;
  if (weather && weather.freshnessStatus !== 'outage' && weather.freshnessStatus !== 'missing') {
    const rain = Math.max(weather.rainfallMm ?? 0, weather.precipitationMm ?? 0);
    const wind = weather.windSpeedKmh ?? 0;
    const temp = weather.temperatureC ?? 25;
    const rainScore = Math.min(100, (rain / 35) * 100);
    const windScore = Math.min(100, (wind / 85) * 100);
    const heatScore = temp > 34 ? Math.min(100, ((temp - 34) / 12) * 100) : 15;
    envNorm = Math.round(Math.max(rainScore, windScore, heatScore) * 0.7 + ((rainScore + windScore + heatScore) / 3) * 0.3);
  } else {
    missingFactors.push('Live Meteorological Telemetry (Weather Provider Unavailable)');
  }

  // 3. Human Impact Risk (Population + Vulnerability)
  const popNorm = Math.min(100, Math.round((Math.log10(Math.max(1, incident.peopleAffected) + 1) / 4.2) * 100));
  const vulnRatio =
    incident.peopleAffected > 0
      ? Math.min(1, incident.vulnerablePopulation / incident.peopleAffected)
      : 0;
  const vulnNorm = Math.min(100, Math.round(vulnRatio * 180 + (incident.vulnerablePopulation > 500 ? 30 : 10)));
  const humanImpactRisk = Math.round(popNorm * 0.6 + vulnNorm * 0.4);

  // 4. Infrastructure Risk
  const infraTypes = ['power_failure', 'infrastructure_failure', 'flash_flood', 'flood', 'earthquake', 'cyclone'];
  const infrastructureRisk = Math.min(
    100,
    Math.round(severityNorm * 0.65 + (infraTypes.includes(incident.type) ? 28 : 10) + Math.min(15, incident.estimatedImpactAreaKm2))
  );

  // 5. Supply Risk (Shortages + Unfulfilled Demand)
  const supplyRisk = Math.min(100, Math.round(25 + shortageCount * 18 + openRequests.length * 14));

  // 6. Access Risk
  const nearestWh = findNearestWarehouses(incident.lat, incident.lng, incident.mode, 1)[0];
  let accessRisk = 50;
  if (nearestWh) {
    accessRisk = Math.min(
      100,
      Math.round(
        (nearestWh.distanceKm / 120) * 65 +
          (nearestWh.warehouse.accessibility === 'restricted' ? 35 : nearestWh.warehouse.accessibility === 'moderate' ? 20 : 8) +
          (['flood', 'flash_flood', 'landslide'].includes(incident.type) ? 20 : 0)
      )
    );
  } else {
    missingFactors.push('Nearest Operational Warehouse Coordinates');
  }

  const factors: RiskFactorValue[] = [
    { key: 'incident_severity', label: 'Incident Severity', rawValue: incident.severity, normalizedScore: severityNorm, weight: 0.25, missing: false },
    {
      key: 'environmental',
      label: 'Environmental Exposure',
      rawValue: weather && envNorm !== null ? `${weather.condition} (${weather.rainfallMm ?? 0}mm, ${weather.windSpeedKmh ?? 0}km/h)` : null,
      normalizedScore: envNorm,
      weight: 0.2,
      missing: envNorm === null,
    },
    { key: 'human_impact', label: 'Human Impact & Vulnerability', rawValue: `${incident.peopleAffected} affected (${incident.vulnerablePopulation} vulnerable)`, normalizedScore: humanImpactRisk, weight: 0.22, missing: false },
    { key: 'infrastructure', label: 'Infrastructure Exposure', rawValue: `${incident.type} (${incident.estimatedImpactAreaKm2} km²)`, normalizedScore: infrastructureRisk, weight: 0.13, missing: false },
    { key: 'supply_shortage', label: 'Supply Deficit Pressure', rawValue: `${shortageCount} shortages, ${openRequests.length} open requests`, normalizedScore: supplyRisk, weight: 0.1, missing: false },
    { key: 'access_disruption', label: 'Access & Distance Risk', rawValue: nearestWh ? `${nearestWh.distanceKm} km to nearest depot` : null, normalizedScore: accessRisk, weight: 0.1, missing: !nearestWh },
  ];

  // Re-normalize weights across present factors ONLY (never silently treat missing as 0!)
  const presentFactors = factors.filter((f) => !f.missing && f.normalizedScore !== null);
  const weightSum = presentFactors.reduce((acc, f) => acc + f.weight, 0) || 1;
  const overallScore = Math.round(
    presentFactors.reduce((acc, f) => acc + ((f.normalizedScore ?? 0) * f.weight) / weightSum, 0)
  );
  const band = scoreToRiskBand(overallScore);
  const confidenceScore = Math.round((presentFactors.length / factors.length) * (incident.verificationStatus === 'verified' ? 0.95 : 0.72) * 100) / 100;

  return {
    id: uuidv4(),
    incidentId: incident.id,
    incidentTitle: incident.title,
    calculationVersion: 'risk-det-v1.2',
    overallScore,
    band,
    environmentalRisk: envNorm ?? severityNorm,
    humanImpactRisk,
    infrastructureRisk,
    supplyRisk,
    accessRisk,
    factors,
    missingFactors,
    incompleteDataWarning: missingFactors.length > 0,
    confidenceScore,
    weatherObservationId: weather?.id,
    sourceIds: [incident.id, ...(weather ? [weather.id] : []), ...(nearestWh ? [nearestWh.warehouse.id] : [])],
    explanation: `System operational classification (${band}, ${overallScore}/100) calculated deterministically from ${presentFactors.length}/${factors.length} verified inputs.${
      missingFactors.length > 0 ? ` INCOMPLETE DATA WARNING: Missing ${missingFactors.join(', ')}.` : ''
    } Not an official government disaster declaration.`,
    mode: incident.mode,
    createdAt: new Date().toISOString(),
  };
}

// ============================================================================
// 5. TRANSPARENT PRIORITY ENGINE: P = 0.30S + 0.25N + 0.20V + 0.15U + 0.10A
// ============================================================================

export function calculatePriority(
  request: Pick<ReliefRequest, 'incidentId' | 'peopleAffected' | 'vulnerableGroups' | 'urgency' | 'items' | 'lat' | 'lng' | 'mode'>,
  existingOverride?: PriorityBreakdown['override']
): { score: number; category: Severity; breakdown: PriorityBreakdown } {
  const weights = store.state.settings.priorityWeights;
  const incident = store.state.incidents.find((i) => i.id === request.incidentId);
  const missingInformation: string[] = [];

  const S = incident ? SEVERITY_BASE[incident.severity] : 60;
  if (!incident) missingInformation.push('Linked incident severity record missing (defaulted to 60)');

  const totalRequested = request.items.reduce((acc, i) => acc + i.quantity, 0);
  const totalAvailableForCategories = request.items.reduce((acc, item) => {
    const avail = store.state.inventory
      .filter((inv) => inv.mode === request.mode && inv.category === item.category)
      .reduce((s, inv) => s + inv.availableQty, 0);
    return acc + avail;
  }, 0);
  const scarcityRatio = totalRequested > 0 ? Math.min(1, totalRequested / Math.max(1, totalAvailableForCategories)) : 0.4;
  const N = Math.min(100, Math.round(45 + scarcityRatio * 55));

  const V = Math.min(
    100,
    Math.round(
      Math.min(60, (Math.log10(Math.max(1, request.peopleAffected) + 1) / 3.8) * 60) +
        Math.min(40, request.vulnerableGroups.length * 16)
    )
  );
  const U = SEVERITY_BASE[request.urgency];

  const nearestWh = findNearestWarehouses(request.lat, request.lng, request.mode, 1)[0];
  const A = nearestWh ? Math.min(100, Math.round((nearestWh.distanceKm / 100) * 70 + 20)) : 65;
  if (!nearestWh) missingInformation.push('No operational warehouse coordinates available');

  const algorithmicScore = Math.round(
    weights.S * S + weights.N * N + weights.V * V + weights.U * U + weights.A * A
  );
  const algorithmicCategory: Severity =
    algorithmicScore >= 80 ? 'critical' : algorithmicScore >= 60 ? 'high' : algorithmicScore >= 38 ? 'medium' : 'low';

  return {
    score: algorithmicScore,
    category: existingOverride ? existingOverride.newCategory : algorithmicCategory,
    breakdown: {
      severityScore: S,
      needScore: N,
      vulnerabilityScore: V,
      urgencyScore: U,
      accessScore: A,
      weights: { ...weights },
      algorithmicScore,
      algorithmicCategory,
      calculationVersion: 'priority-v1.0',
      missingInformation,
      override: existingOverride,
    },
  };
}

// ============================================================================
// 6. PREDICTIVE INTELLIGENCE (Rule + Statistical Burn-Rate & Escalation)
// ============================================================================

export function computeOperationalPredictions(mode: DataMode): PredictionRecord[] {
  const now = new Date().toISOString();
  const predictions: PredictionRecord[] = [];
  const modeInventory = store.state.inventory.filter((i) => i.mode === mode);
  const modeRequests = store.state.reliefRequests.filter((r) => r.mode === mode && r.status !== 'closed' && r.status !== 'delivered');
  const modeIncidents = store.state.incidents.filter((i) => i.mode === mode && i.status !== 'resolved' && i.status !== 'archived');

  // Warehouse Depletion Forecast per critical item category
  for (const inv of modeInventory) {
    const openDemand = modeRequests.reduce(
      (sum, req) =>
        sum +
        req.items
          .filter((it) => it.category === inv.category)
          .reduce((s, it) => s + Math.max(0, it.quantity - it.fulfilledQuantity), 0),
      0
    );
    if (openDemand > 0 || inv.availableQty <= inv.reorderThreshold) {
      const hourlyBurn = Math.max(1, Math.round(openDemand / 24 + (inv.reservedQty > 0 ? inv.reservedQty / 18 : 2)));
      const hoursToDepletion = Math.max(1, Math.round(inv.availableQty / hourlyBurn));
      const wh = store.state.warehouses.find((w) => w.id === inv.warehouseId);
      predictions.push({
        id: uuidv4(),
        predictionType: inv.availableQty < inv.minStock ? 'resource_shortage' : 'warehouse_depletion',
        targetId: inv.id,
        targetName: `${inv.itemName} @ ${wh?.name || inv.warehouseId}`,
        forecastHorizonHours: 24,
        modelVersion: 'stat-burnrate-v1.0',
        methodology: 'Linear demand-to-stock burn-rate ratio from current open relief requests & reserved quantities.',
        inputFeatures: {
          availableQty: inv.availableQty,
          reservedQty: inv.reservedQty,
          minStock: inv.minStock,
          openCategoryDemand: openDemand,
          estimatedHourlyBurn: hourlyBurn,
        },
        predictionSummary:
          hoursToDepletion <= 12
            ? `High stockout risk within ~${hoursToDepletion}h if unreplenished.`
            : `Projected stock coverage of ~${hoursToDepletion}h at current demand pace.`,
        projectedValue: hoursToDepletion,
        unit: 'hours',
        uncertaintyNote: 'Heuristic operational projection based on live queue volume; not a scientifically validated forecast.',
        actualOutcome: null,
        mode,
        createdAt: now,
      });
    }
  }

  // Incident Escalation Risk Forecast
  for (const inc of modeIncidents) {
    const linkedReqs = modeRequests.filter((r) => r.incidentId === inc.id);
    if ((inc.riskScore ?? 0) >= 65 || linkedReqs.some((r) => r.urgency === 'critical')) {
      const escalationIndex = Math.min(98, Math.round((inc.riskScore ?? 60) * 0.75 + linkedReqs.length * 10));
      predictions.push({
        id: uuidv4(),
        predictionType: 'escalation',
        targetId: inc.id,
        targetName: inc.title,
        forecastHorizonHours: 12,
        modelVersion: 'rule-escalation-v1.0',
        methodology: 'Deterministic threshold combination of current operational risk score and active relief request surge.',
        inputFeatures: {
          currentRiskScore: inc.riskScore ?? 0,
          openReliefRequests: linkedReqs.length,
          peopleAffected: inc.peopleAffected,
        },
        predictionSummary: `Elevated 12h escalation watch (index ${escalationIndex}/100) driven by ${linkedReqs.length} open request(s) and ${inc.peopleAffected} affected residents.`,
        projectedValue: escalationIndex,
        unit: 'index/100',
        uncertaintyNote: 'Rule-based operational watch indicator; requires human commander verification.',
        actualOutcome: null,
        mode,
        createdAt: now,
      });
    }
  }

  return predictions.slice(0, 12);
}

// ============================================================================
// 7. REAL ROUTE OPTIMIZATION ENGINE (OSRM + Google Routes API v2 + Fallback)
// ============================================================================

function decodePolyline(encoded: string): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b = 0;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

export async function optimizeRoute(params: {
  origin: { lat: number; lng: number; label: string };
  destination: { lat: number; lng: number; label: string };
  waypoints?: { lat: number; lng: number; label: string }[];
}): Promise<RouteResult> {
  const started = Date.now();
  const waypoints = params.waypoints || [];
  const allPoints = [params.origin, ...waypoints, params.destination];
  const gmpKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;

  // Attempt 1: Google Maps Routes API v2 (server-side proxy, zero CORS issues)
  if (gmpKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const body: Record<string, unknown> = {
        origin: { location: { latLng: { latitude: params.origin.lat, longitude: params.origin.lng } } },
        destination: { location: { latLng: { latitude: params.destination.lat, longitude: params.destination.lng } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
        computeAlternativeRoutes: true,
      };
      if (waypoints.length > 0) {
        body.intermediates = waypoints.map((wp) => ({
          location: { latLng: { latitude: wp.lat, longitude: wp.lng } },
        }));
        body.optimizeWaypointOrder = true;
      }

      const resp = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': gmpKey,
          'X-Goog-FieldMask':
            'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.optimizedIntermediateWaypointIndex',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok) {
        const data = (await resp.json()) as any;
        const primary = data.routes?.[0];
        if (primary) {
          const distanceKm = Math.round(((primary.distanceMeters || 0) / 1000) * 100) / 100;
          const durationSec = parseInt(String(primary.duration || '0s').replace('s', ''), 10) || 0;
          const durationMin = Math.max(1, Math.round(durationSec / 60));
          const geometry = primary.polyline?.encodedPolyline
            ? decodePolyline(primary.polyline.encodedPolyline)
            : allPoints.map((p) => ({ lat: p.lat, lng: p.lng }));
          const instructions: string[] = [];
          for (const leg of primary.legs || []) {
            for (const step of leg.steps || []) {
              if (step.navigationInstruction?.instructions) {
                instructions.push(step.navigationInstruction.instructions);
              }
            }
          }
          const optIdx: number[] | undefined = primary.optimizedIntermediateWaypointIndex;
          const orderedWaypoints = waypoints.map((wp, idx) => ({
            ...wp,
            order: optIdx ? optIdx.indexOf(idx) + 1 : idx + 1,
          }));

          const ts = new Date().toISOString();
          store.updateIntegrationHealth('int-routing', {
            status: 'healthy',
            provider: 'Google Routes API v2',
            lastSuccessAt: ts,
            lastError: null,
            latencyMs: Date.now() - started,
          });

          return {
            id: uuidv4(),
            provider: 'google_routes_v2',
            origin: params.origin,
            destination: params.destination,
            waypoints: orderedWaypoints,
            distanceKm,
            durationMin,
            geometry,
            instructions: instructions.slice(0, 14),
            roadConditionsNotice:
              'ROAD CONDITIONS NOT VERIFIED — Flooded roads or unmapped debris closures must be verified by local field scouts.',
            alternativesCount: Math.max(1, (data.routes || []).length),
            timestamp: ts,
            freshnessStatus: 'fresh',
          };
        }
      }
    } catch {
      // Fall through cleanly to OSRM
    }
  }

  // Attempt 2: Public OSRM Routing Engine
  try {
    const coordsStr = allPoints.map((p) => `${p.lng},${p.lat}`).join(';');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coordsStr}?overview=full&geometries=geojson&steps=true&alternatives=true`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as any;
      const primary = data.routes?.[0];
      if (primary) {
        const distanceKm = Math.round((primary.distance / 1000) * 100) / 100;
        const durationMin = Math.max(1, Math.round(primary.duration / 60));
        const geometry = (primary.geometry?.coordinates || []).map(([lng, lat]: [number, number]) => ({
          lat,
          lng,
        }));
        const instructions: string[] = [];
        for (const leg of primary.legs || []) {
          for (const step of leg.steps || []) {
            if (step.name) {
              instructions.push(`${step.maneuver?.type || 'Proceed'} on ${step.name} (${Math.round(step.distance)}m)`);
            }
          }
        }
        const ts = new Date().toISOString();
        store.updateIntegrationHealth('int-routing', {
          status: 'healthy',
          provider: 'OSRM Public Router',
          lastSuccessAt: ts,
          lastError: null,
          latencyMs: Date.now() - started,
        });
        return {
          id: uuidv4(),
          provider: 'osrm',
          origin: params.origin,
          destination: params.destination,
          waypoints: waypoints.map((wp, idx) => ({ ...wp, order: idx + 1 })),
          distanceKm,
          durationMin,
          geometry,
          instructions: instructions.slice(0, 14),
          roadConditionsNotice:
            'ROAD CONDITIONS NOT VERIFIED — OSRM reflects OpenStreetMap road topology without live disaster road-closure verification.',
          alternativesCount: Math.max(1, (data.routes || []).length),
          timestamp: ts,
          freshnessStatus: 'fresh',
        };
      }
    }
  } catch (err) {
    store.updateIntegrationHealth('int-routing', {
      status: 'degraded',
      lastError: err instanceof Error ? err.message : 'Routing providers unavailable',
    });
  }

  // Fallback: Honest straight-line distance ONLY (NEVER invent an ETA when routing fails!)
  let straightKm = 0;
  for (let i = 0; i < allPoints.length - 1; i++) {
    straightKm += haversineKm(allPoints[i].lat, allPoints[i].lng, allPoints[i + 1].lat, allPoints[i + 1].lng);
  }
  return {
    id: uuidv4(),
    provider: 'haversine_fallback',
    origin: params.origin,
    destination: params.destination,
    waypoints: waypoints.map((wp, idx) => ({ ...wp, order: idx + 1 })),
    distanceKm: Math.round(straightKm * 100) / 100,
    durationMin: null, // Explicitly null: do not invent ETA when routing fails
    geometry: allPoints.map((p) => ({ lat: p.lat, lng: p.lng })),
    instructions: ['Routing provider unavailable — straight-line reference shown for manual dispatcher review.'],
    roadConditionsNotice: 'ROUTING UNAVAILABLE / ROAD CONDITIONS NOT VERIFIED — Manual dispatcher review required.',
    alternativesCount: 0,
    timestamp: new Date().toISOString(),
    freshnessStatus: 'outage',
  };
}

// ============================================================================
// 8. ADVANCED RESOURCE ALLOCATION ENGINE (Multi-Criteria + Split Allocation)
// ============================================================================

export async function generateAllocationRecommendation(request: ReliefRequest): Promise<Allocation> {
  const mode = request.mode;
  const warehouses = store.state.warehouses.filter(
    (w) => w.mode === mode && (w.status === 'operational' || w.status === 'limited')
  );
  const availableVehicles = store.state.vehicles.filter((v) => v.mode === mode && v.status === 'available');

  const allocatedLines: AllocationLineItem[] = [];
  const unmetItems: Allocation['unmetItems'] = [];
  const warnings: string[] = [];
  const constraints: string[] = [];

  for (const reqItem of request.items) {
    let remaining = Math.max(0, reqItem.quantity - reqItem.fulfilledQuantity);
    if (remaining <= 0) continue;

    // Score candidate warehouses holding this category with available stock
    const candidates: {
      warehouse: Warehouse;
      stock: InventoryStock;
      distanceKm: number;
      score: number;
    }[] = [];

    for (const wh of warehouses) {
      const stock = store.state.inventory.find(
        (inv) => inv.mode === mode && inv.warehouseId === wh.id && inv.category === reqItem.category && inv.availableQty > 0
      );
      if (!stock) continue;

      const distanceKm = haversineKm(wh.lat, wh.lng, request.lat, request.lng);
      const fulfillmentRatio = Math.min(1, stock.availableQty / remaining);
      const postAllocationRatio = Math.max(0, (stock.availableQty - Math.min(stock.availableQty, remaining)) / Math.max(1, stock.minStock));
      const statusScore = wh.status === 'operational' ? 100 : 65;
      const accessScore = wh.accessibility === 'high' ? 100 : wh.accessibility === 'moderate' ? 70 : 40;
      const distanceScore = Math.max(10, 100 - distanceKm * 0.75);
      const shortageImpactScore = Math.min(100, postAllocationRatio * 75 + 25);

      const hasVehicle = availableVehicles.some((v) => v.warehouseId === wh.id);
      const vehicleBonus = hasVehicle ? 15 : 0;

      // Multi-criteria score (NOT merely nearest warehouse!)
      const candidateScore = Math.round(
        fulfillmentRatio * 32 +
          distanceScore * 22 +
          statusScore * 14 +
          accessScore * 12 +
          shortageImpactScore * 12 +
          vehicleBonus
      );

      candidates.push({ warehouse: wh, stock, distanceKm, score: candidateScore });
    }

    candidates.sort((a, b) => b.score - a.score);

    for (const cand of candidates) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, cand.stock.availableQty);
      if (take <= 0) continue;

      if (cand.stock.availableQty - take < cand.stock.minStock) {
        warnings.push(
          `Allocating ${take} ${reqItem.unit} of ${cand.stock.itemName} from ${cand.warehouse.name} will bring stock below minimum threshold (${cand.stock.minStock}).`
        );
      }
      if (cand.warehouse.status === 'limited') {
        warnings.push(`${cand.warehouse.name} is currently operating in LIMITED status.`);
      }

      allocatedLines.push({
        warehouseId: cand.warehouse.id,
        warehouseName: cand.warehouse.name,
        stockId: cand.stock.id,
        itemName: cand.stock.itemName,
        category: reqItem.category,
        quantity: take,
        unit: reqItem.unit,
        distanceKm: cand.distanceKm,
        estimatedEtaMin: null,
        candidateScore: cand.score,
      });
      remaining -= take;
    }

    if (remaining > 0) {
      unmetItems.push({
        category: reqItem.category,
        itemName: reqItem.itemName,
        quantity: remaining,
        unit: reqItem.unit,
      });
      warnings.push(`Unfulfilled demand: ${remaining} ${reqItem.unit} of ${reqItem.itemName} cannot be covered by current available inventory.`);
    }
  }

  const distinctWarehouses = Array.from(new Set(allocatedLines.map((l) => l.warehouseId)));
  const splitAllocation = distinctWarehouses.length > 1;
  if (splitAllocation) {
    constraints.push(`Split allocation across ${distinctWarehouses.length} warehouses to maximize fulfillment without depleting a single depot.`);
  }

  // Compute route from primary warehouse to destination
  let totalDistanceKm = 0;
  let estimatedDurationMin: number | null = null;
  let routeProvider = 'none';
  let roadConditionsNotice = 'ROAD CONDITIONS NOT VERIFIED';

  if (distinctWarehouses.length > 0) {
    const primaryWh = store.state.warehouses.find((w) => w.id === distinctWarehouses[0]);
    if (primaryWh) {
      const route = await optimizeRoute({
        origin: { lat: primaryWh.lat, lng: primaryWh.lng, label: primaryWh.name },
        destination: { lat: request.lat, lng: request.lng, label: request.locationName },
      });
      totalDistanceKm = route.distanceKm;
      estimatedDurationMin = route.durationMin;
      routeProvider = route.provider;
      roadConditionsNotice = route.roadConditionsNotice;
      for (const line of allocatedLines) {
        if (line.warehouseId === primaryWh.id) {
          line.estimatedEtaMin = route.durationMin;
        }
      }
    }
  }

  const totalUnits = allocatedLines.reduce((acc, l) => acc + l.quantity, 0);
  const matchedVehicle =
    availableVehicles.find((v) => v.warehouseId === distinctWarehouses[0] && v.capacityUnits >= totalUnits) ||
    availableVehicles.sort((a, b) => b.capacityUnits - a.capacityUnits)[0] ||
    null;

  if (!matchedVehicle) {
    warnings.push('No available vehicle currently registered in fleet — manual transport arrangement required.');
  } else if (matchedVehicle.capacityUnits < totalUnits) {
    constraints.push(
      `Total cargo (${totalUnits} units) exceeds ${matchedVehicle.callsign} single-trip capacity (${matchedVehicle.capacityUnits} units); multi-trip or secondary vehicle advised.`
    );
  }

  const now = new Date().toISOString();
  const allocation: Allocation = {
    id: uuidv4(),
    requestId: request.id,
    incidentId: request.incidentId,
    status: 'proposed',
    splitAllocation,
    items: allocatedLines,
    unmetItems,
    recommendedVehicleId: matchedVehicle?.id || null,
    totalDistanceKm,
    estimatedDurationMin,
    routeProvider,
    roadConditionsNotice,
    explanation:
      allocatedLines.length > 0
        ? `Multi-criteria allocation ranked ${distinctWarehouses.length} feasible depot(s) balancing fulfillment, stockout protection, accessibility, vehicle availability, and route distance (${totalDistanceKm} km). Human approval required before atomic stock reservation.`
        : 'No feasible stock currently available across operational warehouses for requested items.',
    constraints,
    warnings,
    confidence: unmetItems.length === 0 && allocatedLines.length > 0 ? 0.91 : allocatedLines.length > 0 ? 0.68 : 0.25,
    requiresApproval: true,
    mode,
    createdAt: now,
    updatedAt: now,
  };

  store.state.allocations.unshift(allocation);
  store.save();
  return allocation;
}
