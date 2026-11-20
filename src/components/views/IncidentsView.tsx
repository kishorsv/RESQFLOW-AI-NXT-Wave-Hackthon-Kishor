import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  MessageSquarePlus,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { DataMode, Incident, IncidentStatus, IncidentType, Severity } from '../../shared/types';

interface IncidentsViewProps {
  mode: DataMode;
  incidents: Incident[];
  onRefresh: () => void;
}

const INCIDENT_TYPES: IncidentType[] = [
  'flash_flood',
  'flood',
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
];

export const IncidentsView: React.FC<IncidentsViewProps> = ({ mode, incidents, onRefresh }) => {
  const [search, setSearch] = useState('');
  const [sevFilter, setSevFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(incidents[0]?.id || null);
  const [showCreate, setShowCreate] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [noteText, setNoteText] = useState('');

  const [form, setForm] = useState({
    title: '',
    description: '',
    type: 'flash_flood' as IncidentType,
    severity: 'high' as Severity,
    lat: 12.9716,
    lng: 80.2206,
    address: '',
    region: 'Tamil Nadu Coastal',
    peopleAffected: 350,
    vulnerablePopulation: 80,
    estimatedImpactAreaKm2: 4.5,
    assignedTeam: 'Rapid Assessment Unit 1',
  });

  const filtered = incidents.filter((inc) => {
    if (sevFilter !== 'all' && inc.severity !== sevFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        inc.title.toLowerCase().includes(q) ||
        inc.region.toLowerCase().includes(q) ||
        inc.address.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const selected = incidents.find((i) => i.id === selectedId) || filtered[0] || null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    setFeedback(null);
    try {
      const res = await apiRequest<{ incident: Incident; possibleDuplicates: string[] }>('/incidents', {
        method: 'POST',
        body: { ...form, mode },
      });
      setShowCreate(false);
      setSelectedId(res.incident.id);
      setFeedback({
        type: 'ok',
        text:
          res.possibleDuplicates.length > 0
            ? `Incident created. Geospatial proximity check flagged ${res.possibleDuplicates.length} possible duplicate(s).`
            : 'Incident reported and broadcast to live event stream.',
      });
      setForm({
        title: '',
        description: '',
        type: 'flash_flood',
        severity: 'high',
        lat: 12.9716,
        lng: 80.2206,
        address: '',
        region: 'Tamil Nadu Coastal',
        peopleAffected: 350,
        vulnerablePopulation: 80,
        estimatedImpactAreaKm2: 4.5,
        assignedTeam: 'Rapid Assessment Unit 1',
      });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create incident' });
    } finally {
      setBusyId(null);
    }
  };

  const runAction = async (incId: string, path: string, body: Record<string, unknown>, okText: string) => {
    setBusyId(incId);
    setFeedback(null);
    try {
      await apiRequest(path, { method: 'POST', body });
      setFeedback({ type: 'ok', text: okText });
      onRefresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed' });
    } finally {
      setBusyId(null);
    }
  };

  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !noteText.trim()) return;
    await runAction(selected.id, `/incidents/${selected.id}/notes`, { text: noteText }, 'Field note appended.');
    setNoteText('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Incident Intake &amp; Operations Management
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Geospatial duplicate detection, commander verification, deterministic risk scoring &amp; immutable audit timeline
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium"
        >
          <Plus className="w-4 h-4" />
          Report New Incident
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, region, or address..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          {['all', 'critical', 'high', 'medium', 'low'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSevFilter(s)}
              className={`px-3 py-1.5 rounded-lg border capitalize font-medium ${
                sevFilter === s
                  ? 'border-cyan-500 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-5">
        {/* Incident List */}
        <div className="lg:col-span-2 space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
          {filtered.map((inc) => (
            <button
              key={inc.id}
              type="button"
              onClick={() => setSelectedId(inc.id)}
              className={`w-full text-left rounded-xl border p-4 transition-colors space-y-1.5 ${
                selected?.id === inc.id
                  ? 'border-cyan-500 bg-cyan-500/5 dark:bg-cyan-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 hover:border-slate-400 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
                  {inc.title}
                </div>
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
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {inc.type.replace(/_/g, ' ')} · {inc.status.replace(/_/g, ' ')} · {inc.region}
              </div>
              <div className="flex items-center justify-between text-xs font-mono text-slate-500 tabular-nums">
                <span>{inc.peopleAffected.toLocaleString()} affected</span>
                <span>Risk {inc.riskScore !== null ? `${inc.riskScore}/100` : 'Unscored'}</span>
              </div>
              {inc.possibleDuplicateOf && inc.possibleDuplicateOf.length > 0 && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1 pt-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Possible duplicate detected nearby
                </div>
              )}
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              No incidents match current filters in {mode.toUpperCase()} mode.
            </div>
          )}
        </div>

        {/* Incident Detail Workspace */}
        <div className="lg:col-span-3">
          {selected ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-slate-500">
                    ID {selected.id.slice(0, 12)} · {selected.verificationStatus.toUpperCase()} · {selected.status.toUpperCase()}
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">{selected.title}</h2>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selected.address} ({selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}) · Reported by {selected.reporter}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selected.verificationStatus !== 'verified' && (
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() =>
                        runAction(selected.id, `/incidents/${selected.id}/verify`, {}, 'Incident verified by commander.')
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verify
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === selected.id}
                    onClick={() =>
                      runAction(
                        selected.id,
                        '/risks/assess',
                        { incidentId: selected.id },
                        'Deterministic risk & live Open-Meteo assessment completed.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium"
                  >
                    Assess Risk
                  </button>
                  {selected.status !== 'escalated' && (
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() =>
                        runAction(
                          selected.id,
                          `/incidents/${selected.id}/escalate`,
                          { reason: 'Escalated from Incident Command Console' },
                          'Incident escalated to CRITICAL.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium"
                    >
                      <Flame className="w-3.5 h-3.5" />
                      Escalate
                    </button>
                  )}
                  <select
                    value={selected.status}
                    onChange={(e) =>
                      runAction(
                        selected.id,
                        `/incidents/${selected.id}/status`,
                        { status: e.target.value as IncidentStatus },
                        `Incident status updated to ${e.target.value}.`
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-800 dark:text-slate-200"
                  >
                    {['reported', 'under_review', 'verified', 'active', 'escalated', 'contained', 'resolved', 'archived'].map(
                      (st) => (
                        <option key={st} value={st}>
                          Status: {st}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{selected.description}</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">People Affected</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                    {selected.peopleAffected.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Vulnerable Pop.</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                    {selected.vulnerablePopulation.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Risk Score</div>
                  <div className="text-base font-semibold text-cyan-600 dark:text-cyan-400 mt-0.5">
                    {selected.riskScore !== null ? `${selected.riskScore}/100` : 'Not Scored'}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Impact Area</div>
                  <div className="text-base font-semibold text-slate-900 dark:text-white mt-0.5">
                    {selected.estimatedImpactAreaKm2} km²
                  </div>
                </div>
              </div>

              {/* Field Notes */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Field Operational Notes</h3>
                <form onSubmit={addNote} className="flex gap-2">
                  <input
                    type="text"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Append field verification update or responder note..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    Add Note
                  </button>
                </form>
                <div className="space-y-2">
                  {selected.notes.map((n) => (
                    <div
                      key={n.id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div className="text-slate-800 dark:text-slate-200">{n.text}</div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {n.author} · {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Immutable History Timeline */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Audit Timeline</h3>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {selected.history.map((h) => (
                    <div key={h.id} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800/60">
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        <CheckCircle2 className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                        <span>
                          <strong>{h.action}</strong> by {h.actor} ({h.role})
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(h.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
              Select an incident to inspect details or report a new incident.
            </div>
          )}
        </div>
      </div>

      {/* Create Incident Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Report New Emergency Incident ({mode.toUpperCase()})
              </h3>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 grid sm:grid-cols-2 gap-3.5 max-h-[75vh] overflow-y-auto text-xs">
              <div className="sm:col-span-2">
                <label className="block text-slate-500 mb-1">Incident Title</label>
                <input
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Northern Bridge Levee Breach & Residential Flooding"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Incident Type</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value as IncidentType })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {INCIDENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Severity</label>
                <select
                  value={form.severity}
                  onChange={(e) => setForm({ ...form, severity: e.target.value as Severity })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {(['low', 'medium', 'high', 'critical'] as Severity[]).map((s) => (
                    <option key={s} value={s}>
                      {s.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Address / Landmark</label>
                <input
                  required
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Sector 9 River Embankment"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Region / District</label>
                <input
                  required
                  value={form.region}
                  onChange={(e) => setForm({ ...form, region: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Latitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={form.lat}
                  onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Longitude</label>
                <input
                  type="number"
                  step="0.0001"
                  required
                  value={form.lng}
                  onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">People Affected</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.peopleAffected}
                  onChange={(e) => setForm({ ...form, peopleAffected: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Vulnerable Population</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.vulnerablePopulation}
                  onChange={(e) => setForm({ ...form, vulnerablePopulation: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-slate-500 mb-1">Situation Description</label>
                <textarea
                  required
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Describe verified field conditions, access issues, and immediate life-safety threats..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'create'}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-cyan-600 hover:bg-cyan-500 text-white"
              >
                {busyId === 'create' ? 'Submitting...' : 'Submit Incident'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
