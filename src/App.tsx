import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  Box,
  Building2,
  Compass,
  Cpu,
  Flame,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  Radio,
  Route as RouteIcon,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Truck,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { apiRequest, setApiActor, useOfflineSync, useRealtimeEvents } from './lib/api';
import { OfflineSyncPanel } from './components/OfflineSyncPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  auth,
  signInWithGoogleWorkspace,
  signOutGoogle,
  subscribeWorkspaceToken,
  testFirestoreConnection,
} from './lib/firebase';
import type {
  AlertRecord,
  Allocation,
  AppNotification,
  DataMode,
  Dispatch,
  Incident,
  IntegrationHealth,
  InventoryStock,
  ReliefRequest,
  StockMovement,
  StructuredAIAgentOutput,
  UserRole,
  Vehicle,
  Warehouse,
} from './shared/types';
import { AICommandCenterView } from './components/views/AICommandCenterView';
import { AIIntelligenceView } from './components/views/AIIntelligenceView';
import { AgentCenterView } from './components/views/AgentCenterView';
import { AllocationView } from './components/views/AllocationView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { EmergencyMapView } from './components/views/EmergencyMapView';
import { IncidentsView } from './components/views/IncidentsView';
import { LogisticsDispatchView } from './components/views/LogisticsDispatchView';
import { AdminOrgSettingsView, NotificationsView } from './components/views/NotificationsAdminView';
import { OverviewView } from './components/views/OverviewView';
import { ReliefRequestsView } from './components/views/ReliefRequestsView';
import { RiskIntelligenceView } from './components/views/RiskIntelligenceView';
import { Tactical3DTwinView } from './components/views/Tactical3DTwinView';
import { WarehousesInventoryView } from './components/views/WarehousesInventoryView';
import { WorkspaceHubView } from './components/views/WorkspaceHubView';

interface NavItem {
  id: string;
  label: string;
  group: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Command Overview', group: 'Operations', icon: LayoutDashboard },
  { id: 'map', label: 'Live Emergency Map', group: 'Operations', icon: MapIcon },
  { id: 'tactical-3d', label: '3D Tactical Twin', group: 'Operations', icon: Compass },
  { id: 'incidents', label: 'Incidents', group: 'Operations', icon: ShieldAlert },
  { id: 'risk', label: 'Risk & Weather Intel', group: 'Operations', icon: Gauge },
  { id: 'relief', label: 'Relief Requests', group: 'Supply Chain', icon: Flame },
  { id: 'warehouses', label: 'Warehouses', group: 'Supply Chain', icon: WarehouseIcon },
  { id: 'inventory', label: 'Inventory Ledger', group: 'Supply Chain', icon: Box },
  { id: 'allocations', label: 'Resource Allocation', group: 'Supply Chain', icon: Sparkles },
  { id: 'routes', label: 'Route Optimization', group: 'Logistics', icon: RouteIcon },
  { id: 'vehicles', label: 'Fleet Vehicles', group: 'Logistics', icon: Truck },
  { id: 'dispatches', label: 'Active Dispatches', group: 'Logistics', icon: Activity },
  { id: 'ai-command', label: 'AI Command Center', group: 'Intelligence', icon: Shield },
  { id: 'ai-copilot', label: 'AI Copilot & Voice', group: 'Intelligence', icon: Bot },
  { id: 'agents', label: 'Agent & Media Studio', group: 'Intelligence', icon: Cpu },
  { id: 'workspace', label: 'Google Workspace Hub', group: 'Collaboration', icon: FolderKanban },
  { id: 'analytics', label: 'Analytics & CSV', group: 'Collaboration', icon: BarChart3 },
  { id: 'notifications', label: 'Alerts & Notifications', group: 'Governance', icon: Bell },
  { id: 'organizations', label: 'Organizations', group: 'Governance', icon: Building2 },
  { id: 'admin', label: 'Admin & Health', group: 'Governance', icon: Shield },
  { id: 'settings', label: 'System Settings', group: 'Governance', icon: Settings },
];

export default function App() {
  const [activeView, setActiveView] = useState<string>('overview');
  const [selectedAISessionId, setSelectedAISessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<DataMode>('demo');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [role, setRole] = useState<UserRole>('emergency_commander');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Firebase Auth & Workspace Token State
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Tier 2 GMP Demo Key Quota Exceeded Banner
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(
    () => Boolean(window.__gmpQuotaExceeded)
  );

  // Operational Store Snapshots
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [requests, setRequests] = useState<ReliefRequest[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [inventory, setInventory] = useState<InventoryStock[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [aiTasks, setAiTasks] = useState<StructuredAIAgentOutput[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [integrations, setIntegrations] = useState<IntegrationHealth[]>([]);

  // Apply Dark/Light theme class to html root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Listen for Tier 1 GMP quota events
  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Firebase auth observer & startup connectivity check
  useEffect(() => {
    testFirestoreConnection().catch(() => {});
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
    });
    const unsubToken = subscribeWorkspaceToken((tok) => {
      setHasWorkspaceToken(Boolean(tok));
    });
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  // Sync RBAC API headers whenever user or selected role changes
  useEffect(() => {
    setApiActor({
      uid: fbUser?.uid || 'cmd-local-01',
      name: fbUser?.displayName || 'Command Operator',
      email: fbUser?.email || 'operator@resqflow.local',
      role,
      orgId: 'org-central-cmd',
    });
  }, [fbUser, role]);

  const fetchAllData = useCallback(async () => {
    try {
      const [inc, req, wh, inv, alloc, veh, dsp, notif, alrt, tasks, an, health] = await Promise.all([
        apiRequest<{ incidents: Incident[] }>(`/incidents?mode=${mode}`),
        apiRequest<{ requests: ReliefRequest[] }>(`/relief-requests?mode=${mode}`),
        apiRequest<{ warehouses: Warehouse[] }>(`/warehouses?mode=${mode}`),
        apiRequest<{ inventory: InventoryStock[]; movements: StockMovement[] }>(`/inventory?mode=${mode}`),
        apiRequest<{ allocations: Allocation[] }>(`/allocations?mode=${mode}`),
        apiRequest<{ vehicles: Vehicle[] }>(`/vehicles?mode=${mode}`),
        apiRequest<{ dispatches: Dispatch[] }>(`/dispatches?mode=${mode}`),
        apiRequest<{ notifications: AppNotification[] }>(`/notifications?mode=${mode}`),
        apiRequest<{ alerts: AlertRecord[] }>(`/alerts?mode=${mode}`),
        apiRequest<{ tasks: StructuredAIAgentOutput[] }>(`/ai/tasks?mode=${mode}`),
        apiRequest(`/analytics/overview?mode=${mode}`),
        apiRequest<{ integrations: IntegrationHealth[] }>('/health/integrations'),
      ]);
      setIncidents(inc.incidents);
      setRequests(req.requests);
      setWarehouses(wh.warehouses);
      setInventory(inv.inventory);
      setMovements(inv.movements);
      setAllocations(alloc.allocations);
      setVehicles(veh.vehicles);
      setDispatches(dsp.dispatches);
      setNotifications(notif.notifications);
      setAlerts(alrt.alerts);
      setAiTasks(tasks.tasks);
      setAnalytics(an);
      setIntegrations(health.integrations);
    } catch (err) {
      console.error('Failed to refresh operational state:', err);
    }
  }, [mode]);

  // Targeted Phase 4 slice refresh so stock/warehouse real-time events do not refetch the entire dashboard
  const refreshInventorySlice = useCallback(async () => {
    try {
      const [wh, inv, req, alrt, notif] = await Promise.all([
        apiRequest<{ warehouses: Warehouse[] }>(`/warehouses?mode=${mode}`),
        apiRequest<{ inventory: InventoryStock[]; movements: StockMovement[] }>(`/inventory?mode=${mode}`),
        apiRequest<{ requests: ReliefRequest[] }>(`/relief-requests?mode=${mode}`),
        apiRequest<{ alerts: AlertRecord[] }>(`/alerts?mode=${mode}`),
        apiRequest<{ notifications: AppNotification[] }>(`/notifications?mode=${mode}`),
      ]);
      setWarehouses(wh.warehouses);
      setInventory(inv.inventory);
      setMovements(inv.movements);
      setRequests(req.requests);
      setAlerts(alrt.alerts);
      setNotifications(notif.notifications);
    } catch (err) {
      console.error('Failed to refresh inventory real-time slice:', err);
    }
  }, [mode]);

  // Targeted Phase 5 logistics slice refresh for allocation/fleet/route/dispatch/delivery real-time events
  const refreshLogisticsSlice = useCallback(async () => {
    try {
      const [alloc, veh, dsp, req, inv, alrt, notif] = await Promise.all([
        apiRequest<{ allocations: Allocation[] }>(`/allocations?mode=${mode}`),
        apiRequest<{ vehicles: Vehicle[] }>(`/vehicles?mode=${mode}`),
        apiRequest<{ dispatches: Dispatch[] }>(`/dispatches?mode=${mode}`),
        apiRequest<{ requests: ReliefRequest[] }>(`/relief-requests?mode=${mode}`),
        apiRequest<{ inventory: InventoryStock[]; movements: StockMovement[] }>(`/inventory?mode=${mode}`),
        apiRequest<{ alerts: AlertRecord[] }>(`/alerts?mode=${mode}`),
        apiRequest<{ notifications: AppNotification[] }>(`/notifications?mode=${mode}`),
      ]);
      setAllocations(alloc.allocations);
      setVehicles(veh.vehicles);
      setDispatches(dsp.dispatches);
      setRequests(req.requests);
      setInventory(inv.inventory);
      setMovements(inv.movements);
      setAlerts(alrt.alerts);
      setNotifications(notif.notifications);
    } catch (err) {
      console.error('Failed to refresh logistics real-time slice:', err);
    }
  }, [mode]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  // Real-time WebSocket event pipeline with targeted state refresh
  const { connectionState, recentEvents } = useRealtimeEvents((ev) => {
    if (ev.mode !== mode) return;
    if (ev.event_type.startsWith('inventory.') || ev.event_type.startsWith('warehouse.')) {
      refreshInventorySlice();
    } else if (
      ev.event_type.startsWith('dispatch.') ||
      ev.event_type.startsWith('allocation.') ||
      ev.event_type.startsWith('delivery.') ||
      ev.event_type.startsWith('fleet.') ||
      ev.event_type.startsWith('route.') ||
      ev.event_type.startsWith('vehicle.')
    ) {
      refreshLogisticsSlice();
    } else {
      fetchAllData();
    }
  });

  // Persistent Offline Action Queue auto-sync lifecycle
  const offlineSync = useOfflineSync(
    (result) => {
      if (result.syncedCount > 0) {
        fetchAllData();
      }
    },
    connectionState
  );

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogleWorkspace(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In cancelled or blocked.');
    }
  };

  const activeAlertCount = alerts.filter((a) => a.status !== 'RESOLVED').length;
  const unreadAlerts = Math.max(activeAlertCount, notifications.filter((n) => !n.read).length);
  const groups = Array.from(new Set(NAV_ITEMS.map((i) => i.group)));

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div>
          <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500 inline-block" />
            RESQFLOW AI
          </div>
          <div className="text-[10px] font-mono text-slate-500 uppercase tracking-wider">
            Command &amp; Logistics OS
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden text-slate-400 hover:text-slate-200"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {groups.map((grp) => (
          <div key={grp} className="space-y-1">
            <div className="px-2.5 text-[10px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
              {grp}
            </div>
            {NAV_ITEMS.filter((n) => n.group === grp).map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveView(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadAlerts > 0 && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-red-600 text-white tabular-nums">
                      {unreadAlerts}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 space-y-1">
        <div className="flex items-center justify-between">
          <span>Role:</span>
          <span className="text-slate-800 dark:text-slate-200 uppercase truncate max-w-[130px]">
            {role.replace(/_/g, ' ')}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Workspace OAuth:</span>
          <span className={hasWorkspaceToken ? 'text-emerald-500' : 'text-slate-400'}>
            {hasWorkspaceToken ? 'ACTIVE' : 'SIGN IN'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Tier 2 Google Maps Demo Key Quota Exceeded Sticky Banner */}
      {mapsQuotaExceeded && (
        <div className="sticky top-0 z-50 bg-amber-600 text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Google Maps Demo Key quota exceeded or restricted — Interactive Coordinate Fallback is active. Attach a billing-enabled Google Maps API key to restore full map tiles.
          </div>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            className="underline text-white/90 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Honest Demo Mode Isolation Banner */}
      {mode === 'demo' && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-[11px] font-mono text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
          <span>DEMO DATA — NOT LIVE OPERATIONAL INFORMATION · Isolated sandbox dataset active</span>
          <button
            type="button"
            onClick={() => setMode('operational')}
            className="underline font-semibold hover:text-amber-600 dark:hover:text-amber-200"
          >
            Switch to Operational Mode
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90">
          {renderSidebarContent()}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full">
              {renderSidebarContent()}
            </div>
            <div className="flex-1 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Command Bar */}
          <header className="h-14 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs px-4 flex items-center justify-between gap-3 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-xs font-mono">
                <Radio
                  className={`w-3.5 h-3.5 ${
                    connectionState === 'LIVE'
                      ? 'text-emerald-500'
                      : connectionState === 'OFFLINE'
                      ? 'text-red-500'
                      : 'text-amber-500'
                  }`}
                />
                <span
                  className={
                    connectionState === 'LIVE'
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-amber-600 dark:text-amber-400 font-semibold'
                  }
                >
                  {connectionState}
                </span>
              </div>
              <div className="hidden sm:flex items-center rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setMode('demo')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    mode === 'demo'
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Demo
                </button>
                <button
                  type="button"
                  onClick={() => setMode('operational')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    mode === 'operational'
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  Operational
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <OfflineSyncPanel
                queuedActions={offlineSync.queuedActions}
                isSyncing={offlineSync.isSyncing}
                isOffline={offlineSync.isOffline}
                browserOnline={offlineSync.browserOnline}
                simulatedOffline={offlineSync.simulatedOffline}
                lastSyncResult={offlineSync.lastSyncResult}
                onSyncNow={() => offlineSync.triggerSync(false)}
                onClearLastResult={offlineSync.clearLastSyncResult}
              />

              <PWAInstallButton />

              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-500"
                title="Toggle Light / Dark theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setActiveView('notifications')}
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-500"
                title="Operational alerts"
              >
                <Bell className="w-4 h-4" />
                {unreadAlerts > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-[10px] font-mono text-white flex items-center justify-center">
                    {unreadAlerts}
                  </span>
                )}
              </button>

              {fbUser ? (
                <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
                  <div className="hidden md:block text-right">
                    <div className="text-xs font-medium text-slate-900 dark:text-white leading-tight">
                      {fbUser.displayName || 'Responder'}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate max-w-[140px]">{fbUser.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOutGoogle()}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-red-500"
                    title="Sign out (clears in-memory Workspace token)"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button type="button" onClick={handleGoogleSignIn} className="gsi-material-button">
                  <div className="gsi-material-button-content-wrapper">
                    <span className="gsi-material-button-contents">Sign in with Google</span>
                  </div>
                </button>
              )}
            </div>
          </header>

          {authError && (
            <div className="mx-6 mt-4 p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-600 dark:text-red-300 flex items-center justify-between">
              <span>{authError}</span>
              <button type="button" onClick={() => setAuthError(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Active Command View */}
          <main className="flex-1 p-5 lg:p-6 max-w-[1600px] w-full mx-auto">
            {activeView === 'overview' && (
              <OverviewView
                mode={mode}
                analytics={analytics}
                incidents={incidents}
                notifications={notifications}
                recentEvents={recentEvents}
                integrations={integrations}
                onNavigate={setActiveView}
                onRefresh={fetchAllData}
              />
            )}
            {activeView === 'map' && (
              <EmergencyMapView
                mode={mode}
                incidents={incidents}
                warehouses={warehouses}
                inventory={inventory}
                reliefRequests={requests}
                dispatches={dispatches}
                vehicles={vehicles}
                mapsQuotaExceeded={mapsQuotaExceeded}
                onNavigate={setActiveView}
              />
            )}
            {activeView === 'tactical-3d' && (
              <Tactical3DTwinView
                mode={mode}
                incidents={incidents}
                warehouses={warehouses}
                dispatches={dispatches}
                onOpenIncidents={() => setActiveView('incidents')}
              />
            )}
            {activeView === 'incidents' && (
              <IncidentsView
                mode={mode}
                incidents={incidents}
                onRefresh={fetchAllData}
                onOpenAICommand={(sessionId) => {
                  setSelectedAISessionId(sessionId || null);
                  setActiveView('ai-command');
                }}
              />
            )}
            {activeView === 'risk' && (
              <RiskIntelligenceView mode={mode} incidents={incidents} onRefresh={fetchAllData} />
            )}
            {activeView === 'relief' && (
              <ReliefRequestsView
                mode={mode}
                requests={requests}
                incidents={incidents}
                onRefresh={fetchAllData}
                onNavigate={setActiveView}
              />
            )}
            {(activeView === 'warehouses' || activeView === 'inventory') && (
              <WarehousesInventoryView
                key={activeView}
                mode={mode}
                initialTab={activeView === 'warehouses' ? 'warehouses' : 'inventory'}
                warehouses={warehouses}
                inventory={inventory}
                movements={movements}
                onRefresh={fetchAllData}
                onNavigate={setActiveView}
              />
            )}
            {activeView === 'allocations' && (
              <AllocationView
                mode={mode}
                allocations={allocations}
                requests={requests}
                vehicles={vehicles}
                warehouses={warehouses}
                onRefresh={fetchAllData}
                onNavigate={setActiveView}
              />
            )}
            {(activeView === 'routes' || activeView === 'vehicles' || activeView === 'dispatches') && (
              <LogisticsDispatchView
                key={activeView}
                mode={mode}
                initialTab={activeView}
                warehouses={warehouses}
                incidents={incidents}
                requests={requests}
                allocations={allocations}
                vehicles={vehicles}
                dispatches={dispatches}
                onRefresh={fetchAllData}
              />
            )}
            {activeView === 'ai-command' && (
              <AICommandCenterView
                mode={mode}
                incidents={incidents}
                initialSessionId={selectedAISessionId}
                onRefresh={fetchAllData}
              />
            )}
            {activeView === 'ai-copilot' && <AIIntelligenceView mode={mode} incidents={incidents} />}
            {activeView === 'agents' && (
              <AgentCenterView mode={mode} tasks={aiTasks} onRefresh={fetchAllData} />
            )}
            {activeView === 'workspace' && (
              <WorkspaceHubView
                firebaseUid={fbUser?.uid || null}
                hasWorkspaceToken={hasWorkspaceToken}
                onSignInGoogle={handleGoogleSignIn}
                incidents={incidents}
                requests={requests}
                inventory={inventory}
              />
            )}
            {activeView === 'analytics' && (
              <AnalyticsView
                mode={mode}
                analytics={analytics}
                warehouses={warehouses}
                onNavigate={setActiveView}
              />
            )}
            {activeView === 'notifications' && (
              <NotificationsView
                mode={mode}
                notifications={notifications}
                alerts={alerts}
                onRefresh={fetchAllData}
              />
            )}
            {(activeView === 'organizations' || activeView === 'admin' || activeView === 'settings') && (
              <AdminOrgSettingsView
                mode={mode}
                initialSection={activeView}
                currentRole={role}
                onChangeRole={setRole}
                onChangeMode={setMode}
                theme={theme}
                onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                integrations={integrations}
                onRefresh={fetchAllData}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
