import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  Box,
  Building2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Flame,
  FolderKanban,
  Gauge,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  Radio,
  Route as RouteIcon,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Sun,
  Truck,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import {
  apiRequest,
  setApiActor,
  setSessionToken,
  useOfflineSync,
  useRealtimeEvents,
} from './lib/api';
import {
  buildDashboardPath,
  buildLoginUrl,
  navigateTo,
  parseAppRoute,
  sanitizeReturnPath,
  type ParsedAppRoute,
} from './lib/authRoutes';
import { OfflineSyncPanel } from './components/OfflineSyncPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { BrandMark } from './components/ui/BrandMark';
import { DashboardSkeleton } from './components/ui/DesignPrimitives';
import {
  auth,
  clearGoogleRedirectPending,
  consumeGoogleRedirectResult,
  mapFirebaseAuthError,
  readGoogleRedirectPending,
  signInWithGoogleWorkspace,
  signOutGoogle,
  subscribeWorkspaceToken,
  syncFirestoreUserProfile,
  testFirestoreConnection,
} from './lib/firebase';
import type {
  AlertRecord,
  Allocation,
  AppNotification,
  AuthUserProfile,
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
import { AuthView } from './components/views/AuthView';
import { EmergencyMapView } from './components/views/EmergencyMapView';
import { IncidentsView } from './components/views/IncidentsView';
import { LandingView } from './components/views/LandingView';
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
  group: 'Command' | 'Operations' | 'Intelligence' | 'Management';
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', group: 'Command', icon: LayoutDashboard },
  { id: 'map', label: 'Live Emergency Map', group: 'Command', icon: MapIcon },
  { id: 'tactical-3d', label: '3D Tactical Twin', group: 'Command', icon: Compass },
  { id: 'incidents', label: 'Incidents', group: 'Command', icon: ShieldAlert },
  { id: 'risk', label: 'Risk & Weather Intel', group: 'Command', icon: Gauge },
  { id: 'relief', label: 'Relief Requests', group: 'Operations', icon: Flame },
  { id: 'warehouses', label: 'Warehouses', group: 'Operations', icon: WarehouseIcon },
  { id: 'inventory', label: 'Inventory Ledger', group: 'Operations', icon: Box },
  { id: 'allocations', label: 'Resource Allocation', group: 'Operations', icon: Sparkles },
  { id: 'routes', label: 'Route Optimization', group: 'Operations', icon: RouteIcon },
  { id: 'vehicles', label: 'Fleet Vehicles', group: 'Operations', icon: Truck },
  { id: 'dispatches', label: 'Active Dispatches', group: 'Operations', icon: Activity },
  { id: 'ai-command', label: 'AI Command Center', group: 'Intelligence', icon: Shield },
  { id: 'ai-copilot', label: 'AI Copilot & Voice', group: 'Intelligence', icon: Bot },
  { id: 'agents', label: 'Agent & Media Studio', group: 'Intelligence', icon: Cpu },
  { id: 'workspace', label: 'Google Workspace Hub', group: 'Management', icon: FolderKanban },
  { id: 'analytics', label: 'Analytics & CSV', group: 'Management', icon: BarChart3 },
  { id: 'notifications', label: 'Alerts & Notifications', group: 'Management', icon: Bell },
  { id: 'organizations', label: 'Organizations', group: 'Management', icon: Building2 },
  { id: 'admin', label: 'Admin & Health', group: 'Management', icon: Shield },
  { id: 'settings', label: 'System Settings', group: 'Management', icon: Settings },
];

const AUTH_BROADCAST_CHANNEL = 'resqflow-auth-bus';

function broadcastAuthChange(type: 'SIGNED_IN' | 'SIGNED_OUT' | 'ROLE_UPDATED') {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
      ch.postMessage({ type, at: Date.now() });
      ch.close();
    }
  } catch {
    // BroadcastChannel unavailable in older runtimes
  }
}

export default function App() {
  const [route, setRoute] = useState<ParsedAppRoute>(() => parseAppRoute());
  const [selectedAISessionId, setSelectedAISessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<DataMode>('demo');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window === 'undefined') return 'dark';
    try {
      return localStorage.getItem('resqflow_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);

  // Authoritative Auth & Session State
  const [authUser, setAuthUser] = useState<AuthUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [completingGoogleRedirect, setCompletingGoogleRedirect] = useState<boolean>(() =>
    Boolean(readGoogleRedirectPending())
  );
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const explicitSignOutRef = useRef<boolean>(false);

  // Firebase User & Workspace OAuth Token State
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);

  // Quick-jump search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  // Tier 2 GMP Demo Key Quota Exceeded Banner
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState<boolean>(() =>
    Boolean(window.__gmpQuotaExceeded)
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

  const isAuthenticated = Boolean(authUser);
  const activeView = route.kind === 'dashboard' ? route.view : 'overview';
  const role: UserRole = authUser?.role || 'field_responder';

  const clearOperationalSnapshots = useCallback(() => {
    setIncidents([]);
    setRequests([]);
    setWarehouses([]);
    setInventory([]);
    setMovements([]);
    setAllocations([]);
    setVehicles([]);
    setDispatches([]);
    setNotifications([]);
    setAlerts([]);
    setAiTasks([]);
    setAnalytics(null);
    setIntegrations([]);
    setInitialLoading(true);
  }, []);

  // Listen to History API, hashchange, and custom route change events
  useEffect(() => {
    const syncRoute = () => {
      setRoute(parseAppRoute());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('resqflow-route-change', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('resqflow-route-change', syncRoute);
    };
  }, []);

  // Apply & persist Dark/Light theme class to html root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('resqflow_theme', theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  // Close search popover on outside click or Escape
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Listen for Tier 1 GMP quota events
  useEffect(() => {
    const handler = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Restore server session cleanly on mount and whenever another tab changes auth state
  const verifyServerSession = useCallback(async (): Promise<AuthUserProfile | null> => {
    try {
      const res = await apiRequest<{ authenticated: boolean; user: AuthUserProfile | null }>('/auth/session');
      if (res.authenticated && res.user) {
        setAuthUser(res.user);
        return res.user;
      }
      setAuthUser(null);
      return null;
    } catch {
      setAuthUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    testFirestoreConnection().catch(() => {});

    const exchangeFirebaseUser = async (
      firebaseUser: User,
      idToken: string,
      redirectDestination: string | null
    ): Promise<boolean> => {
      const exchanged = await apiRequest<{
        authenticated: boolean;
        user: AuthUserProfile;
        sessionToken?: string;
      }>('/auth/firebase-exchange', {
        method: 'POST',
        body: { idToken },
      });
      if (!active || !exchanged.authenticated || !exchanged.user) return false;
      await syncFirestoreUserProfile(firebaseUser, exchanged.user.role);
      if (!active) return false;
      setSessionToken(exchanged.sessionToken || null);
      setAuthUser(exchanged.user);
      setRedirectAuthError(null);
      setSessionNotice(null);
      broadcastAuthChange('SIGNED_IN');
      if (redirectDestination) {
        navigateTo(sanitizeReturnPath(redirectDestination, '/dashboard'), { replace: true });
      }
      return true;
    };

    const bootstrapAuth = async () => {
      const pendingRedirect = readGoogleRedirectPending();
      const currentRoute = parseAppRoute();
      const fallbackNext = pendingRedirect?.next || currentRoute.next || '/dashboard';

      try {
        // 1. Always resolve any pending Google OAuth redirect callback first
        const redirectOutcome = await consumeGoogleRedirectResult();
        if (!active) return;

        if (redirectOutcome.status === 'success') {
          clearGoogleRedirectPending();
          try {
            await exchangeFirebaseUser(redirectOutcome.user, redirectOutcome.idToken, fallbackNext);
          } catch (err) {
            if (active) {
              setRedirectAuthError(
                err instanceof Error
                  ? err.message
                  : 'Google sign-in succeeded, but creating your RESQFLOW AI session failed. Please try again.'
              );
            }
          }
          return;
        }

        if (redirectOutcome.status === 'error') {
          clearGoogleRedirectPending();
          setRedirectAuthError(redirectOutcome.error);
          return;
        }

        // 2. Restore existing HttpOnly server session
        const restored = await verifyServerSession();
        if (!active) return;
        if (restored) {
          if (pendingRedirect) {
            clearGoogleRedirectPending();
            navigateTo(sanitizeReturnPath(pendingRedirect.next, '/dashboard'), { replace: true });
          }
          return;
        }

        // 3. Wait for Firebase persisted auth state (handles Safari/Chrome redirect where currentUser populates directly)
        try {
          await auth.authStateReady();
        } catch {
          // ignore
        }
        if (!active) return;

        if (auth.currentUser && !explicitSignOutRef.current) {
          try {
            const idToken = await auth.currentUser.getIdToken();
            const ok = await exchangeFirebaseUser(
              auth.currentUser,
              idToken,
              pendingRedirect ? pendingRedirect.next : null
            );
            clearGoogleRedirectPending();
            if (ok) return;
          } catch (err) {
            if (pendingRedirect && active) {
              setRedirectAuthError(mapFirebaseAuthError(err));
            }
          }
        }

        // 4. User returned from a Google redirect attempt but no credential materialized (cancelled or browser blocked cross-site storage)
        if (pendingRedirect && active) {
          clearGoogleRedirectPending();
          setRedirectAuthError(
            'Google Sign-In did not complete after returning from Google. This happens if sign-in was cancelled or if your browser blocked third-party redirect storage. Click "Sign in with Google" to retry, or sign in with email and password.'
          );
        }
      } finally {
        if (active) {
          setCompletingGoogleRedirect(false);
          setAuthLoading(false);
        }
      }
    };

    void bootstrapAuth();

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
    });
    const unsubToken = subscribeWorkspaceToken((tok) => {
      setHasWorkspaceToken(Boolean(tok));
    });

    // Multi-tab authentication synchronization
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
        channel.onmessage = (evt: MessageEvent<{ type?: string }>) => {
          if (evt.data?.type === 'SIGNED_OUT') {
            setSessionToken(null);
            setAuthUser(null);
            clearOperationalSnapshots();
            setSessionNotice('You were signed out in another tab.');
          } else if (evt.data?.type === 'SIGNED_IN' || evt.data?.type === 'ROLE_UPDATED') {
            void verifyServerSession();
          }
        };
      }
    } catch {
      // ignore
    }

    // Handle 401 session expiration from operational API calls gracefully
    const handleSessionExpired = () => {
      setSessionToken(null);
      setAuthUser(null);
      clearOperationalSnapshots();
      setSessionNotice('Your session has expired. Please sign in again to continue.');
      const currentRoute = parseAppRoute();
      if (currentRoute.kind === 'dashboard') {
        navigateTo(buildLoginUrl(currentRoute.rawPath), { replace: true });
      }
    };

    window.addEventListener('resqflow-session-expired', handleSessionExpired);

    return () => {
      active = false;
      unsubAuth();
      unsubToken();
      window.removeEventListener('resqflow-session-expired', handleSessionExpired);
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [verifyServerSession, clearOperationalSnapshots]);

  // Keep client actor context mirrored strictly for offline optimistic UI metadata
  useEffect(() => {
    if (authUser) {
      setApiActor({
        uid: authUser.uid,
        name: authUser.name,
        email: authUser.email,
        role: authUser.role,
        orgId: authUser.orgId,
      });
    } else {
      setApiActor(null);
    }
  }, [authUser]);

  // Declarative Route Guard: prevent unauthorized access, blank screens, and redirect loops
  useEffect(() => {
    if (authLoading) return;

    if (route.kind === 'dashboard' && !isAuthenticated) {
      navigateTo(buildLoginUrl(route.rawPath), { replace: true });
      return;
    }

    if (
      isAuthenticated &&
      (route.kind === 'login' ||
        route.kind === 'signup' ||
        route.kind === 'forgot-password' ||
        route.kind === 'auth-callback')
    ) {
      const target = sanitizeReturnPath(route.next, '/dashboard');
      navigateTo(target, { replace: true });
    }
  }, [authLoading, isAuthenticated, route]);

  const setActiveView = useCallback((nextView: string) => {
    const targetPath = buildDashboardPath(nextView);
    navigateTo(targetPath);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  const fetchAllData = useCallback(async () => {
    if (!isAuthenticated) return;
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
    } finally {
      setInitialLoading(false);
    }
  }, [isAuthenticated, mode]);

  const refreshInventorySlice = useCallback(async () => {
    if (!isAuthenticated) return;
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
  }, [isAuthenticated, mode]);

  const refreshLogisticsSlice = useCallback(async () => {
    if (!isAuthenticated) return;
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
  }, [isAuthenticated, mode]);

  useEffect(() => {
    if (isAuthenticated) {
      void fetchAllData();
    }
  }, [isAuthenticated, fetchAllData]);

  // Real-time WebSocket event pipeline (strictly gated on active authentication)
  const { connectionState, recentEvents } = useRealtimeEvents((ev) => {
    if (ev.mode !== mode) return;
    if (ev.event_type.startsWith('inventory.') || ev.event_type.startsWith('warehouse.')) {
      void refreshInventorySlice();
    } else if (
      ev.event_type.startsWith('dispatch.') ||
      ev.event_type.startsWith('allocation.') ||
      ev.event_type.startsWith('delivery.') ||
      ev.event_type.startsWith('fleet.') ||
      ev.event_type.startsWith('route.') ||
      ev.event_type.startsWith('vehicle.')
    ) {
      void refreshLogisticsSlice();
    } else {
      void fetchAllData();
    }
  }, isAuthenticated);

  // Persistent Offline Action Queue auto-sync lifecycle (strictly gated on authentication)
  const offlineSync = useOfflineSync(
    (result) => {
      if (result.syncedCount > 0) {
        void fetchAllData();
      }
    },
    connectionState,
    isAuthenticated
  );

  // Handle successful login/signup/Google auth completion
  const handleAuthenticated = useCallback(
    (user: AuthUserProfile, token: string | null, destination: string) => {
      explicitSignOutRef.current = false;
      if (token) {
        setSessionToken(token);
      }
      setAuthUser(user);
      setSessionNotice(null);
      setAuthError(null);
      broadcastAuthChange('SIGNED_IN');
      navigateTo(sanitizeReturnPath(destination, '/dashboard'), { replace: true });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0 });
      }
    },
    []
  );

  // Clean full logout: revoke server session, clear cookie, sign out Firebase, clear local state
  const handleSignOut = useCallback(async () => {
    explicitSignOutRef.current = true;
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Proceed with local cleanup even if server is unreachable
    }
    await signOutGoogle();
    setSessionToken(null);
    setAuthUser(null);
    setAuthError(null);
    setSessionNotice(null);
    clearOperationalSnapshots();
    broadcastAuthChange('SIGNED_OUT');
    navigateTo('/login', { replace: true });
  }, [clearOperationalSnapshots]);

  // Opt-in Google Workspace scope authorization inside WorkspaceHubView
  const handleConnectGoogleWorkspace = useCallback(async () => {
    setAuthError(null);
    try {
      const { user, idToken } = await signInWithGoogleWorkspace(true);
      if (!authUser) {
        const res = await apiRequest<{
          authenticated: boolean;
          user: AuthUserProfile;
          sessionToken?: string;
        }>('/auth/firebase-exchange', {
          method: 'POST',
          body: { idToken },
        });
        await syncFirestoreUserProfile(user, res.user.role);
        setSessionToken(res.sessionToken || null);
        setAuthUser(res.user);
        broadcastAuthChange('SIGNED_IN');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    }
  }, [authUser]);

  // Server-enforced role perspective switching (Super Admin only)
  const handleChangeRole = useCallback(async (nextRole: UserRole) => {
    const res = await apiRequest<{ ok: boolean; user: AuthUserProfile }>('/auth/role', {
      method: 'PATCH',
      body: { role: nextRole },
    });
    setAuthUser(res.user);
    broadcastAuthChange('ROLE_UPDATED');
  }, []);

  const handleEnterCommand = useCallback(
    (targetView?: string) => {
      const targetPath = buildDashboardPath(targetView);
      if (isAuthenticated) {
        navigateTo(targetPath);
      } else {
        navigateTo(buildLoginUrl(targetPath));
      }
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0 });
      }
    },
    [isAuthenticated]
  );

  const handleOpenLogin = useCallback(() => {
    if (isAuthenticated) {
      navigateTo('/dashboard');
    } else {
      navigateTo('/login');
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, [isAuthenticated]);

  const handleReturnLanding = useCallback(() => {
    navigateTo('/');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }, []);

  // Quick-jump filtered results (modules + real incidents + real warehouses)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const navMatches = NAV_ITEMS.filter(
      (n) => n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q)
    )
      .slice(0, 4)
      .map((n) => ({
        id: `nav-${n.id}`,
        title: n.label,
        subtitle: `Module · ${n.group}`,
        targetView: n.id,
      }));
    const incMatches = incidents
      .filter((i) => i.title.toLowerCase().includes(q) || i.region.toLowerCase().includes(q))
      .slice(0, 3)
      .map((i) => ({
        id: `inc-${i.id}`,
        title: i.title,
        subtitle: `Incident · ${i.severity} · ${i.region}`,
        targetView: 'incidents',
      }));
    const whMatches = warehouses
      .filter((w) => w.name.toLowerCase().includes(q) || w.location.toLowerCase().includes(q))
      .slice(0, 3)
      .map((w) => ({
        id: `wh-${w.id}`,
        title: w.name,
        subtitle: `Warehouse · ${w.status}`,
        targetView: 'warehouses',
      }));
    return [...navMatches, ...incMatches, ...whMatches].slice(0, 8);
  }, [searchQuery, incidents, warehouses]);

  // 1. Public Cinematic Homepage (loads immediately without waiting for protected data)
  if (route.kind === 'landing') {
    return (
      <LandingView
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onEnterApp={handleEnterCommand}
        onOpenLogin={handleOpenLogin}
        isSignedIn={isAuthenticated}
        mode={mode}
        connectionState={connectionState}
        liveCounts={{
          incidents: incidents.length,
          warehouses: warehouses.length,
          requests: requests.length,
          dispatches: dispatches.length,
        }}
      />
    );
  }

  // 2. Auth Loading Guard — prevents dashboard flash before auth verification & prevents login flash while session/redirect restores
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#070B14] text-[#F7F9FF] flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4 max-w-xs text-center">
          <BrandMark size={40} />
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#CBD5E1]">
            <Loader2 className="w-4 h-4 animate-spin text-[#7185FF]" />
            <span>
              {completingGoogleRedirect || route.kind === 'auth-callback'
                ? 'Completing Google authentication...'
                : 'Verifying your secure session...'}
            </span>
          </div>
          <p className="text-xs text-[#64748B]">RESQFLOW AI Command Access</p>
        </div>
      </div>
    );
  }

  // 3. Dedicated Auth Routes (/login, /signup, /forgot-password, /reset-password, /auth/callback)
  if (
    route.kind === 'login' ||
    route.kind === 'signup' ||
    route.kind === 'forgot-password' ||
    route.kind === 'reset-password' ||
    route.kind === 'auth-callback'
  ) {
    // If already authenticated (except explicit /reset-password), redirect effect is running; show clean transition state
    if (isAuthenticated && route.kind !== 'reset-password') {
      return (
        <div className="min-h-screen bg-[#070B14] text-[#F7F9FF] flex flex-col items-center justify-center p-6">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#CBD5E1]">
            <Loader2 className="w-4 h-4 animate-spin text-[#7185FF]" />
            <span>Preparing your command center...</span>
          </div>
        </div>
      );
    }

    return (
      <AuthView
        mode={route.kind}
        nextPath={route.next}
        resetToken={route.resetToken}
        sessionNotice={sessionNotice}
        externalError={redirectAuthError}
        onClearSessionNotice={() => setSessionNotice(null)}
        onClearExternalError={() => setRedirectAuthError(null)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  // 4. Protected Dashboard Guard (never render workspace until authenticated)
  if (!isAuthenticated || !authUser) {
    return (
      <div className="min-h-screen bg-[#070B14] text-[#F7F9FF] flex flex-col items-center justify-center p-6">
        <div className="flex items-center gap-2.5 text-sm font-medium text-[#CBD5E1]">
          <Loader2 className="w-4 h-4 animate-spin text-[#7185FF]" />
          <span>Redirecting to sign in...</span>
        </div>
      </div>
    );
  }

  const activeAlertCount = alerts.filter((a) => a.status !== 'RESOLVED').length;
  const unreadAlerts = Math.max(activeAlertCount, notifications.filter((n) => !n.read).length);
  const groups: NavItem['group'][] = ['Command', 'Operations', 'Intelligence', 'Management'];
  const currentNav = NAV_ITEMS.find((n) => n.id === activeView) || NAV_ITEMS[0];

  const renderSidebarContent = (compact: boolean) => (
    <div className="flex flex-col h-full bg-[var(--rf-bg-sidebar)]">
      {/* Brand Lockup */}
      <div className="h-[64px] px-4 border-b border-[var(--rf-border-default)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveView('overview');
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 min-w-0 text-left"
          title="RESQFLOW AI Command Overview"
        >
          <BrandMark size={28} />
          {!compact && (
            <div className="min-w-0">
              <div className="font-[var(--font-display)] text-[15px] font-bold tracking-tight text-[var(--rf-text-primary)] truncate">
                RESQFLOW AI
              </div>
              <div className="text-[11px] text-[var(--rf-text-muted)] truncate">
                Midnight Command
              </div>
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          className="hidden lg:inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)] hover:bg-[var(--rf-surface-hover)] transition-colors shrink-0"
          title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {compact ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)]"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav aria-label="Command Center Navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp} className="space-y-1">
            {!compact && (
              <div className="px-3 pb-1 text-[11px] font-semibold tracking-[0.08em] uppercase text-[var(--rf-text-muted)]">
                {grp}
              </div>
            )}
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
                  title={compact ? item.label : undefined}
                  className={`relative w-full flex items-center ${
                    compact ? 'justify-center px-2' : 'justify-between px-3'
                  } h-[38px] rounded-[10px] text-[13.5px] font-medium transition-all duration-150 ${
                    isActive
                      ? 'bg-[#5869E8]/12 dark:bg-[#6D7CFF]/16 text-[#5869E8] dark:text-white'
                      : 'text-[var(--rf-text-secondary)] hover:bg-[var(--rf-surface-hover)] hover:text-[var(--rf-text-primary)]'
                  }`}
                >
                  {isActive && (
                    <span
                      className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#5869E8] dark:bg-[#6D7CFF]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#5869E8] dark:text-[#8190FF]' : 'text-[var(--rf-text-muted)]'
                      }`}
                    />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </span>
                  {!compact && item.id === 'notifications' && unreadAlerts > 0 && (
                    <span className="font-mono text-[11px] font-semibold text-[#E5465D] dark:text-[#FF5C70] tabular-nums shrink-0">
                      {unreadAlerts}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Sidebar Bottom Utility & Operator Identity */}
      <div className="p-3 border-t border-[var(--rf-border-default)] space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={handleReturnLanding}
          title="Return to RESQFLOW AI Landing Page"
          className={`w-full flex items-center ${
            compact ? 'justify-center px-2' : 'justify-between px-3'
          } h-9 rounded-[10px] text-xs font-medium text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)] hover:bg-[var(--rf-surface-hover)] border border-[var(--rf-border-default)] transition-colors`}
        >
          <span className="flex items-center gap-2 truncate">
            <Globe className="w-3.5 h-3.5 shrink-0 text-[#5869E8] dark:text-[#35C8F5]" />
            {!compact && <span className="truncate">Platform Showcase</span>}
          </span>
          {!compact && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
        </button>

        {!compact && (
          <div className="px-3 py-2.5 rounded-[12px] bg-[var(--rf-bg-secondary)] border border-[var(--rf-border-default)] space-y-1 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--rf-text-muted)]">Active Role</span>
              <span className="font-medium text-[var(--rf-text-primary)] capitalize truncate">
                {role.replace(/_/g, ' ')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--rf-text-muted)]">Workspace</span>
              <span
                className={
                  hasWorkspaceToken
                    ? 'text-[#15966C] dark:text-[#35D6A0] font-medium'
                    : 'text-[var(--rf-text-muted)]'
                }
              >
                {hasWorkspaceToken ? 'Connected' : 'Optional'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="rf-workspace min-h-screen bg-[var(--rf-bg-page)] text-[var(--rf-text-primary)] flex flex-col">
      {/* Tier 2 Google Maps Demo Key Quota Exceeded Banner */}
      {mapsQuotaExceeded && (
        <div className="sticky top-0 z-50 bg-[#B97716] text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Google Maps Demo Key quota exceeded or restricted — Interactive Coordinate Fallback is active.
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

      {/* Honest Demo Mode Isolation Strip */}
      {mode === 'demo' && (
        <div className="bg-[#B97716]/12 dark:bg-[#FFB547]/10 border-b border-[#B97716]/25 dark:border-[#FFB547]/20 px-4 sm:px-6 py-1.5 text-xs text-[#925C0E] dark:text-[#FFB547] flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            Demo Sandbox Mode — Isolated training dataset active (not live operational data)
          </span>
          <button
            type="button"
            onClick={() => setMode('operational')}
            className="font-semibold underline hover:opacity-80 whitespace-nowrap"
          >
            Switch to Operational Mode
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 border-r border-[var(--rf-border-default)] transition-[width] duration-200 ${
            sidebarCollapsed ? 'w-[76px]' : 'w-[256px]'
          }`}
        >
          <div className="sticky top-0 h-screen">{renderSidebarContent(sidebarCollapsed)}</div>
        </aside>

        {/* Mobile Slide-Over Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-[264px] border-r border-[var(--rf-border-default)] h-full shadow-2xl">
              {renderSidebarContent(false)}
            </div>
            <div
              className="flex-1 bg-[#080D18]/70 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Refined Top Command Bar (64px) */}
          <header className="h-[64px] border-b border-[var(--rf-border-default)] bg-[var(--rf-bg-topbar)] backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
            {/* Left: Menu + Contextual Breadcrumb + Quick Jump Search */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-[10px] border border-[var(--rf-border-default)] text-[var(--rf-text-secondary)] hover:bg-[var(--rf-surface-hover)]"
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="hidden md:flex items-center gap-2 text-[13px] whitespace-nowrap shrink-0">
                <span className="text-[var(--rf-text-muted)]">{currentNav.group}</span>
                <span className="text-[var(--rf-text-muted)]/60">/</span>
                <span className="font-semibold text-[var(--rf-text-primary)]">{currentNav.label}</span>
              </div>

              {/* Functional Quick-Jump Search */}
              <div ref={searchRef} className="relative hidden xl:block ml-3 w-64">
                <Search className="w-3.5 h-3.5 text-[var(--rf-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Jump to module, incident, depot..."
                  aria-label="Search modules, incidents, and warehouses"
                  className="w-full h-9 pl-8 pr-3 rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)] text-xs text-[var(--rf-text-primary)] placeholder:text-[var(--rf-text-muted)] focus:border-[var(--rf-border-focus)] focus:outline-none transition-colors"
                />
                {searchOpen && searchQuery.trim().length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 rounded-xl border border-[var(--rf-border-strong)] bg-[var(--rf-surface-elevated)] shadow-[var(--rf-shadow-elevated)] overflow-hidden z-50">
                    {searchResults.length === 0 ? (
                      <div className="px-3.5 py-3 text-xs text-[var(--rf-text-muted)]">
                        No matching modules or records found.
                      </div>
                    ) : (
                      searchResults.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => {
                            setActiveView(res.targetView);
                            setSearchQuery('');
                            setSearchOpen(false);
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--rf-surface-hover)] border-b border-[var(--rf-border-default)] last:border-0 transition-colors"
                        >
                          <div className="text-xs font-medium text-[var(--rf-text-primary)] truncate">
                            {res.title}
                          </div>
                          <div className="text-[11px] text-[var(--rf-text-muted)] truncate">
                            {res.subtitle}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Real-Time Status, Mode Switch, Offline Queue, Theme, Alerts, Profile */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Real WebSocket Connection State */}
              <div
                className="hidden sm:flex items-center gap-1.5 px-2.5 h-9 rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)] text-xs font-mono"
                title="Live WebSocket connection state"
              >
                <Radio
                  className={`w-3.5 h-3.5 ${
                    connectionState === 'LIVE'
                      ? 'text-[#15966C] dark:text-[#35D6A0]'
                      : connectionState === 'OFFLINE'
                      ? 'text-[#E5465D] dark:text-[#FF5C70]'
                      : 'text-[#B97716] dark:text-[#FFB547]'
                  }`}
                />
                <span
                  className={`font-semibold ${
                    connectionState === 'LIVE'
                      ? 'text-[#15966C] dark:text-[#35D6A0]'
                      : connectionState === 'OFFLINE'
                      ? 'text-[#E5465D] dark:text-[#FF5C70]'
                      : 'text-[#B97716] dark:text-[#FFB547]'
                  }`}
                >
                  {connectionState}
                </span>
              </div>

              {/* Demo / Operational Segmented Control */}
              <div className="hidden sm:flex items-center rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-bg-secondary)] p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setMode('demo')}
                  className={`px-2.5 h-8 rounded-[8px] transition-colors whitespace-nowrap ${
                    mode === 'demo'
                      ? 'bg-[var(--rf-surface-elevated)] text-[#B97716] dark:text-[#FFB547] shadow-xs'
                      : 'text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)]'
                  }`}
                >
                  Demo
                </button>
                <button
                  type="button"
                  onClick={() => setMode('operational')}
                  className={`px-2.5 h-8 rounded-[8px] transition-colors whitespace-nowrap ${
                    mode === 'operational'
                      ? 'bg-[var(--rf-surface-elevated)] text-[#15966C] dark:text-[#35D6A0] shadow-xs'
                      : 'text-[var(--rf-text-muted)] hover:text-[var(--rf-text-primary)]'
                  }`}
                >
                  Operational
                </button>
              </div>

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
                className="w-9 h-9 inline-flex items-center justify-center rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-surface-elevated)] text-[var(--rf-text-secondary)] hover:border-[var(--rf-border-active)] hover:text-[var(--rf-text-primary)] transition-colors"
                title="Toggle Light / Dark theme"
                aria-label="Toggle Light and Dark theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setActiveView('notifications')}
                className="relative w-9 h-9 inline-flex items-center justify-center rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-surface-elevated)] text-[var(--rf-text-secondary)] hover:border-[var(--rf-border-active)] hover:text-[var(--rf-text-primary)] transition-colors"
                title="Operational alerts"
                aria-label="Operational alerts"
              >
                <Bell className="w-4 h-4" />
                {unreadAlerts > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E5465D] dark:bg-[#FF465A] text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                    {unreadAlerts}
                  </span>
                )}
              </button>

              <div className="flex items-center gap-2 pl-2 border-l border-[var(--rf-border-default)]">
                <div className="hidden md:block text-right">
                  <div className="text-xs font-semibold text-[var(--rf-text-primary)] leading-tight">
                    {authUser.name}
                  </div>
                  <div className="text-[11px] text-[var(--rf-text-muted)] truncate max-w-[150px]">
                    {authUser.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-[10px] border border-[var(--rf-border-default)] bg-[var(--rf-surface-elevated)] text-[var(--rf-text-muted)] hover:text-[#E5465D] dark:hover:text-[#FF5C70] transition-colors"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {authError && (
            <div className="mx-4 sm:mx-7 mt-4 p-3.5 rounded-xl border border-[#E5465D]/40 bg-[#E5465D]/10 text-xs text-[#E5465D] dark:text-[#FF8A98] flex items-center justify-between gap-3">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                aria-label="Dismiss authentication message"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Active Command View */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1560px] w-full mx-auto rf-animate-in">
            {activeView === 'overview' &&
              (initialLoading && !analytics ? (
                <DashboardSkeleton />
              ) : (
                <OverviewView
                  mode={mode}
                  analytics={analytics}
                  incidents={incidents}
                  warehouses={warehouses}
                  notifications={notifications}
                  recentEvents={recentEvents}
                  integrations={integrations}
                  connectionState={connectionState}
                  onNavigate={setActiveView}
                  onRefresh={fetchAllData}
                />
              ))}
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
                firebaseUid={fbUser?.uid || authUser.firebaseUid || null}
                hasWorkspaceToken={hasWorkspaceToken}
                onSignInGoogle={handleConnectGoogleWorkspace}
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
                baseRole={authUser.baseRole}
                userProvider={authUser.provider}
                onChangeRole={handleChangeRole}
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
