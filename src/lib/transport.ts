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
  updateProfile: (nextProfile: UserProfile) => void;
  setPublicKey: (publicKey: string | null) => void;
}

const MAX_RECONNECT_DELAY_MS = 8000;
const REGISTER_ACK_TIMEOUT_MS = 10_000;
const MAX_PENDING_QUEUE = 100;
const SESSION_REPLACED_CLOSE_CODE = 4001;
const TRANSIENT_EVENT_TYPES = new Set<ClientInboundEvent['type']>([
  'typing',
  'group_typing',
  'call_signal',
  'call_invite',
  'call_reaction',
  'lookup',
]);
const SINGLETON_STATE_EVENT_TYPES = new Set<ClientInboundEvent['type']>([
  'update_profile',
  'sync_blocked',
  'set_presence',
]);

/**
 * Real-time WebSocket transport with automatic reconnection and bounded outbound queue.
 */
export class WebSocketTransport implements ChatTransport {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private registerTimer: number | null = null;
  private closedByClient = false;
  private replacedByNewSession = false;
  private isRegistered = false;
  private reconnectAttempts = 0;
  private pendingQueue: ClientInboundEvent[] = [];
  private url: string;
  private profile: UserProfile;
  private publicKey: string | null;
  private callbacks: TransportCallbacks;

  constructor(
    url: string,
    profile: UserProfile,
    callbacks: TransportCallbacks,
    publicKey: string | null = null
  ) {
    this.url = url;
    this.profile = profile;
    this.callbacks = callbacks;
    this.publicKey = publicKey;
  }

  connect(): void {
    this.closedByClient = false;
    this.replacedByNewSession = false;
    this.isRegistered = false;
    this.clearReconnectTimer();
    this.clearRegisterTimer();
    this.cleanupSocket(this.ws);
    this.ws = null;
    this.callbacks.onStateChange('connecting');

    try {
      const socket = new WebSocket(this.url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket || this.closedByClient) return;
        this.isRegistered = false;
        this.callbacks.onStateChange('connecting', 'Signing in...');
        this.rawSend({
          type: 'register',
          code: this.profile.code,
          name: this.profile.name,
          avatar: this.profile.avatar ?? null,
          mood: this.profile.mood ?? null,
          ...(this.publicKey ? { publicKey: this.publicKey } : {}),
        });
        this.clearRegisterTimer();
        this.registerTimer = window.setTimeout(() => {
          if (this.ws === socket && !this.isRegistered && !this.closedByClient) {
            socket.close();
          }
        }, REGISTER_ACK_TIMEOUT_MS);
      };

      socket.onmessage = (msg) => {
        if (this.ws !== socket || this.closedByClient) return;
        try {
          const parsed = JSON.parse(String(msg.data)) as ServerOutboundEvent;
          if (parsed.type === 'registered') {
            this.clearRegisterTimer();
            this.reconnectAttempts = 0;
            this.isRegistered = true;
            this.callbacks.onStateChange('connected');
            while (this.pendingQueue.length > 0) {
              const next = this.pendingQueue.shift();
              if (next) this.rawSend(next);
            }
          } else if (parsed.type === 'register_error') {
            this.clearRegisterTimer();
            this.isRegistered = false;
          }
          this.callbacks.onEvent(parsed);
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onerror = () => {
        if (this.ws !== socket || this.closedByClient) return;
        this.callbacks.onStateChange('error', 'Unable to reach WebSocket server');
      };

      socket.onclose = (ev) => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.isRegistered = false;
        this.clearRegisterTimer();

        if (this.closedByClient) {
          this.callbacks.onStateChange('disconnected');
          return;
        }

        if (ev.code === SESSION_REPLACED_CLOSE_CODE) {
          this.replacedByNewSession = true;
          this.pendingQueue = [];
          this.callbacks.onStateChange(
            'error',
            'This Friend Code was opened in another tab.'
          );
          return;
        }

        this.callbacks.onStateChange('connecting', 'Reconnecting...');
        const delay = Math.min(1000 * Math.pow(1.6, this.reconnectAttempts), MAX_RECONNECT_DELAY_MS);
        this.reconnectAttempts += 1;
        this.reconnectTimer = window.setTimeout(() => {
          if (!this.closedByClient && !this.replacedByNewSession) {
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
    this.isRegistered = false;
    this.clearReconnectTimer();
    this.clearRegisterTimer();
    this.pendingQueue = [];
    this.cleanupSocket(this.ws);
    this.ws = null;
    this.callbacks.onStateChange('disconnected');
  }

  updateProfile(nextProfile: UserProfile): void {
    this.profile = nextProfile;
    this.send({
      type: 'update_profile',
      name: nextProfile.name,
      avatar: nextProfile.avatar ?? null,
      mood: nextProfile.mood ?? null,
      ...(this.publicKey ? { publicKey: this.publicKey } : {}),
    });
  }

  setPublicKey(publicKey: string | null): void {
    this.publicKey = publicKey;
    if (publicKey && this.ws && this.ws.readyState === WebSocket.OPEN && this.isRegistered) {
      this.rawSend({
        type: 'update_profile',
        name: this.profile.name,
        avatar: this.profile.avatar ?? null,
        mood: this.profile.mood ?? null,
        publicKey,
      });
    }
  }

  send(event: ClientInboundEvent): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.isRegistered) {
      this.rawSend(event);
      return;
    }
    if (this.closedByClient || this.replacedByNewSession) {
      return;
    }
    if (TRANSIENT_EVENT_TYPES.has(event.type)) {
      return;
    }
    if (SINGLETON_STATE_EVENT_TYPES.has(event.type)) {
      this.pendingQueue = this.pendingQueue.filter((queued) => queued.type !== event.type);
    } else if (event.type === 'block_user' || event.type === 'unblock_user') {
      this.pendingQueue = this.pendingQueue.filter(
        (queued) =>
          !((queued.type === 'block_user' || queued.type === 'unblock_user') &&
            queued.targetCode === event.targetCode)
      );
    }
    if (this.pendingQueue.length >= MAX_PENDING_QUEUE) {
      this.pendingQueue.shift();
    }
    this.pendingQueue.push(event);
  }

  private rawSend(event: ClientInboundEvent): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(event));
    }
  }

  private cleanupSocket(socket: WebSocket | null): void {
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    if (
      socket.readyState === WebSocket.OPEN ||
      socket.readyState === WebSocket.CONNECTING
    ) {
      socket.close();
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearRegisterTimer(): void {
    if (this.registerTimer !== null) {
      window.clearTimeout(this.registerTimer);
      this.registerTimer = null;
    }
  }
}
