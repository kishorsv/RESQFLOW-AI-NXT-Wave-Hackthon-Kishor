import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeConnectionState, SystemEvent, UserRole } from '../shared/types';
import {
  buildActionLabel,
  cacheApiRead,
  enqueueOfflineAction,
  flushOfflineQueue,
  generateOfflineActionId,
  getCachedApiRead,
  isEffectivelyOffline,
  isSimulatedOffline,
  subscribeOfflineQueue,
  subscribeSimulatedOffline,
  type OfflineQueuedAction,
  type OfflineSyncResult,
} from './offlineQueue';

export interface ActorContext {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  orgId: string;
}

let currentActor: ActorContext = {
  uid: 'cmd-local-01',
  name: 'Command Operator',
  email: 'operator@resqflow.local',
  role: 'emergency_commander',
  orgId: 'org-central-cmd',
};

export function setApiActor(actor: ActorContext) {
  currentActor = actor;
}

export function getApiActor(): ActorContext {
  return currentActor;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isQueueableApiPath(path: string, method: string): boolean {
  if (!MUTATING_METHODS.has(method.toUpperCase())) return false;
  if (path.startsWith('/ai/') || path.startsWith('/sync/') || path.endsWith('/risk-explanation')) return false;
  return true;
}

function buildOfflineOptimisticPayload(
  path: string,
  body: unknown,
  actionId: string,
  label: string
): Record<string, unknown> {
  const now = new Date().toISOString();
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const mode = input.mode === 'operational' ? 'operational' : 'demo';

  const base: Record<string, unknown> = {
    queuedOffline: true,
    offlineActionId: actionId,
    label,
    ok: true,
    message: `Queued offline (${label}). Will sync automatically once connection is restored.`,
  };

  if (path.startsWith('/incidents')) {
    base.incident = {
      id: actionId,
      title: String(input.title || 'Offline Queued Incident'),
      description: String(input.description || ''),
      type: String(input.type || 'other'),
      severity: String(input.severity || 'medium'),
      status: String(input.status || 'reported'),
      lat: Number(input.lat ?? 13.0827),
      lng: Number(input.lng ?? 80.2707),
      address: String(input.address || 'Pending sync'),
      region: String(input.region || 'Pending sync'),
      reportedAt: now,
      source: String(input.source || 'Offline Field Queue'),
      reporter: currentActor.name,
      peopleAffected: Number(input.peopleAffected ?? 0),
      vulnerablePopulation: Number(input.vulnerablePopulation ?? 0),
      estimatedImpactAreaKm2: Number(input.estimatedImpactAreaKm2 ?? 1),
      immediateNeeds: Array.isArray(input.immediateNeeds) ? input.immediateNeeds : [],
      evidenceUrls: [],
      verificationStatus: 'unverified',
      riskScore: null,
      priorityScore: null,
      assignedOrgId: currentActor.orgId,
      assignedTeam: String(input.assignedTeam || 'Pending Sync'),
      mode,
      ownerId: currentActor.uid,
      notes: [],
      history: [],
      createdAt: now,
      updatedAt: now,
    };
    base.possibleDuplicates = [];
  } else if (path.startsWith('/relief-requests')) {
    base.request = {
      id: actionId,
      ...input,
      status: 'submitted',
      priorityScore: 0,
      priorityCategory: String(input.urgency || 'medium'),
      mode,
      createdAt: now,
      updatedAt: now,
    };
  } else if (path.startsWith('/warehouses')) {
    base.warehouse = {
      id: actionId,
      ...input,
      orgId: currentActor.orgId,
      usedUnits: 0,
      mode,
      lastVerified: now,
      updatedAt: now,
    };
  } else if (path.startsWith('/inventory/movements')) {
    base.movement = { id: actionId, ...input, createdAt: now };
    base.item = { id: String(input.stockId || actionId), updatedAt: now };
  } else if (path.startsWith('/inventory')) {
    base.item = { id: actionId, ...input, version: 1, mode, updatedAt: now };
  } else if (path.startsWith('/allocations')) {
    base.allocation = {
      id: actionId,
      ...input,
      status: 'proposed',
      items: [],
      requiresApproval: true,
      mode,
      createdAt: now,
      updatedAt: now,
    };
  } else if (path.startsWith('/vehicles')) {
    base.vehicle = { id: actionId, ...input, status: 'available', mode, updatedAt: now };
  } else if (path.startsWith('/dispatches')) {
    base.dispatch = { id: actionId, ...input, status: 'dispatch_created', mode, createdAt: now, updatedAt: now };
  }

  return base;
}

export async function apiRequest<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const fullUrl = `/api/v1${path}`;
  const serializedBody = options.body !== undefined ? JSON.stringify(options.body) : null;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-resqflow-uid': currentActor.uid,
    'x-resqflow-name': currentActor.name,
    'x-resqflow-email': currentActor.email,
    'x-resqflow-role': currentActor.role,
    'x-resqflow-org': currentActor.orgId,
  };

  // 1. GET requests: IndexedDB read-through cache when offline or unreachable
  if (method === 'GET') {
    if (isEffectivelyOffline()) {
      const cached = await getCachedApiRead<T>(fullUrl);
      if (cached) return cached.data;
      throw new Error('Offline Mode: no cached snapshot available for this view yet.');
    }

    try {
      const resp = await fetch(fullUrl, { method, headers });
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok) {
        let errMsg = `HTTP ${resp.status}`;
        try {
          if (contentType.includes('application/json')) {
            const json = await resp.json();
            errMsg = json.error || errMsg;
          } else {
            errMsg = (await resp.text()) || errMsg;
          }
        } catch {
          // keep default errMsg
        }
        throw new Error(errMsg);
      }

      if (contentType.includes('application/json')) {
        const data = (await resp.json()) as T;
        void cacheApiRead(fullUrl, data);
        return data;
      }
      return (await resp.text()) as unknown as T;
    } catch (err) {
      const cached = await getCachedApiRead<T>(fullUrl);
      if (cached) return cached.data;
      throw err;
    }
  }

  // 2. Mutating requests: Persistent Offline Queue + Idempotency ID
  const queueable = isQueueableApiPath(path, method);
  let actionId = '';
  if (queueable) {
    actionId = generateOfflineActionId();
    headers['x-resqflow-offline-action-id'] = actionId;
  }

  const queueMutationLocally = async (): Promise<T> => {
    const label = buildActionLabel(method, fullUrl, serializedBody);
    const bodyObj = (options.body && typeof options.body === 'object' ? options.body : {}) as Record<string, unknown>;
    const mode = bodyObj.mode === 'operational' ? 'operational' : 'demo';

    await enqueueOfflineAction({
      id: actionId || generateOfflineActionId(),
      url: fullUrl,
      method,
      headers,
      body: serializedBody,
      label,
      mode,
    });

    return buildOfflineOptimisticPayload(path, options.body, actionId, label) as T;
  };

  if (queueable && isEffectivelyOffline()) {
    return queueMutationLocally();
  }

  if (!queueable && isEffectivelyOffline()) {
    throw new Error('This live AI action requires an active network connection.');
  }

  try {
    const resp = await fetch(fullUrl, {
      method,
      headers,
      body: serializedBody ?? undefined,
    });

    // If intercepted and persisted by Service Worker while offline
    if (queueable && resp.status === 202 && resp.headers.get('x-resqflow-queued') === 'true') {
      const swJson = await resp.json().catch(() => ({}));
      const label = swJson.label || buildActionLabel(method, fullUrl, serializedBody);
      return buildOfflineOptimisticPayload(path, options.body, swJson.offlineActionId || actionId, label) as T;
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok) {
      let errMsg = `HTTP ${resp.status}`;
      try {
        if (contentType.includes('application/json')) {
          const json = await resp.json();
          errMsg = json.error || errMsg;
        } else {
          errMsg = (await resp.text()) || errMsg;
        }
      } catch {
        // keep default errMsg
      }
      throw new Error(errMsg);
    }

    if (contentType.includes('application/json')) {
      return (await resp.json()) as T;
    }
    return (await resp.text()) as unknown as T;
  } catch (err) {
    // Only fall back to persistent offline queue on transport/network failure (TypeError)
    if (queueable && err instanceof TypeError) {
      return queueMutationLocally();
    }
    throw err;
  }
}

export function useOfflineSync(
  onSynced?: (result: OfflineSyncResult) => void,
  connectionState?: RealtimeConnectionState
) {
  const [queuedActions, setQueuedActions] = useState<OfflineQueuedAction[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<OfflineSyncResult | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulatedOffline, setSimOffline] = useState<boolean>(() => isSimulatedOffline());

  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;
  const prevSimOfflineRef = useRef<boolean>(simulatedOffline);

  const triggerSync = useCallback(async (force = false) => {
    if (!force && isEffectivelyOffline()) return null;
    setIsSyncing(true);
    try {
      const result = await flushOfflineQueue(force);
      if (result.syncedCount > 0 || result.failedCount > 0) {
        setLastSyncResult(result);
        onSyncedRef.current?.(result);
      }
      return result;
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    const unsubQueue = subscribeOfflineQueue((actions, result) => {
      setQueuedActions(actions);
      if (result && (result.syncedCount > 0 || result.failedCount > 0)) {
        setLastSyncResult(result);
      }
    });

    const unsubSim = subscribeSimulatedOffline((sim) => {
      const wasOffline = prevSimOfflineRef.current;
      prevSimOfflineRef.current = sim;
      setSimOffline(sim);
      if (wasOffline && !sim && navigator.onLine) {
        void triggerSync();
      }
    });

    const handleOnline = () => {
      setBrowserOnline(true);
      if (!isSimulatedOffline()) {
        // Ask active Service Worker to sync too, and flush directly for immediate responsiveness
        try {
          navigator.serviceWorker?.controller?.postMessage({ type: 'FLUSH_OFFLINE_QUEUE' });
        } catch {
          // ignore
        }
        void triggerSync();
      }
    };

    const handleOffline = () => {
      setBrowserOnline(false);
    };

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OFFLINE_SYNC_COMPLETE' && event.data?.result) {
        const res = event.data.result as OfflineSyncResult;
        if (res.syncedCount > 0 || res.failedCount > 0) {
          setLastSyncResult(res);
          onSyncedRef.current?.(res);
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);

    // Flush any leftover actions persisted from a prior offline session if currently online
    if (!isEffectivelyOffline()) {
      void triggerSync();
    }

    return () => {
      unsubQueue();
      unsubSim();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, [triggerSync]);

  // Auto-flush whenever real-time WebSocket transitions to LIVE with pending actions
  useEffect(() => {
    if (connectionState === 'LIVE' && !isEffectivelyOffline() && queuedActions.some((a) => a.status === 'pending')) {
      void triggerSync();
    }
  }, [connectionState, queuedActions, triggerSync]);

  return {
    queuedActions,
    isSyncing,
    lastSyncResult,
    browserOnline,
    simulatedOffline,
    isOffline: !browserOnline || simulatedOffline,
    triggerSync,
    clearLastSyncResult: () => setLastSyncResult(null),
  };
}

export function useRealtimeEvents(onEvent: (event: SystemEvent) => void) {
  const [connectionState, setConnectionState] = useState<RealtimeConnectionState>('CONNECTING');
  const [connectedClients, setConnectedClients] = useState<number>(1);
  const [recentEvents, setRecentEvents] = useState<SystemEvent[]>([]);
  const lastEventIdRef = useRef<string | null>(null);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const cleanupSocket = () => {
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }
      if (ws) {
        try {
          ws.onclose = null;
          ws.onerror = null;
          ws.close();
        } catch {
          // ignore
        }
        ws = null;
      }
    };

    const connect = () => {
      if (!active) return;
      if (isEffectivelyOffline()) {
        cleanupSocket();
        setConnectionState('OFFLINE');
        return;
      }
      setConnectionState(reconnectAttempt > 0 ? 'RECONNECTING' : 'CONNECTING');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const cursorParam = lastEventIdRef.current
        ? `?sinceEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : '';
      const url = `${proto}//${window.location.host}/ws/events${cursorParam}`;

      try {
        ws = new WebSocket(url);
      } catch {
        setConnectionState('DEGRADED');
        return;
      }

      ws.onopen = () => {
        if (!active) return;
        reconnectAttempt = 0;
        setConnectionState('LIVE');
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        if (!active) return;
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'connection.ack') {
            setConnectionState('LIVE');
            if (typeof msg.connectedClients === 'number') setConnectedClients(msg.connectedClients);
            if (Array.isArray(msg.reconciledEvents) && msg.reconciledEvents.length > 0) {
              const incoming: SystemEvent[] = msg.reconciledEvents;
              lastEventIdRef.current = incoming[0].event_id;
              setRecentEvents((prev) => {
                const seen = new Set(prev.map((e) => e.event_id));
                const merged = [...incoming.filter((e) => !seen.has(e.event_id)), ...prev];
                return merged.slice(0, 50);
              });
            }
          } else if (msg.type === 'event' && msg.event) {
            const ev: SystemEvent = msg.event;
            lastEventIdRef.current = ev.event_id;
            setRecentEvents((prev) => [ev, ...prev.filter((p) => p.event_id !== ev.event_id)].slice(0, 50));
            onEventRef.current(ev);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        if (!active) return;
        if (isEffectivelyOffline()) {
          setConnectionState('OFFLINE');
          return;
        }
        reconnectAttempt += 1;
        setConnectionState(reconnectAttempt > 4 ? 'DEGRADED' : 'RECONNECTING');
        const delay = Math.min(15000, 1000 * Math.pow(1.8, Math.min(reconnectAttempt, 5)));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        if (!active) return;
        if (!isEffectivelyOffline()) {
          setConnectionState('DEGRADED');
        }
      };
    };

    const handleOnline = () => {
      if (!isSimulatedOffline()) {
        reconnectAttempt = 0;
        connect();
      }
    };
    const handleOffline = () => {
      cleanupSocket();
      setConnectionState('OFFLINE');
    };

    const unsubSim = subscribeSimulatedOffline((sim) => {
      if (sim) {
        cleanupSocket();
        setConnectionState('OFFLINE');
      } else if (navigator.onLine) {
        reconnectAttempt = 0;
        connect();
      }
    });

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      active = false;
      unsubSim();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      cleanupSocket();
    };
  }, []);

  return { connectionState, connectedClients, recentEvents };
}
