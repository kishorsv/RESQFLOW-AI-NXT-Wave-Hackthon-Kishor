import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  Box,
  CheckCircle2,
  CloudRain,
  Compass,
  Gauge,
  MapPin,
  Moon,
  Radio,
  Route as RouteIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Truck,
  Warehouse,
} from 'lucide-react';
import { BrandMark } from '../ui/BrandMark';
import type { DataMode } from '../../shared/types';

interface LandingViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onEnterApp: (targetView?: string) => void;
  mode: DataMode;
  connectionState: string;
  liveCounts: {
    incidents: number;
    warehouses: number;
    requests: number;
    dispatches: number;
  };
}

interface WorkflowStage {
  id: string;
  step: string;
  title: string;
  shortDesc: string;
  detail: string;
  targetView: string;
  targetLabel: string;
  icon: React.FC<{ className?: string }>;
}

const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    id: 'detection',
    step: '01',
    title: 'Incident Detection',
    shortDesc: 'Verified intake & spatial deduplication',
    detail:
      'Ingest field responder, agency, and public reports with coordinate validation, proximity duplicate scoring, and commander verification.',
    targetView: 'incidents',
    targetLabel: 'Open Incidents',
    icon: ShieldAlert,
  },
  {
    id: 'risk',
    step: '02',
    title: 'Risk Intelligence',
    shortDesc: 'Deterministic 0–100 multi-factor scoring',
    detail:
      'Compute reproducible severity, exposure, vulnerability, and environmental risk scores with immutable assessment history and change deltas.',
    targetView: 'risk',
    targetLabel: 'Open Risk Intel',
    icon: Gauge,
  },
  {
    id: 'environment',
    step: '03',
    title: 'Environmental Assessment',
    shortDesc: 'Live Open-Meteo telemetry & hazard indices',
    detail:
      'Attach real rainfall, wind gusts, heat stress, and storm forecasts directly to active incidents with honest degradation if telemetry drops.',
    targetView: 'risk',
    targetLabel: 'Inspect Weather',
    icon: CloudRain,
  },
  {
    id: 'resources',
    step: '04',
    title: 'Resource Intelligence',
    shortDesc: 'Atomic warehouse stock ledger & expiry control',
    detail:
      'Track on-hand, reserved, in-transit, and expiring batches across every depot with concurrency-safe stock reservations and zero negative stock.',
    targetView: 'inventory',
    targetLabel: 'Open Inventory',
    icon: Box,
  },
  {
    id: 'allocation',
    step: '05',
    title: 'Smart Allocation',
    shortDesc: '13-factor matching with fairness aging',
    detail:
      'Rank competing humanitarian requests transparently, split multi-warehouse fulfillment automatically, and flag shortages without guessing.',
    targetView: 'allocations',
    targetLabel: 'Open Allocation',
    icon: Sparkles,
  },
  {
    id: 'routing',
    step: '06',
    title: 'Route Planning',
    shortDesc: 'Hazard-aware corridors & road risk scoring',
    detail:
      'Evaluate routes against verified road closures, floods, landslides, and bridge damage before committing fleet vehicles to a corridor.',
    targetView: 'routes',
    targetLabel: 'Open Route Planner',
    icon: RouteIcon,
  },
  {
    id: 'dispatch',
    step: '07',
    title: 'Dispatch',
    shortDesc: 'Human-approved convoys & live reconciliation',
    detail:
      'Enforce strict dispatch state transitions, fleet capacity validation, driver availability locks, and atomic delivery stock reconciliation.',
    targetView: 'dispatches',
    targetLabel: 'Open Dispatches',
    icon: Truck,
  },
  {
    id: 'monitoring',
    step: '08',
    title: 'Monitoring',
    shortDesc: 'Real-time WebSocket stream & AI oversight',
    detail:
      'Track live domain events, proactive risk triggers, and multi-agent reassessment plans—always keeping final execution under human control.',
    targetView: 'ai-command',
    targetLabel: 'Open AI Command',
    icon: Activity,
  },
];

const CAPABILITIES = [
  {
    icon: Radio,
    title: 'Real-Time Intelligence',
    description: 'Live incident intake, geospatial tracking, and instant WebSocket synchronization across command teams.',
  },
  {
    icon: Gauge,
    title: 'Risk-Aware Decision Support',
    description: 'Deterministic hazard scoring paired with live environmental telemetry and full evidence traceability.',
  },
  {
    icon: Warehouse,
    title: 'Resource Coordination',
    description: 'Atomic warehouse ledgers, batch expiry monitoring, and concurrency-safe emergency stock reservations.',
  },
  {
    icon: RouteIcon,
    title: 'Intelligent Logistics',
    description: 'Multi-warehouse split allocation, road-hazard route evaluation, fleet readiness, and verified deliveries.',
  },
  {
    icon: ShieldCheck,
    title: 'Human-Controlled Response',
    description: 'Eight read-only AI specialist agents synthesize response plans that strictly require commander approval.',
  },
];

const PROBLEMS = [
  {
    num: '01.',
    title: 'Information arrives fragmented',
    body: 'Field reports, weather advisories, and shelter needs land in disconnected channels while commanders need one verified operational picture.',
  },
  {
    num: '02.',
    title: 'Risks evolve faster than manual coordination',
    body: 'Flash floods, bridge washouts, and surges in displaced populations can invalidate a static spreadsheet plan within minutes.',
  },
  {
    num: '03.',
    title: 'Resources are scattered across locations',
    body: 'Without a single real-time stock ledger, critical food, water, and medical kits sit idle in one depot while another runs dry.',
  },
  {
    num: '04.',
    title: 'Supply shortages stay hidden until dispatch fails',
    body: 'Reserved stock, damaged lots, and expiring medical batches obscure true available capacity until vehicles are already waiting to load.',
  },
  {
    num: '05.',
    title: 'Routes become unsafe without warning',
    body: 'Dispatching heavy relief trucks across flooded bridges or landslide corridors puts responders and life-saving cargo at risk.',
  },
  {
    num: '06.',
    title: 'Decisions lack verifiable accountability',
    body: 'High-stakes emergency response requires clear separation between verified facts, calculated scores, and AI recommendations.',
  },
];

export const LandingView: React.FC<LandingViewProps> = ({
  theme,
  onToggleTheme,
  onEnterApp,
  mode,
  connectionState,
  liveCounts,
}) => {
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [stagePaused, setStagePaused] = useState(false);

  // Gentle auto-advance on the 8-stage connected workflow unless paused or reduced-motion
  useEffect(() => {
    if (stagePaused) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveStageIdx((prev) => (prev + 1) % WORKFLOW_STAGES.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [stagePaused]);

  const activeStage = WORKFLOW_STAGES[activeStageIdx];

  return (
    <div className="min-h-screen bg-[var(--rf-bg-primary)] text-[var(--rf-text-primary)] flex flex-col">
      {/* =====================================================================
          CLEAN 3-ZONE TOP NAVIGATION BAR
         ===================================================================== */}
      <header className="sticky top-0 z-40 h-[68px] border-b border-[var(--rf-border-default)] bg-[var(--rf-bg-topbar)] backdrop-blur-md">
        <div className="max-w-[1320px] h-full mx-auto px-5 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left group"
          >
            <BrandMark size={30} />
            <span className="font-[var(--font-display)] text-[17px] font-bold tracking-tight text-[var(--rf-text-primary)]">
              RESQFLOW AI
            </span>
          </button>

          {/* Zone 2: 4 Concise Single-Line Nav Links */}
          <nav
            aria-label="Primary landing navigation"
            className="hidden md:flex items-center gap-7 text-[13.5px] font-medium text-[var(--rf-text-muted)]"
          >
            <a
              href="#capabilities"
              className="hover:text-[var(--rf-text-primary)] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[var(--rf-brand)]"
            >
              Capabilities
            </a>
            <a
              href="#workflow"
              className="hover:text-[var(--rf-text-primary)] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[var(--rf-brand)]"
            >
              Workflow
            </a>
            <a
              href="#platform"
              className="hover:text-[var(--rf-text-primary)] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[var(--rf-brand)]"
            >
              Platform
            </a>
            <a
              href="#multi-agent"
              className="hover:text-[var(--rf-text-primary)] transition-colors whitespace-nowrap shrink-0 py-1 border-b border-transparent hover:border-[var(--rf-brand)]"
            >
              Multi-Agent AI
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onEnterApp('overview')}
              className="rf-btn-primary text-[13.5px] px-4 sm:px-5 group"
            >
              <span>Open Command Center</span>
              <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* ===================================================================
            SECTION 1 — CINEMATIC HERO
           =================================================================== */}
        <section className="relative overflow-hidden min-h-[calc(92svh-68px)] flex items-center py-14 sm:py-20 lg:py-24 border-b border-[var(--rf-border-default)]">
          {/* Layered Midnight Atmosphere */}
          <div className="pointer-events-none absolute inset-0 rf-hero-grid opacity-70" aria-hidden="true" />
          <div
            className="pointer-events-none absolute -top-28 -left-24 w-[520px] h-[520px] rounded-full rf-ambient-orb"
            style={{
              background:
                theme === 'dark'
                  ? 'radial-gradient(circle, rgba(109,124,255,0.18) 0%, rgba(109,124,255,0) 70%)'
                  : 'radial-gradient(circle, rgba(88,105,232,0.12) 0%, rgba(88,105,232,0) 70%)',
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute bottom-[-120px] right-[-80px] w-[560px] h-[560px] rounded-full rf-ambient-orb"
            style={{
              animationDelay: '4s',
              background:
                theme === 'dark'
                  ? 'radial-gradient(circle, rgba(53,200,245,0.14) 0%, rgba(53,200,245,0) 70%)'
                  : 'radial-gradient(circle, rgba(8,159,203,0.10) 0%, rgba(8,159,203,0) 70%)',
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-[1320px] w-full mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 space-y-7 rf-animate-in">
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs sm:text-[13px] font-semibold tracking-[0.14em] uppercase text-[#5869E8] dark:text-[#35C8F5]">
                  Intelligence for a world in crisis
                </p>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)] px-2.5 py-1.5 rounded-lg border border-[var(--rf-border-default)] bg-[var(--rf-surface-elevated)] transition-colors"
                  aria-label="Toggle Light and Dark theme"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
              </div>

              <h1 className="text-[clamp(2.45rem,4.9vw,4.25rem)] font-bold leading-[1.06] tracking-[-0.03em] text-[var(--rf-text-primary)]">
                When every second matters,{' '}
                <span className="bg-gradient-to-r from-[#5869E8] via-[#089FCB] to-[#4758D6] dark:from-white dark:via-[#35C8F5] dark:to-[#8190FF] bg-clip-text text-transparent">
                  intelligence
                </span>{' '}
                changes everything.
              </h1>

              <p className="text-[15.5px] sm:text-[17px] leading-[1.65] text-[var(--rf-text-secondary)] max-w-[54ch]">
                RESQFLOW AI connects emergency intelligence, environmental risk, relief resources, and logistics
                into one coordinated response network—helping decision-makers move from uncertainty to action.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => onEnterApp('overview')}
                  className="rf-btn-primary h-[50px] px-6 text-[15px] group"
                >
                  <span>Explore Command Center</span>
                  <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </button>
                <a
                  href="#workflow"
                  className="rf-btn-secondary h-[50px] px-6 text-[15px]"
                >
                  <span>Discover How It Works</span>
                </a>
              </div>

              {/* Honest Connected Workspace Context (No Fabricated Metrics) */}
              <div className="pt-4 border-t border-[var(--rf-border-default)] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--rf-text-muted)] tabular-nums">
                <span>
                  Realtime stream:{' '}
                  <strong
                    className={
                      connectionState === 'LIVE'
                        ? 'text-[#15966C] dark:text-[#35D6A0] font-semibold'
                        : 'text-[#B97716] dark:text-[#FFB547] font-semibold'
                    }
                  >
                    {connectionState}
                  </strong>
                </span>
                <span aria-hidden="true">/</span>
                <span>
                  Active workspace:{' '}
                  <strong className="text-[var(--rf-text-primary)] font-semibold">
                    {mode === 'demo' ? 'Sandbox Demo' : 'Operational'}
                  </strong>
                </span>
                <span aria-hidden="true">/</span>
                <span>
                  {liveCounts.incidents} incidents · {liveCounts.warehouses} warehouses · {liveCounts.dispatches}{' '}
                  dispatches
                </span>
              </div>
            </div>

            {/* Right Animated Command Network Visual */}
            <div className="lg:col-span-6 relative">
              <div className="rf-card p-5 sm:p-6 relative overflow-hidden">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--rf-border-default)]">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--rf-text-primary)]">
                      Coordinated Relief Corridor Schematic
                    </div>
                    <div className="text-xs text-[var(--rf-text-muted)]">
                      Illustrative network preview · Click any live module to open real workspace data
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onEnterApp('map')}
                    className="text-xs font-medium text-[#5869E8] dark:text-[#8190FF] hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                  >
                    <span>Live Map</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* High-Precision Animated SVG Tactical Network */}
                <div className="relative mt-4 rounded-xl border border-[var(--rf-border-default)] bg-[#080D18] overflow-hidden aspect-[16/10]">
                  <svg
                    viewBox="0 0 640 400"
                    className="w-full h-full"
                    role="img"
                    aria-label="Illustrative emergency intelligence corridor showing incident zones, regional warehouses, and safe relief routes"
                  >
                    <defs>
                      <radialGradient id="heroMapGlow" cx="50%" cy="46%" r="58%">
                        <stop offset="0%" stopColor="#6D7CFF" stopOpacity="0.24" />
                        <stop offset="60%" stopColor="#35C8F5" stopOpacity="0.06" />
                        <stop offset="100%" stopColor="#080D18" stopOpacity="0" />
                      </radialGradient>
                      <linearGradient id="routePrimary" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#35C8F5" />
                        <stop offset="100%" stopColor="#6D7CFF" />
                      </linearGradient>
                    </defs>

                    <rect width="640" height="400" fill="#080D18" />
                    <rect width="640" height="400" fill="url(#heroMapGlow)" />

                    {/* Topographic Grid Lines */}
                    <g stroke="rgba(148,163,184,0.10)" strokeWidth="1">
                      {[64, 128, 192, 256, 320, 384, 448, 512, 576].map((x) => (
                        <line key={x} x1={x} y1="0" x2={x} y2="400" />
                      ))}
                      {[80, 160, 240, 320].map((y) => (
                        <line key={y} x1="0" y1={y} x2="640" y2={y} />
                      ))}
                    </g>

                    {/* Topographic Contour Arcs */}
                    <path
                      d="M-20 310 Q 150 250, 300 280 T 660 210"
                      fill="none"
                      stroke="rgba(53,200,245,0.14)"
                      strokeWidth="1.2"
                    />
                    <path
                      d="M-20 355 Q 190 295, 340 320 T 660 265"
                      fill="none"
                      stroke="rgba(109,124,255,0.14)"
                      strokeWidth="1.2"
                    />
                    <path
                      d="M40 70 Q 220 120, 410 75 T 640 135"
                      fill="none"
                      stroke="rgba(148,163,184,0.11)"
                      strokeWidth="1"
                    />

                    {/* Hazard Exclusion Zone */}
                    <circle
                      cx="336"
                      cy="206"
                      r="46"
                      fill="rgba(255,92,112,0.09)"
                      stroke="rgba(255,92,112,0.38)"
                      strokeWidth="1.2"
                      strokeDasharray="4 4"
                    />
                    <text
                      x="336"
                      y="266"
                      textAnchor="middle"
                      fill="#FF8A98"
                      fontSize="9.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      FLOOD HAZARD AVOIDANCE
                    </text>

                    {/* Secondary Network Connections */}
                    <path
                      d="M120 278 Q 225 320, 368 310 T 520 156"
                      fill="none"
                      stroke="rgba(109,124,255,0.32)"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M150 118 Q 255 102, 376 112 T 520 156"
                      fill="none"
                      stroke="rgba(53,200,245,0.3)"
                      strokeWidth="1.5"
                    />

                    {/* Primary Animated Safe Relief Corridor (Warehouse -> Reroute -> Incident) */}
                    <path
                      d="M120 278 C 195 245, 225 142, 326 126 C 415 112, 465 138, 520 156"
                      fill="none"
                      stroke="url(#routePrimary)"
                      strokeOpacity="0.28"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    <path
                      d="M120 278 C 195 245, 225 142, 326 126 C 415 112, 465 138, 520 156"
                      fill="none"
                      stroke="#35C8F5"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      className="rf-route-dash"
                    />

                    {/* Warehouse Hub Alpha */}
                    <g transform="translate(120, 278)">
                      <circle r="13" fill="rgba(53,214,160,0.16)" stroke="#35D6A0" strokeWidth="1.5" />
                      <circle r="4.5" fill="#35D6A0" />
                      <text
                        y="26"
                        textAnchor="middle"
                        fill="#CBD5E1"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        DEPOT ALPHA
                      </text>
                    </g>

                    {/* Regional Depot North */}
                    <g transform="translate(150, 118)">
                      <circle r="10" fill="rgba(109,124,255,0.18)" stroke="#6D7CFF" strokeWidth="1.5" />
                      <circle r="3.5" fill="#8190FF" />
                      <text
                        y="-16"
                        textAnchor="middle"
                        fill="#94A3B8"
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        NORTH HUB
                      </text>
                    </g>

                    {/* Staging Relay Node */}
                    <g transform="translate(326, 126)">
                      <circle r="8" fill="#111A2A" stroke="#35C8F5" strokeWidth="1.6" />
                      <circle r="2.8" fill="#FFFFFF" />
                      <text
                        y="-15"
                        textAnchor="middle"
                        fill="#35C8F5"
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        SAFE CORRIDOR
                      </text>
                    </g>

                    {/* Incident Target Zone (Subtle expanding signal) */}
                    <g transform="translate(520, 156)">
                      <circle r="14" fill="none" stroke="#FF5C70" strokeWidth="1.4" className="rf-node-ring" />
                      <circle r="14" fill="rgba(255,92,112,0.18)" stroke="#FF5C70" strokeWidth="1.6" />
                      <circle r="5" fill="#FF5C70" />
                      <text
                        y="28"
                        textAnchor="middle"
                        fill="#FECDD3"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        INCIDENT ZONE
                      </text>
                    </g>

                    {/* Shelter Demand Node */}
                    <g transform="translate(468, 304)">
                      <circle r="9" fill="rgba(255,181,71,0.16)" stroke="#FFB547" strokeWidth="1.4" />
                      <circle r="3.5" fill="#FFB547" />
                      <text
                        y="22"
                        textAnchor="middle"
                        fill="#CBD5E1"
                        fontSize="9.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        SHELTER SITE
                      </text>
                    </g>
                  </svg>
                </div>

                {/* 3 Structured Intelligence Readouts Below Map (Zero Cluttered Overlap on Small Screens, Gentle Float on Desktop) */}
                <div className="mt-4 grid sm:grid-cols-3 gap-3">
                  <div className="rf-card-surface p-3.5 space-y-1 rf-float-1">
                    <div className="text-[11px] font-medium text-[var(--rf-text-muted)]">Risk Assessment</div>
                    <div className="text-sm font-semibold text-[#B97716] dark:text-[#FFB547]">
                      Deterministic v2.0
                    </div>
                    <div className="text-[11.5px] text-[var(--rf-text-muted)]">
                      Weather + vulnerability factors
                    </div>
                  </div>
                  <div className="rf-card-surface p-3.5 space-y-1 rf-float-2">
                    <div className="text-[11px] font-medium text-[var(--rf-text-muted)]">Supply Ledger</div>
                    <div className="text-sm font-semibold text-[#15966C] dark:text-[#35D6A0] tabular-nums">
                      Atomic Stock Lock
                    </div>
                    <div className="text-[11.5px] text-[var(--rf-text-muted)]">
                      Zero double-allocation
                    </div>
                  </div>
                  <div className="rf-card-surface p-3.5 space-y-1 rf-float-3">
                    <div className="text-[11px] font-medium text-[var(--rf-text-muted)]">AI Coordination</div>
                    <div className="text-sm font-semibold text-[#5869E8] dark:text-[#8190FF]">
                      8 Read-Only Agents
                    </div>
                    <div className="text-[11.5px] text-[var(--rf-text-muted)]">
                      Human commander approval
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SECTION 2 — TRUST & CAPABILITY STRIP
           =================================================================== */}
        <section
          id="capabilities"
          className="py-12 sm:py-16 border-b border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)]"
        >
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 space-y-8">
            <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[var(--rf-text-muted)]">
              Built for coordinated emergency response
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--rf-border-default)]">
              {CAPABILITIES.map((cap, idx) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className={`py-4 sm:py-1 ${idx === 0 ? 'sm:pr-6' : idx === CAPABILITIES.length - 1 ? 'sm:pl-6' : 'sm:px-6'} space-y-2.5`}
                  >
                    <Icon className="w-4 h-4 text-[#5869E8] dark:text-[#35C8F5]" />
                    <h2 className="text-[15px] font-semibold text-[var(--rf-text-primary)]">{cap.title}</h2>
                    <p className="text-[13px] leading-relaxed text-[var(--rf-text-muted)]">
                      {cap.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SECTION 3 — PROBLEM STORYTELLING (ASYMMETRIC EDITORIAL LAYOUT)
           =================================================================== */}
        <section className="py-20 sm:py-28 border-b border-[var(--rf-border-default)]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-12 lg:gap-16 items-start">
            <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-5">
              <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#E5465D] dark:text-[#FF5C70]">
                The Coordination Gap
              </div>
              <h2 className="text-3xl sm:text-[40px] font-bold leading-[1.12] tracking-tight text-[var(--rf-text-primary)]">
                Disasters don&apos;t wait for systems to catch up.
              </h2>
              <p className="text-[15.5px] leading-[1.7] text-[var(--rf-text-secondary)]">
                Emergency teams rarely fail from lack of effort. They lose critical hours bridging disconnected
                incident reports, stale warehouse spreadsheets, shifting weather hazards, and unverified logistics
                handoffs.
              </p>
            </div>

            <div className="lg:col-span-7 divide-y divide-[var(--rf-border-default)] border-t border-b border-[var(--rf-border-default)]">
              {PROBLEMS.map((item) => (
                <div key={item.num} className="py-6 grid sm:grid-cols-12 gap-3 sm:gap-6 items-baseline">
                  <div className="sm:col-span-2 font-mono text-xs font-semibold text-[#5869E8] dark:text-[#8190FF] tabular-nums">
                    {item.num}
                  </div>
                  <div className="sm:col-span-10 space-y-1.5">
                    <h3 className="text-[17px] font-semibold text-[var(--rf-text-primary)]">{item.title}</h3>
                    <p className="text-sm leading-relaxed text-[var(--rf-text-muted)]">{item.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ===================================================================
            SECTION 4 — CONNECTED RESPONSE NETWORK (8-STAGE WORKFLOW)
           =================================================================== */}
        <section
          id="workflow"
          className="py-20 sm:py-28 border-b border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)]"
          onMouseEnter={() => setStagePaused(true)}
          onMouseLeave={() => setStagePaused(false)}
        >
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 space-y-12">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5869E8] dark:text-[#35C8F5]">
                Connected Architecture
              </div>
              <h2 className="text-3xl sm:text-[40px] font-bold leading-[1.12] tracking-tight text-[var(--rf-text-primary)]">
                One intelligence layer. Every response connected.
              </h2>
              <p className="text-[15.5px] leading-relaxed text-[var(--rf-text-secondary)]">
                Select any stage in the emergency lifecycle to see how RESQFLOW turns raw field signals into
                verified, human-approved relief delivery.
              </p>
            </div>

            {/* Interactive 8-Node Connected Pipeline */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {WORKFLOW_STAGES.map((stage, idx) => {
                const Icon = stage.icon;
                const isActive = idx === activeStageIdx;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => {
                      setActiveStageIdx(idx);
                      setStagePaused(true);
                    }}
                    className={`text-left p-4 rounded-2xl border transition-all duration-200 ${
                      isActive
                        ? 'bg-[var(--rf-surface-elevated)] border-[var(--rf-border-active)] shadow-[var(--rf-shadow-elevated)]'
                        : 'bg-[var(--rf-surface-card)]/70 border-[var(--rf-border-default)] hover:border-[var(--rf-border-strong)] hover:bg-[var(--rf-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#5869E8] dark:text-[#8190FF] tabular-nums">
                        {stage.step}
                      </span>
                      <Icon
                        className={`w-4 h-4 ${
                          isActive ? 'text-[#5869E8] dark:text-[#35C8F5]' : 'text-[var(--rf-text-muted)]'
                        }`}
                      />
                    </div>
                    <div className="mt-3 text-[15px] font-semibold text-[var(--rf-text-primary)]">
                      {stage.title}
                    </div>
                    <div className="mt-1 text-xs text-[var(--rf-text-muted)] leading-relaxed">
                      {stage.shortDesc}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Stage Inspector Panel */}
            <div className="rf-card p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-mono text-[#5869E8] dark:text-[#35C8F5] tabular-nums">
                  Stage {activeStage.step} of 08 · {activeStage.title}
                </div>
                <h3 className="text-xl font-bold text-[var(--rf-text-primary)]">{activeStage.shortDesc}</h3>
                <p className="text-sm sm:text-[15px] text-[var(--rf-text-secondary)] leading-relaxed">
                  {activeStage.detail}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterApp(activeStage.targetView)}
                className="rf-btn-primary shrink-0 self-start md:self-center group"
              >
                <span>{activeStage.targetLabel}</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SECTION 5 — PREMIUM EDITORIAL FEATURE SHOWCASES (ALTERNATING)
           =================================================================== */}
        <section id="platform" className="py-20 sm:py-28 border-b border-[var(--rf-border-default)]">
          <div className="max-w-[1320px] mx-auto px-5 sm:px-8 space-y-24">
            {/* Feature 1: Emergency & Environmental Intelligence */}
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-5 space-y-5">
                <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5869E8] dark:text-[#8190FF]">
                  01. Emergency &amp; Environmental Intelligence
                </div>
                <h2 className="text-2xl sm:text-[32px] font-bold leading-tight text-[var(--rf-text-primary)]">
                  Verified incident intake grounded in live weather telemetry.
                </h2>
                <p className="text-[15px] leading-[1.7] text-[var(--rf-text-secondary)]">
                  Validate coordinates, detect duplicate proximity reports, and evaluate real Open-Meteo rainfall,
                  wind, heat, and storm forecasts alongside population vulnerability—always flagging incomplete data
                  honestly instead of zero-filling.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterApp('incidents')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Inspect Incidents</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterApp('risk')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Open Risk &amp; Weather</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 rf-card p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[var(--rf-border-default)] pb-4">
                  <div>
                    <div className="text-sm font-semibold text-[var(--rf-text-primary)]">
                      Deterministic Risk &amp; Telemetry Breakdown
                    </div>
                    <div className="text-xs text-[var(--rf-text-muted)]">
                      Schematic preview · Real assessments stored with immutable audit versions
                    </div>
                  </div>
                  <span className="text-xs font-mono text-[#B97716] dark:text-[#FFB547] font-semibold">
                    PREVIEW
                  </span>
                </div>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="rf-card-surface p-4 space-y-1.5">
                    <div className="text-xs text-[var(--rf-text-muted)]">Hazard Exposure</div>
                    <div className="text-2xl font-bold tabular-nums text-[var(--rf-text-primary)]">4 Factors</div>
                    <div className="text-xs text-[var(--rf-text-muted)]">Flood · Wind · Heat · Storm</div>
                  </div>
                  <div className="rf-card-surface p-4 space-y-1.5">
                    <div className="text-xs text-[var(--rf-text-muted)]">Weather Source</div>
                    <div className="text-2xl font-bold text-[#089FCB] dark:text-[#35C8F5]">Open-Meteo</div>
                    <div className="text-xs text-[var(--rf-text-muted)]">Live + outage-safe fallback</div>
                  </div>
                  <div className="rf-card-surface p-4 space-y-1.5">
                    <div className="text-xs text-[var(--rf-text-muted)]">Duplicate Guard</div>
                    <div className="text-2xl font-bold text-[#15966C] dark:text-[#35D6A0]">Spatial</div>
                    <div className="text-xs text-[var(--rf-text-muted)]">Distance + time + hazard type</div>
                  </div>
                </div>
                <div className="space-y-2.5 pt-1">
                  {[
                    { label: 'Severity & Vulnerability Weight', pct: 84, color: 'bg-[#FF5C70]' },
                    { label: 'Live Environmental Hazard Index', pct: 68, color: 'bg-[#FFB547]' },
                    { label: 'Verification & Evidence Completeness', pct: 92, color: 'bg-[#35C8F5]' },
                  ].map((bar) => (
                    <div key={bar.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[var(--rf-text-secondary)]">{bar.label}</span>
                        <span className="font-mono text-[var(--rf-text-muted)] tabular-nums">Weighted factor</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--rf-surface-raised)] overflow-hidden">
                        <div className={`h-full rounded-full ${bar.color}`} style={{ width: `${bar.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature 2: Resource Intelligence & Smart Allocation (Reversed) */}
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-7 order-2 lg:order-1 rf-card p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[var(--rf-border-default)] pb-4">
                  <div>
                    <div className="text-sm font-semibold text-[var(--rf-text-primary)]">
                      Atomic Ledger &amp; Multi-Warehouse Allocation
                    </div>
                    <div className="text-xs text-[var(--rf-text-muted)]">
                      Available = On-Hand − Reserved · Concurrency-safe stock protection
                    </div>
                  </div>
                  <span className="text-xs font-mono text-[#15966C] dark:text-[#35D6A0] font-semibold">
                    TRANSACTIONAL
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="rf-card-surface p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rf-text-primary)]">
                      <span>Warehouse Stock Integrity</span>
                      <Box className="w-4 h-4 text-[#5869E8] dark:text-[#8190FF]" />
                    </div>
                    <p className="text-xs text-[var(--rf-text-muted)] leading-relaxed">
                      Every receive, reserve, release, transfer, damage, and dispatch writes an immutable stock
                      ledger movement—preventing double allocation across parallel emergency requests.
                    </p>
                  </div>
                  <div className="rf-card-surface p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rf-text-primary)]">
                      <span>13-Factor Split Matching</span>
                      <Sparkles className="w-4 h-4 text-[#089FCB] dark:text-[#35C8F5]" />
                    </div>
                    <p className="text-xs text-[var(--rf-text-muted)] leading-relaxed">
                      Scores distance, freshness, depot accessibility, urgency, and fairness aging. Splits large
                      requests across multiple depots and surfaces exact unmet shortages.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 order-1 lg:order-2 space-y-5">
                <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#15966C] dark:text-[#35D6A0]">
                  02. Resource &amp; Allocation Intelligence
                </div>
                <h2 className="text-2xl sm:text-[32px] font-bold leading-tight text-[var(--rf-text-primary)]">
                  Every relief kit accounted for from warehouse shelf to shelter handoff.
                </h2>
                <p className="text-[15px] leading-[1.7] text-[var(--rf-text-secondary)]">
                  Eliminate hidden stockouts, expired medical batches, and competing claims. Commanders review
                  transparent allocation candidates, adjust quantities inline, and reserve inventory atomically.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterApp('warehouses')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Warehouses &amp; Ledger</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterApp('allocations')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Smart Allocation</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Feature 3: Logistics & Route Intelligence */}
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-5 space-y-5">
                <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#089FCB] dark:text-[#35C8F5]">
                  03. Logistics &amp; Dispatch Execution
                </div>
                <h2 className="text-2xl sm:text-[32px] font-bold leading-tight text-[var(--rf-text-primary)]">
                  Route around active hazards with strict fleet and delivery verification.
                </h2>
                <p className="text-[15px] leading-[1.7] text-[var(--rf-text-secondary)]">
                  Evaluate corridor safety against verified closures, floods, and bridge damage. Match cargo weight
                  and unit volume to operational vehicles, enforce driver readiness, and reconcile delivered vs.
                  damaged quantities cleanly.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterApp('routes')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Route Optimization</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterApp('dispatches')}
                    className="rf-btn-secondary text-xs"
                  >
                    <span>Active Dispatches</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 rf-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[var(--rf-border-default)] pb-4">
                  <div className="text-sm font-semibold text-[var(--rf-text-primary)]">
                    Controlled Dispatch State Machine
                  </div>
                  <span className="text-xs font-mono text-[var(--rf-text-muted)]">STRICT TRANSITIONS</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { step: 'Pending Approval', note: 'Commander gate', tone: 'text-[#B97716] dark:text-[#FFB547]' },
                    { step: 'Approved', note: 'Stock reserved', tone: 'text-[#5869E8] dark:text-[#8190FF]' },
                    { step: 'In Transit', note: 'GPS & hazard watch', tone: 'text-[#089FCB] dark:text-[#35C8F5]' },
                    { step: 'Delivered', note: 'Ledger reconciled', tone: 'text-[#15966C] dark:text-[#35D6A0]' },
                  ].map((s, idx) => (
                    <div key={s.step} className="rf-card-surface p-3.5 space-y-1">
                      <div className="text-[11px] font-mono text-[var(--rf-text-muted)]">0{idx + 1}</div>
                      <div className={`text-xs font-semibold ${s.tone}`}>{s.step}</div>
                      <div className="text-[11.5px] text-[var(--rf-text-muted)]">{s.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Feature 4: Multi-Agent AI Coordination */}
            <div id="multi-agent" className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-7 order-2 lg:order-1 rf-card p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[var(--rf-border-default)] pb-4">
                  <div>
                    <div className="text-sm font-semibold text-[var(--rf-text-primary)]">
                      8-Agent Read-Only Coordination Network
                    </div>
                    <div className="text-xs text-[var(--rf-text-muted)]">
                      Central orchestrator · Evidence separation · Mandatory commander sign-off
                    </div>
                  </div>
                  <span className="text-xs font-mono text-[#5869E8] dark:text-[#8190FF] font-semibold">
                    HUMAN-IN-THE-LOOP
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    'Emergency Intel',
                    'Environmental Intel',
                    'Resource Intel',
                    'Human Impact',
                    'Logistics Intel',
                    'Response Planner',
                    'Response Monitor',
                    'Safety Verifier',
                  ].map((agentName) => (
                    <div
                      key={agentName}
                      className="rf-card-surface p-3 space-y-1 text-left"
                    >
                      <div className="text-xs font-semibold text-[var(--rf-text-primary)] truncate">
                        {agentName}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--rf-text-muted)]">Read-only</div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--rf-border-default)] text-xs text-[var(--rf-text-muted)]">
                  <span>Evidence tagged: Verified Fact · Calculated · AI Interpretation · Unknown</span>
                  <span className="text-[#15966C] dark:text-[#35D6A0] font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Live revalidation before execution
                  </span>
                </div>
              </div>

              <div className="lg:col-span-5 order-1 lg:order-2 space-y-5">
                <div className="text-xs font-semibold tracking-[0.14em] uppercase text-[#5869E8] dark:text-[#8190FF]">
                  04. Multi-Agent AI Command Center
                </div>
                <h2 className="text-2xl sm:text-[32px] font-bold leading-tight text-[var(--rf-text-primary)]">
                  Specialized agents analyze every angle. Humans authorize every action.
                </h2>
                <p className="text-[15px] leading-[1.7] text-[var(--rf-text-secondary)]">
                  Eight domain-scoped agents detect cross-agent conflicts, stress-test 11 isolated what-if
                  simulations without touching live data, and propose evidence-backed response plans that only
                  execute after commander approval and live state revalidation.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onEnterApp('ai-command')}
                    className="rf-btn-primary text-xs"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>Open AI Command Center</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterApp('tactical-3d')}
                    className="rf-btn-secondary text-xs"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>3D Tactical Twin</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================
            SECTION 6 — FINAL CINEMATIC CTA
           =================================================================== */}
        <section className="py-20 sm:py-28 relative overflow-hidden">
          <div
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              background:
                theme === 'dark'
                  ? 'radial-gradient(ellipse at center, rgba(109,124,255,0.14) 0%, rgba(8,13,24,0) 68%)'
                  : 'radial-gradient(ellipse at center, rgba(88,105,232,0.09) 0%, rgba(244,247,251,0) 68%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 max-w-3xl mx-auto px-5 sm:px-8 text-center space-y-6">
            <div className="inline-flex items-center justify-center">
              <BrandMark size={44} />
            </div>
            <h2 className="text-3xl sm:text-[44px] font-bold leading-[1.1] tracking-tight text-[var(--rf-text-primary)]">
              Every minute matters.
              <br />
              Every decision should count.
            </h2>
            <p className="text-base sm:text-lg text-[var(--rf-text-secondary)]">
              Predict risks. Coordinate resources. Deliver relief. Save lives.
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={() => onEnterApp('overview')}
                className="rf-btn-primary h-[50px] px-7 text-[15px] group"
              >
                <span>Enter Command Center</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </button>
              <button
                type="button"
                onClick={() => onEnterApp('map')}
                className="rf-btn-secondary h-[50px] px-6 text-[15px]"
              >
                <MapPin className="w-4 h-4" />
                <span>View Live Emergency Map</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* =====================================================================
          SOPHISTICATED FOOTER
         ===================================================================== */}
      <footer className="border-t border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)] py-12">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 grid sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3 sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2.5">
              <BrandMark size={26} />
              <span className="font-[var(--font-display)] text-base font-bold text-[var(--rf-text-primary)]">
                RESQFLOW AI
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--rf-text-muted)]">
              Autonomous Emergency Response &amp; Supply Chain Intelligence Network. Built for human-controlled
              disaster coordination.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--rf-text-primary)]">Command</div>
            <div className="flex flex-col items-start gap-2 text-xs text-[var(--rf-text-muted)]">
              <button type="button" onClick={() => onEnterApp('overview')} className="hover:text-[var(--rf-text-primary)]">
                Command Overview
              </button>
              <button type="button" onClick={() => onEnterApp('map')} className="hover:text-[var(--rf-text-primary)]">
                Live Emergency Map
              </button>
              <button type="button" onClick={() => onEnterApp('incidents')} className="hover:text-[var(--rf-text-primary)]">
                Incidents
              </button>
              <button type="button" onClick={() => onEnterApp('risk')} className="hover:text-[var(--rf-text-primary)]">
                Risk &amp; Weather Intel
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--rf-text-primary)]">Operations</div>
            <div className="flex flex-col items-start gap-2 text-xs text-[var(--rf-text-muted)]">
              <button type="button" onClick={() => onEnterApp('relief')} className="hover:text-[var(--rf-text-primary)]">
                Relief Requests
              </button>
              <button type="button" onClick={() => onEnterApp('warehouses')} className="hover:text-[var(--rf-text-primary)]">
                Warehouses &amp; Inventory
              </button>
              <button type="button" onClick={() => onEnterApp('allocations')} className="hover:text-[var(--rf-text-primary)]">
                Resource Allocation
              </button>
              <button type="button" onClick={() => onEnterApp('dispatches')} className="hover:text-[var(--rf-text-primary)]">
                Logistics &amp; Dispatch
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-[var(--rf-text-primary)]">Intelligence &amp; Governance</div>
            <div className="flex flex-col items-start gap-2 text-xs text-[var(--rf-text-muted)]">
              <button type="button" onClick={() => onEnterApp('ai-command')} className="hover:text-[var(--rf-text-primary)]">
                AI Command Center
              </button>
              <button type="button" onClick={() => onEnterApp('analytics')} className="hover:text-[var(--rf-text-primary)]">
                Analytics &amp; CSV
              </button>
              <button type="button" onClick={() => onEnterApp('notifications')} className="hover:text-[var(--rf-text-primary)]">
                Alerts &amp; Notifications
              </button>
              <button type="button" onClick={() => onEnterApp('admin')} className="hover:text-[var(--rf-text-primary)]">
                Admin &amp; Health
              </button>
            </div>
          </div>
        </div>

        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 mt-10 pt-6 border-t border-[var(--rf-border-default)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--rf-text-muted)]">
          <span>RESQFLOW AI · Predict risks. Coordinate resources. Deliver relief. Save lives.</span>
          <span className="inline-flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-[#5869E8] dark:text-[#8190FF]" />
            <span>Human-controlled emergency operations architecture</span>
          </span>
        </div>
      </footer>
    </div>
  );
};
