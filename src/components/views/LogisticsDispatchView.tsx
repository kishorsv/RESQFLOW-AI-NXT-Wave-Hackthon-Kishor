import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Navigation,
  Plus,
  Route as RouteIcon,
  Truck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  DataMode,
  Dispatch,
  DispatchStatus,
  Incident,
  RouteResult,
  Vehicle,
  Warehouse,
} from '../../shared/types';

interface LogisticsDispatchViewProps {
  mode: DataMode;
  initialTab?: 'routes' | 'vehicles' | 'dispatches';
  warehouses: Warehouse[];
  incidents: Incident[];
  vehicles: Vehicle[];
  dispatches: Dispatch[];
  onRefresh: () => void;
}

const NEXT_STATUS: Partial<Record<DispatchStatus, DispatchStatus>> = {
  dispatch_created: 'vehicle_assigned',
  vehicle_assigned: 'loading',
  loading: 'departed',
  departed: 'in_transit',
  in_transit: 'arrived',
  arrived: 'delivered',
};

export const LogisticsDispatchView: React.FC<LogisticsDispatchViewProps> = ({
  mode,
  initialTab = 'dispatches',
  warehouses,
  incidents,
  vehicles,
  dispatches,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'routes' | 'vehicles' | 'dispatches'>(initialTab);
  const [originId, setOriginId] = useState(warehouses[0]?.id || '');
  const [destId, setDestId] = useState(incidents[0]?.id || '');
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [showAddVeh, setShowAddVeh] = useState(false);
  const [vehForm, setVehForm] = useState({
    callsign: '',
    vehicleType: 'heavy_truck' as Vehicle['vehicleType'],
    warehouseId: warehouses[0]?.id || '',
    capacityKg: 5000,
    capacityUnits: 1500,
    driverTeam: '',
  });

  const runRouteOptimize = async () => {
    const wh = warehouses.find((w) => w.id === (originId || warehouses[0]?.id));
    const inc = incidents.find((i) => i.id === (destId || incidents[0]?.id));
    if (!wh || !inc) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await apiRequest<{ route: RouteResult }>('/routes/optimize', {
        method: 'POST',
        body: {
          origin: { lat: wh.lat, lng: wh.lng, label: wh.name },
          destination: { lat: inc.lat, lng: inc.lng, label: inc.title },
        },
      });
      setRouteResult(res.route);
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Route optimization failed' });
    } finally {
      setBusy(false);
    }
  };

  const advanceDispatch = async (dispatch: Dispatch, nextStatus: DispatchStatus) => {
    setBusy(true);
    setMsg(null);
    try {
      await apiRequest(`/dispatches/${dispatch.id}/status`, {
        method: 'POST',
        body: { status: nextStatus, note: `Operator progressed dispatch to ${nextStatus}` },
      });
      setMsg({
        type: 'ok',
        text:
          nextStatus === 'delivered'
            ? 'Delivery confirmed! Reserved inventory reconciled and relief request marked delivered.'
            : `Dispatch status updated to ${nextStatus}.`,
      });
      onRefresh();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Dispatch update failed' });
    } finally {
      setBusy(false);
    }
  };

  const pingSimulatedLocation = async (dispatch: Dispatch) => {
    setBusy(true);
    try {
      const curLat = dispatch.currentLat ?? dispatch.destinationLat;
      const curLng = dispatch.currentLng ?? dispatch.destinationLng;
      const nextLat = curLat + (dispatch.destinationLat - curLat) * 0.35;
      const nextLng = curLng + (dispatch.destinationLng - curLng) * 0.35;
      await apiRequest(`/dispatches/${dispatch.id}/location`, {
        method: 'POST',
        body: { lat: nextLat, lng: nextLng, gpsSource: 'simulated_demo' },
      });
      setMsg({ type: 'ok', text: 'Updated SIMULATED DEMO TRACKING waypoint and broadcast over WebSocket.' });
      onRefresh();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Telemetry update failed' });
    } finally {
      setBusy(false);
    }
  };

  const addVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/vehicles', {
        method: 'POST',
        body: { ...vehForm, warehouseId: vehForm.warehouseId || warehouses[0]?.id, mode },
      });
      setShowAddVeh(false);
      setVehForm({
        callsign: '',
        vehicleType: 'heavy_truck',
        warehouseId: warehouses[0]?.id || '',
        capacityKg: 5000,
        capacityUnits: 1500,
        driverTeam: '',
      });
      setMsg({ type: 'ok', text: 'Vehicle registered in emergency fleet.' });
      onRefresh();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to register vehicle' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Route Optimization, Fleet Registry &amp; Dispatch Tracking
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real Google Routes API v2 / OSRM corridor routing, honest GPS provenance, and end-to-end delivery reconciliation
          </p>
        </div>
        <div className="flex items-center gap-2">
          {(
            [
              ['dispatches', `Dispatches (${dispatches.length})`],
              ['routes', 'Route Optimizer'],
              ['vehicles', `Fleet (${vehicles.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium border ${
                tab === id
                  ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
            msg.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: DISPATCHES */}
      {tab === 'dispatches' && (
        <div className="space-y-4">
          {dispatches.map((d) => {
            const nextSt = NEXT_STATUS[d.status];
            return (
              <div
                key={d.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-mono text-slate-500">
                      DISPATCH {d.id.slice(0, 8)} · STATUS:{' '}
                      <strong className="text-cyan-600 dark:text-cyan-400 uppercase">{d.status.replace(/_/g, ' ')}</strong> ·{' '}
                      <span className="text-amber-600 dark:text-amber-400">{d.gpsLabel}</span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Truck className="w-4 h-4 text-cyan-500" />
                      {d.vehicleCallsign}: {d.warehouseName} → {d.destinationName}
                    </h2>
                    {d.route && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Route via {d.route.provider} · {d.route.distanceKm} km ·{' '}
                        {d.route.durationMin !== null ? `${d.route.durationMin} min ETA` : 'ETA UNAVAILABLE'} · Current Coords:{' '}
                        {d.currentLat?.toFixed(4)}, {d.currentLng?.toFixed(4)}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {d.status !== 'delivered' && d.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => pingSimulatedLocation(d)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        Step Simulated GPS
                      </button>
                    )}
                    {nextSt && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => advanceDispatch(d, nextSt)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Advance → {nextSt.replace(/_/g, ' ').toUpperCase()}
                      </button>
                    )}
                  </div>
                </div>

                {d.route && (
                  <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {d.route.roadConditionsNotice}
                  </div>
                )}

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {d.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="font-mono text-[11px] uppercase text-cyan-600 dark:text-cyan-400">
                        {ev.status.replace(/_/g, ' ')}
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 mt-0.5">{ev.note}</div>
                      <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                        {ev.actor} · {new Date(ev.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {dispatches.length === 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              No active dispatches in {mode.toUpperCase()} mode. Approve &amp; reserve an allocation first to create a dispatch.
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ROUTE OPTIMIZER */}
      {tab === 'routes' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-4">
          <div className="grid md:grid-cols-3 gap-3 items-end text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Origin Warehouse</label>
              <select
                value={originId || warehouses[0]?.id || ''}
                onChange={(e) => setOriginId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Destination Incident Zone</label>
              <select
                value={destId || incidents[0]?.id || ''}
                onChange={(e) => setDestId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {incidents.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={busy || warehouses.length === 0 || incidents.length === 0}
              onClick={runRouteOptimize}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium"
            >
              <RouteIcon className="w-4 h-4" />
              {busy ? 'Computing Route...' : 'Compute Optimal Route'}
            </button>
          </div>

          {routeResult && (
            <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {routeResult.roadConditionsNotice}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Provider</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5 uppercase">
                    {routeResult.provider}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Distance</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {routeResult.distanceKm} km
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Estimated Duration</div>
                  <div className="font-mono font-semibold text-cyan-600 dark:text-cyan-400 mt-0.5">
                    {routeResult.durationMin !== null ? `${routeResult.durationMin} min` : 'UNAVAILABLE'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Geometry Points</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                    {routeResult.geometry.length} coords
                  </div>
                </div>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-cyan-500" />
                  Turn-by-Turn Corridor Guidance
                </div>
                <ol className="list-decimal list-inside space-y-1 text-slate-600 dark:text-slate-300">
                  {routeResult.instructions.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FLEET VEHICLES */}
      {tab === 'vehicles' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddVeh(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              Register Vehicle
            </button>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {vehicles.map((v) => (
              <div
                key={v.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2 text-xs"
              >
                <div className="flex items-start justify-between">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{v.callsign}</div>
                  <span
                    className={`font-mono uppercase text-[11px] ${
                      v.status === 'available' ? 'text-emerald-500' : 'text-amber-500'
                    }`}
                  >
                    {v.status}
                  </span>
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {v.vehicleType.replace(/_/g, ' ')} · Crew: {v.driverTeam}
                </div>
                <div className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                  Capacity: {v.capacityKg.toLocaleString()} kg / {v.capacityUnits.toLocaleString()} units
                </div>
                <div className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                  GPS Provenance: {v.gpsSource.replace(/_/g, ' ').toUpperCase()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Vehicle Modal */}
      {showAddVeh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
          <form
            onSubmit={addVehicle}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Register Fleet Vehicle</h3>
              <button type="button" onClick={() => setShowAddVeh(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-2 gap-3 text-xs">
              <div className="col-span-2">
                <label className="block text-slate-500 mb-1">Vehicle Callsign</label>
                <input
                  required
                  value={vehForm.callsign}
                  onChange={(e) => setVehForm({ ...vehForm, callsign: e.target.value })}
                  placeholder="RF-TRK-405 (Relief Transport)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Type</label>
                <select
                  value={vehForm.vehicleType}
                  onChange={(e) => setVehForm({ ...vehForm, vehicleType: e.target.value as Vehicle['vehicleType'] })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {['heavy_truck', 'light_van', 'ambulance', 'rescue_boat', 'helicopter', '4x4_utility'].map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Home Depot</label>
                <select
                  value={vehForm.warehouseId || warehouses[0]?.id || ''}
                  onChange={(e) => setVehForm({ ...vehForm, warehouseId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-slate-500 mb-1">Driver / Response Crew</label>
                <input
                  required
                  value={vehForm.driverTeam}
                  onChange={(e) => setVehForm({ ...vehForm, driverTeam: e.target.value })}
                  placeholder="Convoy Crew Delta"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAddVeh(false)}
                className="px-3.5 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                Register Vehicle
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
