export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ThreadConnectionStatus = 'pending_outgoing' | 'accepted' | 'declined' | 'offline';

export type MessageKind = 'text' | 'voice' | 'image' | 'video' | 'file' | 'contact';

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

export interface UploadedAttachment {
  kind: 'image' | 'video' | 'file';
  url: string;
  fileName: string;
  fileSize: number;
  fileMime: string;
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
  avatar?: string;
}

export interface AuthenticatedAccount {
  accountCode: string;
  name: string;
  friendCode: string;
  avatar?: string;
  autoMessageConfig?: AutoMessageConfig;
  createdAt: number;
}

export interface IncomingConnectionRequest {
  fromCode: string;
  fromName: string;
  fromAvatar?: string;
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
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  sharedCode?: string;
  sharedName?: string;
  reactions?: Record<string, string[]>;
  timestamp: number;
  status?: 'sending' | 'sent' | 'offline' | 'read';
  readAt?: number;
  readReceiptSent?: boolean;
  isAutoMessage?: boolean;
  pinned?: boolean;
  pinnedByCode?: string;
  pinnedByName?: string;
  pinnedAt?: number;
}

export interface ChatThread {
  code: string;
  name: string;
  avatar?: string;
  online: boolean;
  presence?: PresenceStatus;
  isTyping: boolean;
  connectionStatus: ThreadConnectionStatus;
  unreadCount: number;
  lastActivity: number;
  messages: ChatMessage[];
}

export interface ScheduledMessageRecord {
  id: string;
  fromCode: string;
  fromName: string;
  fromAvatar?: string;
  toCode: string;
  text: string;
  scheduledAt: number;
  createdAt: number;
}

export interface DispatchedScheduledMessage extends ScheduledMessageRecord {
  dispatchedAt: number;
  delivered: boolean;
}

export type ServerOutboundEvent =
  | { type: 'registered'; code: string; name: string; avatar?: string | null }
  | { type: 'register_error'; message: string }
  | {
      type: 'peer_status';
      code: string;
      name?: string;
      avatar?: string | null;
      online: boolean;
      presence?: PresenceStatus;
    }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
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
      fromAvatar?: string | null;
      toCode: string;
      accepted: boolean;
    }
  | {
      type: 'message';
      id: string;
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
      toCode: string;
      kind?: MessageKind;
      text: string;
      audioDataUrl?: string;
      audioDurationSec?: number;
      mediaUrl?: string;
      mediaProvider?: MediaProvider;
      fileName?: string;
      fileSize?: number;
      fileMime?: string;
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
      type: 'pin_message';
      messageId: string;
      fromCode: string;
      fromName?: string;
      toCode: string;
      pinned: boolean;
      pinnedAt: number;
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
    }
  | {
      type: 'scheduled_sync';
      pending: ScheduledMessageRecord[];
      dispatched: DispatchedScheduledMessage[];
    }
  | {
      type: 'scheduled_saved';
      scheduled: ScheduledMessageRecord;
    }
  | {
      type: 'scheduled_cancelled';
      id: string;
      toCode: string;
    }
  | {
      type: 'scheduled_dispatched';
      scheduled: ScheduledMessageRecord;
      delivered: boolean;
      sentAt: number;
    }
  | {
      type: 'scheduled_error';
      id?: string;
      message: string;
    };

export type ClientInboundEvent =
  | { type: 'register'; code: string; name: string; avatar?: string | null }
  | { type: 'update_profile'; name: string; avatar?: string | null }
  | { type: 'set_presence'; presence: 'online' | 'away' }
  | { type: 'lookup'; targetCode: string }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'connect_response';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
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
      fileName?: string;
      fileSize?: number;
      fileMime?: string;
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
      type: 'pin_message';
      messageId: string;
      fromCode: string;
      fromName?: string;
      toCode: string;
      pinned: boolean;
      pinnedAt: number;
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
    }
  | {
      type: 'schedule_message';
      id: string;
      toCode: string;
      text: string;
      scheduledAt: number;
    }
  | {
      type: 'update_scheduled_message';
      id: string;
      toCode: string;
      text: string;
      scheduledAt: number;
    }
  | {
      type: 'cancel_scheduled_message';
      id: string;
    }
  | {
      type: 'send_scheduled_now';
      id: string;
    };
