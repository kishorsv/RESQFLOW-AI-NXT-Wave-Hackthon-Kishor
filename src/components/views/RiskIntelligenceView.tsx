import React, { useEffect, useState } from 'react';
import { AlertTriangle, CloudRain, Gauge, RefreshCw, TrendingUp } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  DataMode,
  Incident,
  PredictionRecord,
  RiskAssessment,
  WeatherObservation,
} from '../../shared/types';

interface RiskIntelligenceViewProps {
  mode: DataMode;
  incidents: Incident[];
  onRefresh: () => void;
}

export const RiskIntelligenceView: React.FC<RiskIntelligenceViewProps> = ({
  mode,
  incidents,
  onRefresh,
}) => {
  const [assessments, setAssessments] = useState<RiskAssessment[]>([]);
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [weather, setWeather] = useState<WeatherObservation | null>(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>(incidents[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRisks = async () => {
    try {
      const res = await apiRequest<{ assessments: RiskAssessment[]; predictions: PredictionRecord[] }>(
        `/risks?mode=${mode}`
      );
      setAssessments(res.assessments);
      setPredictions(res.predictions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load risk data');
    }
  };

  useEffect(() => {
    loadRisks();
    if (incidents[0]) {
      setSelectedIncidentId(incidents[0].id);
      apiRequest<{ observation: WeatherObservation }>(
        `/weather?lat=${incidents[0].lat}&lng=${incidents[0].lng}&locationName=${encodeURIComponent(incidents[0].address)}`
      )
        .then((r) => setWeather(r.observation))
        .catch(() => {});
    }
  }, [mode, incidents.length]);

  const runAssessment = async () => {
    if (!selectedIncidentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ assessment: RiskAssessment; weather: WeatherObservation }>('/risks/assess', {
        method: 'POST',
        body: { incidentId: selectedIncidentId },
      });
      setWeather(res.weather);
      await loadRisks();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Risk assessment failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Risk Intelligence, Live Weather &amp; Predictive Watch
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Transparent 0–100 deterministic risk scoring paired with live Open-Meteo telemetry &amp; burn-rate forecasts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedIncidentId}
            onChange={(e) => setSelectedIncidentId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 max-w-xs"
          >
            {incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loading || !selectedIncidentId}
            onClick={runAssessment}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Run Live Weather &amp; Risk Score
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Live Weather Card */}
      {weather && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <CloudRain className="w-4 h-4 text-cyan-500" />
              Live Meteorological Telemetry: {weather.locationName}
            </div>
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {weather.provider} · {weather.sourceType} · Freshness: <strong className="uppercase">{weather.freshnessStatus}</strong> ·
              Fetched {new Date(weather.fetchTimestamp).toLocaleTimeString()}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Condition</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">{weather.condition}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Temperature</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                {weather.temperatureC !== null ? `${weather.temperatureC}°C` : 'DATA NOT AVAILABLE'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Rainfall / Precip</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                {weather.rainfallMm !== null ? `${weather.rainfallMm} mm/hr` : 'N/A'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">Wind Speed</div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">
                {weather.windSpeedKmh !== null ? `${weather.windSpeedKmh} km/h` : 'N/A'}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-slate-500">System Risk Band</div>
              <div className="text-sm font-semibold text-cyan-600 dark:text-cyan-400 mt-0.5">
                {weather.riskClassification}
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300">{weather.explanation}</div>
        </div>
      )}

      {/* Deterministic Risk Assessments */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Gauge className="w-4 h-4 text-cyan-500" />
            Deterministic Multi-Factor Risk Assessments
          </h2>
          {assessments.map((a) => (
            <div
              key={a.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{a.incidentTitle}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {a.calculationVersion} · Confidence {Math.round(a.confidenceScore * 100)}% ·{' '}
                    {new Date(a.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-xl font-bold text-slate-900 dark:text-white">{a.overallScore}/100</div>
                  <div
                    className={`text-xs font-mono uppercase ${
                      a.band === 'Critical' ? 'text-red-500' : a.band === 'High' ? 'text-orange-500' : 'text-amber-500'
                    }`}
                  >
                    {a.band}
                  </div>
                </div>
              </div>

              {a.incompleteDataWarning && (
                <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  INCOMPLETE DATA WARNING: Missing {a.missingFactors.join(', ')}. Weights normalized across present inputs only.
                </div>
              )}

              <div className="space-y-1.5 text-xs">
                {a.factors.map((f) => (
                  <div key={f.key} className="flex items-center justify-between gap-2 tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">
                      {f.label} <span className="text-slate-400">({Math.round(f.weight * 100)}%)</span>
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {f.missing ? 'MISSING' : `${f.normalizedScore}/100 · ${f.rawValue}`}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2">
                {a.explanation}
              </p>
            </div>
          ))}
          {assessments.length === 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              No risk assessments recorded yet. Select an incident above to run live deterministic scoring.
            </div>
          )}
        </div>

        {/* Predictive Intelligence */}
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-500" />
            Predictive Burn-Rate &amp; Escalation Watch (12h–24h)
          </h2>
          {predictions.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase text-amber-600 dark:text-amber-400">
                    {p.predictionType.replace(/_/g, ' ')} · {p.forecastHorizonHours}h horizon
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{p.targetName}</div>
                </div>
                <div className="text-right font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">
                  {p.projectedValue} {p.unit}
                </div>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">{p.predictionSummary}</p>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                <strong>Methodology ({p.modelVersion}):</strong> {p.methodology}
              </div>
              <div className="text-[11px] text-amber-700 dark:text-amber-400/90 italic">
                Uncertainty: {p.uncertaintyNote}
              </div>
            </div>
          ))}
          {predictions.length === 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              No active depletion or escalation watches triggered in {mode.toUpperCase()} mode.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
