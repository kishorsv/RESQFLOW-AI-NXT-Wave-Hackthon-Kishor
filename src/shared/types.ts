// Shared Domain Types & Contracts for RESQFLOW AI

export type DataMode = 'operational' | 'demo';

export type UserRole =
  | 'super_admin'
  | 'emergency_commander'
  | 'logistics_manager'
  | 'warehouse_operator'
  | 'field_responder'
  | 'analyst'
  | 'citizen_reporter';

export type IncidentType =
  | 'flood'
  | 'flash_flood'
  | 'landslide'
  | 'cyclone'
  | 'severe_storm'
  | 'heatwave'
  | 'wildfire'
  | 'earthquake'
  | 'infrastructure_failure'
  | 'water_shortage'
  | 'power_failure'
  | 'chemical_incident'
  | 'other';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type IncidentStatus =
  | 'reported'
  | 'under_review'
  | 'verified'
  | 'active'
  | 'escalated'
  | 'contained'
  | 'resolved'
  | 'archived';

export type ReliefStatus =
  | 'submitted'
  | 'verified'
  | 'prioritized'
  | 'allocated'
  | 'approved'
  | 'dispatched'
  | 'delivered'
  | 'closed';

export type ResourceCategory =
  | 'drinking_water'
  | 'food'
  | 'medical_kits'
  | 'medicines'
  | 'shelter'
  | 'blankets'
  | 'clothing'
  | 'hygiene_kits'
  | 'rescue_equipment'
  | 'fuel'
  | 'power_equipment'
  | 'communication_equipment'
  | 'transportation'
  | 'other';

export type WarehouseStatus = 'operational' | 'limited' | 'temporarily_closed' | 'unknown';

export type MovementType =
  | 'inbound'
  | 'outbound'
  | 'transfer'
  | 'reservation'
  | 'release'
  | 'adjustment'
  | 'damage'
  | 'expiry'
  | 'reconciliation';

export type VehicleStatus =
  | 'available'
  | 'assigned'
  | 'loading'
  | 'dispatched'
  | 'in_transit'
  | 'delayed'
  | 'completed'
  | 'unavailable';

export type DispatchStatus =
  | 'dispatch_created'
  | 'vehicle_assigned'
  | 'loading'
  | 'departed'
  | 'in_transit'
  | 'arrived'
  | 'delivered'
  | 'delivery_failed'
  | 'cancelled';

export type RiskBand = 'Low' | 'Guarded' | 'Elevated' | 'High' | 'Critical';

export type FreshnessStatus = 'fresh' | 'delayed' | 'stale' | 'missing' | 'outage' | 'partial';

export type RealtimeConnectionState = 'LIVE' | 'CONNECTING' | 'RECONNECTING' | 'DEGRADED' | 'OFFLINE';

export type AgentType =
  | 'risk_intelligence'
  | 'priority'
  | 'resource'
  | 'allocation'
  | 'route'
  | 'demand_forecast'
  | 'situation_report'
  | 'coordination';

export interface Organization {
  id: string;
  name: string;
  type: 'command_center' | 'government' | 'ngo' | 'logistics' | 'medical';
  region: string;
  contactEmail: string;
  activeMembers: number;
  createdAt: string;
}

export interface IncidentHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action: string;
  note?: string;
  previousStatus?: IncidentStatus;
  newStatus?: IncidentStatus;
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  type: IncidentType;
  severity: Severity;
  status: IncidentStatus;
  lat: number;
  lng: number;
  address: string;
  region: string;
  reportedAt: string;
  source: string;
  reporter: string;
  peopleAffected: number;
  vulnerablePopulation: number;
  estimatedImpactAreaKm2: number;
  immediateNeeds: string[];
  evidenceUrls: string[];
  verificationStatus: 'unverified' | 'pending' | 'verified';
  riskScore: number | null;
  priorityScore: number | null;
  assignedOrgId: string;
  assignedTeam: string;
  mode: DataMode;
  ownerId: string;
  possibleDuplicateOf?: string[];
  notes: { id: string; text: string; author: string; createdAt: string }[];
  history: IncidentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface WeatherObservation {
  id: string;
  provider: string;
  sourceType: 'live_api' | 'cached_fallback';
  locationName: string;
  lat: number;
  lng: number;
  temperatureC: number | null;
  feelsLikeC: number | null;
  rainfallMm: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  humidityPct: number | null;
  condition: string;
  severeTriggers: string[];
  riskClassification: RiskBand;
  explanation: string;
  dataTimestamp: string;
  fetchTimestamp: string;
  freshnessLimitSeconds: number;
  freshnessStatus: FreshnessStatus;
  forecastSummary: { time: string; tempC: number; precipMm: number; windKmh: number }[];
}

export interface RiskFactorValue {
  key: string;
  label: string;
  rawValue: number | string | null;
  normalizedScore: number | null;
  weight: number;
  missing: boolean;
}

export interface RiskAssessment {
  id: string;
  incidentId: string;
  incidentTitle: string;
  calculationVersion: string;
  overallScore: number;
  band: RiskBand;
  environmentalRisk: number;
  humanImpactRisk: number;
  infrastructureRisk: number;
  supplyRisk: number;
  accessRisk: number;
  factors: RiskFactorValue[];
  missingFactors: string[];
  incompleteDataWarning: boolean;
  confidenceScore: number;
  weatherObservationId?: string;
  sourceIds: string[];
  explanation: string;
  mode: DataMode;
  createdAt: string;
}

export interface PredictionRecord {
  id: string;
  predictionType: 'escalation' | 'resource_shortage' | 'demand_growth' | 'warehouse_depletion' | 'delivery_delay';
  targetId: string;
  targetName: string;
  forecastHorizonHours: number;
  modelVersion: string;
  methodology: string;
  inputFeatures: Record<string, number | string>;
  predictionSummary: string;
  projectedValue: number;
  unit: string;
  uncertaintyNote: string;
  actualOutcome?: string | null;
  mode: DataMode;
  createdAt: string;
}

export interface RequestItem {
  category: ResourceCategory;
  itemName: string;
  quantity: number;
  fulfilledQuantity: number;
  unit: string;
}

export interface PriorityBreakdown {
  severityScore: number;
  needScore: number;
  vulnerabilityScore: number;
  urgencyScore: number;
  accessScore: number;
  weights: { S: number; N: number; V: number; U: number; A: number };
  algorithmicScore: number;
  algorithmicCategory: Severity;
  calculationVersion: string;
  missingInformation: string[];
  override?: {
    previousCategory: Severity;
    newCategory: Severity;
    reason: string;
    userId: string;
    timestamp: string;
  };
}

export interface ReliefRequest {
  id: string;
  incidentId: string;
  orgId: string;
  requesterRole: UserRole;
  requesterName: string;
  contactMasked: string;
  locationName: string;
  lat: number;
  lng: number;
  peopleAffected: number;
  familiesAffected: number;
  vulnerableGroups: string[];
  urgency: Severity;
  items: RequestItem[];
  notes: string;
  status: ReliefStatus;
  verificationStatus: 'unverified' | 'verified';
  priorityScore: number;
  priorityCategory: Severity;
  priorityBreakdown: PriorityBreakdown;
  mode: DataMode;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface Warehouse {
  id: string;
  name: string;
  location: string;
  region: string;
  lat: number;
  lng: number;
  orgId: string;
  capacityUnits: number;
  usedUnits: number;
  status: WarehouseStatus;
  contact: string;
  operatingHours: string;
  accessibility: 'high' | 'moderate' | 'restricted';
  lastVerified: string;
  mode: DataMode;
  updatedAt: string;
}

export interface InventoryStock {
  id: string;
  warehouseId: string;
  sku: string;
  itemName: string;
  category: ResourceCategory;
  unit: string;
  totalQty: number;
  availableQty: number;
  reservedQty: number;
  inTransitQty: number;
  damagedQty: number;
  expiredQty: number;
  minStock: number;
  reorderThreshold: number;
  version: number;
  mode: DataMode;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  idempotencyKey?: string;
  stockId: string;
  warehouseId: string;
  itemName: string;
  type: MovementType;
  quantity: number;
  previousAvailable: number;
  newAvailable: number;
  reason: string;
  referenceId?: string;
  actor: string;
  role: UserRole;
  mode: DataMode;
  createdAt: string;
}

export interface AllocationLineItem {
  warehouseId: string;
  warehouseName: string;
  stockId: string;
  itemName: string;
  category: ResourceCategory;
  quantity: number;
  unit: string;
  distanceKm: number;
  estimatedEtaMin: number | null;
  candidateScore: number;
}

export interface Allocation {
  id: string;
  requestId: string;
  incidentId: string;
  status: 'proposed' | 'approved' | 'rejected' | 'reserved' | 'dispatched' | 'completed';
  splitAllocation: boolean;
  items: AllocationLineItem[];
  unmetItems: { category: ResourceCategory; itemName: string; quantity: number; unit: string }[];
  recommendedVehicleId: string | null;
  totalDistanceKm: number;
  estimatedDurationMin: number | null;
  routeProvider: string;
  roadConditionsNotice: string;
  explanation: string;
  constraints: string[];
  warnings: string[];
  confidence: number;
  requiresApproval: true;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface Vehicle {
  id: string;
  callsign: string;
  vehicleType: 'heavy_truck' | 'light_van' | 'ambulance' | 'rescue_boat' | 'helicopter' | '4x4_utility';
  orgId: string;
  warehouseId: string;
  capacityKg: number;
  capacityUnits: number;
  status: VehicleStatus;
  driverTeam: string;
  lat: number | null;
  lng: number | null;
  lastLocationAt: string | null;
  gpsSource: 'authorized_device' | 'last_known' | 'simulated_demo' | 'unavailable';
  assignedDispatchId: string | null;
  mode: DataMode;
  updatedAt: string;
}

export interface RouteResult {
  id: string;
  provider: 'osrm' | 'google_routes_v2' | 'haversine_fallback';
  origin: { lat: number; lng: number; label: string };
  destination: { lat: number; lng: number; label: string };
  waypoints: { lat: number; lng: number; label: string; order: number; etaMin?: number }[];
  distanceKm: number;
  durationMin: number | null;
  geometry: { lat: number; lng: number }[];
  instructions: string[];
  roadConditionsNotice: string;
  alternativesCount: number;
  timestamp: string;
  freshnessStatus: FreshnessStatus;
}

export interface Dispatch {
  id: string;
  allocationId: string;
  requestId: string;
  incidentId: string;
  warehouseId: string;
  warehouseName: string;
  vehicleId: string;
  vehicleCallsign: string;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  status: DispatchStatus;
  route: RouteResult | null;
  currentLat: number | null;
  currentLng: number | null;
  gpsLabel: string;
  events: { id: string; status: DispatchStatus; note: string; actor: string; timestamp: string }[];
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  dedupKey: string;
  userId: string;
  orgId: string;
  eventType: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  read: boolean;
  channel: 'in_app' | 'email';
  mode: DataMode;
  createdAt: string;
}

export interface StructuredAIAgentOutput {
  task_id: string;
  agent_type: AgentType;
  model_used: string;
  status: 'completed' | 'failed';
  summary: string;
  recommendations: {
    title: string;
    action: string;
    priority: Severity;
    rationale: string;
  }[];
  evidence: string[];
  source_ids: string[];
  missing_information: string[];
  uncertainty: {
    level: 'low' | 'medium' | 'high';
    notes: string;
  };
  confidence: number | null;
  created_at: string;
  requires_approval: true;
  mode: DataMode;
}

export interface SystemEvent {
  event_id: string;
  event_type: string;
  organization_id: string;
  entity_id: string;
  timestamp: string;
  version: number;
  source: string;
  mode: DataMode;
  payload: Record<string, unknown>;
  correlation_id: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  orgId: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  mode: DataMode;
}

export interface IntegrationHealth {
  id: string;
  name: string;
  provider: string;
  status: 'healthy' | 'degraded' | 'offline' | 'unconfigured';
  lastSuccessAt: string | null;
  lastError: string | null;
  latencyMs: number | null;
  freshnessLimitSeconds: number;
  notes: string;
}
