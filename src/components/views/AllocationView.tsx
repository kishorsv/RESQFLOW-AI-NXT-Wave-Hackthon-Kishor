import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Sparkles, Truck, X, XCircle } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { Allocation, DataMode, ReliefRequest, Vehicle } from '../../shared/types';

interface AllocationViewProps {
  mode: DataMode;
  allocations: Allocation[];
  requests: ReliefRequest[];
  vehicles: Vehicle[];
  onRefresh: () => void;
  onNavigate: (view: string) => void;
}

export const AllocationView: React.FC<AllocationViewProps> = ({
  mode,
  allocations,
  requests,
  vehicles,
  onRefresh,
  onNavigate,
}) => {
  const [selectedRequestId, setSelectedRequestId] = useState<string>(requests[0]?.id || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const availableVehicles = vehicles.filter((v) => v.status === 'available');

  const recommend = async () => {
    const targetReq = selectedRequestId || requests[0]?.id;
    if (!targetReq) return;
    setBusyId('recommend');
    setMsg(null);
    try {
      await apiRequest('/allocations/recommend', { method: 'POST', body: { requestId: targetReq } });
      setMsg({
        type: 'ok',
        text: 'Multi-warehouse split allocation recommendation generated. Human approval required before stock reservation.',
      });
      onRefresh();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Allocation failed' });
    } finally {
      setBusyId(null);
    }
  };

  const act = async (id: string, endpoint: string, body: Record<string, unknown>, okText: string) => {
    setBusyId(id);
    setMsg(null);
    try {
      await apiRequest(endpoint, { method: 'POST', body });
      setMsg({ type: 'ok', text: okText });
      onRefresh();
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusyId(null);
    }
  };

  const createDispatch = async (alloc: Allocation) => {
    const vehId =
      availableVehicles.find((v) => v.id === alloc.recommendedVehicleId)?.id || availableVehicles[0]?.id;
    if (!vehId) {
      setMsg({ type: 'err', text: 'No available vehicles in fleet. Mark a vehicle available or add one in Vehicles.' });
      return;
    }
    setBusyId(alloc.id);
    setMsg(null);
    try {
      await apiRequest('/dispatches', {
        method: 'POST',
        body: { allocationId: alloc.id, vehicleId: vehId },
      });
      setMsg({ type: 'ok', text: 'Dispatch created with live optimized route. Opening Dispatch Console...' });
      onRefresh();
      onNavigate('dispatches');
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Dispatch creation failed' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Multi-Warehouse Resource Allocation Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Scores fulfillment, stockout protection, access, distance &amp; vehicle readiness · Strict Human Approval Gate before stock locking
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedRequestId || requests[0]?.id || ''}
            onChange={(e) => setSelectedRequestId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 max-w-xs"
          >
            {requests.map((r) => (
              <option key={r.id} value={r.id}>
                [{r.priorityCategory.toUpperCase()}] {r.locationName}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busyId === 'recommend' || requests.length === 0}
            onClick={recommend}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busyId === 'recommend' ? 'Computing...' : 'Recommend Allocation'}
          </button>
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

      <div className="space-y-4">
        {allocations.map((a) => {
          const req = requests.find((r) => r.id === a.requestId);
          return (
            <div
              key={a.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-slate-500">
                    ALLOCATION {a.id.slice(0, 8)} · STATUS:{' '}
                    <strong className="text-cyan-600 dark:text-cyan-400 uppercase">{a.status}</strong> ·{' '}
                    {a.splitAllocation ? 'MULTI-WAREHOUSE SPLIT' : 'SINGLE DEPOT'} · {a.totalDistanceKm} km (
                    {a.estimatedDurationMin !== null ? `${a.estimatedDurationMin} min` : 'ETA N/A'})
                  </div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Destination: {req?.locationName || a.requestId}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{a.explanation}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {a.status === 'proposed' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() =>
                          act(a.id, `/allocations/${a.id}/approve`, {}, 'Allocation approved by commander. Ready for atomic stock reservation.')
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve Plan
                      </button>
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() =>
                          act(a.id, `/allocations/${a.id}/reject`, { reason: 'Commander rejected proposal' }, 'Allocation proposal rejected.')
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-medium hover:bg-red-500/10"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}
                  {a.status === 'approved' && (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() =>
                        act(a.id, `/allocations/${a.id}/reserve`, {}, 'Atomic inventory reservation committed across selected warehouses.')
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Reserve Stock Atomically
                    </button>
                  )}
                  {a.status === 'reserved' && (
                    <button
                      type="button"
                      disabled={busyId === a.id}
                      onClick={() => createDispatch(a)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Create Dispatch
                    </button>
                  )}
                </div>
              </div>

              {/* Line Items */}
              <div className="grid md:grid-cols-2 gap-2.5 text-xs">
                {a.items.map((line, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">{line.itemName}</div>
                      <div className="text-[11px] text-slate-500">
                        From {line.warehouseName} · {line.distanceKm} km · Score {line.candidateScore}
                      </div>
                    </div>
                    <div className="font-mono font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums">
                      {line.quantity} {line.unit}
                    </div>
                  </div>
                ))}
              </div>

              {(a.warnings.length > 0 || a.unmetItems.length > 0) && (
                <div className="p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                  {a.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="text-[11px] font-mono text-slate-500">{a.roadConditionsNotice}</div>
            </div>
          );
        })}
        {allocations.length === 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
            No allocations proposed yet in {mode.toUpperCase()} mode. Select a Relief Request above and click &ldquo;Recommend Allocation&rdquo;.
          </div>
        )}
      </div>
    </div>
  );
};
