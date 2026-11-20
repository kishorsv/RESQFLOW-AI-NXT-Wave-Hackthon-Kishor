import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Box,
  CheckCircle2,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  Truck,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../lib/api';
import type {
  AppNotification,
  DataMode,
  Incident,
  IntegrationHealth,
  StructuredAIAgentOutput,
  SystemEvent,
} from '../../shared/types';

interface OverviewViewProps {
  mode: DataMode;
  analytics: any;
  incidents: Incident[];
  notifications: AppNotification[];
  recentEvents: SystemEvent[];
  integrations: IntegrationHealth[];
  onNavigate: (view: string) => void;
  onRefresh: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  mode,
  analytics,
  incidents,
  notifications,
  recentEvents,
  integrations,
  onNavigate,
  onRefresh,
}) => {
  const [sitrep, setSitrep] = useState<StructuredAIAgentOutput | null>(null);
  const [loadingSitrep, setLoadingSitrep] = useState(false);
  const [sitrepError, setSitrepError] = useState<string | null>(null);

  const kpis = analytics?.kpis || {
    activeIncidents: 0,
    criticalIncidents: 0,
    totalPeopleAffected: 0,
    openReliefRequests: 0,
    shortageSkus: 0,
    activeDispatches: 0,
    completedDeliveries: 0,
    pendingApprovals: 0,
    fulfillmentRatePct: 0,
  };

  const generateSitrep = async () => {
    setLoadingSitrep(true);
    setSitrepError(null);
    try {
      const res = await apiRequest<{ task: StructuredAIAgentOutput }>('/ai/agent', {
        method: 'POST',
        body: {
          agentType: 'situation_report',
          mode,
          model: 'gemini-4-hydrogen',
          prompt: 'Generate an executive operational SITREP covering active incidents, shortages, and top commander priorities.',
        },
      });
      setSitrep(res.task);
    } catch (err) {
      setSitrepError(err instanceof Error ? err.message : 'Failed to generate AI SITREP');
    } finally {
      setLoadingSitrep(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Command Center Hero Banner */}
      <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900">
        <img
          src="/assets/aistudio/Screenshot_2026-11-20_191220_271d894c.png"
          alt="RESQFLOW AI Emergency Command Operations"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="relative z-10 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-900/50 p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-cyan-400">
              RESQFLOW AI · Emergency Response &amp; Supply Chain Intelligence Network
            </div>
            <h1 className="text-2xl font-semibold text-white tracking-tight">
              Predict risks. Coordinate resources. Deliver relief. Save lives.
            </h1>
            <p className="text-sm text-slate-300">
              Real-time incident intake, live Open-Meteo environmental telemetry, transparent multi-warehouse allocation with human-in-the-loop approval, and server-side Gemini decision support.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium transition-colors"
            >
              <MapPin className="w-4 h-4" />
              Open Live Tactical Map
            </button>
            <button
              type="button"
              onClick={generateSitrep}
              disabled={loadingSitrep}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-sm font-medium transition-colors disabled:opacity-60"
            >
              <Bot className="w-4 h-4 text-cyan-400" />
              {loadingSitrep ? 'Generating SITREP...' : 'Run AI SITREP Agent'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-sm border border-slate-700"
              title="Refresh operational state"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('incidents')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 hover:border-cyan-500/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active Incidents</span>
            <ShieldAlert className="w-4 h-4 text-red-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {kpis.activeIncidents}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span className="text-red-600 dark:text-red-400 font-medium">{kpis.criticalIncidents} critical</span> ·{' '}
            {kpis.totalPeopleAffected.toLocaleString()} affected
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('relief')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 hover:border-cyan-500/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Open Relief Requests</span>
            <Users className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {kpis.openReliefRequests}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.pendingApprovals} awaiting approval · {kpis.fulfillmentRatePct}% fulfilled
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 hover:border-cyan-500/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Inventory Shortages</span>
            <Box className="w-4 h-4 text-orange-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {kpis.shortageSkus}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            SKUs below safety stock threshold
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('dispatches')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 hover:border-cyan-500/50 transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active Dispatches</span>
            <Truck className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {kpis.activeDispatches}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.completedDeliveries} deliveries completed
          </div>
        </button>
      </div>

      {/* Optional AI SITREP Output Panel */}
      {(sitrep || sitrepError) && (
        <div className="rounded-xl border border-cyan-500/40 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Bot className="w-4 h-4 text-cyan-500" />
              AI Situation Report (Decision Support — Human Approval Required)
            </div>
            {sitrep && (
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {sitrep.model_used} · confidence {sitrep.confidence !== null ? `${Math.round(sitrep.confidence * 100)}%` : 'N/A'}
              </span>
            )}
          </div>
          {sitrepError ? (
            <div className="text-sm text-red-600 dark:text-red-400">{sitrepError}</div>
          ) : (
            sitrep && (
              <div className="space-y-3">
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{sitrep.summary}</p>
                <div className="grid md:grid-cols-2 gap-3">
                  {sitrep.recommendations.map((rec, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1"
                    >
                      <div className="text-xs font-semibold uppercase tracking-wide text-cyan-600 dark:text-cyan-400">
                        {rec.priority} · {rec.title}
                      </div>
                      <div className="text-sm text-slate-800 dark:text-slate-200">{rec.action}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{rec.rationale}</div>
                    </div>
                  ))}
                </div>
                {sitrep.source_ids.length > 0 && (
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Grounded Record IDs: {sitrep.source_ids.join(', ')}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* Charts + Live Event Stream */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Supply Available vs. Open Relief Demand by Category
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live inventory ledger compared against unfulfilled relief request quantities
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-1"
            >
              Full Analytics <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64">
            {analytics?.supplyVsDemand?.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.supplyVsDemand}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="available" name="Available Stock" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="reserved" name="Reserved" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="demand" name="Open Demand" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                No inventory or demand data recorded in {mode.toUpperCase()} mode yet.
              </div>
            )}
          </div>
        </div>

        {/* Live WebSocket Event Stream */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-cyan-500" />
              Live Event Stream
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {recentEvents.filter((e) => e.mode === mode).length} events
            </span>
          </div>
          <div className="space-y-2.5 overflow-y-auto max-h-64 pr-1">
            {recentEvents.filter((e) => e.mode === mode).length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                Listening on /ws/events. Mutations to incidents, inventory, allocations, and dispatches broadcast here immediately.
              </div>
            ) : (
              recentEvents
                .filter((e) => e.mode === mode)
                .slice(0, 12)
                .map((ev) => (
                  <div
                    key={ev.event_id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-cyan-700 dark:text-cyan-400 truncate">
                        {ev.event_type}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 font-mono text-[11px] truncate">
                      {ev.source} · entity {ev.entity_id.slice(0, 12)}
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Active Incidents + Critical Alerts + Integration Health */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Priority Incidents</h2>
            <button
              type="button"
              onClick={() => onNavigate('incidents')}
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
            >
              Manage all
            </button>
          </div>
          <div className="space-y-2.5">
            {incidents.slice(0, 4).map((inc) => (
              <div
                key={inc.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {inc.title}
                  </span>
                  <span
                    className={`text-[11px] font-mono uppercase shrink-0 ${
                      inc.severity === 'critical'
                        ? 'text-red-500'
                        : inc.severity === 'high'
                        ? 'text-orange-500'
                        : 'text-amber-500'
                    }`}
                  >
                    {inc.severity}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {inc.region} · {inc.peopleAffected.toLocaleString()} affected · Risk {inc.riskScore ?? 'Pending'}
                </div>
              </div>
            ))}
            {incidents.length === 0 && (
              <div className="text-xs text-slate-500 py-4 text-center">No incidents recorded in this mode.</div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Unread Operational Alerts</h2>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
            >
              View inbox
            </button>
          </div>
          <div className="space-y-2.5">
            {notifications
              .filter((n) => !n.read)
              .slice(0, 4)
              .map((n) => (
                <div
                  key={n.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-1"
                >
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        n.severity === 'critical' ? 'text-red-500' : 'text-amber-500'
                      }`}
                    />
                    <span className="truncate">{n.title}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{n.message}</p>
                </div>
              ))}
            {notifications.filter((n) => !n.read).length === 0 && (
              <div className="text-xs text-slate-500 py-4 text-center flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                All alerts acknowledged.
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-cyan-500" />
              Service &amp; Integration Health
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
            >
              Diagnostics
            </button>
          </div>
          <div className="space-y-2">
            {integrations.map((int) => (
              <div
                key={int.id}
                className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
              >
                <div className="truncate pr-2">
                  <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{int.name}</div>
                  <div className="text-[11px] text-slate-500 truncate">{int.provider}</div>
                </div>
                <span
                  className={`font-mono text-[11px] uppercase shrink-0 ${
                    int.status === 'healthy'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : int.status === 'degraded'
                      ? 'text-amber-500'
                      : 'text-red-500'
                  }`}
                >
                  {int.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
