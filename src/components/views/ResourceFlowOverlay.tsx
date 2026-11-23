import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import { AlertTriangle, ArrowRight, Crosshair, GitBranch, RotateCcw, Warehouse as WarehouseIcon } from 'lucide-react';
import type {
  Dispatch,
  InventoryStock,
  ReliefRequest,
  ResourceCategory,
  Warehouse,
} from '../../shared/types';

export interface GeoProjectionPoint {
  x: number;
  y: number;
}

export type BottleneckSeverity = 'SHORTAGE' | 'STRAINED' | 'NOMINAL';

export interface CategoryGap {
  category: ResourceCategory;
  label: string;
  available: number;
  demanded: number;
  deficit: number;
  minStock: number;
  unit: string;
}

export interface WarehouseBottleneckSummary {
  warehouse: Warehouse;
  severity: BottleneckSeverity;
  totalAvailable: number;
  totalDemanded: number;
  totalDeficit: number;
  pressureRatio: number; // demanded / max(1, available)
  servedRequestIds: string[];
  categoryGaps: CategoryGap[];
  reason: string;
}

export interface FlowGraphNode extends SimulationNodeDatum {
  id: string;
  kind: 'warehouse' | 'request';
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
  anchorX: number;
  anchorY: number;
  radius: number;
  severity: BottleneckSeverity;
  warehouseSummary?: WarehouseBottleneckSummary;
  request?: ReliefRequest;
  unfulfilledUnits?: number;
}

export interface FlowGraphLink extends SimulationLinkDatum<FlowGraphNode> {
  id: string;
  source: string | FlowGraphNode;
  target: string | FlowGraphNode;
  requestedUnits: number;
  coverableUnits: number;
  deficitUnits: number;
  distanceKm: number;
  status: BottleneckSeverity;
  categories: ResourceCategory[];
  activeDispatch: boolean;
}

export interface ResourceFlowAnalysis {
  warehouseSummaries: WarehouseBottleneckSummary[];
  activeRequests: ReliefRequest[];
  nodes: FlowGraphNode[];
  links: FlowGraphLink[];
  metrics: {
    shortageWarehouses: number;
    strainedWarehouses: number;
    totalDemandedUnits: number;
    totalDeficitUnits: number;
    coveragePct: number;
    bottleneckLinks: number;
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  drinking_water: 'Water',
  food: 'Food',
  medical_kits: 'Medical',
  shelter: 'Shelter',
  hygiene_kits: 'Hygiene',
  power_equipment: 'Power',
  rescue_equipment: 'Rescue',
  clothing: 'Clothing',
  blankets: 'Blankets',
  baby_supplies: 'Baby Care',
  communication: 'Comms',
  fuel: 'Fuel',
};

function formatCategory(cat: string): string {
  return CATEGORY_LABELS[cat] || cat.replace(/_/g, ' ');
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

const CLOSED_REQUEST_STATUSES = new Set(['delivered', 'closed', 'cancelled', 'rejected']);

/**
 * Computes deterministic supply chain bottleneck metrics and bipartite warehouse -> relief request
 * flow graph from real warehouse inventory, active relief requests, and dispatches.
 */
export function computeResourceFlowAnalysis(
  warehouses: Warehouse[],
  inventory: InventoryStock[],
  reliefRequests: ReliefRequest[],
  dispatches: Dispatch[],
  resourceFilter: string
): ResourceFlowAnalysis {
  const validWarehouses = warehouses.filter((w) => isValidCoord(w.lat, w.lng));
  const activeRequests = reliefRequests.filter((r) => {
    if (!isValidCoord(r.lat, r.lng)) return false;
    if (CLOSED_REQUEST_STATUSES.has(r.status)) return false;
    if (r.fulfillmentStatus === 'fulfilled') return false;
    const relevantItems = r.items.filter((it) => {
      const rem = Math.max(0, it.quantity - (it.fulfilledQuantity || 0));
      if (rem <= 0) return false;
      if (resourceFilter !== 'all' && it.category !== resourceFilter) return false;
      return true;
    });
    return relevantItems.length > 0;
  });

  // Index inventory per warehouse & category
  const whStockByCat = new Map<
    string,
    Map<ResourceCategory, { available: number; minStock: number; criticalStock: number; unit: string }>
  >();

  for (const wh of validWarehouses) {
    whStockByCat.set(wh.id, new Map());
  }

  for (const st of inventory) {
    if (resourceFilter !== 'all' && st.category !== resourceFilter) continue;
    const catMap = whStockByCat.get(st.warehouseId);
    if (!catMap) continue;
    const prev = catMap.get(st.category);
    const crit = st.criticalStock ?? Math.max(10, Math.round(st.minStock * 0.4));
    if (prev) {
      prev.available += st.availableQty;
      prev.minStock += st.minStock;
      prev.criticalStock += crit;
    } else {
      catMap.set(st.category, {
        available: st.availableQty,
        minStock: st.minStock,
        criticalStock: crit,
        unit: st.unit || 'units',
      });
    }
  }

  // Track projected demand allocated to each warehouse by category + pairwise links
  const whDemandByCat = new Map<string, Map<ResourceCategory, { demanded: number; unit: string }>>();
  const whServedRequests = new Map<string, Set<string>>();
  for (const wh of validWarehouses) {
    whDemandByCat.set(wh.id, new Map());
    whServedRequests.set(wh.id, new Set());
  }

  const activeDispatchPairs = new Set<string>();
  for (const d of dispatches) {
    if (d.warehouseId && d.requestId && !['delivered', 'cancelled', 'DELIVERED', 'CANCELLED', 'COMPLETED'].includes(d.status)) {
      activeDispatchPairs.add(`${d.warehouseId}::${d.requestId}`);
    }
  }

  // Map each active request item to the nearest warehouse carrying stock (or nearest operational depot if out of stock)
  const pairAccumulator = new Map<
    string,
    {
      warehouseId: string;
      requestId: string;
      requestedUnits: number;
      distanceKm: number;
      categories: Set<ResourceCategory>;
    }
  >();

  // Track running remaining available stock during assignment to accurately compute link-level coverable vs deficit
  const runningAvailable = new Map<string, Map<ResourceCategory, number>>();
  for (const [whId, catMap] of whStockByCat.entries()) {
    const clone = new Map<ResourceCategory, number>();
    for (const [cat, info] of catMap.entries()) {
      clone.set(cat, info.available);
    }
    runningAvailable.set(whId, clone);
  }

  // Prioritize highest-priority relief requests first (mirrors real allocation engine order)
  const prioritizedRequests = [...activeRequests].sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0));

  for (const req of prioritizedRequests) {
    if (validWarehouses.length === 0) break;
    const reqItems = req.items.filter((it) => {
      const rem = Math.max(0, it.quantity - (it.fulfilledQuantity || 0));
      if (rem <= 0) return false;
      if (resourceFilter !== 'all' && it.category !== resourceFilter) return false;
      return true;
    });

    for (const item of reqItems) {
      const needed = Math.max(0, item.quantity - (item.fulfilledQuantity || 0));
      if (needed <= 0) continue;

      // Sort candidate warehouses: operational with stock first (by distance), then any operational depot by distance
      const ranked = validWarehouses
        .map((wh) => {
          const dist = haversineKm(wh.lat, wh.lng, req.lat, req.lng);
          const avail = runningAvailable.get(wh.id)?.get(item.category) ?? 0;
          const isOpen = wh.status !== 'closed' && wh.status !== 'temporarily_unavailable';
          return { wh, dist, avail, isOpen };
        })
        .sort((a, b) => {
          const aScore = (a.isOpen ? 0 : 2) + (a.avail > 0 ? 0 : 1);
          const bScore = (b.isOpen ? 0 : 2) + (b.avail > 0 ? 0 : 1);
          if (aScore !== bScore) return aScore - bScore;
          return a.dist - b.dist;
        });

      const primary = ranked[0];
      if (!primary) continue;

      const whId = primary.wh.id;
      const demandMap = whDemandByCat.get(whId)!;
      const prevDem = demandMap.get(item.category);
      if (prevDem) {
        prevDem.demanded += needed;
      } else {
        demandMap.set(item.category, { demanded: needed, unit: item.unit || 'units' });
      }
      whServedRequests.get(whId)!.add(req.id);

      const pairKey = `${whId}::${req.id}`;
      const existingPair = pairAccumulator.get(pairKey);
      if (existingPair) {
        existingPair.requestedUnits += needed;
        existingPair.categories.add(item.category);
      } else {
        pairAccumulator.set(pairKey, {
          warehouseId: whId,
          requestId: req.id,
          requestedUnits: needed,
          distanceKm: Math.round(primary.dist * 10) / 10,
          categories: new Set([item.category]),
        });
      }
    }
  }

  // Build warehouse bottleneck summaries
  const warehouseSummaries: WarehouseBottleneckSummary[] = validWarehouses.map((wh) => {
    const stockMap = whStockByCat.get(wh.id) || new Map();
    const demandMap = whDemandByCat.get(wh.id) || new Map();
    const allCats = new Set<ResourceCategory>([...stockMap.keys(), ...demandMap.keys()]);

    const categoryGaps: CategoryGap[] = [];
    let totalAvailable = 0;
    let totalDemanded = 0;
    let totalDeficit = 0;
    let breachesMin = false;
    let breachesCritical = false;

    for (const cat of allCats) {
      const s = stockMap.get(cat);
      const d = demandMap.get(cat);
      const available = s?.available ?? 0;
      const demanded = d?.demanded ?? 0;
      const minStock = s?.minStock ?? 0;
      const critStock = s?.criticalStock ?? 0;
      const deficit = Math.max(0, demanded - available);
      const remainingAfter = available - demanded;

      totalAvailable += available;
      totalDemanded += demanded;
      totalDeficit += deficit;

      if (demanded > 0 && remainingAfter < critStock) breachesCritical = true;
      if (demanded > 0 && remainingAfter < minStock) breachesMin = true;

      if (demanded > 0 || available <= minStock) {
        categoryGaps.push({
          category: cat,
          label: formatCategory(cat),
          available,
          demanded,
          deficit,
          minStock,
          unit: d?.unit || s?.unit || 'units',
        });
      }
    }

    categoryGaps.sort((a, b) => b.deficit - a.deficit || b.demanded - a.demanded);

    const pressureRatio = totalDemanded === 0 ? 0 : totalAvailable > 0 ? totalDemanded / totalAvailable : 99;
    const closedWithDemand = (wh.status === 'closed' || wh.status === 'temporarily_unavailable') && totalDemanded > 0;

    let severity: BottleneckSeverity = 'NOMINAL';
    let reason = 'Stock covers projected nearby relief demand';

    if (closedWithDemand) {
      severity = 'SHORTAGE';
      reason = `Depot ${wh.status.replace(/_/g, ' ')} with ${totalDemanded.toLocaleString()} units queued`;
    } else if (totalDeficit > 0) {
      severity = 'SHORTAGE';
      const worst = categoryGaps[0];
      reason = worst
        ? `${worst.label} short by ${worst.deficit.toLocaleString()} ${worst.unit}`
        : `Projected deficit of ${totalDeficit.toLocaleString()} units`;
    } else if (breachesCritical || pressureRatio >= 0.85) {
      severity = 'SHORTAGE';
      reason = `Critical depletion (${Math.round(pressureRatio * 100)}% of stock demanded)`;
    } else if (breachesMin || pressureRatio >= 0.55 || wh.status === 'limited') {
      severity = 'STRAINED';
      reason =
        totalDemanded > 0
          ? `${Math.round(pressureRatio * 100)}% utilization · falls below safety stock`
          : 'Operating at limited capacity';
    }

    return {
      warehouse: wh,
      severity,
      totalAvailable,
      totalDemanded,
      totalDeficit,
      pressureRatio,
      servedRequestIds: Array.from(whServedRequests.get(wh.id) || []),
      categoryGaps,
      reason,
    };
  });

  const whSummaryMap = new Map(warehouseSummaries.map((s) => [s.warehouse.id, s]));

  // Build graph nodes (anchors are filled at render/projection time)
  const nodes: FlowGraphNode[] = [];
  for (const summary of warehouseSummaries) {
    const wh = summary.warehouse;
    const baseR = summary.severity === 'SHORTAGE' ? 22 : summary.severity === 'STRAINED' ? 19 : 16;
    const demandBoost = Math.min(8, Math.sqrt(summary.totalDemanded) * 0.18);
    nodes.push({
      id: `wh:${wh.id}`,
      kind: 'warehouse',
      label: wh.name,
      sublabel: `${wh.region} · ${summary.totalAvailable.toLocaleString()} avail`,
      lat: wh.lat,
      lng: wh.lng,
      anchorX: 0,
      anchorY: 0,
      radius: Math.round(baseR + demandBoost),
      severity: summary.severity,
      warehouseSummary: summary,
    });
  }

  for (const req of prioritizedRequests) {
    const unfulfilledUnits = req.items.reduce((sum, it) => {
      if (resourceFilter !== 'all' && it.category !== resourceFilter) return sum;
      return sum + Math.max(0, it.quantity - (it.fulfilledQuantity || 0));
    }, 0);
    // Determine request bottleneck severity based on its feeding warehouse(s)
    let reqSeverity: BottleneckSeverity = 'NOMINAL';
    for (const pair of pairAccumulator.values()) {
      if (pair.requestId !== req.id) continue;
      const whSum = whSummaryMap.get(pair.warehouseId);
      if (whSum?.severity === 'SHORTAGE') {
        reqSeverity = 'SHORTAGE';
        break;
      }
      if (whSum?.severity === 'STRAINED') {
        reqSeverity = 'STRAINED';
      }
    }
    nodes.push({
      id: `req:${req.id}`,
      kind: 'request',
      label: req.locationName,
      sublabel: `P${req.priorityScore} · ${unfulfilledUnits.toLocaleString()} units`,
      lat: req.lat,
      lng: req.lng,
      anchorX: 0,
      anchorY: 0,
      radius: Math.round(12 + Math.min(8, Math.sqrt(unfulfilledUnits) * 0.16)),
      severity: reqSeverity,
      request: req,
      unfulfilledUnits,
    });
  }

  // Build graph links
  const links: FlowGraphLink[] = [];
  for (const [pairKey, pair] of pairAccumulator.entries()) {
    const whSum = whSummaryMap.get(pair.warehouseId);
    const ratioShort = whSum && whSum.totalDemanded > 0 ? whSum.totalDeficit / whSum.totalDemanded : 0;
    const deficitUnits = Math.round(pair.requestedUnits * ratioShort);
    const coverableUnits = Math.max(0, pair.requestedUnits - deficitUnits);
    const status: BottleneckSeverity =
      deficitUnits > 0 || whSum?.severity === 'SHORTAGE'
        ? 'SHORTAGE'
        : whSum?.severity === 'STRAINED'
        ? 'STRAINED'
        : 'NOMINAL';

    links.push({
      id: pairKey,
      source: `wh:${pair.warehouseId}`,
      target: `req:${pair.requestId}`,
      requestedUnits: pair.requestedUnits,
      coverableUnits,
      deficitUnits,
      distanceKm: pair.distanceKm,
      status,
      categories: Array.from(pair.categories),
      activeDispatch: activeDispatchPairs.has(pairKey),
    });
  }

  const totalDemandedUnits = warehouseSummaries.reduce((s, w) => s + w.totalDemanded, 0);
  const totalDeficitUnits = warehouseSummaries.reduce((s, w) => s + w.totalDeficit, 0);
  const coveragePct =
    totalDemandedUnits > 0
      ? Math.max(0, Math.min(100, Math.round(((totalDemandedUnits - totalDeficitUnits) / totalDemandedUnits) * 100)))
      : 100;

  return {
    warehouseSummaries: warehouseSummaries.sort(
      (a, b) =>
        (a.severity === 'SHORTAGE' ? 0 : a.severity === 'STRAINED' ? 1 : 2) -
          (b.severity === 'SHORTAGE' ? 0 : b.severity === 'STRAINED' ? 1 : 2) ||
        b.totalDeficit - a.totalDeficit ||
        b.pressureRatio - a.pressureRatio
    ),
    activeRequests: prioritizedRequests,
    nodes,
    links,
    metrics: {
      shortageWarehouses: warehouseSummaries.filter((w) => w.severity === 'SHORTAGE').length,
      strainedWarehouses: warehouseSummaries.filter((w) => w.severity === 'STRAINED').length,
      totalDemandedUnits,
      totalDeficitUnits,
      coveragePct,
      bottleneckLinks: links.filter((l) => l.status === 'SHORTAGE').length,
    },
  };
}

interface ResourceFlowOverlayProps {
  analysis: ResourceFlowAnalysis;
  projectedCoords: Map<string, GeoProjectionPoint> | null;
  width: number;
  height: number;
  hasBaseMap: boolean;
  selectedNodeId: string | null;
  onSelectNode: (node: FlowGraphNode | null) => void;
  bottlenecksOnly: boolean;
  onToggleBottlenecksOnly: () => void;
  layoutMode: 'geo' | 'topology';
  onChangeLayoutMode: (mode: 'geo' | 'topology') => void;
}

const SEVERITY_COLORS: Record<BottleneckSeverity, { stroke: string; fill: string; badge: string; text: string }> = {
  SHORTAGE: {
    stroke: '#EF4444',
    fill: '#DC2626',
    badge: 'SHORTAGE',
    text: '#FCA5A5',
  },
  STRAINED: {
    stroke: '#F59E0B',
    fill: '#D97706',
    badge: 'STRAINED',
    text: '#FCD34D',
  },
  NOMINAL: {
    stroke: '#10B981',
    fill: '#059669',
    badge: 'NOMINAL',
    text: '#6EE7B7',
  },
};

export const ResourceFlowOverlay: React.FC<ResourceFlowOverlayProps> = ({
  analysis,
  projectedCoords,
  width,
  height,
  hasBaseMap,
  selectedNodeId,
  onSelectNode,
  bottlenecksOnly,
  onToggleBottlenecksOnly,
  layoutMode,
  onChangeLayoutMode,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const simRef = useRef<Simulation<FlowGraphNode, FlowGraphLink> | null>(null);
  const nodesRef = useRef<FlowGraphNode[]>([]);
  const linksRef = useRef<FlowGraphLink[]>([]);
  const draggingNodeIdRef = useRef<string | null>(null);

  const [renderNodes, setRenderNodes] = useState<FlowGraphNode[]>([]);
  const [renderLinks, setRenderLinks] = useState<FlowGraphLink[]>([]);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  // Compute fallback geographic bounding box projection when Google Map projection isn't available
  const fallbackProject = useCallback(
    (lat: number, lng: number, allNodes: FlowGraphNode[]): GeoProjectionPoint => {
      if (allNodes.length === 0) return { x: width / 2, y: height / 2 };
      const lats = allNodes.map((n) => n.lat);
      const lngs = allNodes.map((n) => n.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      const latSpan = Math.max(0.05, maxLat - minLat);
      const lngSpan = Math.max(0.05, maxLng - minLng);
      const padX = Math.max(64, width * 0.11);
      const padY = Math.max(64, height * 0.13);
      const x = padX + ((lng - minLng) / lngSpan) * (width - padX * 2);
      const y = padY + ((maxLat - lat) / latSpan) * (height - padY * 2);
      return { x, y };
    },
    [width, height]
  );

  // Filter visible nodes & links when "Bottlenecks Only" is toggled
  const { visibleNodes, visibleLinks } = useMemo(() => {
    if (!bottlenecksOnly) {
      return { visibleNodes: analysis.nodes, visibleLinks: analysis.links };
    }
    const filteredLinks = analysis.links.filter((l) => l.status === 'SHORTAGE' || l.status === 'STRAINED');
    const keepIds = new Set<string>();
    for (const l of filteredLinks) {
      keepIds.add(typeof l.source === 'string' ? l.source : l.source.id);
      keepIds.add(typeof l.target === 'string' ? l.target : l.target.id);
    }
    for (const n of analysis.nodes) {
      if (n.kind === 'warehouse' && (n.severity === 'SHORTAGE' || n.severity === 'STRAINED')) {
        keepIds.add(n.id);
      }
    }
    return {
      visibleNodes: analysis.nodes.filter((n) => keepIds.has(n.id)),
      visibleLinks: filteredLinks,
    };
  }, [analysis.nodes, analysis.links, bottlenecksOnly]);

  // Initialize and run d3-force simulation whenever topology, viewport, or anchors change
  useEffect(() => {
    if (width <= 0 || height <= 0) return;

    const prevPos = new Map(nodesRef.current.map((n) => [n.id, { x: n.x, y: n.y, fx: n.fx, fy: n.fy }]));

    const simNodes: FlowGraphNode[] = visibleNodes.map((n) => {
      const anchor = projectedCoords?.get(n.id) || fallbackProject(n.lat, n.lng, visibleNodes);
      const clampedX = Math.max(36, Math.min(width - 36, anchor.x));
      const clampedY = Math.max(44, Math.min(height - 36, anchor.y));
      const prev = prevPos.get(n.id);
      return {
        ...n,
        anchorX: anchor.x,
        anchorY: anchor.y,
        x: prev?.x !== undefined && Number.isFinite(prev.x) ? prev.x : clampedX,
        y: prev?.y !== undefined && Number.isFinite(prev.y) ? prev.y : clampedY,
        fx: prev?.fx ?? null,
        fy: prev?.fy ?? null,
      };
    });

    const nodeIdSet = new Set(simNodes.map((n) => n.id));
    const simLinks: FlowGraphLink[] = visibleLinks
      .filter((l) => {
        const s = typeof l.source === 'string' ? l.source : l.source.id;
        const t = typeof l.target === 'string' ? l.target : l.target.id;
        return nodeIdSet.has(s) && nodeIdSet.has(t);
      })
      .map((l) => ({
        ...l,
        source: typeof l.source === 'string' ? l.source : l.source.id,
        target: typeof l.target === 'string' ? l.target : l.target.id,
      }));

    nodesRef.current = simNodes;
    linksRef.current = simLinks;

    if (simRef.current) {
      simRef.current.stop();
    }

    const simulation = forceSimulation<FlowGraphNode>(simNodes)
      .force(
        'link',
        forceLink<FlowGraphNode, FlowGraphLink>(simLinks)
          .id((d) => d.id)
          .distance((d) => (layoutMode === 'topology' ? (d.status === 'SHORTAGE' ? 115 : 145) : 90))
          .strength(layoutMode === 'topology' ? 0.35 : 0.06)
      )
      .force(
        'charge',
        forceManyBody<FlowGraphNode>().strength(layoutMode === 'topology' ? -260 : -95)
      )
      .force(
        'collide',
        forceCollide<FlowGraphNode>().radius((d) => d.radius + (layoutMode === 'topology' ? 24 : 14)).iterations(3)
      )
      .alphaDecay(0.055);

    if (layoutMode === 'geo') {
      simulation
        .force('x', forceX<FlowGraphNode>((d) => d.anchorX).strength(0.72))
        .force('y', forceY<FlowGraphNode>((d) => d.anchorY).strength(0.72));
    } else {
      simulation
        .force('center', forceCenter(width / 2, height / 2))
        .force('x', forceX<FlowGraphNode>((d) => (d.kind === 'warehouse' ? width * 0.36 : width * 0.64)).strength(0.14))
        .force('y', forceY<FlowGraphNode>(height / 2).strength(0.12));
    }

    let rafId = 0;
    const schedulePaint = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        // Softly keep topology nodes inside viewport bounds
        for (const node of simNodes) {
          if (layoutMode === 'topology') {
            node.x = Math.max(40, Math.min(width - 40, node.x ?? width / 2));
            node.y = Math.max(52, Math.min(height - 40, node.y ?? height / 2));
          }
        }
        setRenderNodes([...simNodes]);
        setRenderLinks([...simLinks]);
      });
    };

    simulation.on('tick', schedulePaint);
    simRef.current = simulation;

    // Warm start slightly for snappy first frame
    simulation.tick(10);
    schedulePaint();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      simulation.stop();
    };
  }, [visibleNodes, visibleLinks, projectedCoords, width, height, layoutMode, resetTick, fallbackProject]);

  // Pointer drag handlers for interactive d3-force node repositioning
  const handlePointerMoveAt = useCallback(
    (clientX: number, clientY: number) => {
      const dragId = draggingNodeIdRef.current;
      if (!dragId || !svgRef.current) return;
      const rect = svgRef.current.getBoundingClientRect();
      const x = Math.max(24, Math.min(width - 24, clientX - rect.left));
      const y = Math.max(24, Math.min(height - 24, clientY - rect.top));
      const target = nodesRef.current.find((n) => n.id === dragId);
      if (target) {
        target.fx = x;
        target.fy = y;
      }
    },
    [width, height]
  );

  const handlePointerUp = useCallback(() => {
    const dragId = draggingNodeIdRef.current;
    if (!dragId) return;
    draggingNodeIdRef.current = null;
    const target = nodesRef.current.find((n) => n.id === dragId);
    if (target && layoutMode === 'geo') {
      // Gently release back toward geographic anchor in geo mode; stay pinned in topology mode if dragged
      target.fx = null;
      target.fy = null;
    }
    simRef.current?.alphaTarget(0);
  }, [layoutMode]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (draggingNodeIdRef.current) {
        handlePointerMoveAt(e.clientX, e.clientY);
      }
    };
    const onUp = () => {
      if (draggingNodeIdRef.current) {
        handlePointerUp();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [handlePointerMoveAt, handlePointerUp]);

  const handlePointerDown = (e: React.PointerEvent, node: FlowGraphNode) => {
    e.stopPropagation();
    draggingNodeIdRef.current = node.id;
    node.fx = node.x;
    node.fy = node.y;
    simRef.current?.alphaTarget(0.28).restart();
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    handlePointerMoveAt(e.clientX, e.clientY);
  };

  const handleResetPins = () => {
    for (const n of nodesRef.current) {
      n.fx = null;
      n.fy = null;
    }
    setResetTick((t) => t + 1);
  };

  // Connected neighbor set for clean hover/selection spotlighting
  const activeFocusId = hoveredNodeId || selectedNodeId;
  const connectedIds = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set<string>([activeFocusId]);
    for (const l of renderLinks) {
      const s = typeof l.source === 'string' ? l.source : l.source.id;
      const t = typeof l.target === 'string' ? l.target : l.target.id;
      if (s === activeFocusId) set.add(t);
      if (t === activeFocusId) set.add(s);
    }
    return set;
  }, [activeFocusId, renderLinks]);

  const isEmpty = renderNodes.length === 0;

  return (
    <div
      className={`absolute inset-0 z-10 overflow-hidden select-none ${
        layoutMode === 'topology'
          ? 'bg-slate-950/82 backdrop-blur-[2px]'
          : hasBaseMap
          ? 'bg-slate-950/28 pointer-events-none'
          : 'bg-[#080D18]'
      }`}
    >
      {/* Top Overlay Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-950/90 border border-slate-700/80 text-xs shadow-lg">
          <button
            type="button"
            onClick={() => onChangeLayoutMode('geo')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
              layoutMode === 'geo'
                ? 'bg-[#5869E8] text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
            title="Anchor d3-force nodes to live Google Map geographic coordinates"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Geo-Anchored
          </button>
          <button
            type="button"
            onClick={() => onChangeLayoutMode('topology')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap transition-colors ${
              layoutMode === 'topology'
                ? 'bg-[#5869E8] text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
            title="Relax nodes into a drag-interactive supply chain force graph"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Force Topology
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleBottlenecksOnly}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors shadow-lg ${
              bottlenecksOnly
                ? 'bg-red-600/90 border-red-400/70 text-white'
                : 'bg-slate-950/90 border-slate-700/80 text-slate-200 hover:text-white'
            }`}
          >
            {bottlenecksOnly ? 'Showing Bottlenecks Only' : 'Bottlenecks Only'}
          </button>
          <button
            type="button"
            onClick={handleResetPins}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/90 border border-slate-700/80 text-slate-200 hover:text-white text-xs font-medium whitespace-nowrap shadow-lg"
            title="Reset node positions and re-run force layout"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Main D3-Force SVG Layer */}
      <svg
        ref={svgRef}
        width={width}
        height={height}
        viewBox={`0 0 ${Math.max(1, width)} ${Math.max(1, height)}`}
        className={`w-full h-full ${layoutMode === 'topology' || !hasBaseMap ? 'pointer-events-auto' : 'pointer-events-none'}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => onSelectNode(null)}
        aria-label="Supply chain resource flow force graph"
      >
        <defs>
          <marker id="rf-arrow-shortage" viewBox="0 -5 10 10" refX="12" refY="0" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,-4L9,0L0,4Z" fill="#EF4444" />
          </marker>
          <marker id="rf-arrow-strained" viewBox="0 -5 10 10" refX="12" refY="0" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,-4L9,0L0,4Z" fill="#F59E0B" />
          </marker>
          <marker id="rf-arrow-nominal" viewBox="0 -5 10 10" refX="12" refY="0" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,-4L9,0L0,4Z" fill="#06B6D4" />
          </marker>
        </defs>

        {/* Subtle tactical coordinate grid when base map tiles are unavailable or in topology mode */}
        {(!hasBaseMap || layoutMode === 'topology') && (
          <g opacity="0.16" stroke="#64748B" strokeWidth="1">
            {Array.from({ length: Math.ceil(width / 80) }, (_, i) => (
              <line key={`vg-${i}`} x1={i * 80} y1={0} x2={i * 80} y2={height} />
            ))}
            {Array.from({ length: Math.ceil(height / 80) }, (_, i) => (
              <line key={`hg-${i}`} x1={0} y1={i * 80} x2={width} y2={i * 80} />
            ))}
          </g>
        )}

        {/* Geo anchor tethers (shows exact map coordinate when force collision separates clustered nodes) */}
        {layoutMode === 'geo' &&
          renderNodes.map((n) => {
            const x = n.x ?? n.anchorX;
            const y = n.y ?? n.anchorY;
            const dist = Math.hypot(x - n.anchorX, y - n.anchorY);
            if (dist < 10) return null;
            return (
              <g key={`tether-${n.id}`} opacity="0.55">
                <line
                  x1={n.anchorX}
                  y1={n.anchorY}
                  x2={x}
                  y2={y}
                  stroke="#94A3B8"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <circle cx={n.anchorX} cy={n.anchorY} r="2.5" fill="#94A3B8" />
              </g>
            );
          })}

        {/* Directed Supply Flow Edges (Warehouse -> Relief Request) */}
        <g>
          {renderLinks.map((link) => {
            const src = typeof link.source === 'string' ? null : link.source;
            const tgt = typeof link.target === 'string' ? null : link.target;
            if (!src || !tgt || src.x === undefined || src.y === undefined || tgt.x === undefined || tgt.y === undefined) {
              return null;
            }

            const isHighlighted =
              !connectedIds || (connectedIds.has(src.id) && connectedIds.has(tgt.id));
            const dx = tgt.x - src.x;
            const dy = tgt.y - src.y;
            const dist = Math.hypot(dx, dy) || 1;

            // Curve slightly so bidirectional/nearby links stay visually legible
            const midX = (src.x + tgt.x) / 2 - (dy / dist) * Math.min(28, dist * 0.14);
            const midY = (src.y + tgt.y) / 2 + (dx / dist) * Math.min(28, dist * 0.14);

            // Trim end point to land cleanly on target node perimeter
            const ratioEnd = Math.max(0, (dist - tgt.radius - 4) / dist);
            const endX = src.x + dx * ratioEnd;
            const endY = src.y + dy * ratioEnd;

            const strokeWidth = Math.max(1.8, Math.min(6.5, 1.5 + Math.log10(link.requestedUnits + 10) * 1.4));
            const strokeColor =
              link.status === 'SHORTAGE' ? '#EF4444' : link.status === 'STRAINED' ? '#F59E0B' : '#06B6D4';
            const markerUrl =
              link.status === 'SHORTAGE'
                ? 'url(#rf-arrow-shortage)'
                : link.status === 'STRAINED'
                ? 'url(#rf-arrow-strained)'
                : 'url(#rf-arrow-nominal)';

            return (
              <g key={link.id} opacity={isHighlighted ? 0.92 : 0.18}>
                <path
                  d={`M ${src.x} ${src.y} Q ${midX} ${midY} ${endX} ${endY}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeDasharray={link.status === 'SHORTAGE' ? '7 5' : link.activeDispatch ? '10 4' : undefined}
                  markerEnd={markerUrl}
                >
                  {!reducedMotion && (link.status === 'SHORTAGE' || link.activeDispatch) && (
                    <animate
                      attributeName="stroke-dashoffset"
                      from="24"
                      to="0"
                      dur={link.status === 'SHORTAGE' ? '1.3s' : '1.8s'}
                      repeatCount="indefinite"
                    />
                  )}
                </path>
                {/* Edge volume / deficit callout on bottleneck or focused links */}
                {(link.status === 'SHORTAGE' || (connectedIds && isHighlighted)) && dist > 64 && (
                  <g transform={`translate(${midX}, ${midY})`}>
                    <rect
                      x="-36"
                      y="-10"
                      width="72"
                      height="19"
                      rx="4"
                      fill="#0B1220"
                      fillOpacity="0.92"
                      stroke={strokeColor}
                      strokeWidth="1"
                    />
                    <text
                      textAnchor="middle"
                      y="3"
                      fill={link.status === 'SHORTAGE' ? '#FCA5A5' : '#E2E8F0'}
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      {link.deficitUnits > 0
                        ? `-${link.deficitUnits.toLocaleString()} short`
                        : `${link.requestedUnits.toLocaleString()} u`}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {/* Force-Directed Warehouse & Relief Request Nodes */}
        <g>
          {renderNodes.map((node) => {
            const x = node.x ?? node.anchorX;
            const y = node.y ?? node.anchorY;
            const palette = SEVERITY_COLORS[node.severity];
            const isSelected = selectedNodeId === node.id;
            const isDimmed = connectedIds !== null && !connectedIds.has(node.id);
            const pressurePct = node.warehouseSummary
              ? Math.min(999, Math.round(node.warehouseSummary.pressureRatio * 100))
              : 0;

            return (
              <g
                key={node.id}
                transform={`translate(${x}, ${y})`}
                opacity={isDimmed ? 0.25 : 1}
                className="cursor-grab active:cursor-grabbing pointer-events-auto"
                onPointerDown={(e) => handlePointerDown(e, node)}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectNode(node);
                }}
              >
                {/* Outer shortage stress halo ring (non-pulsing, clear geometric hierarchy) */}
                {node.kind === 'warehouse' && node.severity !== 'NOMINAL' && (
                  <circle
                    r={node.radius + 7}
                    fill="none"
                    stroke={palette.stroke}
                    strokeWidth={node.severity === 'SHORTAGE' ? 2 : 1.5}
                    strokeDasharray={node.severity === 'SHORTAGE' ? '4 3' : undefined}
                    opacity="0.85"
                  />
                )}

                {isSelected && (
                  <circle
                    r={node.radius + 11}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                    opacity="0.95"
                  />
                )}

                {node.kind === 'warehouse' ? (
                  <>
                    {/* Rounded square depot node */}
                    <rect
                      x={-node.radius}
                      y={-node.radius}
                      width={node.radius * 2}
                      height={node.radius * 2}
                      rx="6"
                      fill="#0F172A"
                      stroke={palette.stroke}
                      strokeWidth={isSelected ? 3 : 2.2}
                    />
                    <rect
                      x={-node.radius + 3}
                      y={-node.radius + 3}
                      width={node.radius * 2 - 6}
                      height={node.radius * 2 - 6}
                      rx="4"
                      fill={palette.fill}
                      fillOpacity="0.28"
                    />
                    <text
                      textAnchor="middle"
                      y="-1"
                      fill="#FFFFFF"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="700"
                    >
                      {pressurePct > 0 ? `${Math.min(pressurePct, 999)}%` : 'OK'}
                    </text>
                    <text
                      textAnchor="middle"
                      y="10"
                      fill={palette.text}
                      fontSize="8"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                    >
                      DEPOT
                    </text>
                  </>
                ) : (
                  <>
                    {/* Circular relief request demand node */}
                    <circle
                      r={node.radius}
                      fill="#1E1B4B"
                      stroke={node.severity === 'SHORTAGE' ? '#EF4444' : '#818CF8'}
                      strokeWidth={isSelected ? 2.8 : 2}
                    />
                    <text
                      textAnchor="middle"
                      y="3.5"
                      fill="#FFFFFF"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="700"
                    >
                      R
                    </text>
                  </>
                )}

                {/* Crisp high-contrast label plate below node */}
                <g transform={`translate(0, ${node.radius + 13})`}>
                  <rect
                    x="-62"
                    y="-9"
                    width="124"
                    height="17"
                    rx="3"
                    fill="#080D18"
                    fillOpacity="0.88"
                    stroke={isSelected ? '#FFFFFF' : '#334155'}
                    strokeWidth="0.8"
                  />
                  <text
                    textAnchor="middle"
                    y="3"
                    fill="#F1F5F9"
                    fontSize="10"
                    fontFamily="DM Sans, system-ui, sans-serif"
                    fontWeight="600"
                  >
                    {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                  </text>
                </g>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Empty State when no warehouses or requests match active filters */}
      {isEmpty && (
        <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-auto">
          <div className="max-w-sm text-center rounded-xl border border-slate-700 bg-slate-950/92 p-5 space-y-2">
            <WarehouseIcon className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-white">
              {bottlenecksOnly ? 'No Active Supply Bottlenecks Detected' : 'No Geospatial Supply Nodes Available'}
            </div>
            <p className="text-xs text-slate-400">
              {bottlenecksOnly
                ? 'All matched warehouses currently cover projected active relief requests within safety thresholds.'
                : 'Add warehouses with valid coordinates or reset the resource filter to visualize supply chain flows.'}
            </p>
            {bottlenecksOnly && (
              <button
                type="button"
                onClick={onToggleBottlenecksOnly}
                className="mt-1 px-3 py-1.5 rounded-lg bg-[#5869E8] text-white text-xs font-medium"
              >
                Show All Supply Flows
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact Bottom-Left Legend (clean unboxed text with explicit semantic labels) */}
      <div className="absolute bottom-3 left-3 z-20 px-3 py-2 rounded-lg bg-slate-950/90 border border-slate-700/80 text-[11px] text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1 pointer-events-auto tabular-nums">
        <span className="flex items-center gap-1.5 font-medium text-red-300">
          <span className="w-2.5 h-2.5 rounded-xs bg-red-500 inline-block" />
          Shortage ({analysis.metrics.shortageWarehouses})
        </span>
        <span className="flex items-center gap-1.5 font-medium text-amber-300">
          <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
          Strained ({analysis.metrics.strainedWarehouses})
        </span>
        <span className="flex items-center gap-1.5 font-medium text-emerald-300">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" />
          Nominal
        </span>
        <span className="text-slate-500" aria-hidden="true">·</span>
        <span className="text-slate-300">
          Drag nodes to inspect · Click depot or request for gap breakdown
        </span>
      </div>
    </div>
  );
};

interface ResourceFlowInspectorProps {
  analysis: ResourceFlowAnalysis;
  selectedNode: FlowGraphNode | null;
  onSelectNodeId: (nodeId: string | null) => void;
  onNavigate?: (view: string) => void;
}

export const ResourceFlowInspector: React.FC<ResourceFlowInspectorProps> = ({
  analysis,
  selectedNode,
  onSelectNodeId,
  onNavigate,
}) => {
  const { metrics, warehouseSummaries } = analysis;

  return (
    <div className="space-y-4">
      {/* Bottleneck Overview Metrics (clean 2x2 tabular grid, single elevation) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/85 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            Supply Bottleneck Monitor
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {analysis.activeRequests.length} active reqs
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Shortage Depots</div>
            <div
              className={`text-lg font-semibold font-mono ${
                metrics.shortageWarehouses > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {metrics.shortageWarehouses}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Projected Deficit</div>
            <div
              className={`text-lg font-semibold font-mono ${
                metrics.totalDeficitUnits > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {metrics.totalDeficitUnits.toLocaleString()}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Demand Coverage</div>
            <div
              className={`text-lg font-semibold font-mono ${
                metrics.coveragePct < 75
                  ? 'text-red-600 dark:text-red-400'
                  : metrics.coveragePct < 95
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {metrics.coveragePct}%
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Demand</div>
            <div className="text-lg font-semibold font-mono text-slate-900 dark:text-white">
              {metrics.totalDemandedUnits.toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Selected Node Detailed Shortage Breakdown */}
      {selectedNode && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {selectedNode.kind === 'warehouse' ? 'Warehouse Bottleneck Detail' : 'Relief Request Demand'}
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {selectedNode.label}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                <span
                  className={`font-semibold ${
                    selectedNode.severity === 'SHORTAGE'
                      ? 'text-red-600 dark:text-red-400'
                      : selectedNode.severity === 'STRAINED'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selectedNode.severity}
                </span>
                {' · '}
                {selectedNode.sublabel}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectNodeId(null)}
              className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
            >
              Clear
            </button>
          </div>

          {selectedNode.kind === 'warehouse' && selectedNode.warehouseSummary && (
            <>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {selectedNode.warehouseSummary.reason}
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto tabular-nums">
                {selectedNode.warehouseSummary.categoryGaps.length === 0 ? (
                  <div className="text-slate-500">No active demand mapped to this depot.</div>
                ) : (
                  selectedNode.warehouseSummary.categoryGaps.map((gap) => (
                    <div
                      key={gap.category}
                      className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {gap.label}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Avail {gap.available.toLocaleString()} · Need {gap.demanded.toLocaleString()}
                        </div>
                      </div>
                      <div
                        className={`font-mono font-semibold shrink-0 ${
                          gap.deficit > 0
                            ? 'text-red-600 dark:text-red-400'
                            : gap.available - gap.demanded < gap.minStock
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {gap.deficit > 0
                          ? `-${gap.deficit.toLocaleString()} ${gap.unit}`
                          : `+${(gap.available - gap.demanded).toLocaleString()} ${gap.unit}`}
                      </div>
                    </div>
                  ))
                )}
              </div>
              {onNavigate && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium text-center"
                  >
                    Replenish Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('allocations')}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#5869E8] text-white hover:bg-[#4758D6] font-medium text-center"
                  >
                    Rebalance
                  </button>
                </div>
              )}
            </>
          )}

          {selectedNode.kind === 'request' && selectedNode.request && (
            <div className="space-y-1.5 max-h-48 overflow-y-auto tabular-nums">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedNode.request.peopleAffected.toLocaleString()} affected · Urgency:{' '}
                {selectedNode.request.urgency} · Status: {selectedNode.request.status.replace(/_/g, ' ')}
              </div>
              {selectedNode.request.items.map((it, idx) => {
                const rem = Math.max(0, it.quantity - (it.fulfilledQuantity || 0));
                return (
                  <div
                    key={`${it.category}-${idx}`}
                    className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                  >
                    <span className="text-slate-700 dark:text-slate-200 truncate pr-2">{it.itemName}</span>
                    <span className="font-mono text-slate-900 dark:text-slate-100 shrink-0">
                      {rem.toLocaleString()} / {it.quantity.toLocaleString()} {it.unit}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Ranked Warehouse Shortage Watchlist */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/85 p-4 space-y-2.5 max-h-[300px] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            Warehouse Bottleneck Watchlist
          </div>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {warehouseSummaries.length} depots
          </span>
        </div>

        {warehouseSummaries.length === 0 ? (
          <div className="text-xs text-slate-500">No warehouses match the current resource filter.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {warehouseSummaries.map((ws) => {
              const nodeId = `wh:${ws.warehouse.id}`;
              const isSelected = selectedNode?.id === nodeId;
              return (
                <button
                  key={ws.warehouse.id}
                  type="button"
                  onClick={() => onSelectNodeId(isSelected ? null : nodeId)}
                  className={`w-full text-left py-2.5 px-2 -mx-2 rounded-lg transition-colors space-y-1 ${
                    isSelected
                      ? 'bg-[#5869E8]/10 dark:bg-[#6D7CFF]/15'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {ws.warehouse.name}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        ws.severity === 'SHORTAGE'
                          ? 'text-red-600 dark:text-red-400'
                          : ws.severity === 'STRAINED'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {ws.severity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="truncate">{ws.reason}</span>
                    <span className="font-mono shrink-0 flex items-center gap-0.5 text-slate-600 dark:text-slate-300">
                      {ws.servedRequestIds.length} req
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
