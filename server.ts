import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import type {
  DataMode,
  Dispatch,
  DispatchStatus,
  Incident,
  IncidentReportRecord,
  IncidentStatus,
  InventoryStock,
  ReliefRequest,
  StockMovement,
  Vehicle,
  Warehouse,
} from './src/shared/types.ts';
import {
  analyzeCoordinates,
  calculateIncidentWeatherRisk,
  calculatePriority,
  computeFreshness,
  computeOperationalPredictions,
  detectDetailedDuplicates,
  fetchLiveWeather,
  findNearestWarehouses,
  generateAllocationRecommendation,
  getWeatherProviderStatus,
  haversineKm,
  isValidIncidentTransition,
  levelToSeverity,
  optimizeRoute,
  severityToLevel,
  validateCoordinates,
} from './server/engines.ts';
import { eventBus } from './server/events.ts';
import {
  analyzeMedia,
  attachLiveVoiceBridge,
  generateMusic,
  generateOrAnimateVideo,
  generateOrEditImage,
  generateRiskExplanation,
  generateSpeech,
  runCommandChat,
  runStructuredAgent,
  transcribeAudio,
} from './server/gemini.ts';
import {
  getReassessmentStats,
  reassessIncidentNow,
  scheduleAutomaticReassessment,
} from './server/intelligence.ts';
import { attachActor, AuthedRequest, rateLimit, requirePermission } from './server/rbac.ts';
import { store } from './server/store.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const bootTime = Date.now();

function parseMode(raw: unknown): DataMode {
  return raw === 'operational' ? 'operational' : 'demo';
}

function getParam(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] : val || '';
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const app = express();
app.use(express.json({ limit: '50mb' }));
app.use(rateLimit(360));
app.use(attachActor);

const api = express.Router();

// ============================================================================
// 0. OFFLINE QUEUE IDEMPOTENCY & REPLAY MIDDLEWARE
// ============================================================================

const IDEMPOTENT_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

api.use((req: AuthedRequest, res, next) => {
  if (!IDEMPOTENT_METHODS.has(req.method.toUpperCase())) {
    return next();
  }
  if (req.path.startsWith('/ai/') || req.path.startsWith('/sync/')) {
    return next();
  }

  const actionIdRaw = req.header('x-resqflow-offline-action-id');
  const actionId = actionIdRaw ? actionIdRaw.trim() : '';
  if (!actionId) {
    return next();
  }

  const existing = store.getOfflineIdempotency(actionId);
  if (existing) {
    res.setHeader('X-Resqflow-Idempotent-Replay', 'true');
    return res.status(existing.status).json(existing.body);
  }

  const isOfflineReplay = req.header('x-resqflow-offline-replay') === 'true';
  const origJson = res.json.bind(res);

  res.json = ((body: unknown) => {
    const statusCode = res.statusCode || 200;
    if (statusCode >= 200 && statusCode < 300) {
      store.recordOfflineIdempotency({
        actionId,
        method: req.method.toUpperCase(),
        path: req.path,
        status: statusCode,
        body,
        processedAt: new Date().toISOString(),
        replayedFromOffline: isOfflineReplay,
      });

      if (isOfflineReplay && req.actor) {
        const mode: DataMode = req.body?.mode === 'operational' ? 'operational' : 'demo';
        store.addAudit({
          actor: req.actor.name,
          role: req.actor.role,
          orgId: req.actor.orgId,
          action: 'offline.action_synced',
          entityType: 'offline_sync',
          entityId: actionId,
          summary: `Synced queued offline action ${req.method.toUpperCase()} ${req.path}`,
          mode,
        });
      }
    }
    return origJson(body);
  }) as typeof res.json;

  return next();
});

api.get('/sync/status', (_req, res) => {
  const records = Object.values(store.state.offlineIdempotency).sort((a, b) =>
    b.processedAt.localeCompare(a.processedAt)
  );
  res.json({
    status: 'ready',
    totalIdempotentActions: records.length,
    offlineReplayedCount: records.filter((r) => r.replayedFromOffline).length,
    recentActions: records.slice(0, 20).map((r) => ({
      actionId: r.actionId,
      method: r.method,
      path: r.path,
      status: r.status,
      processedAt: r.processedAt,
      replayedFromOffline: r.replayedFromOffline,
    })),
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// 1. HEALTH & OBSERVABILITY ENDPOINTS
// ============================================================================

api.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'resqflow-ai',
    uptimeSec: Math.round((Date.now() - bootTime) / 1000),
    timestamp: new Date().toISOString(),
    databaseBackend: 'Firebase Firestore + Server Persistent Store',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    googleMapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY),
  });
});

api.get('/health/database', (_req, res) => {
  res.json({
    status: 'healthy',
    engine: 'Firebase Firestore (Enterprise) + Server Persistent Store',
    counts: {
      organizations: store.state.organizations.length,
      incidents: store.state.incidents.length,
      reliefRequests: store.state.reliefRequests.length,
      warehouses: store.state.warehouses.length,
      inventory: store.state.inventory.length,
      allocations: store.state.allocations.length,
      dispatches: store.state.dispatches.length,
      auditLogs: store.state.auditLogs.length,
    },
    timestamp: new Date().toISOString(),
  });
});

api.get('/health/realtime', (_req, res) => {
  res.json({
    ...eventBus.getStats(),
    timestamp: new Date().toISOString(),
  });
});

api.get('/health/integrations', (_req, res) => {
  res.json({
    integrations: store.state.integrations,
    timestamp: new Date().toISOString(),
  });
});

api.get('/health/workers', (_req, res) => {
  res.json({
    status: 'active',
    workers: [
      { name: 'weather-freshness-evaluator', status: 'running', intervalSec: 300 },
      { name: 'shortage-alert-deduplicator', status: 'running', intervalSec: 60 },
      { name: 'event-outbox-dispatcher', status: 'running', mode: 'post-persistence' },
      { name: 'automatic-risk-reassessment-coordinator', status: 'running', mode: 'event-driven-debounced' },
    ],
    reassessmentCoordinator: getReassessmentStats(),
    timestamp: new Date().toISOString(),
  });
});

api.get('/health/weather', (_req, res) => {
  res.json({
    ...getWeatherProviderStatus(),
    timestamp: new Date().toISOString(),
  });
});

api.get('/health/ai', (_req, res) => {
  const health = store.state.integrations.find((i) => i.id === 'int-gemini');
  res.json({
    configured: Boolean(process.env.GEMINI_API_KEY),
    status: health?.status || (process.env.GEMINI_API_KEY ? 'healthy' : 'unconfigured'),
    defaultRiskModel: 'gemini-4-hydrogen',
    totalBriefingsGenerated: store.state.aiRiskAnalyses.length,
    totalAgentTasks: store.state.aiTasks.length,
    lastSuccessAt: health?.lastSuccessAt || null,
    lastError: health?.lastError || null,
    latencyMs: health?.latencyMs || null,
    humanReviewRequired: true,
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
// 2. INCIDENTS CRUD + LIFECYCLE WORKFLOWS
// ============================================================================

const INCIDENT_TYPE_ENUM = z.enum([
  'flood',
  'flash_flood',
  'landslide',
  'cyclone',
  'severe_storm',
  'heatwave',
  'wildfire',
  'earthquake',
  'infrastructure_failure',
  'water_shortage',
  'power_failure',
  'chemical_incident',
  'other',
]);

const IncidentCreateSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(5).max(3000),
  type: INCIDENT_TYPE_ENUM,
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  severityLevel: z.number().int().min(1).max(5).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().min(2).max(250),
  region: z.string().min(2).max(120),
  district: z.string().max(120).optional(),
  state: z.string().max(120).optional(),
  country: z.string().max(120).optional(),
  incidentStartTime: z.string().optional(),
  source: z.string().default('Command Desk'),
  sourceType: z.enum(['citizen', 'field_responder', 'agency', 'sensor', 'command_desk']).default('command_desk'),
  peopleAffected: z.number().int().min(0).default(0),
  familiesAffected: z.number().int().min(0).optional(),
  vulnerablePopulation: z.number().int().min(0).default(0),
  estimatedImpactAreaKm2: z.number().min(0).default(1),
  infrastructureAffected: z.array(z.string()).default([]),
  immediateNeeds: z.array(z.string()).default([]),
  evidenceUrls: z.array(z.string()).default([]),
  assignedTeam: z.string().default('Unassigned'),
  mode: z.enum(['operational', 'demo']).default('demo'),
});

const IncidentPatchSchema = z.object({
  title: z.string().min(3).max(200).optional(),
  description: z.string().min(5).max(3000).optional(),
  type: INCIDENT_TYPE_ENUM.optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  severityLevel: z.number().int().min(1).max(5).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  address: z.string().min(2).max(250).optional(),
  region: z.string().min(2).max(120).optional(),
  district: z.string().max(120).optional(),
  state: z.string().max(120).optional(),
  country: z.string().max(120).optional(),
  peopleAffected: z.number().int().min(0).optional(),
  familiesAffected: z.number().int().min(0).optional(),
  vulnerablePopulation: z.number().int().min(0).optional(),
  estimatedImpactAreaKm2: z.number().min(0).optional(),
  infrastructureAffected: z.array(z.string()).optional(),
  immediateNeeds: z.array(z.string()).optional(),
  assignedTeam: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
});

api.get('/incidents', (req, res) => {
  const mode = parseMode(req.query.mode);
  const type = req.query.type ? String(req.query.type) : null;
  const severity = req.query.severity ? String(req.query.severity) : null;
  const status = req.query.status ? String(req.query.status) : null;
  const verificationStatus = req.query.verificationStatus ? String(req.query.verificationStatus) : null;
  const riskBand = req.query.riskBand ? String(req.query.riskBand) : null;
  const fromDate = req.query.fromDate ? String(req.query.fromDate) : null;
  const toDate = req.query.toDate ? String(req.query.toDate) : null;
  const search = req.query.q ? String(req.query.q).toLowerCase() : null;

  let list = store.state.incidents.filter((i) => i.mode === mode);
  if (type && type !== 'all') list = list.filter((i) => i.type === type);
  if (severity && severity !== 'all') list = list.filter((i) => i.severity === severity);
  if (status && status !== 'all') list = list.filter((i) => i.status === status);
  if (verificationStatus && verificationStatus !== 'all') {
    list = list.filter((i) => i.verificationStatus === verificationStatus);
  }
  if (riskBand && riskBand !== 'all') {
    list = list.filter((i) => {
      const latest = store.state.riskAssessments.find((r) => r.incidentId === i.id);
      const band = i.riskBand || (latest && latest.band !== 'Insufficient Data' ? latest.band : null);
      return band?.toLowerCase() === riskBand.toLowerCase();
    });
  }
  if (fromDate) {
    const fromMs = new Date(fromDate).getTime();
    if (!Number.isNaN(fromMs)) {
      list = list.filter((i) => new Date(i.reportedAt).getTime() >= fromMs);
    }
  }
  if (toDate) {
    const toMs = new Date(toDate).getTime();
    if (!Number.isNaN(toMs)) {
      list = list.filter((i) => new Date(i.reportedAt).getTime() <= toMs);
    }
  }
  if (search) {
    list = list.filter(
      (i) =>
        i.title.toLowerCase().includes(search) ||
        i.region.toLowerCase().includes(search) ||
        i.address.toLowerCase().includes(search) ||
        i.type.toLowerCase().includes(search)
    );
  }
  res.json({ incidents: list });
});

api.get('/incidents/:id', (req, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const riskHistory = store.state.riskAssessments.filter((r) => r.incidentId === inc.id);
  const latestRisk = riskHistory[0] || null;
  const reports = store.state.incidentReports.filter((r) => r.incidentId === inc.id);
  const alerts = store.state.alerts.filter((a) => a.incidentId === inc.id);
  const aiBriefings = store.state.aiRiskAnalyses.filter((b) => b.incident_id === inc.id);
  const duplicateMatches = detectDetailedDuplicates(
    {
      id: inc.id,
      type: inc.type,
      lat: inc.lat,
      lng: inc.lng,
      title: inc.title,
      reportedAt: inc.reportedAt,
      mode: inc.mode,
    },
    store.state.incidents
  );
  const latestWeather =
    (latestRisk?.weatherObservationId
      ? store.state.weatherObservations.find((w) => w.id === latestRisk.weatherObservationId)
      : null) ||
    store.state.weatherObservations.find((w) => haversineKm(w.lat, w.lng, inc.lat, inc.lng) < 10) ||
    null;

  res.json({
    incident: inc,
    latestRisk,
    riskHistory,
    latestWeather,
    reports,
    alerts,
    aiBriefings,
    duplicateMatches,
  });
});

api.post('/incidents', requirePermission('incident:create'), (req: AuthedRequest, res) => {
  const parsed = IncidentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid incident payload', details: parsed.error.flatten() });
  }
  const data = parsed.data;
  const coordAnalysis = analyzeCoordinates(data.lat, data.lng, data.region);
  if (!coordAnalysis.valid) {
    return res.status(400).json({ error: coordAnalysis.warnings[0] || 'Coordinates out of valid bounds.' });
  }
  if (data.vulnerablePopulation > data.peopleAffected && data.peopleAffected > 0) {
    return res.status(400).json({
      error: 'Vulnerable population cannot exceed total people affected.',
    });
  }

  const resolvedSeverity = data.severity || (data.severityLevel ? levelToSeverity(data.severityLevel) : 'medium');
  const resolvedLevel = (data.severityLevel || severityToLevel(resolvedSeverity)) as 1 | 2 | 3 | 4 | 5;

  const actor = req.actor!;
  const now = new Date().toISOString();
  const duplicateMatches = detectDetailedDuplicates(
    { type: data.type, lat: data.lat, lng: data.lng, title: data.title, reportedAt: now, mode: data.mode },
    store.state.incidents
  );
  const possibleDuplicateOf = duplicateMatches.map((m) => m.duplicateIncidentId);

  const incident: Incident = {
    id: uuidv4(),
    title: data.title,
    description: data.description,
    type: data.type,
    severity: resolvedSeverity,
    severityLevel: resolvedLevel,
    status: 'reported',
    lat: data.lat,
    lng: data.lng,
    address: data.address,
    region: data.region,
    district: data.district,
    state: data.state,
    country: data.country,
    reportedAt: now,
    incidentStartTime: data.incidentStartTime || now,
    source: data.source,
    sourceType: data.sourceType,
    reporter: actor.name,
    peopleAffected: data.peopleAffected,
    familiesAffected: data.familiesAffected,
    vulnerablePopulation: data.vulnerablePopulation,
    estimatedImpactAreaKm2: data.estimatedImpactAreaKm2,
    infrastructureAffected: data.infrastructureAffected,
    immediateNeeds: data.immediateNeeds,
    evidenceUrls: data.evidenceUrls,
    verificationStatus: 'unverified',
    riskScore: null,
    riskBand: null,
    priorityScore: null,
    assignedOrgId: actor.orgId,
    assignedTeam: data.assignedTeam,
    mode: data.mode,
    ownerId: actor.uid,
    possibleDuplicateOf: possibleDuplicateOf.length > 0 ? possibleDuplicateOf : undefined,
    duplicateMatches: duplicateMatches.length > 0 ? duplicateMatches : undefined,
    coordinateWarnings: coordAnalysis.warnings.length > 0 ? coordAnalysis.warnings : undefined,
    notes: [],
    history: [
      {
        id: uuidv4(),
        timestamp: now,
        actor: actor.name,
        role: actor.role,
        action: 'Incident reported',
        newStatus: 'reported',
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  store.state.incidents.unshift(incident);
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.created',
    entityType: 'incident',
    entityId: incident.id,
    summary: `Reported ${incident.severity} (L${resolvedLevel}) ${incident.type} incident: ${incident.title}`,
    mode: incident.mode,
  });

  if (incident.severity === 'critical' || incident.severity === 'high') {
    store.addNotification({
      dedupKey: `${incident.mode}:inc:new:${incident.id}`,
      userId: 'all',
      orgId: actor.orgId,
      eventType: 'incident.created',
      severity: incident.severity === 'critical' ? 'critical' : 'high',
      title: `New ${incident.severity.toUpperCase()} Incident: ${incident.title}`,
      message: `${incident.peopleAffected} affected in ${incident.region}. Verification and risk assessment required.`,
      entityType: 'incident',
      entityId: incident.id,
      channel: 'in_app',
      mode: incident.mode,
    });
  }

  eventBus.publish({
    event_type: 'incident.created',
    organization_id: actor.orgId,
    entity_id: incident.id,
    source: 'incidents-api',
    mode: incident.mode,
    payload: { incident, duplicateMatches },
  });

  // Trigger automatic event-driven risk reassessment in background
  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: incident.id,
    reason: 'incident_created',
    assessmentSource: 'incident_creation',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.status(201).json({
    incident,
    possibleDuplicates: possibleDuplicateOf,
    duplicateMatches,
    coordinateWarnings: coordAnalysis.warnings,
    reassessmentJob,
  });
});

api.patch('/incidents/:id', requirePermission('incident:manage'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const parsed = IncidentPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid incident update payload', details: parsed.error.flatten() });
  }

  const data = parsed.data;
  const nextLat = data.lat ?? inc.lat;
  const nextLng = data.lng ?? inc.lng;
  const coordAnalysis = analyzeCoordinates(nextLat, nextLng, data.region ?? inc.region);
  if (!coordAnalysis.valid) {
    return res.status(400).json({ error: coordAnalysis.warnings[0] || 'Invalid coordinates' });
  }

  const nextPeople = data.peopleAffected ?? inc.peopleAffected;
  const nextVuln = data.vulnerablePopulation ?? inc.vulnerablePopulation;
  if (nextVuln > nextPeople && nextPeople > 0) {
    return res.status(400).json({ error: 'Vulnerable population cannot exceed total people affected.' });
  }

  const actor = req.actor!;
  const prevSeverity = inc.severity;
  const changedFields: string[] = [];

  if (data.title !== undefined && data.title !== inc.title) {
    inc.title = data.title;
    changedFields.push('title');
  }
  if (data.description !== undefined && data.description !== inc.description) {
    inc.description = data.description;
    changedFields.push('description');
  }
  if (data.type !== undefined && data.type !== inc.type) {
    inc.type = data.type;
    changedFields.push('type');
  }
  if (data.severity !== undefined || data.severityLevel !== undefined) {
    const nextSev = data.severity || (data.severityLevel ? levelToSeverity(data.severityLevel) : inc.severity);
    const nextLvl = (data.severityLevel || severityToLevel(nextSev)) as 1 | 2 | 3 | 4 | 5;
    if (nextSev !== inc.severity || nextLvl !== inc.severityLevel) {
      inc.severity = nextSev;
      inc.severityLevel = nextLvl;
      changedFields.push(`severity(${prevSeverity}->${nextSev})`);
    }
  }
  if (data.lat !== undefined || data.lng !== undefined) {
    inc.lat = nextLat;
    inc.lng = nextLng;
    inc.coordinateWarnings = coordAnalysis.warnings.length > 0 ? coordAnalysis.warnings : undefined;
    changedFields.push('location');
  }
  if (data.address !== undefined) {
    inc.address = data.address;
    changedFields.push('address');
  }
  if (data.region !== undefined) {
    inc.region = data.region;
    changedFields.push('region');
  }
  if (data.district !== undefined) inc.district = data.district;
  if (data.state !== undefined) inc.state = data.state;
  if (data.country !== undefined) inc.country = data.country;
  if (data.peopleAffected !== undefined && data.peopleAffected !== inc.peopleAffected) {
    inc.peopleAffected = data.peopleAffected;
    changedFields.push(`peopleAffected(${data.peopleAffected})`);
  }
  if (data.familiesAffected !== undefined) inc.familiesAffected = data.familiesAffected;
  if (data.vulnerablePopulation !== undefined && data.vulnerablePopulation !== inc.vulnerablePopulation) {
    inc.vulnerablePopulation = data.vulnerablePopulation;
    changedFields.push(`vulnerablePopulation(${data.vulnerablePopulation})`);
  }
  if (data.estimatedImpactAreaKm2 !== undefined) {
    inc.estimatedImpactAreaKm2 = data.estimatedImpactAreaKm2;
    changedFields.push('impactArea');
  }
  if (data.infrastructureAffected !== undefined) {
    inc.infrastructureAffected = data.infrastructureAffected;
    changedFields.push('infrastructure');
  }
  if (data.immediateNeeds !== undefined) inc.immediateNeeds = data.immediateNeeds;
  if (data.assignedTeam !== undefined) inc.assignedTeam = data.assignedTeam;

  const now = new Date().toISOString();
  inc.updatedAt = now;
  inc.history.push({
    id: uuidv4(),
    timestamp: now,
    actor: actor.name,
    role: actor.role,
    action: `Incident updated (${changedFields.join(', ') || 'metadata'})`,
    note: data.note,
  });

  // Alert on severity increase
  const sevOrder = { low: 1, medium: 2, high: 3, critical: 4 };
  if (sevOrder[inc.severity] > sevOrder[prevSeverity]) {
    store.triggerAlert({
      dedupKey: `${inc.mode}:sev_increase:${inc.id}:${inc.severity}`,
      incidentId: inc.id,
      incidentTitle: inc.title,
      alertType: 'incident_severity_increased',
      severity: inc.severity === 'critical' ? 'critical' : 'high',
      title: `Incident Severity Increased (${prevSeverity.toUpperCase()} → ${inc.severity.toUpperCase()}): ${inc.title}`,
      message: data.note || `Operator updated incident severity from ${prevSeverity} to ${inc.severity}.`,
      triggerFactor: 'incident_severity_upgraded',
      previousValue: prevSeverity,
      currentValue: inc.severity,
      source: 'incident-lifecycle-engine',
      mode: inc.mode,
    });
  }

  store.save();
  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.updated',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Updated ${inc.title}: ${changedFields.join(', ') || 'metadata'}`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc, changedFields },
  });

  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: inc.id,
    reason: `incident_patched:${changedFields.join(',') || 'update'}`,
    assessmentSource: 'auto_reassessment',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.json({ incident: inc, changedFields, reassessmentJob });
});

api.post('/incidents/:id/verify', requirePermission('incident:verify'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const prev = inc.status;
  inc.verificationStatus = 'verified';
  if (inc.status === 'reported' || inc.status === 'under_review') {
    inc.status = 'verified';
  }
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident verified',
    note: req.body?.note,
    previousStatus: prev,
    newStatus: inc.status,
  });

  // Resolve any open manual-verification-required alert for this incident
  for (const al of store.state.alerts) {
    if (al.incidentId === inc.id && al.alertType === 'manual_verification_required' && al.status !== 'RESOLVED') {
      al.status = 'RESOLVED';
      al.resolvedBy = actor.name;
      al.resolvedAt = inc.updatedAt;
      al.resolutionNote = 'Incident verified by commander';
      al.updatedAt = inc.updatedAt;
    }
  }
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.verified',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Verified incident ${inc.title}`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.verified',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: inc.id,
    reason: 'incident_verified',
    assessmentSource: 'auto_reassessment',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.json({ incident: inc, reassessmentJob });
});

api.post('/incidents/:id/reject', requirePermission('incident:reject'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) {
    return res.status(400).json({ error: 'Rejection reason (>= 3 characters) is required.' });
  }

  const actor = req.actor!;
  const prev = inc.status;
  inc.verificationStatus = 'rejected';
  inc.rejectedReason = reason;
  inc.status = 'archived';
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident rejected & archived',
    note: reason,
    previousStatus: prev,
    newStatus: 'archived',
  });
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.rejected',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Rejected incident ${inc.title}: ${reason}`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  res.json({ incident: inc });
});

api.post('/incidents/:id/assess', requirePermission('risk:assess'), async (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const result = await reassessIncidentNow({
    incidentId: inc.id,
    reason: String(req.body?.reason || 'manual_incident_assessment'),
    assessmentSource: 'manual',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
    forceWeatherRefresh: Boolean(req.body?.forceWeatherRefresh),
    simulateWeatherOutage: Boolean(req.body?.simulateWeatherOutage),
  });

  res.json({
    incident: inc,
    assessment: result.assessment,
    weather: result.weather,
    alertsTriggered: result.alertsTriggered,
  });
});

api.post('/incidents/:id/escalate', requirePermission('incident:escalate'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const prev = inc.status;
  const prevSeverity = inc.severity;
  inc.status = 'escalated';
  inc.severity = 'critical';
  inc.severityLevel = 5;
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident escalated to CRITICAL',
    note: req.body?.reason || 'Escalated by commander',
    previousStatus: prev,
    newStatus: 'escalated',
  });
  store.save();

  store.triggerAlert({
    dedupKey: `${inc.mode}:inc_escalated:${inc.id}`,
    incidentId: inc.id,
    incidentTitle: inc.title,
    alertType: 'incident_severity_increased',
    severity: 'critical',
    title: `Escalated to CRITICAL: ${inc.title}`,
    message: req.body?.reason || 'Commander escalated incident status to CRITICAL.',
    triggerFactor: 'commander_escalation',
    previousValue: prevSeverity,
    currentValue: 'critical',
    source: 'incident-lifecycle-engine',
    mode: inc.mode,
  });

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.escalated',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Escalated ${inc.title} to critical`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.severity_changed',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: inc.id,
    reason: 'incident_escalated',
    assessmentSource: 'auto_reassessment',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.json({ incident: inc, reassessmentJob });
});

api.post('/incidents/:id/resolve', requirePermission('incident:close'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  if (!isValidIncidentTransition(inc.status, 'resolved')) {
    return res.status(400).json({ error: `Cannot transition incident from '${inc.status}' to 'resolved'.` });
  }

  const actor = req.actor!;
  const prev = inc.status;
  inc.status = 'resolved';
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident resolved',
    note: req.body?.note || 'Marked resolved by commander',
    previousStatus: prev,
    newStatus: 'resolved',
  });
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.resolved',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Resolved incident ${inc.title}`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  res.json({ incident: inc });
});

api.post('/incidents/:id/reopen', requirePermission('incident:manage'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  if (!isValidIncidentTransition(inc.status, 'active')) {
    return res.status(400).json({ error: `Cannot reopen incident from '${inc.status}' state.` });
  }

  const actor = req.actor!;
  const prev = inc.status;
  inc.status = 'active';
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident reopened',
    note: req.body?.reason || 'Reopened for continued emergency response',
    previousStatus: prev,
    newStatus: 'active',
  });
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.reopened',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Reopened incident ${inc.title}`,
    mode: inc.mode,
  });

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: inc.id,
    reason: 'incident_reopened',
    assessmentSource: 'auto_reassessment',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.json({ incident: inc, reassessmentJob });
});

api.post('/incidents/:id/archive', requirePermission('incident:archive'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const prev = inc.status;
  inc.status = 'archived';
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: 'Incident archived',
    note: req.body?.note,
    previousStatus: prev,
    newStatus: 'archived',
  });
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.archived',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Archived incident ${inc.title}`,
    mode: inc.mode,
  });

  res.json({ incident: inc });
});

api.post('/incidents/:id/status', requirePermission('incident:manage'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const nextStatus = String(req.body?.status || '') as IncidentStatus;
  const validStatuses: IncidentStatus[] = [
    'reported',
    'under_review',
    'verified',
    'active',
    'escalated',
    'contained',
    'resolved',
    'archived',
  ];
  if (!validStatuses.includes(nextStatus)) {
    return res.status(400).json({ error: 'Invalid incident status' });
  }
  if (!isValidIncidentTransition(inc.status, nextStatus)) {
    return res.status(400).json({
      error: `Invalid status transition: '${inc.status}' -> '${nextStatus}' is not permitted.`,
    });
  }

  const actor = req.actor!;
  const prev = inc.status;
  inc.status = nextStatus;
  inc.updatedAt = new Date().toISOString();
  inc.history.push({
    id: uuidv4(),
    timestamp: inc.updatedAt,
    actor: actor.name,
    role: actor.role,
    action: `Status changed to ${nextStatus}`,
    note: req.body?.note,
    previousStatus: prev,
    newStatus: nextStatus,
  });
  store.save();

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incident: inc },
  });

  res.json({ incident: inc });
});

api.get('/incidents/:id/history', (req, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  const audits = store.state.auditLogs.filter((l) => l.entityId === inc.id);
  res.json({ incidentId: inc.id, history: inc.history, auditLogs: audits });
});

api.get('/incidents/:id/duplicates', (req, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  const matches = detectDetailedDuplicates(
    {
      id: inc.id,
      type: inc.type,
      lat: inc.lat,
      lng: inc.lng,
      title: inc.title,
      reportedAt: inc.reportedAt,
      mode: inc.mode,
    },
    store.state.incidents
  );
  res.json({ incidentId: inc.id, duplicates: matches });
});

api.post('/incidents/:id/reports', requirePermission('incident:create'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const schema = z.object({
    summary: z.string().min(4).max(2000),
    sourceType: z.enum(['citizen', 'field_responder', 'agency', 'sensor', 'command_desk']).default('field_responder'),
    peopleAffectedUpdate: z.number().int().min(0).optional(),
    vulnerablePopulationUpdate: z.number().int().min(0).optional(),
    severitySuggestion: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    evidenceUrls: z.array(z.string()).default([]),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid field report payload', details: parsed.error.flatten() });
  }

  const actor = req.actor!;
  const now = new Date().toISOString();
  const report: IncidentReportRecord = {
    id: uuidv4(),
    incidentId: inc.id,
    reporterName: actor.name,
    reporterRole: actor.role,
    sourceType: parsed.data.sourceType,
    summary: parsed.data.summary,
    peopleAffectedUpdate: parsed.data.peopleAffectedUpdate,
    vulnerablePopulationUpdate: parsed.data.vulnerablePopulationUpdate,
    severitySuggestion: parsed.data.severitySuggestion,
    evidenceUrls: parsed.data.evidenceUrls,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    mode: inc.mode,
    createdAt: now,
  };

  store.state.incidentReports.unshift(report);
  if (parsed.data.peopleAffectedUpdate !== undefined && parsed.data.peopleAffectedUpdate > inc.peopleAffected) {
    inc.peopleAffected = parsed.data.peopleAffectedUpdate;
  }
  if (
    parsed.data.vulnerablePopulationUpdate !== undefined &&
    parsed.data.vulnerablePopulationUpdate > inc.vulnerablePopulation &&
    parsed.data.vulnerablePopulationUpdate <= inc.peopleAffected
  ) {
    inc.vulnerablePopulation = parsed.data.vulnerablePopulationUpdate;
  }
  if (parsed.data.evidenceUrls.length > 0) {
    inc.evidenceUrls = Array.from(new Set([...inc.evidenceUrls, ...parsed.data.evidenceUrls]));
  }
  inc.updatedAt = now;
  inc.history.push({
    id: uuidv4(),
    timestamp: now,
    actor: actor.name,
    role: actor.role,
    action: 'Field report attached',
    note: parsed.data.summary.slice(0, 160),
  });
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'incident.report_attached',
    entityType: 'incident',
    entityId: inc.id,
    summary: `Attached ${report.sourceType} report to ${inc.title}`,
    mode: inc.mode,
  });

  const reassessmentJob = scheduleAutomaticReassessment({
    incidentId: inc.id,
    reason: 'field_report_attached',
    assessmentSource: 'report_update',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
  });

  res.status(201).json({ report, incident: inc, reassessmentJob });
});

api.post('/incidents/:id/evidence', requirePermission('incident:manage'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const url = String(req.body?.url || '').trim();
  if (!url) return res.status(400).json({ error: 'Evidence URL or local asset path is required' });

  const actor = req.actor!;
  const now = new Date().toISOString();
  if (!inc.evidenceUrls.includes(url)) {
    inc.evidenceUrls.push(url);
  }
  inc.updatedAt = now;
  inc.history.push({
    id: uuidv4(),
    timestamp: now,
    actor: actor.name,
    role: actor.role,
    action: 'Evidence attached',
    note: req.body?.caption ? `${req.body.caption} (${url})` : url,
  });
  store.save();

  res.status(201).json({ incident: inc, evidenceUrl: url });
});

api.post('/incidents/:id/notes', requirePermission('incident:manage'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Note text is required' });

  const actor = req.actor!;
  const note = { id: uuidv4(), text, author: actor.name, createdAt: new Date().toISOString() };
  inc.notes.unshift(note);
  inc.updatedAt = note.createdAt;
  store.save();

  eventBus.publish({
    event_type: 'incident.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'incidents-api',
    mode: inc.mode,
    payload: { incidentId: inc.id, note },
  });

  res.status(201).json({ incident: inc, note });
});

// ============================================================================
// 3. LIVE WEATHER, RISK INTELLIGENCE, AI EXPLANATION & AUTOMATED ALERTS
// ============================================================================

api.get('/weather', async (req, res) => {
  const lat = Number(req.query.lat ?? 13.0827);
  const lng = Number(req.query.lng ?? 80.2707);
  const locationName = String(req.query.locationName || 'Command Sector');
  const forceRefresh = req.query.forceRefresh === 'true';
  if (!validateCoordinates(lat, lng)) {
    return res.status(400).json({ error: 'Invalid latitude or longitude.' });
  }
  const observation = await fetchLiveWeather(lat, lng, locationName, { forceRefresh });
  res.json({ observation });
});

api.get('/weather/current', async (req, res) => {
  const lat = Number(req.query.lat ?? 13.0827);
  const lng = Number(req.query.lng ?? 80.2707);
  const locationName = String(req.query.locationName || 'Command Sector');
  const forceRefresh = req.query.forceRefresh === 'true';
  if (!validateCoordinates(lat, lng)) {
    return res.status(400).json({ error: 'Invalid latitude or longitude.' });
  }
  const observation = await fetchLiveWeather(lat, lng, locationName, { forceRefresh });
  res.json({ observation, providerStatus: getWeatherProviderStatus() });
});

api.get('/weather/forecast', async (req, res) => {
  const lat = Number(req.query.lat ?? 13.0827);
  const lng = Number(req.query.lng ?? 80.2707);
  const locationName = String(req.query.locationName || 'Command Sector');
  if (!validateCoordinates(lat, lng)) {
    return res.status(400).json({ error: 'Invalid latitude or longitude.' });
  }
  const observation = await fetchLiveWeather(lat, lng, locationName);
  res.json({
    locationName: observation.locationName,
    lat: observation.lat,
    lng: observation.lng,
    provider: observation.provider,
    freshnessCode: observation.freshnessCode,
    hourly: observation.forecastSummary,
    daily: observation.dailyForecast || [],
    weatherRisk: observation.weatherRisk,
    fetchTimestamp: observation.fetchTimestamp,
  });
});

api.get('/weather/providers/status', (_req, res) => {
  res.json({ providers: [getWeatherProviderStatus()], timestamp: new Date().toISOString() });
});

api.get('/incidents/:id/weather', async (req, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const observation = await fetchLiveWeather(inc.lat, inc.lng, inc.address);
  const incidentWeatherRisk = calculateIncidentWeatherRisk(inc.type, observation);
  res.json({ incidentId: inc.id, observation, incidentWeatherRisk });
});

api.post('/weather/refresh/:id', requirePermission('risk:assess'), async (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const result = await reassessIncidentNow({
    incidentId: inc.id,
    reason: 'weather_force_refreshed',
    assessmentSource: 'weather_update',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
    forceWeatherRefresh: true,
    simulateWeatherOutage: Boolean(req.body?.simulateOutage),
  });

  eventBus.publish({
    event_type: 'weather.updated',
    organization_id: actor.orgId,
    entity_id: inc.id,
    source: 'weather-engine',
    mode: inc.mode,
    payload: { incidentId: inc.id, observation: result.weather },
  });

  res.json({
    incidentId: inc.id,
    observation: result.weather,
    incidentWeatherRisk: calculateIncidentWeatherRisk(inc.type, result.weather),
    assessment: result.assessment,
    alertsTriggered: result.alertsTriggered,
  });
});

api.get('/risks', (req, res) => {
  const mode = parseMode(req.query.mode);
  const assessments = store.state.riskAssessments.filter((r) => r.mode === mode);
  const predictions = computeOperationalPredictions(mode);
  const aiBriefings = store.state.aiRiskAnalyses.filter((b) => b.mode === mode);
  res.json({ assessments, predictions, aiBriefings });
});

api.get('/risks/overview', (req, res) => {
  const mode = parseMode(req.query.mode);
  const incidents = store.state.incidents.filter((i) => i.mode === mode && i.status !== 'archived');
  const assessments = store.state.riskAssessments.filter((r) => r.mode === mode);
  const latestByIncident = new Map<string, typeof assessments[number]>();
  for (const a of assessments) {
    if (!latestByIncident.has(a.incidentId)) {
      latestByIncident.set(a.incidentId, a);
    }
  }
  const latestList = Array.from(latestByIncident.values());
  const scored = latestList.filter((a) => a.overallScore !== null);
  const avgScore =
    scored.length > 0
      ? Math.round(scored.reduce((sum, a) => sum + (a.overallScore ?? 0), 0) / scored.length)
      : null;

  const bandCounts = {
    Critical: latestList.filter((a) => a.band === 'Critical').length,
    High: latestList.filter((a) => a.band === 'High').length,
    Elevated: latestList.filter((a) => a.band === 'Elevated').length,
    Guarded: latestList.filter((a) => a.band === 'Guarded').length,
    Low: latestList.filter((a) => a.band === 'Low').length,
    'Insufficient Data': latestList.filter((a) => a.band === 'Insufficient Data').length,
  };

  const recentChanges = assessments
    .filter((a) => a.riskChange && a.riskChange.previousAssessmentId !== null)
    .slice(0, 12)
    .map((a) => ({
      assessmentId: a.id,
      incidentId: a.incidentId,
      incidentTitle: a.incidentTitle,
      createdAt: a.createdAt,
      ...a.riskChange,
    }));

  res.json({
    mode,
    totalActiveIncidents: incidents.length,
    assessedIncidents: latestList.length,
    averageRiskScore: avgScore,
    bandCounts,
    incompleteAssessments: latestList.filter((a) => a.incompleteDataWarning).length,
    insufficientDataCount: latestList.filter((a) => a.assessmentStatus === 'INSUFFICIENT_DATA').length,
    activeAlertsCount: store.state.alerts.filter((al) => al.mode === mode && al.status !== 'RESOLVED').length,
    recentChanges,
    reassessmentStats: getReassessmentStats(),
  });
});

api.post('/risks/assess', requirePermission('risk:assess'), async (req: AuthedRequest, res) => {
  const incidentId = String(req.body?.incidentId || '');
  const incident = store.state.incidents.find((i) => i.id === incidentId);
  if (!incident) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  const result = await reassessIncidentNow({
    incidentId: incident.id,
    reason: String(req.body?.reason || 'manual_risk_assessment'),
    assessmentSource: 'manual',
    actorName: actor.name,
    actorRole: actor.role,
    orgId: actor.orgId,
    forceWeatherRefresh: Boolean(req.body?.forceWeatherRefresh),
    simulateWeatherOutage: Boolean(req.body?.simulateWeatherOutage),
  });

  res.json({
    assessment: result.assessment,
    weather: result.weather,
    alertsTriggered: result.alertsTriggered,
  });
});

api.get('/risks/:assessment_id', (req, res) => {
  const assessmentId = getParam(req.params.assessment_id);
  const assessment = store.state.riskAssessments.find((r) => r.id === assessmentId);
  if (!assessment) return res.status(404).json({ error: 'Risk assessment not found' });
  const briefing = store.state.aiRiskAnalyses.find((b) => b.assessment_id === assessment.id) || null;
  res.json({ assessment, briefing });
});

api.get('/incidents/:id/risk-history', (req, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const history = store.state.riskAssessments.filter((r) => r.incidentId === inc.id);
  const briefings = store.state.aiRiskAnalyses.filter((b) => b.incident_id === inc.id);
  res.json({ incidentId: inc.id, assessments: history, aiBriefings: briefings });
});

api.post('/incidents/:id/risk-explanation', requirePermission('ai:run'), async (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const inc = store.state.incidents.find((i) => i.id === id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const actor = req.actor!;
  let history = store.state.riskAssessments.filter((r) => r.incidentId === inc.id);
  let latestWeather: ReturnType<typeof store.state.weatherObservations.find> = undefined;

  if (history.length === 0) {
    const assessed = await reassessIncidentNow({
      incidentId: inc.id,
      reason: 'pre_explanation_baseline',
      assessmentSource: 'manual',
      actorName: actor.name,
      actorRole: actor.role,
      orgId: actor.orgId,
    });
    history = [assessed.assessment];
    latestWeather = assessed.weather;
  }

  const latestAssessment = history[0];
  const previousAssessment = history[1] || null;
  if (!latestWeather && latestAssessment.weatherObservationId) {
    latestWeather = store.state.weatherObservations.find((w) => w.id === latestAssessment.weatherObservationId);
  }
  const reports = store.state.incidentReports.filter((r) => r.incidentId === inc.id);

  try {
    const briefing = await generateRiskExplanation({
      incident: inc,
      assessment: latestAssessment,
      previousAssessment,
      weather: latestWeather || null,
      reports,
      model: typeof req.body?.model === 'string' ? req.body.model : undefined,
    });

    store.addAudit({
      actor: actor.name,
      role: actor.role,
      orgId: actor.orgId,
      action: 'ai.risk_explanation_generated',
      entityType: 'incident',
      entityId: inc.id,
      summary: `Generated AI Risk Interpretation Briefing (${briefing.model}) for ${inc.title}`,
      mode: inc.mode,
    });

    res.json({ briefing, assessment: latestAssessment });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI Risk Interpretation failed',
      requiresHumanReview: true,
    });
  }
});

// ============================================================================
// 3B. AUTOMATED EMERGENCY ALERT ENGINE ROUTES
// ============================================================================

api.get('/alerts', (req, res) => {
  const mode = parseMode(req.query.mode);
  const status = req.query.status ? String(req.query.status) : null;
  const severity = req.query.severity ? String(req.query.severity) : null;
  const incidentId = req.query.incidentId ? String(req.query.incidentId) : null;

  let list = store.state.alerts.filter((a) => a.mode === mode);
  if (status && status !== 'all') list = list.filter((a) => a.status === status);
  if (severity && severity !== 'all') list = list.filter((a) => a.severity === severity);
  if (incidentId) list = list.filter((a) => a.incidentId === incidentId);

  res.json({
    alerts: list,
    activeCount: store.state.alerts.filter((a) => a.mode === mode && a.status !== 'RESOLVED').length,
    criticalActiveCount: store.state.alerts.filter(
      (a) => a.mode === mode && a.status !== 'RESOLVED' && a.severity === 'critical'
    ).length,
  });
});

api.get('/alerts/:alert_id', (req, res) => {
  const alertId = getParam(req.params.alert_id);
  const alert = store.state.alerts.find((a) => a.id === alertId);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });
  res.json({ alert });
});

api.post('/alerts/:alert_id/acknowledge', requirePermission('alert:manage'), (req: AuthedRequest, res) => {
  const alertId = getParam(req.params.alert_id);
  const actor = req.actor!;
  const alert = store.acknowledgeAlert(alertId, actor.name);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'alert.acknowledged',
    entityType: 'alert',
    entityId: alert.id,
    summary: `Acknowledged alert: ${alert.title}`,
    mode: alert.mode,
  });

  eventBus.publish({
    event_type: 'alert.updated',
    organization_id: actor.orgId,
    entity_id: alert.id,
    source: 'alert-engine',
    mode: alert.mode,
    payload: { alert },
  });

  res.json({ alert });
});

api.post('/alerts/:alert_id/resolve', requirePermission('alert:manage'), (req: AuthedRequest, res) => {
  const alertId = getParam(req.params.alert_id);
  const actor = req.actor!;
  const note = typeof req.body?.note === 'string' ? req.body.note : undefined;
  const alert = store.resolveAlert(alertId, actor.name, note);
  if (!alert) return res.status(404).json({ error: 'Alert not found' });

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'alert.resolved',
    entityType: 'alert',
    entityId: alert.id,
    summary: `Resolved alert: ${alert.title}`,
    mode: alert.mode,
  });

  eventBus.publish({
    event_type: 'alert.updated',
    organization_id: actor.orgId,
    entity_id: alert.id,
    source: 'alert-engine',
    mode: alert.mode,
    payload: { alert },
  });

  res.json({ alert });
});

// ============================================================================
// 4. GEOSPATIAL QUERIES
// ============================================================================

api.get('/geospatial/nearest-warehouses', (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const mode = parseMode(req.query.mode);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit || 5)));
  if (!validateCoordinates(lat, lng)) {
    return res.status(400).json({ error: 'Valid lat & lng query parameters required.' });
  }
  res.json({ results: findNearestWarehouses(lat, lng, mode, limit) });
});

api.get('/geospatial/radius-search', (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radiusKm = Math.max(1, Number(req.query.radiusKm || 50));
  const mode = parseMode(req.query.mode);
  if (!validateCoordinates(lat, lng)) {
    return res.status(400).json({ error: 'Valid lat & lng required.' });
  }
  const incidents = store.state.incidents
    .filter((i) => i.mode === mode && haversineKm(lat, lng, i.lat, i.lng) <= radiusKm)
    .map((i) => ({ ...i, distanceKm: haversineKm(lat, lng, i.lat, i.lng) }));
  const warehouses = store.state.warehouses
    .filter((w) => w.mode === mode && haversineKm(lat, lng, w.lat, w.lng) <= radiusKm)
    .map((w) => ({ ...w, distanceKm: haversineKm(lat, lng, w.lat, w.lng) }));
  res.json({ radiusKm, incidents, warehouses });
});

// ============================================================================
// 5. RELIEF REQUESTS & TRANSPARENT PRIORITY ENGINE
// ============================================================================

const ReliefCreateSchema = z.object({
  incidentId: z.string().min(1),
  requesterName: z.string().min(2).max(120),
  contact: z.string().max(80).default('Not Provided'),
  locationName: z.string().min(2).max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  peopleAffected: z.number().int().min(1),
  familiesAffected: z.number().int().min(0).default(0),
  vulnerableGroups: z.array(z.string()).default([]),
  urgency: z.enum(['low', 'medium', 'high', 'critical']),
  items: z
    .array(
      z.object({
        category: z.enum([
          'drinking_water',
          'food',
          'medical_kits',
          'medicines',
          'shelter',
          'blankets',
          'clothing',
          'hygiene_kits',
          'rescue_equipment',
          'fuel',
          'power_equipment',
          'communication_equipment',
          'transportation',
          'other',
        ]),
        itemName: z.string().min(2),
        quantity: z.number().int().positive(),
        unit: z.string().default('units'),
      })
    )
    .min(1),
  notes: z.string().max(1500).default(''),
  mode: z.enum(['operational', 'demo']).default('demo'),
});

api.get('/relief-requests', (req, res) => {
  const mode = parseMode(req.query.mode);
  const list = store.state.reliefRequests
    .filter((r) => r.mode === mode)
    .sort((a, b) => b.priorityScore - a.priorityScore);
  res.json({ requests: list });
});

api.post('/relief-requests', requirePermission('relief:create'), (req: AuthedRequest, res) => {
  const parsed = ReliefCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid relief request payload', details: parsed.error.flatten() });
  }
  const data = parsed.data;
  const actor = req.actor!;
  const now = new Date().toISOString();

  // Mask raw phone/contact minimally for operational privacy
  const contactMasked =
    data.contact.length > 5
      ? `${data.contact.slice(0, 3)}***${data.contact.slice(-2)}`
      : data.contact;

  const items = data.items.map((it) => ({ ...it, fulfilledQuantity: 0 }));
  const prio = calculatePriority({
    incidentId: data.incidentId,
    peopleAffected: data.peopleAffected,
    vulnerableGroups: data.vulnerableGroups,
    urgency: data.urgency,
    items,
    lat: data.lat,
    lng: data.lng,
    mode: data.mode,
  });

  const request: ReliefRequest = {
    id: uuidv4(),
    incidentId: data.incidentId,
    orgId: actor.orgId,
    requesterRole: actor.role,
    requesterName: data.requesterName,
    contactMasked,
    locationName: data.locationName,
    lat: data.lat,
    lng: data.lng,
    peopleAffected: data.peopleAffected,
    familiesAffected: data.familiesAffected,
    vulnerableGroups: data.vulnerableGroups,
    urgency: data.urgency,
    items,
    notes: data.notes,
    status: 'prioritized',
    verificationStatus: actor.role === 'citizen_reporter' ? 'unverified' : 'verified',
    priorityScore: prio.score,
    priorityCategory: prio.category,
    priorityBreakdown: prio.breakdown,
    mode: data.mode,
    ownerId: actor.uid,
    createdAt: now,
    updatedAt: now,
  };

  store.state.reliefRequests.unshift(request);
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'relief_request.created',
    entityType: 'relief_request',
    entityId: request.id,
    summary: `Submitted ${request.priorityCategory} relief request (${request.priorityScore}/100) for ${request.locationName}`,
    mode: request.mode,
  });

  eventBus.publish({
    event_type: 'relief_request.created',
    organization_id: actor.orgId,
    entity_id: request.id,
    source: 'relief-api',
    mode: request.mode,
    payload: { request },
  });

  res.status(201).json({ request });
});

api.post('/relief-requests/:id/prioritize', requirePermission('relief:prioritize'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const target = store.state.reliefRequests.find((r) => r.id === id);
  if (!target) return res.status(404).json({ error: 'Relief request not found' });

  const prio = calculatePriority(target, target.priorityBreakdown.override);
  target.priorityScore = prio.score;
  target.priorityCategory = prio.category;
  target.priorityBreakdown = prio.breakdown;
  if (target.status === 'submitted' || target.status === 'verified') {
    target.status = 'prioritized';
  }
  target.updatedAt = new Date().toISOString();
  store.save();

  eventBus.publish({
    event_type: 'relief_request.prioritized',
    organization_id: req.actor!.orgId,
    entity_id: target.id,
    source: 'priority-engine',
    mode: target.mode,
    payload: { request: target },
  });

  res.json({ request: target });
});

api.post('/relief-requests/:id/override-priority', requirePermission('relief:override'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const target = store.state.reliefRequests.find((r) => r.id === id);
  if (!target) return res.status(404).json({ error: 'Relief request not found' });

  const newCategory = req.body?.newCategory;
  const reason = String(req.body?.reason || '').trim();
  if (!['low', 'medium', 'high', 'critical'].includes(newCategory) || reason.length < 5) {
    return res.status(400).json({ error: 'Valid newCategory and mandatory override reason (>=5 chars) required.' });
  }

  const actor = req.actor!;
  const now = new Date().toISOString();
  const previousCategory = target.priorityCategory;
  target.priorityCategory = newCategory;
  target.priorityBreakdown.override = {
    previousCategory,
    newCategory,
    reason,
    userId: actor.name,
    timestamp: now,
  };
  target.updatedAt = now;
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'relief_request.priority_overridden',
    entityType: 'relief_request',
    entityId: target.id,
    summary: `Overrode priority ${previousCategory} -> ${newCategory} (${reason})`,
    mode: target.mode,
  });

  eventBus.publish({
    event_type: 'relief_request.priority_overridden',
    organization_id: actor.orgId,
    entity_id: target.id,
    source: 'priority-engine',
    mode: target.mode,
    payload: { request: target },
  });

  res.json({ request: target });
});

// ============================================================================
// 6. WAREHOUSES, ATOMIC INVENTORY LEDGER & SHORTAGES
// ============================================================================

api.get('/warehouses', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ warehouses: store.state.warehouses.filter((w) => w.mode === mode) });
});

api.post('/warehouses', requirePermission('warehouse:manage'), (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(150),
    location: z.string().min(2).max(200),
    region: z.string().min(2).max(120),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    capacityUnits: z.number().int().positive(),
    status: z.enum(['operational', 'limited', 'temporarily_closed', 'unknown']).default('operational'),
    contact: z.string().default('Command Liaison'),
    operatingHours: z.string().default('24/7'),
    accessibility: z.enum(['high', 'moderate', 'restricted']).default('high'),
    mode: z.enum(['operational', 'demo']).default('demo'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid warehouse payload', details: parsed.error.flatten() });
  }
  const now = new Date().toISOString();
  const wh: Warehouse = {
    id: uuidv4(),
    ...parsed.data,
    orgId: req.actor!.orgId,
    usedUnits: 0,
    lastVerified: now,
    updatedAt: now,
  };
  store.state.warehouses.unshift(wh);
  store.save();

  store.addAudit({
    actor: req.actor!.name,
    role: req.actor!.role,
    orgId: req.actor!.orgId,
    action: 'warehouse.created',
    entityType: 'warehouse',
    entityId: wh.id,
    summary: `Registered warehouse ${wh.name}`,
    mode: wh.mode,
  });

  res.status(201).json({ warehouse: wh });
});

api.get('/inventory', (req, res) => {
  const mode = parseMode(req.query.mode);
  const warehouseId = req.query.warehouseId ? String(req.query.warehouseId) : null;
  let items = store.state.inventory.filter((i) => i.mode === mode);
  if (warehouseId && warehouseId !== 'all') items = items.filter((i) => i.warehouseId === warehouseId);
  const movements = store.state.stockMovements.filter((m) => m.mode === mode).slice(0, 60);
  const shortages = items.filter((i) => i.availableQty < i.minStock);
  res.json({
    inventory: items.map((i) => ({
      ...i,
      freshnessStatus: computeFreshness(i.updatedAt, store.state.settings.inventoryFreshnessSeconds),
    })),
    shortages,
    movements,
  });
});

api.post('/inventory', requirePermission('inventory:move'), (req: AuthedRequest, res) => {
  const schema = z.object({
    warehouseId: z.string().min(1),
    sku: z.string().min(2),
    itemName: z.string().min(2),
    category: z.enum([
      'drinking_water',
      'food',
      'medical_kits',
      'medicines',
      'shelter',
      'blankets',
      'clothing',
      'hygiene_kits',
      'rescue_equipment',
      'fuel',
      'power_equipment',
      'communication_equipment',
      'transportation',
      'other',
    ]),
    unit: z.string().default('units'),
    availableQty: z.number().int().min(0),
    minStock: z.number().int().min(0).default(100),
    reorderThreshold: z.number().int().min(0).default(150),
    mode: z.enum(['operational', 'demo']).default('demo'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid inventory item', details: parsed.error.flatten() });

  const now = new Date().toISOString();
  const item: InventoryStock = {
    id: uuidv4(),
    ...parsed.data,
    totalQty: parsed.data.availableQty,
    reservedQty: 0,
    inTransitQty: 0,
    damagedQty: 0,
    expiredQty: 0,
    version: 1,
    updatedAt: now,
  };
  store.state.inventory.unshift(item);
  store.save();

  eventBus.publish({
    event_type: 'inventory.updated',
    organization_id: req.actor!.orgId,
    entity_id: item.id,
    source: 'inventory-api',
    mode: item.mode,
    payload: { item },
  });

  res.status(201).json({ item });
});

api.post('/inventory/movements', requirePermission('inventory:move'), (req: AuthedRequest, res) => {
  const schema = z.object({
    stockId: z.string().min(1),
    type: z.enum(['inbound', 'outbound', 'transfer', 'reservation', 'release', 'adjustment', 'damage', 'expiry', 'reconciliation']),
    quantity: z.number().int().positive(),
    reason: z.string().min(3).max(400),
    idempotencyKey: z.string().optional(),
    expectedVersion: z.number().int().optional(),
    referenceId: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid stock movement', details: parsed.error.flatten() });

  const { stockId, type, quantity, reason, idempotencyKey, expectedVersion, referenceId } = parsed.data;

  // Idempotency protection
  if (idempotencyKey) {
    const existingMov = store.state.stockMovements.find((m) => m.idempotencyKey === idempotencyKey);
    if (existingMov) {
      const currentStock = store.state.inventory.find((i) => i.id === stockId);
      return res.status(200).json({ movement: existingMov, item: currentStock, idempotentReplay: true });
    }
  }

  const stock = store.state.inventory.find((i) => i.id === stockId);
  if (!stock) return res.status(404).json({ error: 'Inventory stock record not found' });

  // Optimistic concurrency guard
  if (expectedVersion !== undefined && stock.version !== expectedVersion) {
    return res.status(409).json({
      error: `Version conflict: expected v${expectedVersion}, current is v${stock.version}. Reload stock before retrying.`,
    });
  }

  const prevAvail = stock.availableQty;

  // Atomic negative-stock prevention
  if (type === 'inbound' || type === 'adjustment') {
    stock.availableQty += quantity;
    stock.totalQty += quantity;
  } else if (type === 'outbound' || type === 'transfer') {
    if (stock.availableQty < quantity) {
      return res.status(400).json({
        error: `Insufficient available stock. Requested ${quantity}, available ${stock.availableQty}. Negative stock is strictly forbidden.`,
      });
    }
    stock.availableQty -= quantity;
    stock.totalQty -= quantity;
  } else if (type === 'reservation') {
    if (stock.availableQty < quantity) {
      return res.status(400).json({
        error: `Cannot reserve ${quantity} units; only ${stock.availableQty} available.`,
      });
    }
    stock.availableQty -= quantity;
    stock.reservedQty += quantity;
  } else if (type === 'release') {
    if (stock.reservedQty < quantity) {
      return res.status(400).json({
        error: `Cannot release ${quantity} reserved units; only ${stock.reservedQty} reserved.`,
      });
    }
    stock.reservedQty -= quantity;
    stock.availableQty += quantity;
  } else if (type === 'damage') {
    if (stock.availableQty < quantity) {
      return res.status(400).json({ error: `Cannot mark ${quantity} damaged; only ${stock.availableQty} available.` });
    }
    stock.availableQty -= quantity;
    stock.damagedQty += quantity;
  } else if (type === 'expiry') {
    if (stock.availableQty < quantity) {
      return res.status(400).json({ error: `Cannot mark ${quantity} expired; only ${stock.availableQty} available.` });
    }
    stock.availableQty -= quantity;
    stock.expiredQty += quantity;
  } else if (type === 'reconciliation') {
    stock.totalQty = stock.availableQty + stock.reservedQty + stock.damagedQty + stock.expiredQty;
  }

  const now = new Date().toISOString();
  stock.version += 1;
  stock.updatedAt = now;

  const actor = req.actor!;
  const movement: StockMovement = {
    id: uuidv4(),
    idempotencyKey,
    stockId: stock.id,
    warehouseId: stock.warehouseId,
    itemName: stock.itemName,
    type,
    quantity,
    previousAvailable: prevAvail,
    newAvailable: stock.availableQty,
    reason,
    referenceId,
    actor: actor.name,
    role: actor.role,
    mode: stock.mode,
    createdAt: now,
  };

  store.state.stockMovements.unshift(movement);
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: `inventory.${type}`,
    entityType: 'inventory',
    entityId: stock.id,
    summary: `${type.toUpperCase()} ${quantity} ${stock.unit} of ${stock.itemName} (${prevAvail} -> ${stock.availableQty})`,
    mode: stock.mode,
  });

  if (stock.availableQty < stock.minStock) {
    store.addNotification({
      dedupKey: `${stock.mode}:inv:shortage:${stock.id}`,
      userId: 'all',
      orgId: actor.orgId,
      eventType: 'inventory.critical_shortage',
      severity: stock.availableQty === 0 ? 'critical' : 'high',
      title: `Shortage Alert: ${stock.itemName}`,
      message: `Available quantity (${stock.availableQty} ${stock.unit}) dropped below minimum safety threshold (${stock.minStock}).`,
      entityType: 'inventory',
      entityId: stock.id,
      channel: 'in_app',
      mode: stock.mode,
    });
  }

  eventBus.publish({
    event_type: stock.availableQty < stock.minStock ? 'inventory.low_stock' : 'inventory.updated',
    organization_id: actor.orgId,
    entity_id: stock.id,
    source: 'inventory-api',
    mode: stock.mode,
    payload: { item: stock, movement },
  });

  res.status(201).json({ movement, item: stock });
});

// ============================================================================
// 7. ALLOCATIONS (MULTI-WAREHOUSE SPLIT + HUMAN APPROVAL + ATOMIC RESERVE)
// ============================================================================

api.get('/allocations', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ allocations: store.state.allocations.filter((a) => a.mode === mode) });
});

api.post('/allocations/recommend', requirePermission('allocation:recommend'), async (req: AuthedRequest, res) => {
  const requestId = String(req.body?.requestId || '');
  const reliefReq = store.state.reliefRequests.find((r) => r.id === requestId);
  if (!reliefReq) return res.status(404).json({ error: 'Relief request not found' });

  const allocation = await generateAllocationRecommendation(reliefReq);
  const actor = req.actor!;

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'allocation.proposed',
    entityType: 'allocation',
    entityId: allocation.id,
    summary: `Generated ${allocation.splitAllocation ? 'split ' : ''}allocation proposal (${allocation.items.length} line items) for ${reliefReq.locationName}`,
    mode: allocation.mode,
  });

  eventBus.publish({
    event_type: 'allocation.recommended',
    organization_id: actor.orgId,
    entity_id: allocation.id,
    source: 'allocation-engine',
    mode: allocation.mode,
    payload: { allocation },
  });

  res.status(201).json({ allocation });
});

api.post('/allocations/:id/approve', requirePermission('allocation:approve'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const alloc = store.state.allocations.find((a) => a.id === id);
  if (!alloc) return res.status(404).json({ error: 'Allocation not found' });
  if (alloc.status !== 'proposed') {
    return res.status(400).json({ error: `Allocation is already '${alloc.status}'.` });
  }

  const actor = req.actor!;
  const now = new Date().toISOString();
  alloc.status = 'approved';
  alloc.approvedBy = actor.name;
  alloc.approvedAt = now;
  alloc.updatedAt = now;

  const reliefReq = store.state.reliefRequests.find((r) => r.id === alloc.requestId);
  if (reliefReq) {
    reliefReq.status = 'approved';
    reliefReq.updatedAt = now;
  }
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'allocation.approved',
    entityType: 'allocation',
    entityId: alloc.id,
    summary: `Approved allocation ${alloc.id.slice(0, 8)} for request ${alloc.requestId.slice(0, 8)}`,
    mode: alloc.mode,
  });

  eventBus.publish({
    event_type: 'allocation.approved',
    organization_id: actor.orgId,
    entity_id: alloc.id,
    source: 'allocation-api',
    mode: alloc.mode,
    payload: { allocation: alloc },
  });

  res.json({ allocation: alloc });
});

api.post('/allocations/:id/reject', requirePermission('allocation:approve'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const alloc = store.state.allocations.find((a) => a.id === id);
  if (!alloc) return res.status(404).json({ error: 'Allocation not found' });
  if (alloc.status !== 'proposed' && alloc.status !== 'approved') {
    return res.status(400).json({ error: `Cannot reject allocation in '${alloc.status}' state.` });
  }

  const actor = req.actor!;
  alloc.status = 'rejected';
  alloc.rejectionReason = String(req.body?.reason || 'Rejected by commander');
  alloc.updatedAt = new Date().toISOString();
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'allocation.rejected',
    entityType: 'allocation',
    entityId: alloc.id,
    summary: `Rejected allocation ${alloc.id.slice(0, 8)}: ${alloc.rejectionReason}`,
    mode: alloc.mode,
  });

  res.json({ allocation: alloc });
});

api.post('/allocations/:id/reserve', requirePermission('allocation:approve'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const alloc = store.state.allocations.find((a) => a.id === id);
  if (!alloc) return res.status(404).json({ error: 'Allocation not found' });
  if (alloc.status !== 'approved') {
    return res.status(400).json({ error: 'Allocation must be human-approved before atomic stock reservation.' });
  }

  // Atomic pre-check across all line items (all-or-nothing!)
  for (const line of alloc.items) {
    const stock = store.state.inventory.find((i) => i.id === line.stockId);
    if (!stock || stock.availableQty < line.quantity) {
      return res.status(409).json({
        error: `Atomic reservation aborted: insufficient stock for ${line.itemName} at ${line.warehouseName} (need ${line.quantity}, have ${stock?.availableQty ?? 0}).`,
      });
    }
  }

  const actor = req.actor!;
  const now = new Date().toISOString();
  const movements: StockMovement[] = [];

  for (const line of alloc.items) {
    const stock = store.state.inventory.find((i) => i.id === line.stockId)!;
    const prev = stock.availableQty;
    stock.availableQty -= line.quantity;
    stock.reservedQty += line.quantity;
    stock.version += 1;
    stock.updatedAt = now;

    const mov: StockMovement = {
      id: uuidv4(),
      stockId: stock.id,
      warehouseId: stock.warehouseId,
      itemName: stock.itemName,
      type: 'reservation',
      quantity: line.quantity,
      previousAvailable: prev,
      newAvailable: stock.availableQty,
      reason: `Atomic reservation for Allocation ${alloc.id.slice(0, 8)}`,
      referenceId: alloc.id,
      actor: actor.name,
      role: actor.role,
      mode: alloc.mode,
      createdAt: now,
    };
    store.state.stockMovements.unshift(mov);
    movements.push(mov);

    if (stock.availableQty < stock.minStock) {
      store.addNotification({
        dedupKey: `${stock.mode}:inv:shortage:${stock.id}`,
        userId: 'all',
        orgId: actor.orgId,
        eventType: 'inventory.critical_shortage',
        severity: 'high',
        title: `Post-Reservation Shortage: ${stock.itemName}`,
        message: `${stock.itemName} dropped to ${stock.availableQty} ${stock.unit} (below min ${stock.minStock}).`,
        entityType: 'inventory',
        entityId: stock.id,
        channel: 'in_app',
        mode: stock.mode,
      });
    }
  }

  alloc.status = 'reserved';
  alloc.updatedAt = now;
  const reliefReq = store.state.reliefRequests.find((r) => r.id === alloc.requestId);
  if (reliefReq) {
    reliefReq.status = 'allocated';
    reliefReq.updatedAt = now;
  }
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'inventory.reserved',
    entityType: 'allocation',
    entityId: alloc.id,
    summary: `Atomically reserved ${alloc.items.length} inventory line(s) for allocation ${alloc.id.slice(0, 8)}`,
    mode: alloc.mode,
  });

  eventBus.publish({
    event_type: 'inventory.reserved',
    organization_id: actor.orgId,
    entity_id: alloc.id,
    source: 'allocation-api',
    mode: alloc.mode,
    payload: { allocation: alloc, movements },
  });

  res.json({ allocation: alloc, movements });
});

// ============================================================================
// 8. ROUTES, VEHICLES & DISPATCH TRACKING
// ============================================================================

api.post('/routes/optimize', async (req, res) => {
  const schema = z.object({
    origin: z.object({ lat: z.number(), lng: z.number(), label: z.string().default('Origin') }),
    destination: z.object({ lat: z.number(), lng: z.number(), label: z.string().default('Destination') }),
    waypoints: z.array(z.object({ lat: z.number(), lng: z.number(), label: z.string().default('Stop') })).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid route parameters' });

  const route = await optimizeRoute(parsed.data);
  res.json({ route });
});

api.get('/vehicles', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ vehicles: store.state.vehicles.filter((v) => v.mode === mode) });
});

api.post('/vehicles', requirePermission('dispatch:create'), (req: AuthedRequest, res) => {
  const schema = z.object({
    callsign: z.string().min(2).max(120),
    vehicleType: z.enum(['heavy_truck', 'light_van', 'ambulance', 'rescue_boat', 'helicopter', '4x4_utility']),
    warehouseId: z.string().min(1),
    capacityKg: z.number().positive(),
    capacityUnits: z.number().int().positive(),
    driverTeam: z.string().min(2),
    mode: z.enum(['operational', 'demo']).default('demo'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid vehicle payload' });

  const wh = store.state.warehouses.find((w) => w.id === parsed.data.warehouseId);
  const now = new Date().toISOString();
  const vehicle: Vehicle = {
    id: uuidv4(),
    ...parsed.data,
    orgId: req.actor!.orgId,
    status: 'available',
    lat: wh?.lat ?? null,
    lng: wh?.lng ?? null,
    lastLocationAt: wh ? now : null,
    gpsSource: parsed.data.mode === 'demo' ? 'simulated_demo' : 'last_known',
    assignedDispatchId: null,
    updatedAt: now,
  };
  store.state.vehicles.unshift(vehicle);
  store.save();
  res.status(201).json({ vehicle });
});

api.get('/dispatches', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ dispatches: store.state.dispatches.filter((d) => d.mode === mode) });
});

api.post('/dispatches', requirePermission('dispatch:create'), async (req: AuthedRequest, res) => {
  const schema = z.object({
    allocationId: z.string().min(1),
    vehicleId: z.string().min(1),
    note: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'allocationId and vehicleId are required.' });

  const alloc = store.state.allocations.find((a) => a.id === parsed.data.allocationId);
  if (!alloc) return res.status(404).json({ error: 'Allocation not found' });
  if (alloc.status !== 'reserved' && alloc.status !== 'approved') {
    return res.status(400).json({ error: 'Allocation must be reserved or approved before creating dispatch.' });
  }

  const vehicle = store.state.vehicles.find((v) => v.id === parsed.data.vehicleId);
  if (!vehicle) return res.status(404).json({ error: 'Vehicle not found' });
  if (vehicle.status !== 'available') {
    return res.status(409).json({ error: `Vehicle ${vehicle.callsign} is currently '${vehicle.status}'.` });
  }

  const reliefReq = store.state.reliefRequests.find((r) => r.id === alloc.requestId);
  if (!reliefReq) return res.status(404).json({ error: 'Linked relief request not found' });

  const whId = alloc.items[0]?.warehouseId || vehicle.warehouseId;
  const wh = store.state.warehouses.find((w) => w.id === whId);
  const origin = { lat: wh?.lat ?? reliefReq.lat, lng: wh?.lng ?? reliefReq.lng, label: wh?.name || 'Origin Depot' };
  const route = await optimizeRoute({
    origin,
    destination: { lat: reliefReq.lat, lng: reliefReq.lng, label: reliefReq.locationName },
  });

  const actor = req.actor!;
  const now = new Date().toISOString();
  const dispatch: Dispatch = {
    id: uuidv4(),
    allocationId: alloc.id,
    requestId: reliefReq.id,
    incidentId: alloc.incidentId,
    warehouseId: whId,
    warehouseName: wh?.name || 'Origin Depot',
    vehicleId: vehicle.id,
    vehicleCallsign: vehicle.callsign,
    destinationName: reliefReq.locationName,
    destinationLat: reliefReq.lat,
    destinationLng: reliefReq.lng,
    status: 'vehicle_assigned',
    route,
    currentLat: origin.lat,
    currentLng: origin.lng,
    gpsLabel: alloc.mode === 'demo' ? 'SIMULATED DEMO TRACKING' : 'LAST KNOWN ORIGIN (LIVE GPS NOT CONNECTED)',
    events: [
      {
        id: uuidv4(),
        status: 'dispatch_created',
        note: parsed.data.note || 'Dispatch created from human-approved allocation',
        actor: actor.name,
        timestamp: now,
      },
      {
        id: uuidv4(),
        status: 'vehicle_assigned',
        note: `Assigned ${vehicle.callsign} (${vehicle.driverTeam})`,
        actor: actor.name,
        timestamp: now,
      },
    ],
    mode: alloc.mode,
    createdAt: now,
    updatedAt: now,
  };

  vehicle.status = 'assigned';
  vehicle.assignedDispatchId = dispatch.id;
  vehicle.updatedAt = now;
  alloc.status = 'dispatched';
  alloc.updatedAt = now;
  reliefReq.status = 'dispatched';
  reliefReq.updatedAt = now;

  store.state.dispatches.unshift(dispatch);
  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: 'dispatch.created',
    entityType: 'dispatch',
    entityId: dispatch.id,
    summary: `Dispatched ${vehicle.callsign} from ${dispatch.warehouseName} to ${dispatch.destinationName}`,
    mode: dispatch.mode,
  });

  eventBus.publish({
    event_type: 'dispatch.created',
    organization_id: actor.orgId,
    entity_id: dispatch.id,
    source: 'dispatch-api',
    mode: dispatch.mode,
    payload: { dispatch },
  });

  res.status(201).json({ dispatch });
});

api.post('/dispatches/:id/status', requirePermission('dispatch:update'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const dispatch = store.state.dispatches.find((d) => d.id === id);
  if (!dispatch) return res.status(404).json({ error: 'Dispatch not found' });

  const status = String(req.body?.status || '') as DispatchStatus;
  const valid: DispatchStatus[] = [
    'dispatch_created',
    'vehicle_assigned',
    'loading',
    'departed',
    'in_transit',
    'arrived',
    'delivered',
    'delivery_failed',
    'cancelled',
  ];
  if (!valid.includes(status)) return res.status(400).json({ error: 'Invalid dispatch status' });

  const actor = req.actor!;
  const now = new Date().toISOString();
  dispatch.status = status;
  dispatch.updatedAt = now;
  dispatch.events.push({
    id: uuidv4(),
    status,
    note: String(req.body?.note || `Updated to ${status}`),
    actor: actor.name,
    timestamp: now,
  });

  const vehicle = store.state.vehicles.find((v) => v.id === dispatch.vehicleId);
  if (vehicle) {
    if (status === 'loading') vehicle.status = 'loading';
    else if (status === 'departed') vehicle.status = 'dispatched';
    else if (status === 'in_transit') vehicle.status = 'in_transit';
    else if (status === 'delivered' || status === 'cancelled') {
      vehicle.status = 'available';
      vehicle.assignedDispatchId = null;
    }
    vehicle.updatedAt = now;
  }

  // Reconcile reserved stock & relief request fulfillment upon delivery!
  if (status === 'delivered') {
    dispatch.currentLat = dispatch.destinationLat;
    dispatch.currentLng = dispatch.destinationLng;
    const alloc = store.state.allocations.find((a) => a.id === dispatch.allocationId);
    const reliefReq = store.state.reliefRequests.find((r) => r.id === dispatch.requestId);
    if (alloc) {
      alloc.status = 'completed';
      alloc.updatedAt = now;
      for (const line of alloc.items) {
        const stock = store.state.inventory.find((i) => i.id === line.stockId);
        if (stock) {
          const deduct = Math.min(stock.reservedQty, line.quantity);
          stock.reservedQty -= deduct;
          stock.totalQty = Math.max(0, stock.totalQty - deduct);
          stock.version += 1;
          stock.updatedAt = now;
          store.state.stockMovements.unshift({
            id: uuidv4(),
            stockId: stock.id,
            warehouseId: stock.warehouseId,
            itemName: stock.itemName,
            type: 'outbound',
            quantity: deduct,
            previousAvailable: stock.availableQty,
            newAvailable: stock.availableQty,
            reason: `Delivered via Dispatch ${dispatch.id.slice(0, 8)} to ${dispatch.destinationName}`,
            referenceId: dispatch.id,
            actor: actor.name,
            role: actor.role,
            mode: dispatch.mode,
            createdAt: now,
          });
        }
        if (reliefReq) {
          const reqItem = reliefReq.items.find((it) => it.category === line.category);
          if (reqItem) {
            reqItem.fulfilledQuantity = Math.min(reqItem.quantity, reqItem.fulfilledQuantity + line.quantity);
          }
        }
      }
    }
    if (reliefReq) {
      reliefReq.status = 'delivered';
      reliefReq.updatedAt = now;
    }
  }

  store.save();

  store.addAudit({
    actor: actor.name,
    role: actor.role,
    orgId: actor.orgId,
    action: `dispatch.${status}`,
    entityType: 'dispatch',
    entityId: dispatch.id,
    summary: `Dispatch ${dispatch.vehicleCallsign} -> ${status}`,
    mode: dispatch.mode,
  });

  eventBus.publish({
    event_type: status === 'delivered' ? 'dispatch.completed' : 'dispatch.status_updated',
    organization_id: actor.orgId,
    entity_id: dispatch.id,
    source: 'dispatch-api',
    mode: dispatch.mode,
    payload: { dispatch },
  });

  res.json({ dispatch });
});

api.post('/dispatches/:id/location', requirePermission('dispatch:update'), (req: AuthedRequest, res) => {
  const id = getParam(req.params.id);
  const dispatch = store.state.dispatches.find((d) => d.id === id);
  if (!dispatch) return res.status(404).json({ error: 'Dispatch not found' });

  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!validateCoordinates(lat, lng)) return res.status(400).json({ error: 'Invalid coordinates' });

  const source = req.body?.gpsSource === 'authorized_device' ? 'authorized_device' : 'simulated_demo';
  const now = new Date().toISOString();
  dispatch.currentLat = lat;
  dispatch.currentLng = lng;
  dispatch.gpsLabel = source === 'authorized_device' ? 'AUTHORIZED DEVICE GPS' : 'SIMULATED DEMO TRACKING';
  dispatch.updatedAt = now;

  const vehicle = store.state.vehicles.find((v) => v.id === dispatch.vehicleId);
  if (vehicle) {
    vehicle.lat = lat;
    vehicle.lng = lng;
    vehicle.lastLocationAt = now;
    vehicle.gpsSource = source;
    vehicle.updatedAt = now;
  }
  store.save();

  eventBus.publish({
    event_type: 'vehicle.location_updated',
    organization_id: req.actor!.orgId,
    entity_id: dispatch.id,
    source: 'dispatch-telemetry',
    mode: dispatch.mode,
    payload: { dispatchId: dispatch.id, vehicleId: dispatch.vehicleId, lat, lng, gpsLabel: dispatch.gpsLabel },
  });

  res.json({ dispatch });
});

// ============================================================================
// 9. GEMINI AI SUITE ROUTES (ALL SERVER-SIDE)
// ============================================================================

api.get('/ai/tasks', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ tasks: store.state.aiTasks.filter((t) => t.mode === mode) });
});

api.post('/ai/agent', requirePermission('ai:run'), async (req: AuthedRequest, res) => {
  try {
    const schema = z.object({
      agentType: z.enum([
        'risk_intelligence',
        'priority',
        'resource',
        'allocation',
        'route',
        'demand_forecast',
        'situation_report',
        'coordination',
      ]),
      mode: z.enum(['operational', 'demo']).default('demo'),
      prompt: z.string().optional(),
      entityId: z.string().optional(),
      model: z.string().optional(),
      highThinking: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid AI agent request' });

    const output = await runStructuredAgent(parsed.data);
    store.addAudit({
      actor: req.actor!.name,
      role: req.actor!.role,
      orgId: req.actor!.orgId,
      action: `ai.agent.${output.agent_type}`,
      entityType: 'ai_task',
      entityId: output.task_id,
      summary: `Executed ${output.agent_type} agent (${output.model_used})`,
      mode: output.mode,
    });
    eventBus.publish({
      event_type: 'ai.recommendation_generated',
      organization_id: req.actor!.orgId,
      entity_id: output.task_id,
      source: 'gemini-agents',
      mode: output.mode,
      payload: { task: output },
    });
    res.json({ task: output });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI agent failed' });
  }
});

api.post('/ai/chat', requirePermission('ai:run'), async (req, res) => {
  try {
    const schema = z.object({
      messages: z.array(z.object({ role: z.enum(['user', 'model']), text: z.string().min(1) })).min(1),
      mode: z.enum(['operational', 'demo']).default('demo'),
      model: z.string().optional(),
      highThinking: z.boolean().optional(),
      useGoogleSearch: z.boolean().optional(),
      useGoogleMaps: z.boolean().optional(),
      lat: z.number().optional(),
      lng: z.number().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid chat payload' });

    const reply = await runCommandChat(parsed.data);
    res.json(reply);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Chat request failed' });
  }
});

api.post('/ai/analyze-media', requirePermission('ai:run'), async (req, res) => {
  try {
    const { base64Data, mimeType, prompt, model } = req.body || {};
    if (!base64Data || !mimeType) return res.status(400).json({ error: 'base64Data and mimeType required' });
    const result = await analyzeMedia({ base64Data, mimeType, prompt: String(prompt || ''), model });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Media analysis failed' });
  }
});

api.post('/ai/transcribe', requirePermission('ai:run'), async (req, res) => {
  try {
    const { base64Data, mimeType, prompt } = req.body || {};
    if (!base64Data || !mimeType) return res.status(400).json({ error: 'Audio base64Data and mimeType required' });
    const result = await transcribeAudio({ base64Data, mimeType, prompt });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Audio transcription failed' });
  }
});

api.post('/ai/tts', requirePermission('ai:run'), async (req, res) => {
  try {
    const { text, voiceName, model } = req.body || {};
    if (!text || String(text).trim().length < 2) return res.status(400).json({ error: 'Broadcast text required' });
    const result = await generateSpeech({ text: String(text), voiceName, model });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'TTS generation failed' });
  }
});

api.post('/ai/image', requirePermission('ai:run'), async (req, res) => {
  try {
    const { prompt, model, aspectRatio, imageSize, sourceImageBase64, sourceMimeType } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Prompt required' });
    const result = await generateOrEditImage({
      prompt: String(prompt),
      model,
      aspectRatio,
      imageSize,
      sourceImageBase64,
      sourceMimeType,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Image generation failed' });
  }
});

api.post('/ai/video', requirePermission('ai:run'), async (req, res) => {
  try {
    const { prompt, aspectRatio, duration, resolution, sourceImageBase64, sourceMimeType } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Prompt required' });
    const result = await generateOrAnimateVideo({
      prompt: String(prompt),
      aspectRatio,
      duration,
      resolution,
      sourceImageBase64,
      sourceMimeType,
    });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Video generation failed' });
  }
});

api.post('/ai/music', requirePermission('ai:run'), async (req, res) => {
  try {
    const { prompt, model } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Music prompt required' });
    const result = await generateMusic({ prompt: String(prompt), model });
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Music generation failed' });
  }
});

// ============================================================================
// 10. ANALYTICS, CSV EXPORT, NOTIFICATIONS, EVENTS, AUDIT, SETTINGS & DEMO RESET
// ============================================================================

api.get('/analytics/overview', (req, res) => {
  const mode = parseMode(req.query.mode);
  const incidents = store.state.incidents.filter((i) => i.mode === mode);
  const requests = store.state.reliefRequests.filter((r) => r.mode === mode);
  const inventory = store.state.inventory.filter((i) => i.mode === mode);
  const dispatches = store.state.dispatches.filter((d) => d.mode === mode);
  const allocations = store.state.allocations.filter((a) => a.mode === mode);

  const bySeverity = ['critical', 'high', 'medium', 'low'].map((sev) => ({
    severity: sev,
    incidents: incidents.filter((i) => i.severity === sev).length,
    requests: requests.filter((r) => r.priorityCategory === sev).length,
  }));

  const categories = Array.from(new Set(inventory.map((i) => i.category)));
  const supplyVsDemand = categories.map((cat) => {
    const available = inventory.filter((i) => i.category === cat).reduce((s, i) => s + i.availableQty, 0);
    const reserved = inventory.filter((i) => i.category === cat).reduce((s, i) => s + i.reservedQty, 0);
    const demand = requests.reduce(
      (s, r) => s + r.items.filter((it) => it.category === cat).reduce((x, it) => x + Math.max(0, it.quantity - it.fulfilledQuantity), 0),
      0
    );
    return { category: cat.replace(/_/g, ' '), available, reserved, demand };
  });

  const warehouseUtilization = store.state.warehouses
    .filter((w) => w.mode === mode)
    .map((w) => {
      const items = inventory.filter((i) => i.warehouseId === w.id);
      const availableUnits = items.reduce((s, i) => s + i.availableQty, 0);
      const reservedUnits = items.reduce((s, i) => s + i.reservedQty, 0);
      return { name: w.name.replace(' (DEMO)', ''), availableUnits, reservedUnits, capacityUnits: w.capacityUnits };
    });

  const totalRequestedQty = requests.reduce((s, r) => s + r.items.reduce((x, it) => x + it.quantity, 0), 0);
  const totalFulfilledQty = requests.reduce((s, r) => s + r.items.reduce((x, it) => x + it.fulfilledQuantity, 0), 0);
  const fulfillmentRatePct = totalRequestedQty > 0 ? Math.round((totalFulfilledQty / totalRequestedQty) * 100) : 0;

  res.json({
    mode,
    kpis: {
      activeIncidents: incidents.filter((i) => i.status !== 'resolved' && i.status !== 'archived').length,
      criticalIncidents: incidents.filter((i) => i.severity === 'critical' && i.status !== 'resolved').length,
      totalPeopleAffected: incidents.reduce((s, i) => s + i.peopleAffected, 0),
      openReliefRequests: requests.filter((r) => r.status !== 'closed' && r.status !== 'delivered').length,
      shortageSkus: inventory.filter((i) => i.availableQty < i.minStock).length,
      activeDispatches: dispatches.filter((d) => d.status !== 'delivered' && d.status !== 'cancelled').length,
      completedDeliveries: dispatches.filter((d) => d.status === 'delivered').length,
      pendingApprovals: allocations.filter((a) => a.status === 'proposed').length,
      fulfillmentRatePct,
    },
    bySeverity,
    supplyVsDemand,
    warehouseUtilization,
  });
});

api.get('/analytics/export', (req, res) => {
  const mode = parseMode(req.query.mode);
  const dataset = String(req.query.dataset || 'incidents');
  let csv = '';

  if (dataset === 'inventory') {
    const rows = store.state.inventory.filter((i) => i.mode === mode);
    csv =
      'id,warehouseId,sku,itemName,category,availableQty,reservedQty,minStock,mode,updatedAt\n' +
      rows
        .map((r) =>
          [r.id, r.warehouseId, r.sku, r.itemName, r.category, r.availableQty, r.reservedQty, r.minStock, r.mode, r.updatedAt]
            .map(csvEscape)
            .join(',')
        )
        .join('\n');
  } else if (dataset === 'requests') {
    const rows = store.state.reliefRequests.filter((r) => r.mode === mode);
    csv =
      'id,incidentId,locationName,urgency,priorityScore,priorityCategory,status,peopleAffected,mode,createdAt\n' +
      rows
        .map((r) =>
          [r.id, r.incidentId, r.locationName, r.urgency, r.priorityScore, r.priorityCategory, r.status, r.peopleAffected, r.mode, r.createdAt]
            .map(csvEscape)
            .join(',')
        )
        .join('\n');
  } else {
    const rows = store.state.incidents.filter((i) => i.mode === mode);
    csv =
      'id,title,type,severity,status,region,peopleAffected,vulnerablePopulation,riskScore,mode,reportedAt\n' +
      rows
        .map((r) =>
          [r.id, r.title, r.type, r.severity, r.status, r.region, r.peopleAffected, r.vulnerablePopulation, r.riskScore ?? '', r.mode, r.reportedAt]
            .map(csvEscape)
            .join(',')
        )
        .join('\n');
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="resqflow-${mode}-${dataset}.csv"`);
  res.send(csv);
});

api.get('/notifications', (req, res) => {
  const mode = parseMode(req.query.mode);
  const list = store.state.notifications.filter((n) => n.mode === mode);
  res.json({ notifications: list, unreadCount: list.filter((n) => !n.read).length });
});

api.post('/notifications/:id/read', (req, res) => {
  const id = getParam(req.params.id);
  const notif = store.state.notifications.find((n) => n.id === id);
  if (notif) {
    notif.read = true;
    store.save();
  }
  res.json({ ok: true });
});

api.post('/notifications/read-all', (req, res) => {
  const mode = parseMode(req.body?.mode);
  for (const n of store.state.notifications) {
    if (n.mode === mode) n.read = true;
  }
  store.save();
  res.json({ ok: true });
});

api.get('/events', (req, res) => {
  const mode = parseMode(req.query.mode);
  const sinceEventId = req.query.sinceEventId ? String(req.query.sinceEventId) : null;
  const list = sinceEventId
    ? eventBus.getEventsSince(sinceEventId).filter((e) => e.mode === mode)
    : store.state.events.filter((e) => e.mode === mode).slice(0, 40);
  res.json({ events: list });
});

api.get('/audit-logs', (req, res) => {
  const mode = parseMode(req.query.mode);
  res.json({ logs: store.state.auditLogs.filter((l) => l.mode === mode).slice(0, 120) });
});

api.get('/organizations', (_req, res) => {
  res.json({ organizations: store.state.organizations });
});

api.get('/settings', (_req, res) => {
  res.json({ settings: store.state.settings });
});

api.put('/settings', requirePermission('admin:reset_demo'), (req: AuthedRequest, res) => {
  const { priorityWeights, weatherFreshnessSeconds, inventoryFreshnessSeconds } = req.body || {};
  if (priorityWeights) {
    const sum =
      Number(priorityWeights.S) +
      Number(priorityWeights.N) +
      Number(priorityWeights.V) +
      Number(priorityWeights.U) +
      Number(priorityWeights.A);
    if (Math.abs(sum - 1) > 0.02) {
      return res.status(400).json({ error: 'Priority weights S+N+V+U+A must sum to 1.00.' });
    }
    store.state.settings.priorityWeights = priorityWeights;
  }
  if (typeof weatherFreshnessSeconds === 'number' && weatherFreshnessSeconds >= 60) {
    store.state.settings.weatherFreshnessSeconds = weatherFreshnessSeconds;
  }
  if (typeof inventoryFreshnessSeconds === 'number' && inventoryFreshnessSeconds >= 60) {
    store.state.settings.inventoryFreshnessSeconds = inventoryFreshnessSeconds;
  }
  store.save();
  res.json({ settings: store.state.settings });
});

api.post('/demo/reset', requirePermission('admin:reset_demo'), (req: AuthedRequest, res) => {
  store.resetDemoData();
  store.addAudit({
    actor: req.actor!.name,
    role: req.actor!.role,
    orgId: req.actor!.orgId,
    action: 'demo.reset',
    entityType: 'system',
    entityId: 'demo-dataset',
    summary: 'Reset isolated Demo Mode dataset without altering Operational Mode records.',
    mode: 'demo',
  });
  eventBus.publish({
    event_type: 'demo.reset',
    organization_id: req.actor!.orgId,
    entity_id: 'demo-dataset',
    source: 'admin-api',
    mode: 'demo',
    payload: { resetAt: new Date().toISOString() },
  });
  res.json({ ok: true, message: 'Demo dataset reset cleanly. Operational records untouched.' });
});

app.use('/api/v1', api);

// ============================================================================
// SERVER BOOTSTRAP + DUAL WEBSOCKET UPGRADE + VITE MIDDLEWARE
// ============================================================================

async function startServer() {
  const server = http.createServer(app);
  const eventsWss = new WebSocketServer({ noServer: true });
  const liveVoiceWss = new WebSocketServer({ noServer: true });

  eventBus.attach(eventsWss);
  attachLiveVoiceBridge(liveVoiceWss);

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/events') {
      eventsWss.handleUpgrade(request, socket, head, (ws) => {
        eventsWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/live-voice') {
      liveVoiceWss.handleUpgrade(request, socket, head, (ws) => {
        liveVoiceWss.emit('connection', ws, request);
      });
    }
    // Let Vite handle any other upgrade requests if HMR is active
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RESQFLOW AI Command Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RESQFLOW AI server:', err);
  process.exit(1);
});
