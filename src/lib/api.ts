import { useEffect, useRef, useState } from 'react';
import type { RealtimeConnectionState, SystemEvent, UserRole } from '../shared/types';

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

export async function apiRequest<T = any>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const resp = await fetch(`/api/v1${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-resqflow-uid': currentActor.uid,
      'x-resqflow-name': currentActor.name,
      'x-resqflow-email': currentActor.email,
      'x-resqflow-role': currentActor.role,
      'x-resqflow-org': currentActor.orgId,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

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

    const connect = () => {
      if (!active) return;
      if (!navigator.onLine) {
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
        reconnectAttempt += 1;
        setConnectionState(reconnectAttempt > 4 ? 'DEGRADED' : 'RECONNECTING');
        const delay = Math.min(15000, 1000 * Math.pow(1.8, Math.min(reconnectAttempt, 5)));
        reconnectTimer = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        if (!active) return;
        setConnectionState('DEGRADED');
      };
    };

    const handleOnline = () => {
      reconnectAttempt = 0;
      connect();
    };
    const handleOffline = () => {
      setConnectionState('OFFLINE');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  return { connectionState, connectedClients, recentEvents };
}
