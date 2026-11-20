import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  CheckCheck,
  Database,
  RotateCcw,
  Shield,
  Sliders,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { ConfirmModal } from '../ConfirmModal';
import type {
  AppNotification,
  AuditLog,
  DataMode,
  IntegrationHealth,
  Organization,
  UserRole,
} from '../../shared/types';

export const NotificationsView: React.FC<{
  mode: DataMode;
  notifications: AppNotification[];
  onRefresh: () => void;
}> = ({ mode, notifications, onRefresh }) => {
  const [sevFilter, setSevFilter] = useState<string>('all');

  const markRead = async (id: string) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'POST' });
    onRefresh();
  };

  const markAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST', body: { mode } });
    onRefresh();
  };

  const list = notifications.filter((n) => sevFilter === 'all' || n.severity === sevFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Operational Alert &amp; Notification Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Deduplicated real-time alerts for critical incidents, risk threshold crossings, and stock shortages
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500"
        >
          <CheckCheck className="w-4 h-4 text-cyan-500" />
          Mark All Read
        </button>
      </div>

      <div className="flex gap-2 text-xs">
        {['all', 'critical', 'high', 'warning', 'info'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSevFilter(s)}
            className={`px-3 py-1.5 rounded-lg border capitalize font-medium ${
              sevFilter === s
                ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-500'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="space-y-2.5">
        {list.map((n) => (
          <div
            key={n.id}
            className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              n.read
                ? 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/40 opacity-75'
                : 'border-cyan-500/40 bg-white dark:bg-slate-900'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                {n.severity === 'critical' || n.severity === 'high' ? (
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                ) : (
                  <Bell className="w-4 h-4 text-cyan-500 shrink-0" />
                )}
                <span>{n.title}</span>
                <span className="font-mono text-[10px] uppercase text-slate-500">· {n.eventType}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
              <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                {new Date(n.createdAt).toLocaleString()}
              </div>
            </div>
            {!n.read && (
              <button
                type="button"
                onClick={() => markRead(n.id)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0"
              >
                Acknowledge
              </button>
            )}
          </div>
        ))}
        {list.length === 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
            No notifications matching this filter.
          </div>
        )}
      </div>
    </div>
  );
};

interface AdminOrgSettingsViewProps {
  mode: DataMode;
  initialSection?: 'organizations' | 'admin' | 'settings';
  currentRole: UserRole;
  onChangeRole: (role: UserRole) => void;
  onChangeMode: (mode: DataMode) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  integrations: IntegrationHealth[];
  onRefresh: () => void;
}

const ROLES: UserRole[] = [
  'super_admin',
  'emergency_commander',
  'logistics_manager',
  'warehouse_operator',
  'field_responder',
  'analyst',
  'citizen_reporter',
];

export const AdminOrgSettingsView: React.FC<AdminOrgSettingsViewProps> = ({
  mode,
  initialSection = 'admin',
  currentRole,
  onChangeRole,
  onChangeMode,
  theme,
  onToggleTheme,
  integrations,
  onRefresh,
}) => {
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [healthSummary, setHealthSummary] = useState<any>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<{ organizations: Organization[] }>('/organizations'),
      apiRequest<{ logs: AuditLog[] }>(`/audit-logs?mode=${mode}`),
      apiRequest('/health'),
      apiRequest('/health/database'),
      apiRequest('/health/realtime'),
    ])
      .then(([o, a, h, db, rt]) => {
        setOrgs(o.organizations);
        setAuditLogs(a.logs);
        setHealthSummary({ h, db, rt });
      })
      .catch(() => {});
  }, [mode, initialSection]);

  const handleResetDemo = async () => {
    setResetting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ message: string }>('/demo/reset', { method: 'POST' });
      setFeedback(res.message);
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Demo reset failed');
    } finally {
      setResetting(false);
      setConfirmReset(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
          Organizations, RBAC Governance, System Health &amp; Settings
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Multi-agency directory, server-enforced Role-Based Access Control, isolated Demo/Operational mode control &amp; immutable audit logs
        </p>
      </div>

      {feedback && (
        <div className="p-3 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-xs text-cyan-700 dark:text-cyan-300">
          {feedback}
        </div>
      )}

      {/* Controls Strip */}
      <div className="grid md:grid-cols-3 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2.5">
          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-cyan-500" />
            Active Operational RBAC Role
          </div>
          <select
            value={currentRole}
            onChange={(e) => onChangeRole(e.target.value as UserRole)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r.replace(/_/g, ' ').toUpperCase()}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500">
            Enforced server-side on every /api/v1 endpoint. Switching to citizen_reporter or analyst will return HTTP 403 on restricted commander approvals.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2.5">
          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-amber-500" />
            Data Isolation Mode
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onChangeMode('demo')}
              className={`flex-1 py-2 rounded-lg border font-medium ${
                mode === 'demo'
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
              }`}
            >
              Demo Mode
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('operational')}
              className={`flex-1 py-2 rounded-lg border font-medium ${
                mode === 'operational'
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500'
              }`}
            >
              Operational
            </button>
          </div>
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Isolated Demo Dataset
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2.5">
          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-500" />
            Command Console Theme
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-medium hover:border-cyan-500"
          >
            Switch to {theme === 'dark' ? 'Light Mode' : 'Dark Command Mode'}
          </button>
          <p className="text-[11px] text-slate-500">
            Dark navy/charcoal command palette optimized for 24/7 operations rooms, with full Light mode parity.
          </p>
        </div>
      </div>

      {/* Organizations + Live Health */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-cyan-500" />
            Coordinating Organizations ({orgs.length})
          </h2>
          <div className="space-y-2 text-xs">
            {orgs.map((o) => (
              <div
                key={o.id}
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">{o.name}</div>
                  <div className="text-slate-500">
                    {o.type.replace(/_/g, ' ')} · {o.region} · {o.contactEmail}
                  </div>
                </div>
                <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">{o.activeMembers} staff</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-500" />
            Live Health &amp; Observability Probes
          </h2>
          {healthSummary && (
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">Uptime</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white">{healthSummary.h.uptimeSec}s</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">WS Clients</div>
                <div className="font-mono font-semibold text-emerald-500">{healthSummary.rt.connectedClients}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">Events Out</div>
                <div className="font-mono font-semibold text-cyan-500">{healthSummary.rt.publishedEvents}</div>
              </div>
            </div>
          )}
          <div className="space-y-1.5 text-xs">
            {integrations.map((int) => (
              <div key={int.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/60">
                <span className="text-slate-700 dark:text-slate-300">{int.name}</span>
                <span className="font-mono uppercase text-[11px] text-emerald-600 dark:text-emerald-400">
                  {int.status} {int.latencyMs !== null ? `(${int.latencyMs}ms)` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Immutable Operational Audit Ledger</h2>
        <div className="space-y-1.5 max-h-64 overflow-y-auto text-xs">
          {auditLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
            >
              <div>
                <span className="font-mono text-cyan-600 dark:text-cyan-400">{log.action}</span> ·{' '}
                <span className="text-slate-800 dark:text-slate-200">{log.summary}</span>
                <span className="text-slate-500"> — {log.actor} ({log.role})</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                {new Date(log.timestamp).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>

      <ConfirmModal
        open={confirmReset}
        title="Reset Isolated Demo Dataset?"
        description="This restores the seeded Demo incidents, warehouses, inventory, and dispatches to their clean baseline. Operational Mode records are strictly preserved untouched."
        confirmLabel="Reset Demo Data"
        danger
        loading={resetting}
        onConfirm={handleResetDemo}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
};
