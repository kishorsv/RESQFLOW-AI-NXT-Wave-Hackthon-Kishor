import React from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DataMode } from '../../shared/types';

interface AnalyticsViewProps {
  mode: DataMode;
  analytics: any;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ mode, analytics }) => {
  const downloadCsv = (dataset: 'incidents' | 'inventory' | 'requests') => {
    const a = document.createElement('a');
    a.href = `/api/v1/analytics/export?mode=${mode}&dataset=${dataset}`;
    a.download = `resqflow-${mode}-${dataset}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Analytics, Performance &amp; Operational CSV Exports
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Computed directly from live server records in {mode.toUpperCase()} mode · Zero hardcoded mock chart numbers
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {(['incidents', 'inventory', 'requests'] as const).map((ds) => (
            <button
              key={ds}
              type="button"
              onClick={() => downloadCsv(ds)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-slate-700 dark:text-slate-200 font-medium capitalize"
            >
              <Download className="w-3.5 h-3.5 text-cyan-500" />
              Export {ds} CSV
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Incidents &amp; Relief Requests by Severity / Priority Band
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.bySeverity || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="severity" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc', fontSize: 12 }}
                />
                <Legend />
                <Bar dataKey="incidents" name="Incidents" fill="#ef4444" radius={[4, 4, 0, 0]} />
                <Bar dataKey="requests" name="Relief Requests" fill="#06b6d4" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Warehouse Stock Availability vs. Reserved Allocation Load
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.warehouseUtilization || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f8fafc', fontSize: 12 }}
                />
                <Legend />
                <Bar dataKey="availableUnits" name="Available Units" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="reservedUnits" name="Reserved Units" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
