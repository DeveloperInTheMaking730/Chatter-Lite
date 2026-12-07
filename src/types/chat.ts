export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ThreadConnectionStatus = 'pending_outgoing' | 'accepted' | 'declined' | 'offline';

export type MessageKind = 'text' | 'voice' | 'image' | 'contact';

export type MediaProvider = 'klipy' | 'imgflip' | 'giphy';

export interface MediaItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  provider: MediaProvider;
  width?: number;
  height?: number;
}

export type EmojiGroupId =
  | 'smileys-emotion'
  | 'people-body'
  | 'animals-nature'
  | 'food-drink'
  | 'travel-places'
  | 'activities'
  | 'objects'
  | 'symbols'
  | 'flags';

export type EmojiCategoryId = 'recent' | 'all' | EmojiGroupId;

export interface EmojiItem {
  slug: string;
  character: string;
  name: string;
  group: EmojiGroupId;
  keywords?: string[];
}

export type ReactionAction = 'add' | 'remove';

export type PresenceStatus = 'online' | 'away' | 'offline';

export type PerformanceMode = 'standard' | 'feather';

export type CallType = 'voice' | 'video';

export interface CallReaction {
  id: string;
  emoji: string;
  senderName: string;
  isSelf: boolean;
  lane: number;
}

export type CallStatus = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected';

export type CallSignalPayload =
  | { kind: 'offer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'answer'; sdp: RTCSessionDescriptionInit }
  | { kind: 'ice'; candidate: RTCIceCandidateInit };

export interface CallSession {
  callId: string;
  peerCode: string;
  peerName: string;
  callType: CallType;
  direction: 'outgoing' | 'incoming';
  status: Exclude<CallStatus, 'idle'>;
  startedAt: number | null;
}

export interface AutoMessageConfig {
  enabled: boolean;
  text: string;
}

export interface UserProfile {
  name: string;
  code: string;
}

export interface AuthenticatedAccount {
  accountCode: string;
  name: string;
  friendCode: string;
  autoMessageConfig?: AutoMessageConfig;
  createdAt: number;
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
  mediaUrl?: string;
  mediaProvider?: MediaProvider;
  sharedCode?: string;
  sharedName?: string;
  reactions?: Record<string, string[]>;
  timestamp: number;
  status?: 'sending' | 'sent' | 'offline' | 'read';
  readAt?: number;
  readReceiptSent?: boolean;
  isAutoMessage?: boolean;
}

export interface ChatThread {
  code: string;
  name: string;
  online: boolean;
  presence?: PresenceStatus;
  isTyping: boolean;
  connectionStatus: ThreadConnectionStatus;
  unreadCount: number;
  lastActivity: number;
  messages: ChatMessage[];
}

export type ServerOutboundEvent =
  | { type: 'registered'; code: string; name: string }
  | { type: 'register_error'; message: string }
  | {
      type: 'peer_status';
      code: string;
      name?: string;
      online: boolean;
      presence?: PresenceStatus;
    }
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
      mediaUrl?: string;
      mediaProvider?: MediaProvider;
      sharedCode?: string;
      sharedName?: string;
      timestamp: number;
      isAutoMessage?: boolean;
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
    }
  | {
      type: 'read_receipt';
      fromCode: string;
      toCode: string;
      messageIds: string[];
      readAt: number;
    }
  | {
      type: 'call_invite';
      callId: string;
      callType: CallType;
      fromCode: string;
      fromName: string;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'call_ack';
      callId: string;
      toCode: string;
      delivered: boolean;
    }
  | {
      type: 'call_response';
      callId: string;
      fromCode: string;
      fromName: string;
      toCode: string;
      accepted: boolean;
      reason?: 'declined' | 'busy';
    }
  | {
      type: 'call_end';
      callId: string;
      fromCode: string;
      toCode: string;
      reason?: 'hangup' | 'cancel' | 'offline' | 'error';
    }
  | {
      type: 'call_signal';
      callId: string;
      fromCode: string;
      toCode: string;
      signal: CallSignalPayload;
    }
  | {
      type: 'call_reaction';
      callId: string;
      fromCode: string;
      fromName?: string;
      toCode: string;
      emoji: string;
    };

export type ClientInboundEvent =
  | { type: 'register'; code: string; name: string }
  | { type: 'set_presence'; presence: 'online' | 'away' }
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
      mediaUrl?: string;
      mediaProvider?: MediaProvider;
      sharedCode?: string;
      sharedName?: string;
      timestamp: number;
      isAutoMessage?: boolean;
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
    }
  | {
      type: 'read_receipt';
      fromCode: string;
      toCode: string;
      messageIds: string[];
      readAt: number;
    }
  | {
      type: 'call_invite';
      callId: string;
      callType: CallType;
      fromCode: string;
      fromName: string;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'call_response';
      callId: string;
      fromCode: string;
      fromName: string;
      toCode: string;
      accepted: boolean;
      reason?: 'declined' | 'busy';
    }
  | {
      type: 'call_end';
      callId: string;
      fromCode: string;
      toCode: string;
      reason?: 'hangup' | 'cancel' | 'offline' | 'error';
    }
  | {
      type: 'call_signal';
      callId: string;
      fromCode: string;
      toCode: string;
      signal: CallSignalPayload;
    }
  | {
      type: 'call_reaction';
      callId: string;
      fromCode: string;
      toCode: string;
      emoji: string;
    };
