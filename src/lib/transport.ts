import type {
  ClientInboundEvent,
  ConnectionState,
  ServerOutboundEvent,
  UserProfile,
} from '../types/chat';

export interface TransportCallbacks {
  onStateChange: (state: ConnectionState, detail?: string) => void;
  onEvent: (event: ServerOutboundEvent) => void;
}

export interface ChatTransport {
  connect: () => void;
  disconnect: () => void;
  send: (event: ClientInboundEvent) => void;
}

const MAX_RECONNECT_DELAY_MS = 8000;
const MAX_PENDING_QUEUE = 50;

/**
 * Real-time WebSocket transport with automatic reconnection and bounded outbound queue.
 */
export class WebSocketTransport implements ChatTransport {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private closedByClient = false;
  private reconnectAttempts = 0;
  private pendingQueue: ClientInboundEvent[] = [];
  private url: string;
  private profile: UserProfile;
  private callbacks: TransportCallbacks;

  constructor(url: string, profile: UserProfile, callbacks: TransportCallbacks) {
    this.url = url;
    this.profile = profile;
    this.callbacks = callbacks;
  }

  connect(): void {
    this.closedByClient = false;
    this.clearReconnectTimer();
    this.callbacks.onStateChange('connecting');

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        this.reconnectAttempts = 0;
        this.callbacks.onStateChange('connected');
        this.rawSend({
          type: 'register',
          code: this.profile.code,
          name: this.profile.name,
        });
        while (this.pendingQueue.length > 0) {
          const next = this.pendingQueue.shift();
          if (next) this.rawSend(next);
        }
      };

      socket.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as ServerOutboundEvent;
          this.callbacks.onEvent(parsed);
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onerror = () => {
        this.callbacks.onStateChange('error', 'Unable to reach WebSocket server');
      };

      socket.onclose = () => {
        this.ws = null;
        if (this.closedByClient) {
          this.callbacks.onStateChange('disconnected');
          return;
        }
        this.callbacks.onStateChange('connecting', 'Reconnecting...');
        const delay = Math.min(1000 * Math.pow(1.6, this.reconnectAttempts), MAX_RECONNECT_DELAY_MS);
        this.reconnectAttempts += 1;
        this.reconnectTimer = window.setTimeout(() => {
          if (!this.closedByClient) {
            this.connect();
          }
        }, delay);
      };
    } catch {
      this.callbacks.onStateChange('error', 'Invalid WebSocket URL');
    }
  }

  disconnect(): void {
    this.closedByClient = true;
    this.clearReconnectTimer();
    this.pendingQueue = [];
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStateChange('disconnected');
  }

  send(event: ClientInboundEvent): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.rawSend(event);
    } else if (!this.closedByClient) {
      if (this.pendingQueue.length >= MAX_PENDING_QUEUE) {
        this.pendingQueue.shift();
      }
      this.pendingQueue.push(event);
    }
  }

  private rawSend(event: ClientInboundEvent): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
