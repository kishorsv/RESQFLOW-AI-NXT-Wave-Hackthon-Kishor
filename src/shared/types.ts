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

export type WarehouseStatus =
  | 'operational'
  | 'limited'
  | 'temporarily_closed'
  | 'temporarily_unavailable'
  | 'closed'
  | 'under_maintenance'
  | 'unknown';

export type WarehouseType =
  | 'central_hub'
  | 'regional_depot'
  | 'medical_cold_chain'
  | 'forward_staging'
  | 'mobile_unit'
  | 'ngo_partner';

export type StockAlertLevel = 'NORMAL' | 'LOW' | 'CRITICAL' | 'OUT_OF_STOCK';

export type MovementType =
  | 'inbound'
  | 'outbound'
  | 'transfer'
  | 'reservation'
  | 'release'
  | 'adjustment'
  | 'damage'
  | 'expiry'
  | 'return'
  | 'reconciliation';

export type VehicleStatus =
  | 'available'
  | 'assigned'
  | 'loading'
  | 'dispatched'
  | 'in_transit'
  | 'en_route'
  | 'delivering'
  | 'returning'
  | 'delayed'
  | 'completed'
  | 'maintenance'
  | 'unavailable';

export type VehicleType =
  | 'heavy_truck'
  | 'light_van'
  | 'ambulance'
  | 'relief_truck'
  | 'cargo_truck'
  | 'pickup'
  | 'rescue_vehicle'
  | 'water_tanker'
  | 'bus'
  | 'utility_vehicle'
  | 'motorcycle'
  | 'boat'
  | 'rescue_boat'
  | 'helicopter'
  | '4x4_utility'
  | 'other';

export type DispatchStatus =
  | 'dispatch_created'
  | 'vehicle_assigned'
  | 'loading'
  | 'departed'
  | 'in_transit'
  | 'arrived'
  | 'delivered'
  | 'delivery_failed'
  | 'cancelled'
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'LOADING'
  | 'DISPATCHED'
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'DELIVERING'
  | 'DELIVERED'
  | 'PARTIALLY_DELIVERED'
  | 'COMPLETED'
  | 'FAILED'
  | 'DELAYED'
  | 'RETURNING'
  | 'CANCELLED';

export type DriverStatus = 'Available' | 'Assigned' | 'On Duty' | 'Off Duty' | 'Unavailable';

export type AllocationPriorityLevel = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT' | 'CRITICAL';

export type RouteStatus =
  | 'ROUTE_AVAILABLE'
  | 'ROUTE_UNAVAILABLE'
  | 'ROUTE_STALE'
  | 'ROUTE_REQUIRES_REVIEW';

export type RouteRiskBand = 'UNKNOWN' | 'LOW' | 'MODERATE' | 'HIGH' | 'BLOCKED';

export type EtaStatus = 'ON_TIME' | 'AT_RISK' | 'DELAYED' | 'UNKNOWN';

export type DeliveryStatus =
  | 'PENDING'
  | 'DELIVERED'
  | 'PARTIALLY_DELIVERED'
  | 'FAILED'
  | 'RETURNED';

export type TrackingStatus = 'LIVE_GPS' | 'STALE' | 'UNAVAILABLE' | 'SIMULATED_DEMO';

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

export type SeverityLevelNumber = 1 | 2 | 3 | 4 | 5;

export interface DuplicateMatch {
  duplicateIncidentId: string;
  title: string;
  type: IncidentType;
  status: IncidentStatus;
  distanceKm: number;
  timeDiffMinutes: number;
  similarityFactors: string[];
  likelihood: 'low' | 'medium' | 'high';
  recommendation: string;
}

export interface IncidentReportRecord {
  id: string;
  incidentId: string;
  reporterName: string;
  reporterRole: UserRole;
  sourceType: 'citizen' | 'field_responder' | 'agency' | 'sensor' | 'command_desk';
  summary: string;
  peopleAffectedUpdate?: number;
  vulnerablePopulationUpdate?: number;
  severitySuggestion?: Severity;
  evidenceUrls: string[];
  lat?: number;
  lng?: number;
  mode: DataMode;
  createdAt: string;
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  type: IncidentType;
  severity: Severity;
  severityLevel?: SeverityLevelNumber;
  status: IncidentStatus;
  lat: number;
  lng: number;
  address: string;
  region: string;
  district?: string;
  state?: string;
  country?: string;
  reportedAt: string;
  incidentStartTime?: string;
  source: string;
  sourceType?: 'citizen' | 'field_responder' | 'agency' | 'sensor' | 'command_desk';
  reporter: string;
  peopleAffected: number;
  familiesAffected?: number;
  vulnerablePopulation: number;
  estimatedImpactAreaKm2: number;
  infrastructureAffected?: string[];
  immediateNeeds: string[];
  evidenceUrls: string[];
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  rejectedReason?: string;
  riskScore: number | null;
  riskBand?: RiskBand | null;
  priorityScore: number | null;
  assignedOrgId: string;
  assignedTeam: string;
  mode: DataMode;
  ownerId: string;
  possibleDuplicateOf?: string[];
  duplicateMatches?: DuplicateMatch[];
  coordinateWarnings?: string[];
  notes: { id: string; text: string; author: string; createdAt: string }[];
  history: IncidentHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export type WeatherFreshnessCode = 'FRESH' | 'STALE' | 'UNAVAILABLE' | 'INVALID';

export interface WeatherRiskResult {
  hazardType: 'flood' | 'heat' | 'wind' | 'storm' | 'general';
  score: number | null;
  level: RiskBand | 'INSUFFICIENT_DATA';
  ruleVersion: string;
  triggeredRules: string[];
  unavailableFactors: string[];
  evidence: string[];
  explanation: string;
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
  windGustKmh?: number | null;
  windDirectionDeg: number | null;
  humidityPct: number | null;
  pressureHpa?: number | null;
  weatherCode?: number | null;
  condition: string;
  severeTriggers: string[];
  riskClassification: RiskBand;
  explanation: string;
  dataTimestamp: string;
  fetchTimestamp: string;
  freshnessLimitSeconds: number;
  freshnessStatus: FreshnessStatus;
  freshnessCode?: WeatherFreshnessCode;
  cacheAgeSeconds?: number;
  dataQuality?: 'valid' | 'partial' | 'invalid' | 'unavailable';
  unavailableNotice?: string;
  weatherRisk?: WeatherRiskResult;
  forecastSummary: { time: string; tempC: number | null; precipMm: number | null; windKmh: number | null; precipProbPct?: number | null }[];
  dailyForecast?: { date: string; tempMaxC: number | null; tempMinC: number | null; precipSumMm: number | null; windMaxKmh: number | null }[];
}

export interface RiskFactorValue {
  key: string;
  label: string;
  rawValue: number | string | null;
  normalizedScore: number | null;
  weight: number;
  missing: boolean;
  source?: string;
}

export type RiskAssessmentStatus = 'COMPLETE' | 'PARTIAL' | 'INSUFFICIENT_DATA';

export interface RiskChangeComparison {
  previousAssessmentId: string | null;
  previousScore: number | null;
  currentScore: number | null;
  scoreDelta: number | null;
  previousBand: RiskBand | null;
  currentBand: RiskBand | null;
  bandChanged: boolean;
  criticalThresholdCrossed: boolean;
  significantJump: boolean;
  confidenceDeteriorated: boolean;
  changeDrivers: string[];
}

export interface RiskAssessment {
  id: string;
  incidentId: string;
  incidentTitle: string;
  calculationVersion: string;
  ruleVersion?: string;
  overallScore: number | null;
  band: RiskBand | 'Insufficient Data';
  assessmentStatus?: RiskAssessmentStatus;
  dataCompletenessPct?: number;
  severityRisk?: number | null;
  environmentalRisk: number | null;
  humanImpactRisk: number | null;
  vulnerabilityRisk?: number | null;
  infrastructureRisk: number | null;
  supplyRisk: number | null;
  accessRisk: number | null;
  factors: RiskFactorValue[];
  missingFactors: string[];
  incompleteDataWarning: boolean;
  confidenceScore: number;
  assessmentSource?: 'manual' | 'auto_reassessment' | 'incident_creation' | 'weather_update' | 'report_update';
  assessor?: string;
  weatherObservationId?: string;
  previousAssessmentId?: string | null;
  riskChange?: RiskChangeComparison | null;
  aiBriefingId?: string | null;
  sourceIds: string[];
  explanation: string;
  mode: DataMode;
  createdAt: string;
}

export type AlertStatus = 'TRIGGERED' | 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface AlertRecord {
  id: string;
  dedupKey: string;
  incidentId?: string;
  incidentTitle?: string;
  alertType:
    | 'risk_high_threshold'
    | 'risk_critical_threshold'
    | 'risk_significant_increase'
    | 'weather_threshold_crossed'
    | 'incident_severity_increased'
    | 'weather_provider_degraded'
    | 'incomplete_risk_assessment'
    | 'manual_verification_required'
    | 'inventory_low_stock'
    | 'inventory_critical_stock'
    | 'inventory_out_of_stock'
    | 'new_relief_request'
    | 'unfulfilled_demand'
    | 'reservation_conflict'
    | 'inventory_expiring_supply'
    | 'inventory_expired_supply'
    | 'incoming_supply_delayed'
    | 'warehouse_unavailable'
    | 'stock_discrepancy';
  warehouseId?: string;
  warehouseName?: string;
  itemId?: string;
  itemName?: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  status: AlertStatus;
  title: string;
  message: string;
  triggerFactor: string;
  previousValue?: string | number | null;
  currentValue?: string | number | null;
  source: string;
  cooldownMinutes: number;
  acknowledgedBy?: string | null;
  acknowledgedAt?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface AIRiskBriefing {
  id: string;
  incident_id: string;
  assessment_id: string;
  summary: string;
  risk_drivers: string[];
  potential_escalation: string[];
  recommended_actions: string[];
  verification_required: string[];
  missing_information: string[];
  evidence_references: string[];
  uncertainty: string;
  generated_at: string;
  model: string;
  requires_human_review: true;
  mode: DataMode;
}

export interface ReassessmentJobRecord {
  id: string;
  incidentId: string;
  reason: string;
  actor: string;
  status: 'queued' | 'running' | 'completed' | 'superseded' | 'failed';
  attempts: number;
  assessmentId?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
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
  requestingOrg?: string;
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
  deliveryDeadline?: string | null;
  items: RequestItem[];
  notes: string;
  status: ReliefStatus;
  verificationStatus: 'unverified' | 'verified';
  fulfillmentStatus?: 'unfulfilled' | 'partially_fulfilled' | 'fulfilled';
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
  warehouseType?: WarehouseType;
  location: string;
  region: string;
  district?: string;
  state?: string;
  country?: string;
  lat: number;
  lng: number;
  orgId: string;
  managerName?: string;
  capacityUnits: number;
  usedUnits: number;
  status: WarehouseStatus;
  contact: string;
  operatingHours: string;
  accessibility: 'high' | 'moderate' | 'restricted';
  supportedResponseTypes?: IncidentType[];
  active?: boolean;
  lastVerified: string;
  mode: DataMode;
  createdAt?: string;
  updatedAt: string;
}

export interface InventoryCatalogItem {
  id: string;
  sku: string;
  name: string;
  category: ResourceCategory;
  categoryGroup:
    | 'Food & Nutrition'
    | 'Water & Hydration'
    | 'Medical & Healthcare'
    | 'Shelter & Protection'
    | 'Clothing'
    | 'Rescue Equipment'
    | 'Infrastructure & Utilities'
    | 'Other';
  description: string;
  unit: string;
  minStock: number;
  criticalStock: number;
  reorderQty: number;
  storageRequirements: string;
  expiryTracking: boolean;
  supplier: string;
  active: boolean;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBatch {
  id: string;
  stockId: string;
  warehouseId: string;
  itemId?: string;
  sku: string;
  itemName: string;
  lotNumber: string;
  quantity: number;
  receivedDate: string;
  expiryDate: string | null;
  qualityStatus: 'good' | 'quarantined' | 'damaged' | 'expired';
  storageRequirements: string;
  batchLocation: string;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryStock {
  id: string;
  itemId?: string;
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
  criticalStock?: number;
  reorderThreshold: number;
  stockStatus?: StockAlertLevel;
  version: number;
  mode: DataMode;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  idempotencyKey?: string;
  stockId: string;
  itemId?: string;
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
  orgId?: string;
  mode: DataMode;
  createdAt: string;
}

export type ReservationStatus =
  | 'Requested'
  | 'Reserved'
  | 'Partially Reserved'
  | 'Allocated'
  | 'Dispatched'
  | 'Delivered'
  | 'Reservation Released'
  | 'Expired'
  | 'Cancelled';

export interface StockReservation {
  id: string;
  requestId?: string | null;
  incidentId?: string | null;
  warehouseId: string;
  warehouseName: string;
  stockId: string;
  itemId?: string;
  sku: string;
  itemName: string;
  category: ResourceCategory;
  unit: string;
  requestedQty: number;
  reservedQty: number;
  status: ReservationStatus;
  expiresAt: string;
  orgId: string;
  reservedBy: string;
  notes?: string;
  auditHistory: { timestamp: string; actor: string; action: string; detail: string }[];
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export type IncomingSupplyStatus =
  | 'Pending'
  | 'Approved'
  | 'In Transit'
  | 'Partially Received'
  | 'Received'
  | 'Verified'
  | 'Delayed'
  | 'Cancelled';

export interface IncomingSupplyItem {
  itemId?: string;
  sku: string;
  itemName: string;
  category: ResourceCategory;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  damagedQty: number;
  lotNumber?: string;
  expiryDate?: string | null;
}

export interface IncomingSupplyOrder {
  id: string;
  supplier: string;
  warehouseId: string;
  warehouseName: string;
  trackingReference: string;
  expectedArrival: string;
  actualArrival: string | null;
  status: IncomingSupplyStatus;
  verificationStatus: 'unverified' | 'verified' | 'discrepancy';
  items: IncomingSupplyItem[];
  discrepancyNotes?: string;
  orgId: string;
  createdBy: string;
  verifiedBy?: string | null;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface ReplenishmentRecommendation {
  stockId: string;
  itemName: string;
  sku: string;
  category: ResourceCategory;
  warehouseId: string;
  warehouseName: string;
  currentAvailable: number;
  minThreshold: number;
  criticalThreshold: number;
  alertLevel: StockAlertLevel;
  averageDailyDemand: number | null;
  averageDemandLabel: string;
  incomingSupplyQty: number;
  recommendedReplenishmentQty: number;
  reason: string;
  priority: Severity;
  timestamp: string;
}

export interface WarehouseMatchRecommendation {
  warehouseId: string;
  warehouseName: string;
  warehouseStatus: WarehouseStatus;
  accessibility: Warehouse['accessibility'];
  resourceName: string;
  category: ResourceCategory;
  availableQty: number;
  requestedQty: number;
  fulfillableQty: number;
  shortageQty: number;
  estimatedDistanceKm: number | null;
  score: number;
  incompleteData: boolean;
  reason: string;
}

export interface AllocationPriorityResult {
  score: number;
  band: AllocationPriorityLevel;
  reasoning: string[];
  evidence: string[];
  missingInformation: string[];
  fairnessAgingBoost: number;
  waitingHours: number;
  timestamp: string;
  scoreVersion: string;
}

export interface AllocationAlternative {
  warehouseId: string;
  warehouseName: string;
  warehouseStatus: WarehouseStatus;
  fulfillableQty: number;
  distanceKm: number;
  estimatedDurationMin: number | null;
  hasAvailableVehicle: boolean;
  score: number;
  reason: string;
}

export interface AllocationLineItem {
  warehouseId: string;
  warehouseName: string;
  stockId: string;
  sku?: string;
  itemName: string;
  category: ResourceCategory;
  quantity: number;
  unit: string;
  distanceKm: number;
  estimatedEtaMin: number | null;
  candidateScore: number;
  expiryRiskNote?: string | null;
}

export interface Allocation {
  id: string;
  requestId: string;
  incidentId: string;
  status: 'proposed' | 'approved' | 'rejected' | 'reserved' | 'dispatched' | 'completed';
  splitAllocation: boolean;
  items: AllocationLineItem[];
  unmetItems: { category: ResourceCategory; itemName: string; quantity: number; unit: string }[];
  fulfillmentPct?: number;
  recommendedVehicleId: string | null;
  totalDistanceKm: number;
  estimatedDurationMin: number | null;
  routeProvider: string;
  roadConditionsNotice: string;
  explanation: string;
  constraints: string[];
  warnings: string[];
  alternatives?: AllocationAlternative[];
  priorityResult?: AllocationPriorityResult;
  reservationIds?: string[];
  dataFreshness?: FreshnessStatus;
  fairnessNotes?: string[];
  confidence: number;
  requiresApproval: true;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface VehicleHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  previousStatus?: VehicleStatus;
  newStatus?: VehicleStatus;
  dispatchId?: string | null;
  note?: string;
}

export interface Vehicle {
  id: string;
  registrationNumber?: string;
  callsign: string;
  name?: string;
  vehicleType: VehicleType;
  orgId: string;
  warehouseId: string;
  capacityKg: number;
  capacityUnits: number;
  capacityUnit?: string;
  status: VehicleStatus;
  driverId?: string | null;
  driverTeam: string;
  driverContact?: string;
  fuelPct?: number | null;
  maintenanceStatus?: 'operational' | 'due_soon' | 'in_maintenance' | 'out_of_service';
  equipment?: string[];
  lastServiceDate?: string | null;
  lat: number | null;
  lng: number | null;
  lastLocationAt: string | null;
  gpsSource: 'authorized_device' | 'last_known' | 'simulated_demo' | 'unavailable';
  assignedDispatchId: string | null;
  history?: VehicleHistoryEntry[];
  mode: DataMode;
  createdAt?: string;
  updatedAt: string;
}

export interface Driver {
  id: string;
  name: string;
  contact: string;
  contactMasked: string;
  orgId: string;
  status: DriverStatus;
  assignedVehicleId: string | null;
  assignedDispatchId: string | null;
  certifications: string[];
  lastKnownLat: number | null;
  lastKnownLng: number | null;
  lastLocationAt: string | null;
  assignmentHistory: {
    id: string;
    timestamp: string;
    action: string;
    vehicleId?: string | null;
    dispatchId?: string | null;
    actor: string;
  }[];
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface RouteHazardReport {
  id: string;
  type: 'closure' | 'flood' | 'landslide' | 'bridge_damage' | 'severe_weather' | 'debris' | 'other';
  severity: Severity;
  lat: number;
  lng: number;
  radiusKm: number;
  description: string;
  source: string;
  verified: boolean;
  reportedBy: string;
  active: boolean;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface RouteRiskAssessment {
  riskBand: RouteRiskBand;
  hazards: {
    id: string;
    type: string;
    severity: string;
    description: string;
    distanceFromRouteKm: number;
    source: string;
    verified: boolean;
  }[];
  source: string;
  sourceTimestamp: string;
  confidence: number | null;
  missingInformation: string[];
  lastVerificationTime: string | null;
  safetyNotice: string;
}

export interface RouteAlternativeSummary {
  id: string;
  label: string;
  distanceKm: number;
  durationMin: number | null;
  deltaDistanceKm: number;
  deltaDurationMin: number | null;
  geometry: { lat: number; lng: number }[];
  riskBand: RouteRiskBand;
  hazardsCount: number;
  selectionReason: string;
}

export interface RouteResult {
  id: string;
  provider: 'osrm' | 'google_routes_v2' | 'openrouteservice' | 'haversine_fallback' | 'unavailable';
  routeStatus?: RouteStatus;
  origin: { lat: number; lng: number; label: string };
  destination: { lat: number; lng: number; label: string };
  waypoints: { lat: number; lng: number; label: string; order: number; etaMin?: number }[];
  vehicleType?: VehicleType;
  distanceKm: number;
  durationMin: number | null;
  geometry: { lat: number; lng: number }[];
  instructions: string[];
  roadConditionsNotice: string;
  alternativesCount: number;
  alternatives?: RouteAlternativeSummary[];
  riskAssessment?: RouteRiskAssessment;
  timestamp: string;
  expiresAt?: string;
  cacheHit?: boolean;
  freshnessStatus: FreshnessStatus;
}

export interface DispatchItemRecord {
  stockId: string;
  sku?: string;
  itemName: string;
  category: ResourceCategory;
  quantity: number;
  deliveredQty: number;
  damagedQty: number;
  unit: string;
  warehouseId: string;
  warehouseName: string;
}

export interface DispatchPlan {
  id: string;
  requestId: string;
  incidentId: string;
  allocationId: string | null;
  priorityLevel: AllocationPriorityLevel;
  warehouseId: string;
  warehouseName: string;
  vehicleId: string | null;
  vehicleCallsign: string | null;
  driverId: string | null;
  driverName: string | null;
  items: DispatchItemRecord[];
  totalUnits: number;
  estimatedWeightKg: number;
  vehicleCapacityOk: boolean;
  capacityWarning: string | null;
  route: RouteResult | null;
  routeRisk: RouteRiskAssessment | null;
  deliveryDeadline: string | null;
  estimatedArrivalAt: string | null;
  etaStatus: EtaStatus;
  feasibilityWarnings: string[];
  readyForApproval: boolean;
  mode: DataMode;
  createdAt: string;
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
  driverId?: string | null;
  driverName?: string | null;
  priorityLevel?: AllocationPriorityLevel;
  destinationName: string;
  destinationLat: number;
  destinationLng: number;
  items?: DispatchItemRecord[];
  reservationIds?: string[];
  status: DispatchStatus;
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  approvedBy?: string | null;
  approvedAt?: string | null;
  rejectedBy?: string | null;
  rejectionReason?: string | null;
  deliveryDeadline?: string | null;
  initialEtaMin?: number | null;
  currentEtaMin?: number | null;
  etaStatus?: EtaStatus;
  etaHistory?: { timestamp: string; etaMin: number | null; etaStatus: EtaStatus; reason: string }[];
  actualDepartureAt?: string | null;
  actualArrivalAt?: string | null;
  deliveredAt?: string | null;
  route: RouteResult | null;
  routeRisk?: RouteRiskAssessment | null;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt?: string | null;
  trackingStatus?: TrackingStatus;
  gpsLabel: string;
  locationHistory?: { lat: number; lng: number; timestamp: string; source: string; speedKmh?: number | null }[];
  deliveryConfirmationId?: string | null;
  events: { id: string; status: DispatchStatus; note: string; actor: string; timestamp: string }[];
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryItemRecord {
  stockId: string;
  sku?: string;
  itemName: string;
  category: ResourceCategory;
  dispatchedQty: number;
  deliveredQty: number;
  damagedQty: number;
  remainingQty: number;
  unit: string;
}

export interface DeliveryConfirmation {
  id: string;
  dispatchId: string;
  requestId: string;
  incidentId: string;
  allocationId: string;
  warehouseId: string;
  items: DeliveryItemRecord[];
  status: DeliveryStatus;
  recipientName: string;
  recipientOrg: string;
  recipientRole?: string;
  notes: string;
  proofRef?: string | null;
  confirmedBy: string;
  confirmedAt: string;
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  discrepancyNotes?: string | null;
  mode: DataMode;
  createdAt: string;
  updatedAt: string;
}

export interface LogisticsAIAdvisory {
  id: string;
  summary: string;
  recommended_action: string;
  allocation_explanation: string;
  warehouse_comparison: string[];
  route_comparison: string[];
  risks: string[];
  constraints: string[];
  missing_data: string[];
  evidence_references: string[];
  confidence: number | null;
  model_used: string;
  requires_human_approval: true;
  timestamp: string;
  mode: DataMode;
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
