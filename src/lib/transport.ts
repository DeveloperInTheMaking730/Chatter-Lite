import type {
  ClientInboundEvent,
  ConnectionState,
  PresenceStatus,
  ServerOutboundEvent,
  TransportMode,
  UserProfile,
} from '../types/chat';

export interface TransportCallbacks {
  onStateChange: (state: ConnectionState, detail?: string) => void;
  onEvent: (event: ServerOutboundEvent) => void;
}

export interface ChatTransport {
  readonly mode: TransportMode;
  connect: () => void;
  disconnect: () => void;
  send: (event: ClientInboundEvent) => void;
}

/**
 * Real WebSocket transport with automatic reconnection and outbound queue.
 */
export class WebSocketTransport implements ChatTransport {
  readonly mode: TransportMode = 'websocket';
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
        // Register identity immediately on open
        this.rawSend({
          type: 'register',
          code: this.profile.code,
          name: this.profile.name,
        });
        // Flush any queued messages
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
        const delay = Math.min(1000 * Math.pow(1.6, this.reconnectAttempts), 8000);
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
    } else {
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

interface DemoWireEnvelope {
  envelopeId: string;
  senderTabId: string;
  kind: 'event' | 'presence_announce' | 'presence_query';
  payload: unknown;
}

interface DemoPeerRecord {
  code: string;
  name: string;
  tabId: string;
  lastSeen: number;
  presence?: 'online' | 'away';
}

const DEMO_CHANNEL_NAME = 'relaychat_demo_bus_v1';
const DEMO_STORAGE_EVENT_KEY = 'relaychat_demo_storage_bus_v1';
const DEMO_PEERS_REGISTRY_KEY = 'relaychat_demo_peers_v1';
const PEER_TTL_MS = 10000;

/**
 * Local Simulation / Demo Mode transport using BroadcastChannel + localStorage
 * for instant real-time cross-tab communication with zero backend dependency.
 */
export class BroadcastDemoTransport implements ChatTransport {
  readonly mode: TransportMode = 'demo';
  private profile: UserProfile;
  private callbacks: TransportCallbacks;
  private channel: BroadcastChannel | null = null;
  private tabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  private seenEnvelopes = new Set<string>();
  private watchedPeers = new Set<string>();
  private lastKnownPresence = new Map<string, PresenceStatus>();
  private presence: 'online' | 'away' = 'online';
  private heartbeatTimer: number | null = null;
  private active = false;

  constructor(profile: UserProfile, callbacks: TransportCallbacks) {
    this.profile = profile;
    this.callbacks = callbacks;
  }

  connect(): void {
    this.active = true;
    this.callbacks.onStateChange('connecting');

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(DEMO_CHANNEL_NAME);
      this.channel.onmessage = (event) => {
        this.handleEnvelope(event.data as DemoWireEnvelope);
      };
    }

    window.addEventListener('storage', this.handleStorageEvent);
    window.addEventListener('beforeunload', this.handleBeforeUnload);

    this.upsertRegistryPeer(true);
    this.broadcastEnvelope({
      envelopeId: this.makeEnvelopeId(),
      senderTabId: this.tabId,
      kind: 'presence_announce',
      payload: {
        code: this.profile.code,
        name: this.profile.name,
        online: true,
        presence: this.presence,
      },
    });

    this.callbacks.onStateChange('connected');
    this.callbacks.onEvent({
      type: 'registered',
      code: this.profile.code,
      name: this.profile.name,
    });

    this.heartbeatTimer = window.setInterval(() => {
      if (!this.active) return;
      this.upsertRegistryPeer(true);
      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'presence_announce',
        payload: {
          code: this.profile.code,
          name: this.profile.name,
          online: true,
          presence: this.presence,
        },
      });
      this.reconcileWatchedPeers();
    }, 3500);
  }

  disconnect(): void {
    if (!this.active) return;
    this.active = false;

    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    this.upsertRegistryPeer(false);
    this.broadcastEnvelope({
      envelopeId: this.makeEnvelopeId(),
      senderTabId: this.tabId,
      kind: 'presence_announce',
      payload: {
        code: this.profile.code,
        name: this.profile.name,
        online: false,
        presence: 'offline',
      },
    });

    window.removeEventListener('storage', this.handleStorageEvent);
    window.removeEventListener('beforeunload', this.handleBeforeUnload);

    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }

    this.callbacks.onStateChange('disconnected');
  }

  send(event: ClientInboundEvent): void {
    if (!this.active) return;

    if (event.type === 'register') {
      this.profile = { code: event.code, name: event.name };
      this.upsertRegistryPeer(true);
      this.callbacks.onEvent({
        type: 'registered',
        code: event.code,
        name: event.name,
      });
      return;
    }

    if (event.type === 'set_presence') {
      this.presence = event.presence === 'away' ? 'away' : 'online';
      this.upsertRegistryPeer(true);
      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'presence_announce',
        payload: {
          code: this.profile.code,
          name: this.profile.name,
          online: true,
          presence: this.presence,
        },
      });
      return;
    }

    if (event.type === 'lookup') {
      this.watchedPeers.add(event.targetCode);
      const peer = this.readRegistry()[event.targetCode];
      const online = Boolean(peer && Date.now() - peer.lastSeen < PEER_TTL_MS);
      const presence: PresenceStatus = online ? (peer?.presence ?? 'online') : 'offline';
      this.lastKnownPresence.set(event.targetCode, presence);
      this.callbacks.onEvent({
        type: 'peer_status',
        code: event.targetCode,
        name: peer?.name,
        online,
        presence,
      });
      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'presence_query',
        payload: { targetCode: event.targetCode, requesterCode: this.profile.code },
      });
      return;
    }

    if (event.type === 'connect_request') {
      this.watchedPeers.add(event.toCode);
      const peer = this.readRegistry()[event.toCode];
      const isPeerOnline = Boolean(peer && Date.now() - peer.lastSeen < PEER_TTL_MS);

      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'event',
        payload: event,
      });

      this.callbacks.onEvent({
        type: 'connect_ack',
        toCode: event.toCode,
        delivered: isPeerOnline,
      });
      return;
    }

    if (event.type === 'connect_response') {
      this.watchedPeers.add(event.toCode);
      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'event',
        payload: event,
      });
      return;
    }

    if (event.type === 'message') {
      this.watchedPeers.add(event.toCode);
      const peer = this.readRegistry()[event.toCode];
      const isPeerOnline = Boolean(peer && Date.now() - peer.lastSeen < PEER_TTL_MS);

      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'event',
        payload: event,
      });

      this.callbacks.onEvent({
        type: 'message_ack',
        id: event.id,
        toCode: event.toCode,
        delivered: isPeerOnline,
      });
      return;
    }

    if (event.type === 'call_invite') {
      this.watchedPeers.add(event.toCode);
      const peer = this.readRegistry()[event.toCode];
      const isPeerOnline = Boolean(peer && Date.now() - peer.lastSeen < PEER_TTL_MS);

      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'event',
        payload: event,
      });

      this.callbacks.onEvent({
        type: 'call_ack',
        callId: event.callId,
        toCode: event.toCode,
        delivered: isPeerOnline,
      });
      return;
    }

    if (
      event.type === 'typing' ||
      event.type === 'reaction' ||
      event.type === 'call_response' ||
      event.type === 'call_end' ||
      event.type === 'call_signal'
    ) {
      this.broadcastEnvelope({
        envelopeId: this.makeEnvelopeId(),
        senderTabId: this.tabId,
        kind: 'event',
        payload: event,
      });
    }
  }

  private handleBeforeUnload = (): void => {
    this.upsertRegistryPeer(false);
    this.broadcastEnvelope({
      envelopeId: this.makeEnvelopeId(),
      senderTabId: this.tabId,
      kind: 'presence_announce',
      payload: {
        code: this.profile.code,
        name: this.profile.name,
        online: false,
        presence: 'offline',
      },
    });
  };

  private handleStorageEvent = (ev: StorageEvent): void => {
    if (ev.key !== DEMO_STORAGE_EVENT_KEY || !ev.newValue) return;
    try {
      const envelope = JSON.parse(ev.newValue) as DemoWireEnvelope;
      this.handleEnvelope(envelope);
    } catch {
      // Ignore malformed storage frames
    }
  };

  private handleEnvelope(envelope: DemoWireEnvelope | null | undefined): void {
    if (!envelope || !envelope.envelopeId) return;
    if (envelope.senderTabId === this.tabId) return;
    if (this.seenEnvelopes.has(envelope.envelopeId)) return;

    this.seenEnvelopes.add(envelope.envelopeId);
    if (this.seenEnvelopes.size > 400) {
      const first = this.seenEnvelopes.values().next().value;
      if (first) this.seenEnvelopes.delete(first);
    }

    if (envelope.kind === 'presence_announce') {
      const data = envelope.payload as {
        code: string;
        name: string;
        online: boolean;
        presence?: PresenceStatus;
      };
      if (!data?.code) return;
      if (this.watchedPeers.has(data.code)) {
        const presence: PresenceStatus = data.presence ?? (data.online ? 'online' : 'offline');
        this.lastKnownPresence.set(data.code, presence);
        this.callbacks.onEvent({
          type: 'peer_status',
          code: data.code,
          name: data.name,
          online: data.online,
          presence,
        });
      }
      return;
    }

    if (envelope.kind === 'presence_query') {
      const query = envelope.payload as { targetCode: string; requesterCode: string };
      if (query?.targetCode === this.profile.code) {
        this.upsertRegistryPeer(true);
        this.broadcastEnvelope({
          envelopeId: this.makeEnvelopeId(),
          senderTabId: this.tabId,
          kind: 'presence_announce',
          payload: {
            code: this.profile.code,
            name: this.profile.name,
            online: true,
            presence: this.presence,
          },
        });
      }
      return;
    }

    if (envelope.kind === 'event') {
      const payload = envelope.payload as ClientInboundEvent;
      if (payload.type === 'connect_request' && payload.toCode === this.profile.code) {
        this.watchedPeers.add(payload.fromCode);
        if (!this.lastKnownPresence.has(payload.fromCode)) {
          this.lastKnownPresence.set(payload.fromCode, 'online');
        }
        this.callbacks.onEvent({
          type: 'connect_request',
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          timestamp: payload.timestamp,
        });
      } else if (payload.type === 'connect_response' && payload.toCode === this.profile.code) {
        this.watchedPeers.add(payload.fromCode);
        if (!this.lastKnownPresence.has(payload.fromCode)) {
          this.lastKnownPresence.set(payload.fromCode, 'online');
        }
        this.callbacks.onEvent({
          type: 'connect_response',
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          accepted: payload.accepted,
        });
      } else if (payload.type === 'message' && payload.toCode === this.profile.code) {
        this.watchedPeers.add(payload.fromCode);
        if (!this.lastKnownPresence.has(payload.fromCode)) {
          this.lastKnownPresence.set(payload.fromCode, 'online');
        }
        this.callbacks.onEvent({
          type: 'message',
          id: payload.id,
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          kind: payload.kind,
          text: payload.text,
          audioDataUrl: payload.audioDataUrl,
          audioDurationSec: payload.audioDurationSec,
          timestamp: payload.timestamp,
          isAutoMessage: payload.isAutoMessage,
        });
      } else if (payload.type === 'reaction' && payload.toCode === this.profile.code) {
        this.callbacks.onEvent({
          type: 'reaction',
          messageId: payload.messageId,
          fromCode: payload.fromCode,
          toCode: payload.toCode,
          emoji: payload.emoji,
          action: payload.action,
        });
      } else if (payload.type === 'typing' && payload.toCode === this.profile.code) {
        this.callbacks.onEvent({
          type: 'typing',
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          isTyping: payload.isTyping,
        });
      } else if (payload.type === 'call_invite' && payload.toCode === this.profile.code) {
        this.watchedPeers.add(payload.fromCode);
        this.callbacks.onEvent({
          type: 'call_invite',
          callId: payload.callId,
          callType: payload.callType,
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          timestamp: payload.timestamp,
        });
      } else if (payload.type === 'call_response' && payload.toCode === this.profile.code) {
        this.callbacks.onEvent({
          type: 'call_response',
          callId: payload.callId,
          fromCode: payload.fromCode,
          fromName: payload.fromName,
          toCode: payload.toCode,
          accepted: payload.accepted,
          reason: payload.reason,
        });
      } else if (payload.type === 'call_end' && payload.toCode === this.profile.code) {
        this.callbacks.onEvent({
          type: 'call_end',
          callId: payload.callId,
          fromCode: payload.fromCode,
          toCode: payload.toCode,
          reason: payload.reason,
        });
      } else if (payload.type === 'call_signal' && payload.toCode === this.profile.code) {
        this.callbacks.onEvent({
          type: 'call_signal',
          callId: payload.callId,
          fromCode: payload.fromCode,
          toCode: payload.toCode,
          signal: payload.signal,
        });
      }
    }
  }

  private reconcileWatchedPeers(): void {
    const registry = this.readRegistry();
    const now = Date.now();
    for (const code of this.watchedPeers) {
      const peer = registry[code];
      const isOnline = Boolean(peer && now - peer.lastSeen < PEER_TTL_MS);
      const presence: PresenceStatus = isOnline ? (peer?.presence ?? 'online') : 'offline';
      const prev = this.lastKnownPresence.get(code);
      if (prev !== presence) {
        this.lastKnownPresence.set(code, presence);
        this.callbacks.onEvent({
          type: 'peer_status',
          code,
          name: peer?.name,
          online: isOnline,
          presence,
        });
      }
    }
  }

  private broadcastEnvelope(envelope: DemoWireEnvelope): void {
    this.seenEnvelopes.add(envelope.envelopeId);
    if (this.channel) {
      try {
        this.channel.postMessage(envelope);
      } catch {
        // Channel might be closed
      }
    }
    try {
      localStorage.setItem(DEMO_STORAGE_EVENT_KEY, JSON.stringify(envelope));
    } catch {
      // Ignore storage quota errors
    }
  }

  private readRegistry(): Record<string, DemoPeerRecord> {
    try {
      const raw = localStorage.getItem(DEMO_PEERS_REGISTRY_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, DemoPeerRecord>;
      const now = Date.now();
      const cleaned: Record<string, DemoPeerRecord> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v && now - v.lastSeen < PEER_TTL_MS * 2) {
          cleaned[k] = v;
        }
      }
      return cleaned;
    } catch {
      return {};
    }
  }

  private upsertRegistryPeer(online: boolean): void {
    try {
      const registry = this.readRegistry();
      if (online) {
        registry[this.profile.code] = {
          code: this.profile.code,
          name: this.profile.name,
          tabId: this.tabId,
          lastSeen: Date.now(),
          presence: this.presence,
        };
      } else if (registry[this.profile.code]?.tabId === this.tabId) {
        delete registry[this.profile.code];
      }
      localStorage.setItem(DEMO_PEERS_REGISTRY_KEY, JSON.stringify(registry));
    } catch {
      // Ignore storage errors
    }
  }

  private makeEnvelopeId(): string {
    return `${this.tabId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}
