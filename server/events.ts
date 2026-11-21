import { v4 as uuidv4 } from 'uuid';
import { WebSocket, WebSocketServer } from 'ws';
import type { DataMode, SystemEvent } from '../src/shared/types.ts';
import { store } from './store.ts';

class RealtimeEventBus {
  private clients = new Set<WebSocket>();
  private listeners = new Set<(event: SystemEvent) => void>();
  private publishedCount = 0;
  private failedDeliveries = 0;

  public subscribe(listener: (event: SystemEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public attach(wss: WebSocketServer) {
    wss.on('connection', (ws, req) => {
      this.clients.add(ws);
      const url = new URL(req.url || '/ws/events', 'http://localhost');
      const sinceEventId = url.searchParams.get('sinceEventId');

      // Send initial connection ack + missed events reconciliation if cursor provided
      const missed = this.getEventsSince(sinceEventId);
      ws.send(
        JSON.stringify({
          type: 'connection.ack',
          status: 'LIVE',
          serverTime: new Date().toISOString(),
          connectedClients: this.clients.size,
          reconciledEvents: missed,
        })
      );

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', serverTime: new Date().toISOString() }));
          }
        } catch {
          // ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      ws.on('error', () => {
        this.clients.delete(ws);
      });
    });
  }

  public publish(params: {
    event_type: string;
    organization_id: string;
    entity_id: string;
    source: string;
    mode: DataMode;
    payload: Record<string, unknown>;
    correlation_id?: string;
  }): SystemEvent {
    const event: SystemEvent = {
      event_id: uuidv4(),
      event_type: params.event_type,
      organization_id: params.organization_id,
      entity_id: params.entity_id,
      timestamp: new Date().toISOString(),
      version: 1,
      source: params.source,
      mode: params.mode,
      payload: params.payload,
      correlation_id: params.correlation_id || uuidv4(),
    };

    // Persist in outbox/event log first
    store.state.events.unshift(event);
    if (store.state.events.length > 300) {
      store.state.events.length = 300;
    }
    store.save();
    this.publishedCount += 1;

    const serialized = JSON.stringify({ type: 'event', event });
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          this.failedDeliveries += 1;
        }
      }
    }

    store.updateIntegrationHealth('int-realtime', {
      status: 'healthy',
      lastSuccessAt: event.timestamp,
      lastError: null,
    });

    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('EventBus subscriber error:', err);
      }
    }

    return event;
  }

  public getEventsSince(sinceEventId: string | null): SystemEvent[] {
    if (!sinceEventId) return store.state.events.slice(0, 25);
    const idx = store.state.events.findIndex((e) => e.event_id === sinceEventId);
    if (idx <= 0) return [];
    return store.state.events.slice(0, idx);
  }

  public getStats() {
    return {
      connectedClients: this.clients.size,
      publishedEvents: this.publishedCount,
      storedEvents: store.state.events.length,
      failedDeliveries: this.failedDeliveries,
      status: 'LIVE' as const,
    };
  }
}

export const eventBus = new RealtimeEventBus();
