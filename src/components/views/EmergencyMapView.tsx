import React, { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  CloudRain,
  Layers,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
  Truck,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  DataMode,
  Dispatch,
  Incident,
  ReliefRequest,
  Warehouse,
  WeatherObservation,
} from '../../shared/types';

interface EmergencyMapViewProps {
  mode: DataMode;
  incidents: Incident[];
  warehouses: Warehouse[];
  reliefRequests: ReliefRequest[];
  dispatches: Dispatch[];
  mapsQuotaExceeded: boolean;
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

// Draws route polylines cleanly on the active Google Map instance
const RoutePolylinesOverlay: React.FC<{ dispatches: Dispatch[]; visible: boolean }> = ({
  dispatches,
  visible,
}) => {
  const map = useMap();

  useEffect(() => {
    const g = (window as any).google;
    if (!map || !visible || !g?.maps?.Polyline) return;
    const polylines: { setMap: (m: unknown) => void }[] = [];
    for (const d of dispatches) {
      if (d.route?.geometry && d.route.geometry.length >= 2) {
        const poly = new g.maps.Polyline({
          path: d.route.geometry,
          geodesic: true,
          strokeColor: '#06b6d4',
          strokeOpacity: 0.9,
          strokeWeight: 4,
          map,
        });
        polylines.push(poly);
      }
    }
    return () => {
      for (const p of polylines) p.setMap(null);
    };
  }, [map, dispatches, visible]);

  return null;
};

type SelectedMarker =
  | { kind: 'incident'; item: Incident }
  | { kind: 'warehouse'; item: Warehouse }
  | { kind: 'request'; item: ReliefRequest }
  | { kind: 'dispatch'; item: Dispatch }
  | null;

export const EmergencyMapView: React.FC<EmergencyMapViewProps> = ({
  mode,
  incidents,
  warehouses,
  reliefRequests,
  dispatches,
  mapsQuotaExceeded,
}) => {
  const [layers, setLayers] = useState({
    incidents: true,
    warehouses: true,
    requests: true,
    dispatches: true,
    routes: true,
  });
  const [selected, setSelected] = useState<SelectedMarker>(null);
  const [weather, setWeather] = useState<WeatherObservation | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);

  const defaultCenter = useMemo(() => {
    if (incidents[0]) return { lat: incidents[0].lat, lng: incidents[0].lng };
    if (warehouses[0]) return { lat: warehouses[0].lat, lng: warehouses[0].lng };
    return { lat: 12.9784, lng: 80.2186 };
  }, [incidents, warehouses]);

  const queryWeatherAt = async (lat: number, lng: number, label: string) => {
    setLoadingWeather(true);
    try {
      const res = await apiRequest<{ observation: WeatherObservation }>(
        `/weather?lat=${lat}&lng=${lng}&locationName=${encodeURIComponent(label)}`
      );
      setWeather(res.observation);
    } catch {
      // handled gracefully
    } finally {
      setLoadingWeather(false);
    }
  };

  useEffect(() => {
    queryWeatherAt(defaultCenter.lat, defaultCenter.lng, incidents[0]?.region || 'Operations Sector');
  }, [mode]);

  const canRenderGoogleMap = Boolean(GOOGLE_MAPS_API_KEY) && !mapsQuotaExceeded;

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Live Emergency Map &amp; Geospatial Operations
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Google Maps Platform tactical view · Decision-support visualization (verify road conditions locally before dispatch)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              ['incidents', 'Incidents', incidents.length],
              ['warehouses', 'Warehouses', warehouses.length],
              ['requests', 'Relief Requests', reliefRequests.length],
              ['dispatches', 'Dispatches', dispatches.length],
              ['routes', 'Route Polylines', dispatches.filter((d) => d.route).length],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
              className={`px-2.5 py-1.5 rounded-lg border font-medium transition-colors tabular-nums ${
                layers[key]
                  ? 'border-cyan-500/60 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              {label} ({count})
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-4 gap-4">
        {/* Main Map Canvas */}
        <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-900 min-h-[540px] relative">
          {canRenderGoogleMap ? (
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
              <GoogleMap
                style={{ width: '100%', height: '540px' }}
                defaultCenter={defaultCenter}
                defaultZoom={10}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              >
                <RoutePolylinesOverlay dispatches={dispatches} visible={layers.routes} />

                {layers.incidents &&
                  incidents.map((inc) => (
                    <AdvancedMarker
                      key={inc.id}
                      position={{ lat: inc.lat, lng: inc.lng }}
                      title={inc.title}
                      onClick={() => {
                        setSelected({ kind: 'incident', item: inc });
                        queryWeatherAt(inc.lat, inc.lng, inc.address);
                      }}
                    >
                      <div
                        className={`w-7 h-7 rounded-full border-2 border-white shadow-lg flex items-center justify-center text-white ${
                          inc.severity === 'critical'
                            ? 'bg-red-600'
                            : inc.severity === 'high'
                            ? 'bg-orange-500'
                            : 'bg-amber-500'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                      </div>
                    </AdvancedMarker>
                  ))}

                {layers.warehouses &&
                  warehouses.map((wh) => (
                    <AdvancedMarker
                      key={wh.id}
                      position={{ lat: wh.lat, lng: wh.lng }}
                      title={wh.name}
                      onClick={() => setSelected({ kind: 'warehouse', item: wh })}
                    >
                      <div className="w-7 h-7 rounded-md border-2 border-white shadow-lg bg-emerald-600 text-white flex items-center justify-center">
                        <WarehouseIcon className="w-3.5 h-3.5" />
                      </div>
                    </AdvancedMarker>
                  ))}

                {layers.requests &&
                  reliefRequests.map((req) => (
                    <AdvancedMarker
                      key={req.id}
                      position={{ lat: req.lat, lng: req.lng }}
                      title={req.locationName}
                      onClick={() => setSelected({ kind: 'request', item: req })}
                    >
                      <div className="w-6 h-6 rounded-full border-2 border-white shadow-md bg-violet-600 text-white flex items-center justify-center text-[10px] font-bold">
                        R
                      </div>
                    </AdvancedMarker>
                  ))}

                {layers.dispatches &&
                  dispatches
                    .filter((d) => d.currentLat !== null && d.currentLng !== null)
                    .map((dsp) => (
                      <AdvancedMarker
                        key={dsp.id}
                        position={{ lat: dsp.currentLat!, lng: dsp.currentLng! }}
                        title={dsp.vehicleCallsign}
                        onClick={() => setSelected({ kind: 'dispatch', item: dsp })}
                      >
                        <div className="w-7 h-7 rounded-full border-2 border-white shadow-lg bg-cyan-600 text-white flex items-center justify-center">
                          <Truck className="w-3.5 h-3.5" />
                        </div>
                      </AdvancedMarker>
                    ))}

                {selected && (
                  <InfoWindow
                    position={
                      selected.kind === 'dispatch'
                        ? {
                            lat: selected.item.currentLat ?? selected.item.destinationLat,
                            lng: selected.item.currentLng ?? selected.item.destinationLng,
                          }
                        : { lat: selected.item.lat, lng: selected.item.lng }
                    }
                    onCloseClick={() => setSelected(null)}
                  >
                    <div className="text-slate-900 max-w-xs space-y-1 p-1">
                      <div className="text-[11px] font-mono uppercase text-cyan-700">{selected.kind}</div>
                      <div className="text-sm font-semibold">
                        {selected.kind === 'incident'
                          ? selected.item.title
                          : selected.kind === 'warehouse'
                          ? selected.item.name
                          : selected.kind === 'request'
                          ? selected.item.locationName
                          : selected.item.vehicleCallsign}
                      </div>
                      <div className="text-xs text-slate-600">
                        {selected.kind === 'incident' &&
                          `${selected.item.severity.toUpperCase()} · ${selected.item.peopleAffected} affected · Risk ${
                            selected.item.riskScore ?? 'Pending'
                          }`}
                        {selected.kind === 'warehouse' &&
                          `${selected.item.status.toUpperCase()} · ${selected.item.region}`}
                        {selected.kind === 'request' &&
                          `Priority ${selected.item.priorityScore}/100 (${selected.item.priorityCategory}) · ${selected.item.status}`}
                        {selected.kind === 'dispatch' &&
                          `${selected.item.status} · ${selected.item.gpsLabel}`}
                      </div>
                    </div>
                  </InfoWindow>
                )}
              </GoogleMap>
            </APIProvider>
          ) : (
            <div className="h-[540px] flex flex-col items-center justify-center p-8 text-center space-y-3 text-slate-300">
              <Layers className="w-10 h-10 text-amber-400" />
              <div className="text-base font-semibold text-white">
                {mapsQuotaExceeded
                  ? 'Google Maps Demo Quota Exceeded — Tactical Coordinate View Active'
                  : 'Google Maps API Key Not Active — Coordinate List Mode'}
              </div>
              <p className="text-xs text-slate-400 max-w-md">
                Use the right-hand Tactical Inspector to review live coordinates, Open-Meteo weather telemetry, and route status.
              </p>
            </div>
          )}
        </div>

        {/* Right Side Inspector & Weather Telemetry */}
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <CloudRain className="w-4 h-4 text-cyan-500" />
                Live Sector Weather
              </div>
              <button
                type="button"
                onClick={() => queryWeatherAt(defaultCenter.lat, defaultCenter.lng, 'Operations Sector')}
                disabled={loadingWeather}
                className="text-slate-400 hover:text-cyan-500"
                title="Refresh Open-Meteo telemetry"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingWeather ? 'animate-spin' : ''}`} />
              </button>
            </div>
            {weather ? (
              <div className="space-y-2 text-xs">
                <div className="font-medium text-slate-800 dark:text-slate-100">{weather.locationName}</div>
                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">Temp</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {weather.temperatureC !== null ? `${weather.temperatureC}°C` : 'N/A'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">Rainfall</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {weather.rainfallMm !== null ? `${weather.rainfallMm} mm` : 'N/A'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">Wind</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {weather.windSpeedKmh !== null ? `${weather.windSpeedKmh} km/h` : 'N/A'}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div className="text-slate-500">Freshness</div>
                    <div className="text-sm font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                      {weather.freshnessStatus}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {weather.provider} · {weather.condition}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500">Fetching Open-Meteo telemetry...</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2.5 max-h-[310px] overflow-y-auto">
            <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Navigation className="w-4 h-4 text-cyan-500" />
              Active Geo Entities
            </div>
            {incidents.map((inc) => (
              <button
                key={inc.id}
                type="button"
                onClick={() => {
                  setSelected({ kind: 'incident', item: inc });
                  queryWeatherAt(inc.lat, inc.lng, inc.address);
                }}
                className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-cyan-500/60 transition-colors space-y-0.5"
              >
                <div className="flex items-center justify-between text-xs font-medium text-slate-900 dark:text-slate-100">
                  <span className="truncate pr-2">{inc.title}</span>
                  <span className="font-mono text-[10px] uppercase text-red-500">{inc.severity}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {inc.lat.toFixed(4)}, {inc.lng.toFixed(4)}
                </div>
              </button>
            ))}
            {warehouses.map((wh) => (
              <button
                key={wh.id}
                type="button"
                onClick={() => setSelected({ kind: 'warehouse', item: wh })}
                className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 transition-colors space-y-0.5"
              >
                <div className="flex items-center justify-between text-xs font-medium text-slate-900 dark:text-slate-100">
                  <span className="truncate pr-2">{wh.name}</span>
                  <span className="font-mono text-[10px] uppercase text-emerald-500">DEPOT</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {wh.lat.toFixed(4)}, {wh.lng.toFixed(4)}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
