export type TransportMode = 'websocket' | 'demo';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ThreadConnectionStatus = 'pending_outgoing' | 'accepted' | 'declined' | 'offline';

export type MessageKind = 'text' | 'voice';

export type ReactionAction = 'add' | 'remove';

export interface UserProfile {
  name: string;
  code: string;
}

export interface IncomingConnectionRequest {
  fromCode: string;
  fromName: string;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  chatCode: string;
  senderCode: string;
  senderName: string;
  kind?: MessageKind;
  text: string;
  audioDataUrl?: string;
  audioDurationSec?: number;
  reactions?: Record<string, string[]>;
  timestamp: number;
  status?: 'sending' | 'sent' | 'offline';
}

export interface ChatThread {
  code: string;
  name: string;
  online: boolean;
  isTyping: boolean;
  connectionStatus: ThreadConnectionStatus;
  unreadCount: number;
  lastActivity: number;
  messages: ChatMessage[];
}

export type ServerOutboundEvent =
  | { type: 'registered'; code: string; name: string }
  | { type: 'register_error'; message: string }
  | { type: 'peer_status'; code: string; name?: string; online: boolean }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'connect_ack';
      toCode: string;
      delivered: boolean;
    }
  | {
      type: 'connect_response';
      fromCode: string;
      fromName: string;
      toCode: string;
      accepted: boolean;
    }
  | {
      type: 'message';
      id: string;
      fromCode: string;
      fromName: string;
      toCode: string;
      kind?: MessageKind;
      text: string;
      audioDataUrl?: string;
      audioDurationSec?: number;
      timestamp: number;
    }
  | {
      type: 'message_ack';
      id: string;
      toCode: string;
      delivered: boolean;
    }
  | {
      type: 'reaction';
      messageId: string;
      fromCode: string;
      toCode: string;
      emoji: string;
      action: ReactionAction;
    }
  | {
      type: 'typing';
      fromCode: string;
      fromName: string;
      toCode: string;
      isTyping: boolean;
    };

export type ClientInboundEvent =
  | { type: 'register'; code: string; name: string }
  | { type: 'lookup'; targetCode: string }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'connect_response';
      fromCode: string;
      fromName: string;
      toCode: string;
      accepted: boolean;
    }
  | {
      type: 'message';
      id: string;
      fromCode: string;
      fromName: string;
      toCode: string;
      kind?: MessageKind;
      text: string;
      audioDataUrl?: string;
      audioDurationSec?: number;
      timestamp: number;
    }
  | {
      type: 'reaction';
      messageId: string;
      fromCode: string;
      toCode: string;
      emoji: string;
      action: ReactionAction;
    }
  | {
      type: 'typing';
      fromCode: string;
      fromName: string;
      toCode: string;
      isTyping: boolean;
    };
