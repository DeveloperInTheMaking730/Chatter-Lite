export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ThreadConnectionStatus = 'pending_outgoing' | 'accepted' | 'declined' | 'offline';

export type MessageKind =
  | 'text'
  | 'voice'
  | 'image'
  | 'video'
  | 'file'
  | 'contact'
  | 'poll'
  | 'location';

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

export interface EncryptedFileMeta {
  keyB64: string;
  ivB64: string;
  mime: string;
  name: string;
  kind: 'image' | 'video' | 'file';
  compression?: 'gzip';
  originalSize?: number;
  compressedSize?: number;
}

export interface E2EEEnvelope {
  v: 1;
  alg: 'ECDH-P256-AES256-GCM' | 'GROUP-AES256-GCM';
  iv: string;
  ciphertext: string;
  senderPublicKey?: string;
  keyVersion?: number;
}

export interface WrappedGroupKeyEntry {
  wrappedKey: string;
  iv: string;
  senderCode: string;
  senderPublicKey: string;
  keyVersion: number;
}

export interface UploadedAttachment {
  kind: 'image' | 'video' | 'file';
  url: string;
  fileName: string;
  fileSize: number;
  fileMime: string;
  fileEncryption?: EncryptedFileMeta;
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
  | { kind: 'ice'; candidate: RTCIceCandidateInit }
  | { kind: 'screen'; sharing: boolean; paused?: boolean };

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
  quinnSmartReply?: boolean;
  quinnTone?: 'friendly' | 'professional' | 'brief' | 'witty';
  quinnContext?: string;
}

export interface UserProfile {
  name: string;
  code: string;
  avatar?: string;
  mood?: string;
}

export interface AuthenticatedAccount {
  accountCode: string;
  name: string;
  friendCode: string;
  avatar?: string;
  mood?: string;
  blockedCodes?: string[];
  autoMessageConfig?: AutoMessageConfig;
  createdAt: number;
}

export interface IncomingConnectionRequest {
  fromCode: string;
  fromName: string;
  fromAvatar?: string;
  fromMood?: string;
  fromPublicKey?: string;
  timestamp: number;
}

export interface PollOption {
  id: string;
  text: string;
  votes: string[];
}

export interface PollData {
  question: string;
  allowMultiple: boolean;
  closed?: boolean;
  closedAt?: number;
  closedByCode?: string;
  options: PollOption[];
}

export type GroupHistoryShareMode =
  | 'none'
  | 'hours_24'
  | 'days_7'
  | 'days_30'
  | 'custom_date'
  | 'all';

export interface GroupHistoryPolicy {
  mode: GroupHistoryShareMode;
  since?: number;
}

export type MessageFontStyle = 'default' | 'serif' | 'mono' | 'rounded' | 'handwritten';

export interface QuotedMessageRef {
  id: string;
  senderCode: string;
  senderName: string;
  kind?: MessageKind;
  text: string;
  fromGroupCode?: string;
  fromGroupName?: string;
}

export interface QuinnAutomationSettings {
  moderateUsernames: boolean;
  moderateAvatars: boolean;
  autoCompressImages: boolean;
  liveVoiceCaptions: boolean;
  autoAwayReply: boolean;
  adaptiveChatStyle: boolean;
  autoMinimizeCalls: boolean;
}

export type MessageE2EEStatus = 'decrypted' | 'key_pending' | 'decrypt_failed' | 'unencrypted';

export interface CallRecordData {
  callType: CallType;
  direction: 'outgoing' | 'incoming';
  durationSec: number;
  endedBy: 'self' | 'peer' | 'error';
}

export interface ChatLocationPoint {
  lat: number;
  lng: number;
  t: number;
  accuracyMeters?: number;
}

export interface QuinnGoInsight {
  fetchedAt: number;
  summary: string;
  senderLabel: string;
  peerLabel: string;
  forwardEtaMin?: number | null;
  forwardDistanceKm?: number | null;
  reverseEtaMin?: number | null;
  reverseDistanceKm?: number | null;
  twoWayAvailable: boolean;
}

export interface ChatLocationData {
  sessionId: string;
  active: boolean;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  speedMps?: number | null;
  headingDeg?: number | null;
  startedAt: number;
  updatedAt: number;
  trail: ChatLocationPoint[];
  quinnGo?: QuinnGoInsight;
}

export interface ChatMessage {
  id: string;
  chatCode: string;
  senderCode: string;
  senderName: string;
  kind?: MessageKind;
  text: string;
  fontStyle?: MessageFontStyle;
  replyTo?: QuotedMessageRef;
  audioDataUrl?: string;
  audioDurationSec?: number;
  mediaUrl?: string;
  mediaProvider?: MediaProvider;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  fileEncryption?: EncryptedFileMeta;
  sharedCode?: string;
  sharedName?: string;
  poll?: PollData;
  callRecord?: CallRecordData;
  location?: ChatLocationData;
  e2ee?: E2EEEnvelope;
  e2eeStatus?: MessageE2EEStatus;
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
  forwarded?: boolean;
  editedAt?: number;
  allowCopy?: boolean;
}

export interface GroupMember {
  code: string;
  name: string;
  avatar?: string;
  role?: 'admin' | 'member';
  joinedAt: number;
  historyVisibleSince?: number;
}

export interface GroupRoomRecord {
  id: string;
  name: string;
  createdByCode: string;
  createdAt: number;
  lastActivity: number;
  historyPolicy?: GroupHistoryPolicy;
  wrappedKeys?: Record<string, WrappedGroupKeyEntry>;
  members: GroupMember[];
  messages: ChatMessage[];
}

export interface GroupInviteRecord {
  token: string;
  groupId: string;
  createdAt: number;
  expiresAt: number;
  historyPolicy?: GroupHistoryPolicy;
}

export interface GroupInvitePreview {
  token: string;
  groupId: string;
  groupName: string;
  memberCount: number;
  expiresAt: number;
  historyPolicy?: GroupHistoryPolicy;
}

export interface ChatThread {
  code: string;
  name: string;
  avatar?: string;
  mood?: string;
  online: boolean;
  presence?: PresenceStatus;
  isTyping: boolean;
  typingPeers?: Record<string, string>;
  peerPublicKey?: string;
  connectionStatus: ThreadConnectionStatus;
  unreadCount: number;
  lastActivity: number;
  messages: ChatMessage[];
  isGroup?: boolean;
  createdByCode?: string;
  historyPolicy?: GroupHistoryPolicy;
  wrappedKeys?: Record<string, WrappedGroupKeyEntry>;
  members?: GroupMember[];
}

export interface ScheduledMessageRecord {
  id: string;
  fromCode: string;
  fromName: string;
  fromAvatar?: string;
  toCode: string;
  text: string;
  e2ee?: E2EEEnvelope;
  selfE2ee?: E2EEEnvelope;
  scheduledAt: number;
  createdAt: number;
}

export interface DispatchedScheduledMessage extends ScheduledMessageRecord {
  dispatchedAt: number;
  delivered: boolean;
}

export type ServerOutboundEvent =
  | {
      type: 'registered';
      code: string;
      name: string;
      avatar?: string | null;
      mood?: string | null;
      publicKey?: string | null;
    }
  | { type: 'register_error'; message: string }
  | { type: 'profile_update_error'; message: string }
  | {
      type: 'peer_status';
      code: string;
      name?: string;
      avatar?: string | null;
      mood?: string | null;
      publicKey?: string | null;
      online: boolean;
      presence?: PresenceStatus;
    }
  | {
      type: 'key_exchange';
      fromCode: string;
      publicKey: string;
    }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
      fromMood?: string | null;
      fromPublicKey?: string | null;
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
      fromMood?: string | null;
      fromPublicKey?: string | null;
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
      e2ee?: E2EEEnvelope;
      fontStyle?: MessageFontStyle;
      replyTo?: QuotedMessageRef;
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
      forwarded?: boolean;
      allowCopy?: boolean;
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
      type: 'edit_message';
      messageId: string;
      fromCode: string;
      toCode: string;
      text: string;
      e2ee?: E2EEEnvelope;
      editedAt: number;
    }
  | {
      type: 'delete_message';
      messageId: string;
      fromCode: string;
      toCode: string;
    }
  | {
      type: 'toggle_message_copy';
      messageId: string;
      fromCode: string;
      toCode: string;
      allowCopy: boolean;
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
    }
  | {
      type: 'groups_sync';
      groups: GroupRoomRecord[];
    }
  | {
      type: 'group_joined';
      group: GroupRoomRecord;
    }
  | {
      type: 'group_members_updated';
      groupId: string;
      members: GroupMember[];
    }
  | {
      type: 'group_keys_updated';
      groupId: string;
      wrappedKeys: Record<string, WrappedGroupKeyEntry>;
    }
  | {
      type: 'group_message';
      groupId: string;
      message: ChatMessage;
    }
  | {
      type: 'group_typing';
      groupId: string;
      fromCode: string;
      fromName: string;
      isTyping: boolean;
    }
  | {
      type: 'group_reaction';
      groupId: string;
      messageId: string;
      fromCode: string;
      emoji: string;
      action: ReactionAction;
    }
  | {
      type: 'group_pin_message';
      groupId: string;
      messageId: string;
      fromCode: string;
      fromName?: string;
      pinned: boolean;
      pinnedAt: number;
    }
  | {
      type: 'group_edit_message';
      groupId: string;
      messageId: string;
      fromCode: string;
      text: string;
      e2ee?: E2EEEnvelope;
      editedAt: number;
    }
  | {
      type: 'group_delete_message';
      groupId: string;
      messageId: string;
      fromCode: string;
    }
  | {
      type: 'group_toggle_message_copy';
      groupId: string;
      messageId: string;
      fromCode: string;
      allowCopy: boolean;
    }
  | {
      type: 'group_poll_updated';
      groupId: string;
      messageId: string;
      poll: PollData;
    }
  | {
      type: 'group_history_policy_updated';
      groupId: string;
      historyPolicy: GroupHistoryPolicy;
    }
  | {
      type: 'location_update';
      messageId: string;
      fromCode: string;
      toCode: string;
      e2ee: E2EEEnvelope;
      timestamp: number;
    }
  | {
      type: 'group_location_update';
      groupId: string;
      messageId: string;
      fromCode: string;
      e2ee: E2EEEnvelope;
      timestamp: number;
    };

export type ClientInboundEvent =
  | {
      type: 'register';
      code: string;
      name: string;
      avatar?: string | null;
      mood?: string | null;
      publicKey?: string | null;
    }
  | {
      type: 'update_profile';
      name: string;
      avatar?: string | null;
      mood?: string | null;
      publicKey?: string | null;
    }
  | { type: 'sync_blocked'; blockedCodes: string[] }
  | { type: 'block_user'; targetCode: string }
  | { type: 'unblock_user'; targetCode: string }
  | { type: 'key_exchange'; toCode: string; publicKey: string }
  | { type: 'set_presence'; presence: 'online' | 'away' }
  | { type: 'lookup'; targetCode: string }
  | {
      type: 'connect_request';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
      fromMood?: string | null;
      toCode: string;
      timestamp: number;
    }
  | {
      type: 'connect_response';
      fromCode: string;
      fromName: string;
      fromAvatar?: string | null;
      fromMood?: string | null;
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
      e2ee?: E2EEEnvelope;
      fontStyle?: MessageFontStyle;
      replyTo?: QuotedMessageRef;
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
      forwarded?: boolean;
      allowCopy?: boolean;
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
      type: 'edit_message';
      messageId: string;
      fromCode: string;
      toCode: string;
      text: string;
      e2ee?: E2EEEnvelope;
      editedAt: number;
    }
  | {
      type: 'delete_message';
      messageId: string;
      fromCode: string;
      toCode: string;
    }
  | {
      type: 'toggle_message_copy';
      messageId: string;
      fromCode: string;
      toCode: string;
      allowCopy: boolean;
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
      e2ee?: E2EEEnvelope;
      selfE2ee?: E2EEEnvelope;
      scheduledAt: number;
    }
  | {
      type: 'update_scheduled_message';
      id: string;
      toCode: string;
      text: string;
      e2ee?: E2EEEnvelope;
      selfE2ee?: E2EEEnvelope;
      scheduledAt: number;
    }
  | {
      type: 'cancel_scheduled_message';
      id: string;
    }
  | {
      type: 'send_scheduled_now';
      id: string;
    }
  | {
      type: 'group_message';
      groupId: string;
      id: string;
      fromCode: string;
      fromName: string;
      kind?: MessageKind;
      text: string;
      e2ee?: E2EEEnvelope;
      fontStyle?: MessageFontStyle;
      replyTo?: QuotedMessageRef;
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
      forwarded?: boolean;
      allowCopy?: boolean;
    }
  | {
      type: 'group_typing';
      groupId: string;
      fromCode: string;
      fromName: string;
      isTyping: boolean;
    }
  | {
      type: 'group_reaction';
      groupId: string;
      messageId: string;
      fromCode: string;
      emoji: string;
      action: ReactionAction;
    }
  | {
      type: 'group_pin_message';
      groupId: string;
      messageId: string;
      fromCode: string;
      fromName?: string;
      pinned: boolean;
      pinnedAt: number;
    }
  | {
      type: 'group_edit_message';
      groupId: string;
      messageId: string;
      fromCode: string;
      text: string;
      e2ee?: E2EEEnvelope;
      editedAt: number;
    }
  | {
      type: 'group_delete_message';
      groupId: string;
      messageId: string;
      fromCode: string;
    }
  | {
      type: 'group_toggle_message_copy';
      groupId: string;
      messageId: string;
      fromCode: string;
      allowCopy: boolean;
    }
  | {
      type: 'location_update';
      messageId: string;
      fromCode: string;
      toCode: string;
      e2ee: E2EEEnvelope;
      timestamp: number;
    }
  | {
      type: 'group_location_update';
      groupId: string;
      messageId: string;
      fromCode: string;
      e2ee: E2EEEnvelope;
      timestamp: number;
    };
