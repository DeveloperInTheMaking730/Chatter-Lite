import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { BUILTIN_EMOJI_CATALOG, EMOJI_GROUP_SET } from './src/lib/emojiData';
import { sanitizeAvatarValue } from './src/lib/avatars';
import type {
  DispatchedScheduledMessage,
  EmojiGroupId,
  EmojiItem,
  ScheduledMessageRecord,
} from './src/types/chat';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSocket extends WebSocket {
  userCode?: string;
  userName?: string;
  userAvatar?: string;
  userPresence?: 'online' | 'away';
  isAlive?: boolean;
}

type MediaProvider = 'klipy' | 'imgflip' | 'giphy';
type UploadAttachmentKind = 'image' | 'video' | 'file';

interface NormalizedMediaItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  provider: MediaProvider;
  width?: number;
  height?: number;
}

interface StoredUploadRecord {
  id: string;
  token: string;
  kind: UploadAttachmentKind;
  fileName: string;
  fileMime: string;
  fileSize: number;
  createdAt: number;
}

interface StoredAccountRecord {
  accountCode: string;
  name: string;
  friendCode: string;
  avatar?: string;
  passwordSalt: string;
  passwordHash: string;
  autoMessageConfig?: {
    enabled: boolean;
    text: string;
  };
  createdAt: number;
  updatedAt: number;
}

const CODE_REGEX = /^\d{6}$/;
const LEGACY_CODE_REGEX = /^[A-Z0-9]{6}$/;
const ACCOUNT_CODE_REGEX = /^[A-Z0-9]{15}$/;
const UPLOAD_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPLOAD_TOKEN_REGEX = /^[0-9a-f]{32}$/i;
const UPLOAD_PATH_REGEX =
  /^\/api\/uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\?token=([0-9a-f]{32})$/i;
const ACCOUNT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const IMGFLIP_CACHE_TTL_MS = 10 * 60 * 1000;
const EMOJI_CACHE_TTL_MS = 60 * 60 * 1000;
const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const DATA_DIR = path.resolve(__dirname, '.data');
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const SCHEDULED_FILE = path.resolve(DATA_DIR, 'scheduled.json');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const MAX_SCHEDULED_PER_USER = 50;
const MAX_SCHEDULE_HORIZON_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_SCHEDULE_LEAD_MS = 5 * 1000;
const DISPATCHED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NODE_TIMER_DELAY_MS = 2_000_000_000;
const SAFE_INLINE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const SAFE_INLINE_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
]);
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SECRET_FILE = path.resolve(DATA_DIR, 'session-secret.key');
let sessionSigningKey = process.env.SESSION_SECRET?.trim() || '';
const DUMMY_SALT = 'chatter_lite_dummy_salt_v1';
const DUMMY_HASH = crypto.scryptSync('dummy-fallback-password', DUMMY_SALT, 64).toString('hex');

async function ensureSessionSigningKey(): Promise<string> {
  if (sessionSigningKey) return sessionSigningKey;
  try {
    const existing = (await fs.readFile(SESSION_SECRET_FILE, 'utf8')).trim();
    if (existing.length >= 32) {
      sessionSigningKey = existing;
      return sessionSigningKey;
    }
  } catch {
    // Secret file does not exist yet
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(SESSION_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Fall back to in-memory key if filesystem write fails
  }
  sessionSigningKey = generated;
  return sessionSigningKey;
}

function normalizeAccountCode(raw: unknown): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 15);
}

function generateUniqueAccountCode(existing: Map<string, StoredAccountRecord>): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = '';
    for (let i = 0; i < 15; i++) {
      code += ACCOUNT_CODE_ALPHABET[crypto.randomInt(0, ACCOUNT_CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) {
      return code;
    }
  }
  throw new Error('Unable to generate unique account code.');
}

function hashPassword(password: string): { passwordSalt: string; passwordHash: string } {
  const passwordSalt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, passwordSalt, 64).toString('hex');
  return { passwordSalt, passwordHash };
}

function verifyPassword(password: string, salt: string, storedHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function signSessionToken(accountCode: string): string {
  const payload = {
    sub: accountCode,
    iat: Date.now(),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', sessionSigningKey)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(authHeader: unknown): string | null {
  if (!sessionSigningKey || typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', sessionSigningKey)
    .update(payloadB64)
    .digest('base64url');

  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (
      typeof parsed?.sub !== 'string' ||
      !ACCOUNT_CODE_REGEX.test(parsed.sub) ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

function sanitizeAccount(record: StoredAccountRecord) {
  return {
    accountCode: record.accountCode,
    name: record.name,
    friendCode: record.friendCode,
    avatar: sanitizeAvatarValue(record.avatar),
    autoMessageConfig: record.autoMessageConfig,
    createdAt: record.createdAt,
  };
}

function sanitizeAutoMessageConfig(raw: unknown): { enabled: boolean; text: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 280) : '';
  return {
    enabled: Boolean(obj.enabled),
    text: text || "I'm currently away and will reply as soon as I'm back.",
  };
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeMediaOrUploadUrl(raw: unknown): raw is string {
  if (isSafeHttpUrl(raw)) return true;
  if (typeof raw !== 'string') return false;
  return UPLOAD_PATH_REGEX.test(raw.trim());
}

function sanitizeUploadFileName(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : 'attachment';
  const base = path.basename(str.replace(/[\r\n\0/\\]+/g, ' ').trim());
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 120).trim();
  return cleaned || 'attachment';
}

function sanitizeUploadMime(raw: unknown, fileName: string): { kind: UploadAttachmentKind; mime: string } {
  const mime = typeof raw === 'string' ? raw.split(';')[0].trim().toLowerCase().slice(0, 100) : '';
  const ext = path.extname(fileName).toLowerCase();

  if (SAFE_INLINE_IMAGE_MIMES.has(mime)) {
    return { kind: 'image', mime };
  }
  if (!mime && (ext === '.jpg' || ext === '.jpeg')) return { kind: 'image', mime: 'image/jpeg' };
  if (!mime && ext === '.png') return { kind: 'image', mime: 'image/png' };
  if (!mime && ext === '.webp') return { kind: 'image', mime: 'image/webp' };
  if (!mime && ext === '.gif') return { kind: 'image', mime: 'image/gif' };

  if (SAFE_INLINE_VIDEO_MIMES.has(mime)) {
    return { kind: 'video', mime };
  }
  if (!mime && ext === '.mp4') return { kind: 'video', mime: 'video/mp4' };
  if (!mime && ext === '.webm') return { kind: 'video', mime: 'video/webm' };
  if (!mime && ext === '.ogv') return { kind: 'video', mime: 'video/ogg' };
  if (!mime && ext === '.mov') return { kind: 'video', mime: 'video/quicktime' };

  return {
    kind: 'file',
    mime: mime || 'application/octet-stream',
  };
}

function isMediaProvider(raw: unknown): raw is MediaProvider {
  return raw === 'klipy' || raw === 'imgflip' || raw === 'giphy';
}

function asPositiveNumber(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : undefined;
}

async function startServer() {
  await ensureSessionSigningKey();
  const app = express();
  app.use('/api/uploads', express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }));
  app.use(express.json({ limit: '128kb' }));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const accountsByCode = new Map<string, StoredAccountRecord>();
  try {
    const rawAccounts = await fs.readFile(ACCOUNTS_FILE, 'utf8');
    const parsed = JSON.parse(rawAccounts) as StoredAccountRecord[];
    if (Array.isArray(parsed)) {
      for (const acc of parsed) {
        if (
          acc &&
          ACCOUNT_CODE_REGEX.test(acc.accountCode) &&
          LEGACY_CODE_REGEX.test(acc.friendCode) &&
          typeof acc.passwordSalt === 'string' &&
          typeof acc.passwordHash === 'string'
        ) {
          if (!CODE_REGEX.test(acc.friendCode)) {
            const digest = crypto.createHash('sha256').update(acc.friendCode).digest();
            const numericNum = digest.readUInt32BE(0) % 1000000;
            acc.friendCode = numericNum.toString().padStart(6, '0');
          }
          accountsByCode.set(acc.accountCode, acc);
        }
      }
    }
  } catch {
    // No existing accounts store yet
  }

  let writeQueue: Promise<void> = Promise.resolve();
  function persistAccounts(): Promise<void> {
    const snapshot = JSON.stringify(Array.from(accountsByCode.values()), null, 2);
    writeQueue = writeQueue.then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${ACCOUNTS_FILE}.tmp`;
      await fs.writeFile(tmpPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, ACCOUNTS_FILE);
    });
    return writeQueue;
  }

  const pendingScheduled = new Map<string, ScheduledMessageRecord>();
  const dispatchedScheduled = new Map<string, DispatchedScheduledMessage>();
  const scheduledTimers = new Map<string, NodeJS.Timeout>();

  try {
    const rawScheduled = await fs.readFile(SCHEDULED_FILE, 'utf8');
    const parsed = JSON.parse(rawScheduled) as {
      pending?: ScheduledMessageRecord[];
      dispatched?: DispatchedScheduledMessage[];
    };
    const now = Date.now();
    if (Array.isArray(parsed?.pending)) {
      for (const item of parsed.pending) {
        if (
          item &&
          typeof item.id === 'string' &&
          item.id.trim() &&
          CODE_REGEX.test(String(item.fromCode || '')) &&
          CODE_REGEX.test(String(item.toCode || '')) &&
          typeof item.text === 'string' &&
          item.text.trim() &&
          typeof item.scheduledAt === 'number' &&
          Number.isFinite(item.scheduledAt)
        ) {
          pendingScheduled.set(item.id, {
            ...item,
            fromAvatar: sanitizeAvatarValue(item.fromAvatar),
          });
        }
      }
    }
    if (Array.isArray(parsed?.dispatched)) {
      for (const item of parsed.dispatched) {
        if (
          item &&
          typeof item.id === 'string' &&
          CODE_REGEX.test(String(item.fromCode || '')) &&
          CODE_REGEX.test(String(item.toCode || '')) &&
          typeof item.dispatchedAt === 'number' &&
          now - item.dispatchedAt <= DISPATCHED_RETENTION_MS
        ) {
          dispatchedScheduled.set(item.id, {
            ...item,
            fromAvatar: sanitizeAvatarValue(item.fromAvatar),
          });
        }
      }
    }
  } catch {
    // No existing scheduled store yet
  }

  let scheduledWriteQueue: Promise<void> = Promise.resolve();
  function persistScheduled(): Promise<void> {
    const now = Date.now();
    for (const [id, entry] of dispatchedScheduled.entries()) {
      if (now - entry.dispatchedAt > DISPATCHED_RETENTION_MS) {
        dispatchedScheduled.delete(id);
      }
    }
    const snapshot = JSON.stringify(
      {
        pending: Array.from(pendingScheduled.values()),
        dispatched: Array.from(dispatchedScheduled.values()),
      },
      null,
      2
    );
    scheduledWriteQueue = scheduledWriteQueue.then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${SCHEDULED_FILE}.tmp`;
      await fs.writeFile(tmpPath, snapshot, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, SCHEDULED_FILE);
    });
    return scheduledWriteQueue;
  }

  // Sliding-window rate limiter for login attempts
  const loginFailures = new Map<string, number[]>();
  const LOGIN_WINDOW_MS = 15 * 60 * 1000;
  const MAX_LOGIN_FAILURES = 10;

  function isLoginRateLimited(key: string): boolean {
    const now = Date.now();
    const recent = (loginFailures.get(key) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
    if (recent.length > 0) {
      loginFailures.set(key, recent);
    } else {
      loginFailures.delete(key);
    }
    return recent.length >= MAX_LOGIN_FAILURES;
  }

  function recordLoginFailure(key: string): void {
    const now = Date.now();
    const recent = (loginFailures.get(key) ?? []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
    recent.push(now);
    loginFailures.set(key, recent);
  }

  // Active users indexed by 6-char Friend Code
  const clientsByCode = new Map<string, ClientSocket>();
  // Presence subscriptions: targetCode -> Set<subscriberCode>
  const subscribersByTarget = new Map<string, Set<string>>();

  function sendJson(socket: WebSocket, data: unknown) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(data));
    }
  }

  function subscribePresence(subscriberCode: string, targetCode: string) {
    if (!subscribersByTarget.has(targetCode)) {
      subscribersByTarget.set(targetCode, new Set());
    }
    subscribersByTarget.get(targetCode)!.add(subscriberCode);
  }

  function notifyPresence(
    targetCode: string,
    online: boolean,
    name?: string,
    presence?: 'online' | 'away' | 'offline',
    avatar?: string
  ) {
    const subscribers = subscribersByTarget.get(targetCode);
    if (!subscribers) return;

    const resolvedPresence = presence ?? (online ? 'online' : 'offline');

    for (const subCode of subscribers) {
      const subSocket = clientsByCode.get(subCode);
      if (subSocket) {
        sendJson(subSocket, {
          type: 'peer_status',
          code: targetCode,
          name,
          avatar: avatar ?? null,
          online,
          presence: resolvedPresence,
        });
      }
    }
  }

  function clearScheduledTimer(id: string) {
    const existingTimer = scheduledTimers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      scheduledTimers.delete(id);
    }
  }

  function dispatchScheduledMessage(id: string) {
    clearScheduledTimer(id);
    const record = pendingScheduled.get(id);
    if (!record) return;
    pendingScheduled.delete(id);

    const sentAt = Date.now();
    const senderSocket = clientsByCode.get(record.fromCode);
    const senderOnline = Boolean(senderSocket && senderSocket.readyState === WebSocket.OPEN);
    const fromName = senderSocket?.userName || record.fromName || record.fromCode;
    const fromAvatar = senderSocket?.userAvatar ?? record.fromAvatar;

    const recipient = clientsByCode.get(record.toCode);
    const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

    if (delivered && recipient) {
      sendJson(recipient, {
        type: 'message',
        id: record.id,
        fromCode: record.fromCode,
        fromName,
        fromAvatar,
        toCode: record.toCode,
        kind: 'text',
        text: record.text,
        timestamp: sentAt,
      });
    }

    if (senderOnline && senderSocket) {
      subscribePresence(record.fromCode, record.toCode);
      sendJson(senderSocket, {
        type: 'scheduled_dispatched',
        scheduled: {
          ...record,
          fromName,
          fromAvatar,
        },
        delivered,
        sentAt,
      });
    } else {
      dispatchedScheduled.set(record.id, {
        ...record,
        fromName,
        fromAvatar,
        dispatchedAt: sentAt,
        delivered,
      });
    }

    void persistScheduled().catch(() => {
      // Ignore persistence errors during timer dispatch
    });
  }

  function armScheduledTimer(record: ScheduledMessageRecord) {
    clearScheduledTimer(record.id);
    const remaining = record.scheduledAt - Date.now();
    if (remaining <= 0) {
      const immediateTimer = setTimeout(() => {
        dispatchScheduledMessage(record.id);
      }, 200);
      scheduledTimers.set(record.id, immediateTimer);
      return;
    }

    if (remaining > MAX_NODE_TIMER_DELAY_MS) {
      const chunkTimer = setTimeout(() => {
        const latest = pendingScheduled.get(record.id);
        if (latest) {
          armScheduledTimer(latest);
        }
      }, MAX_NODE_TIMER_DELAY_MS);
      scheduledTimers.set(record.id, chunkTimer);
      return;
    }

    const timer = setTimeout(() => {
      dispatchScheduledMessage(record.id);
    }, remaining);
    scheduledTimers.set(record.id, timer);
  }

  function syncScheduledForUser(socket: ClientSocket, userCode: string) {
    const pending = Array.from(pendingScheduled.values())
      .filter((item) => item.fromCode === userCode)
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    const dispatched = Array.from(dispatchedScheduled.values())
      .filter((item) => item.fromCode === userCode)
      .sort((a, b) => a.dispatchedAt - b.dispatchedAt);

    if (dispatched.length > 0) {
      for (const item of dispatched) {
        dispatchedScheduled.delete(item.id);
      }
      void persistScheduled().catch(() => {
        // Ignore cleanup persistence error
      });
    }

    sendJson(socket, {
      type: 'scheduled_sync',
      pending,
      dispatched,
    });
  }

  for (const record of pendingScheduled.values()) {
    armScheduledTimer(record);
  }

  wss.on('connection', (ws: ClientSocket) => {
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (raw) => {
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (event.type === 'register') {
        const code = String(event.code || '').toUpperCase().trim();
        const name = String(event.name || '').trim().slice(0, 40);
        const avatar = sanitizeAvatarValue(event.avatar);

        if (!CODE_REGEX.test(code) || !name) {
          sendJson(ws, {
            type: 'register_error',
            message: 'Invalid Friend Code or display name.',
          });
          return;
        }

        const existing = clientsByCode.get(code);
        if (existing && existing !== ws && existing.readyState === WebSocket.OPEN) {
          existing.close(4001, 'Replaced by new connection');
        }

        ws.userCode = code;
        ws.userName = name;
        ws.userAvatar = avatar;
        ws.userPresence = 'online';
        clientsByCode.set(code, ws);

        sendJson(ws, { type: 'registered', code, name, avatar: avatar ?? null });
        notifyPresence(code, true, name, 'online', avatar);
        syncScheduledForUser(ws, code);
        return;
      }

      if (!ws.userCode) return;

      if (event.type === 'update_profile') {
        const nextName = String(event.name || '').trim().slice(0, 40);
        if (nextName) {
          ws.userName = nextName;
        }
        if ('avatar' in event) {
          ws.userAvatar = sanitizeAvatarValue(event.avatar);
        }
        let updatedPending = false;
        for (const item of pendingScheduled.values()) {
          if (item.fromCode === ws.userCode) {
            item.fromName = ws.userName || item.fromName;
            item.fromAvatar = ws.userAvatar;
            updatedPending = true;
          }
        }
        if (updatedPending) {
          void persistScheduled().catch(() => {
            // Ignore persistence error
          });
        }
        notifyPresence(
          ws.userCode,
          true,
          ws.userName,
          ws.userPresence ?? 'online',
          ws.userAvatar
        );
        return;
      }

      if (event.type === 'set_presence') {
        const presence = event.presence === 'away' ? 'away' : 'online';
        ws.userPresence = presence;
        notifyPresence(ws.userCode, true, ws.userName, presence, ws.userAvatar);
        return;
      }

      if (event.type === 'lookup') {
        const targetCode = String(event.targetCode || '').toUpperCase().trim();
        if (!CODE_REGEX.test(targetCode)) return;

        subscribePresence(ws.userCode, targetCode);

        const targetSocket = clientsByCode.get(targetCode);
        const targetOnline = Boolean(targetSocket && targetSocket.readyState === WebSocket.OPEN);
        sendJson(ws, {
          type: 'peer_status',
          code: targetCode,
          name: targetSocket?.userName,
          avatar: targetSocket?.userAvatar ?? null,
          online: targetOnline,
          presence: targetOnline ? (targetSocket?.userPresence ?? 'online') : 'offline',
        });
        return;
      }

      if (event.type === 'connect_request') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
        if (!CODE_REGEX.test(toCode)) return;

        subscribePresence(ws.userCode, toCode);
        const recipient = clientsByCode.get(toCode);
        const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

        if (delivered && recipient) {
          subscribePresence(toCode, ws.userCode);
          sendJson(recipient, {
            type: 'connect_request',
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            fromAvatar: ws.userAvatar ?? null,
            toCode,
            timestamp,
          });
        }

        sendJson(ws, {
          type: 'connect_ack',
          toCode,
          delivered,
        });
        return;
      }

      if (event.type === 'connect_response') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const accepted = Boolean(event.accepted);
        if (!CODE_REGEX.test(toCode)) return;

        subscribePresence(ws.userCode, toCode);
        const requester = clientsByCode.get(toCode);
        if (requester && requester.readyState === WebSocket.OPEN) {
          sendJson(requester, {
            type: 'connect_response',
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            fromAvatar: ws.userAvatar ?? null,
            toCode,
            accepted,
          });
        }
        return;
      }

      if (event.type === 'message') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const kind =
          event.kind === 'voice'
            ? 'voice'
            : event.kind === 'image'
            ? 'image'
            : event.kind === 'video'
            ? 'video'
            : event.kind === 'file'
            ? 'file'
            : event.kind === 'contact'
            ? 'contact'
            : 'text';
        const text = String(event.text || '').trim().slice(0, 4000);
        const audioDataUrl =
          kind === 'voice' &&
          typeof event.audioDataUrl === 'string' &&
          event.audioDataUrl.startsWith('data:audio/') &&
          event.audioDataUrl.length <= 750_000
            ? event.audioDataUrl
            : undefined;
        const audioDurationSec =
          kind === 'voice' && typeof event.audioDurationSec === 'number'
            ? Math.max(0, Math.min(120, Math.round(event.audioDurationSec)))
            : undefined;
        const isAttachmentKind = kind === 'image' || kind === 'video' || kind === 'file';
        const mediaUrl =
          isAttachmentKind && isSafeMediaOrUploadUrl(event.mediaUrl)
            ? event.mediaUrl.trim()
            : undefined;
        const mediaProvider =
          kind === 'image' && isMediaProvider(event.mediaProvider)
            ? event.mediaProvider
            : undefined;
        const fileName =
          isAttachmentKind && typeof event.fileName === 'string'
            ? sanitizeUploadFileName(event.fileName)
            : undefined;
        const fileMime =
          isAttachmentKind && typeof event.fileMime === 'string'
            ? event.fileMime.trim().slice(0, 100) || undefined
            : undefined;
        const fileSize =
          isAttachmentKind &&
          typeof event.fileSize === 'number' &&
          Number.isFinite(event.fileSize) &&
          event.fileSize > 0 &&
          event.fileSize <= MAX_UPLOAD_BYTES
            ? Math.round(event.fileSize)
            : undefined;
        const rawSharedCode =
          kind === 'contact' ? String(event.sharedCode || '').trim() : '';
        const sharedCode =
          kind === 'contact' && CODE_REGEX.test(rawSharedCode) ? rawSharedCode : undefined;
        const sharedName =
          kind === 'contact' && typeof event.sharedName === 'string'
            ? event.sharedName.trim().slice(0, 40) || undefined
            : undefined;
        const id = String(event.id || '');
        const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
        const isAutoMessage = Boolean(event.isAutoMessage);

        if (!CODE_REGEX.test(toCode) || !id) return;
        const isPayloadValid =
          (kind === 'text' && Boolean(text)) ||
          (kind === 'voice' && Boolean(audioDataUrl)) ||
          (isAttachmentKind && Boolean(mediaUrl)) ||
          (kind === 'contact' && Boolean(sharedCode));

        if (!isPayloadValid) {
          sendJson(ws, {
            type: 'message_ack',
            id,
            toCode,
            delivered: false,
          });
          return;
        }

        subscribePresence(ws.userCode, toCode);

        const recipient = clientsByCode.get(toCode);
        const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

        if (delivered && recipient) {
          sendJson(recipient, {
            type: 'message',
            id,
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            fromAvatar: ws.userAvatar ?? null,
            toCode,
            kind,
            text:
              text ||
              (kind === 'voice'
                ? 'Voice message'
                : kind === 'image'
                ? fileName || 'Image'
                : kind === 'video'
                ? fileName || 'Video'
                : kind === 'file'
                ? fileName || 'File attachment'
                : kind === 'contact'
                ? `Friend Code: ${sharedCode}`
                : ''),
            audioDataUrl,
            audioDurationSec,
            mediaUrl,
            mediaProvider,
            fileName,
            fileSize,
            fileMime,
            sharedCode,
            sharedName,
            timestamp,
            isAutoMessage,
          });
        }

        sendJson(ws, {
          type: 'message_ack',
          id,
          toCode,
          delivered,
        });
        return;
      }

      if (event.type === 'reaction') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const messageId = String(event.messageId || '').trim();
        const emoji = String(event.emoji || '').trim();
        const action = event.action === 'remove' ? 'remove' : 'add';

        if (!CODE_REGEX.test(toCode) || !messageId || !emoji || emoji.length > 32) return;

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'reaction',
            messageId,
            fromCode: ws.userCode,
            toCode,
            emoji,
            action,
          });
        }
        return;
      }

      if (event.type === 'typing') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const isTyping = Boolean(event.isTyping);
        const recipient = clientsByCode.get(toCode);

        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'typing',
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            toCode,
            isTyping,
          });
        }
        return;
      }

      if (event.type === 'read_receipt') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        if (!CODE_REGEX.test(toCode) || toCode === ws.userCode) return;

        const rawIds = Array.isArray(event.messageIds) ? event.messageIds : [];
        const messageIds: string[] = [];
        const seen = new Set<string>();
        for (const rawId of rawIds) {
          if (typeof rawId !== 'string') continue;
          const trimmed = rawId.trim();
          if (!trimmed || trimmed.length > 80 || seen.has(trimmed)) continue;
          seen.add(trimmed);
          messageIds.push(trimmed);
          if (messageIds.length >= 150) break;
        }
        if (messageIds.length === 0) return;

        const readAt =
          typeof event.readAt === 'number' && Number.isFinite(event.readAt) && event.readAt > 0
            ? event.readAt
            : Date.now();

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'read_receipt',
            fromCode: ws.userCode,
            toCode,
            messageIds,
            readAt,
          });
        }
        return;
      }

      if (event.type === 'pin_message') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const messageId = typeof event.messageId === 'string' ? event.messageId.trim() : '';
        if (!CODE_REGEX.test(toCode) || toCode === ws.userCode || !messageId || messageId.length > 80) {
          return;
        }

        const pinned = Boolean(event.pinned);
        const now = Date.now();
        const pinnedAt =
          typeof event.pinnedAt === 'number' &&
          Number.isFinite(event.pinnedAt) &&
          event.pinnedAt > 0 &&
          event.pinnedAt <= now + 60_000
            ? event.pinnedAt
            : now;

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'pin_message',
            messageId,
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            toCode,
            pinned,
            pinnedAt,
          });
        }
        return;
      }

      if (event.type === 'call_invite') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const callId = String(event.callId || '').trim();
        const callType = event.callType === 'video' ? 'video' : 'voice';
        const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
        if (!CODE_REGEX.test(toCode) || !callId) return;

        subscribePresence(ws.userCode, toCode);
        const recipient = clientsByCode.get(toCode);
        const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

        if (delivered && recipient) {
          subscribePresence(toCode, ws.userCode);
          sendJson(recipient, {
            type: 'call_invite',
            callId,
            callType,
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            toCode,
            timestamp,
          });
        }

        sendJson(ws, {
          type: 'call_ack',
          callId,
          toCode,
          delivered,
        });
        return;
      }

      if (event.type === 'call_response') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const callId = String(event.callId || '').trim();
        const accepted = Boolean(event.accepted);
        const reason = event.reason === 'busy' ? 'busy' : 'declined';
        if (!CODE_REGEX.test(toCode) || !callId) return;

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'call_response',
            callId,
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            toCode,
            accepted,
            reason: accepted ? undefined : reason,
          });
        }
        return;
      }

      if (event.type === 'call_end') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const callId = String(event.callId || '').trim();
        const reason =
          event.reason === 'cancel' ||
          event.reason === 'offline' ||
          event.reason === 'error'
            ? event.reason
            : 'hangup';
        if (!CODE_REGEX.test(toCode) || !callId) return;

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'call_end',
            callId,
            fromCode: ws.userCode,
            toCode,
            reason,
          });
        }
        return;
      }

      if (event.type === 'call_signal') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const callId = String(event.callId || '').trim();
        if (!CODE_REGEX.test(toCode) || !callId || !event.signal || typeof event.signal !== 'object') {
          return;
        }

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'call_signal',
            callId,
            fromCode: ws.userCode,
            toCode,
            signal: event.signal,
          });
        }
        return;
      }

      if (event.type === 'call_reaction') {
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const callId = String(event.callId || '').trim();
        const emoji = String(event.emoji || '').trim();
        if (!CODE_REGEX.test(toCode) || !callId || !emoji || emoji.length > 32) {
          return;
        }

        const recipient = clientsByCode.get(toCode);
        if (recipient && recipient.readyState === WebSocket.OPEN) {
          sendJson(recipient, {
            type: 'call_reaction',
            callId,
            fromCode: ws.userCode,
            fromName: ws.userName || ws.userCode,
            toCode,
            emoji,
          });
        }
        return;
      }

      if (event.type === 'schedule_message') {
        const id = typeof event.id === 'string' ? event.id.trim() : '';
        const toCode = String(event.toCode || '').toUpperCase().trim();
        const text = typeof event.text === 'string' ? event.text.trim().slice(0, 4000) : '';
        const scheduledAt =
          typeof event.scheduledAt === 'number' && Number.isFinite(event.scheduledAt)
            ? Math.round(event.scheduledAt)
            : 0;
        const now = Date.now();

        if (!id || id.length > 80 || !CODE_REGEX.test(toCode) || toCode === ws.userCode) {
          sendJson(ws, {
            type: 'scheduled_error',
            id: id || undefined,
            message: 'Invalid scheduled recipient or message identifier.',
          });
          return;
        }
        if (!text) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: 'Message text cannot be empty.',
          });
          return;
        }
        if (
          scheduledAt < now + MIN_SCHEDULE_LEAD_MS ||
          scheduledAt > now + MAX_SCHEDULE_HORIZON_MS
        ) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: 'Scheduled time must be between 5 seconds and 30 days in the future.',
          });
          return;
        }
        if (pendingScheduled.has(id)) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: 'A scheduled message with this ID already exists.',
          });
          return;
        }

        const userCount = Array.from(pendingScheduled.values()).filter(
          (item) => item.fromCode === ws.userCode
        ).length;
        if (userCount >= MAX_SCHEDULED_PER_USER) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: `You can queue up to ${MAX_SCHEDULED_PER_USER} scheduled messages at a time.`,
          });
          return;
        }

        const record: ScheduledMessageRecord = {
          id,
          fromCode: ws.userCode,
          fromName: ws.userName || ws.userCode,
          fromAvatar: ws.userAvatar,
          toCode,
          text,
          scheduledAt,
          createdAt: now,
        };
        pendingScheduled.set(id, record);
        armScheduledTimer(record);
        void persistScheduled().catch(() => {
          // Ignore persistence errors
        });
        sendJson(ws, { type: 'scheduled_saved', scheduled: record });
        return;
      }

      if (event.type === 'update_scheduled_message') {
        const id = typeof event.id === 'string' ? event.id.trim() : '';
        const existing = id ? pendingScheduled.get(id) : undefined;
        if (!existing || existing.fromCode !== ws.userCode) {
          sendJson(ws, {
            type: 'scheduled_error',
            id: id || undefined,
            message: 'Scheduled message not found.',
          });
          return;
        }

        const toCode = String(event.toCode || existing.toCode).toUpperCase().trim();
        const text = typeof event.text === 'string' ? event.text.trim().slice(0, 4000) : '';
        const scheduledAt =
          typeof event.scheduledAt === 'number' && Number.isFinite(event.scheduledAt)
            ? Math.round(event.scheduledAt)
            : 0;
        const now = Date.now();

        if (!CODE_REGEX.test(toCode) || toCode !== existing.toCode || !text) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: 'Invalid scheduled message update.',
          });
          return;
        }
        if (
          scheduledAt < now + MIN_SCHEDULE_LEAD_MS ||
          scheduledAt > now + MAX_SCHEDULE_HORIZON_MS
        ) {
          sendJson(ws, {
            type: 'scheduled_error',
            id,
            message: 'Scheduled time must be between 5 seconds and 30 days in the future.',
          });
          return;
        }

        const updated: ScheduledMessageRecord = {
          ...existing,
          fromName: ws.userName || existing.fromName,
          fromAvatar: ws.userAvatar,
          text,
          scheduledAt,
        };
        pendingScheduled.set(id, updated);
        armScheduledTimer(updated);
        void persistScheduled().catch(() => {
          // Ignore persistence errors
        });
        sendJson(ws, { type: 'scheduled_saved', scheduled: updated });
        return;
      }

      if (event.type === 'cancel_scheduled_message') {
        const id = typeof event.id === 'string' ? event.id.trim() : '';
        const existing = id ? pendingScheduled.get(id) : undefined;
        if (!existing || existing.fromCode !== ws.userCode) {
          return;
        }
        clearScheduledTimer(id);
        pendingScheduled.delete(id);
        void persistScheduled().catch(() => {
          // Ignore persistence errors
        });
        sendJson(ws, {
          type: 'scheduled_cancelled',
          id,
          toCode: existing.toCode,
        });
        return;
      }

      if (event.type === 'send_scheduled_now') {
        const id = typeof event.id === 'string' ? event.id.trim() : '';
        const existing = id ? pendingScheduled.get(id) : undefined;
        if (!existing || existing.fromCode !== ws.userCode) {
          return;
        }
        dispatchScheduledMessage(id);
        return;
      }
    });

    ws.on('close', () => {
      if (ws.userCode && clientsByCode.get(ws.userCode) === ws) {
        const closedCode = ws.userCode;
        clientsByCode.delete(closedCode);
        notifyPresence(closedCode, false, ws.userName, 'offline', ws.userAvatar);
        for (const [target, subs] of subscribersByTarget.entries()) {
          subs.delete(closedCode);
          if (subs.size === 0) {
            subscribersByTarget.delete(target);
          }
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      const sock = client as ClientSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        return;
      }
      sock.isAlive = false;
      sock.ping();
    });

    // Prune expired login rate-limit windows
    const now = Date.now();
    for (const [key, timestamps] of loginFailures.entries()) {
      const active = timestamps.filter((ts) => now - ts < LOGIN_WINDOW_MS);
      if (active.length === 0) {
        loginFailures.delete(key);
      } else if (active.length !== timestamps.length) {
        loginFailures.set(key, active);
      }
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  let imgflipCache: { items: NormalizedMediaItem[]; fetchedAt: number } | null = null;
  let emojiCatalogCache: { items: EmojiItem[]; fetchedAt: number } | null = null;
  let emojiFetchInFlight: Promise<EmojiItem[]> | null = null;

  function cleanEmojiName(raw: unknown): string {
    const str = typeof raw === 'string' ? raw.trim() : '';
    return str.replace(/^E\d+\.\d+\s+/i, '').slice(0, 80);
  }

  async function loadUpstreamEmojis(apiKey: string): Promise<EmojiItem[]> {
    if (emojiCatalogCache && Date.now() - emojiCatalogCache.fetchedAt < EMOJI_CACHE_TTL_MS) {
      return emojiCatalogCache.items;
    }
    if (emojiFetchInFlight) {
      return emojiFetchInFlight;
    }

    emojiFetchInFlight = (async () => {
      const endpoint = `https://emoji-api.com/emojis?access_key=${encodeURIComponent(apiKey)}`;
      const upstream = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });

      if (!upstream.ok) {
        if (emojiCatalogCache) {
          return emojiCatalogCache.items;
        }
        const statusErr = new Error(
          upstream.status === 429
            ? 'Emoji API rate limit reached. Please wait a moment and try again.'
            : 'Unable to fetch emojis from Emoji API right now.'
        ) as Error & { statusCode?: number };
        statusErr.statusCode = upstream.status === 429 ? 429 : 502;
        throw statusErr;
      }

      const payload = (await upstream.json()) as unknown;
      if (!Array.isArray(payload)) {
        if (emojiCatalogCache) {
          return emojiCatalogCache.items;
        }
        const apiErr = payload as { status?: string; message?: string };
        const err = new Error(apiErr?.message || 'Invalid response from Emoji API.') as Error & {
          statusCode?: number;
        };
        err.statusCode = 502;
        throw err;
      }

      const normalized: EmojiItem[] = [];
      const seenChars = new Set<string>();

      for (const rawItem of payload) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const entry = rawItem as Record<string, unknown>;
        const character = typeof entry.character === 'string' ? entry.character.trim() : '';
        const group = typeof entry.group === 'string' ? entry.group.trim() : '';
        if (!character || character.length > 32 || !EMOJI_GROUP_SET.has(group)) continue;
        if (seenChars.has(character)) continue;
        seenChars.add(character);

        const name = cleanEmojiName(entry.unicodeName) || String(entry.slug || 'emoji');
        const slug =
          typeof entry.slug === 'string' && entry.slug.trim()
            ? entry.slug.trim().slice(0, 80)
            : `emoji-${normalized.length}`;
        const rawKeywords = Array.isArray(entry.keywords) ? entry.keywords : [];
        const keywords: string[] = [];
        for (const kw of rawKeywords) {
          if (typeof kw === 'string' && kw.trim()) {
            keywords.push(kw.trim().toLowerCase().slice(0, 32));
            if (keywords.length >= 12) break;
          }
        }

        normalized.push({
          slug,
          character,
          name,
          group: group as EmojiGroupId,
          keywords,
        });
      }

      if (normalized.length === 0) {
        if (emojiCatalogCache) {
          return emojiCatalogCache.items;
        }
        throw new Error('Emoji API returned an empty catalog.');
      }

      emojiCatalogCache = { items: normalized, fetchedAt: Date.now() };
      return normalized;
    })().finally(() => {
      emojiFetchInFlight = null;
    });

    return emojiFetchInFlight;
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeUsers: clientsByCode.size });
  });

  app.post('/api/quinn/chat', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    const previousInteractionId =
      typeof body.previousInteractionId === 'string' && body.previousInteractionId.trim().length > 0
        ? body.previousInteractionId.trim()
        : undefined;
    const styleSamples = Array.isArray(body.styleSamples)
      ? body.styleSamples
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(-4)
      : [];

    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const combinedSample = [...styleSamples, prompt].join(' ');
    const hasLowercaseStart = /^[a-z]/.test(prompt);
    const hasCasualMarkers = /\b(yo|hey|lol|tbh|idk|btw|ngl|gonna|wanna|kinda|pls|thx)\b/i.test(
      combinedSample
    );
    const hasFormalMarkers = /\b(please|kindly|regarding|therefore|however|summarize|analyze|explain)\b/i.test(
      combinedSample
    );
    const hasEmoji = /[\u{1F300}-\u{1FAFF}]/u.test(combinedSample);

    const styleHints: string[] = [];
    if (hasCasualMarkers || hasLowercaseStart) {
      styleHints.push('User leans casual/relaxed—match their conversational energy without forcing slang.');
    } else if (hasFormalMarkers) {
      styleHints.push('User leans structured/polished—keep tone crisp, clear, and direct.');
    }
    if (hasEmoji) {
      styleHints.push('User uses emojis—an occasional subtle emoji is fine if natural.');
    } else {
      styleHints.push('Avoid emojis unless the user uses them.');
    }

    const systemInstruction = [
      'You are Quinn, a sharp, reliable AI assistant.',
      'Core rules:',
      
      '- Zero fluff, zero filler, no unsolicited disclaimers or robotic sign-offs.',
      '- Be accurate and practical. If something is uncertain, say so briefly.',
      '- Quickly mirror the user’s communication style (tone, formality, pacing, and level of technical detail).',
      '- Never use LaTeX or $ dollar-sign math formatting; always write clean Unicode symbols like ×, ÷, and real superscripts (e.g., 10³⁰) in plain text.',
     '- Keep normal replies short and straight to the point, unless the user asks you to draft a full letter, email, or document—in which case write the complete, polished draft ready to copy.',

      styleHints.length > 0 ? `Style cues from user: ${styleHints.join(' ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

      try {
      const ai = new GoogleGenAI({ apiKey });
    const modelsToTry = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
      let interaction: Awaited<ReturnType<typeof ai.interactions.create>> | null = null;
      let lastError: unknown = null;

      for (const model of modelsToTry) {
        try {
          interaction = await ai.interactions.create({
            model,
            input: prompt,
            system_instruction: systemInstruction,
            ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
          });
          break;
        } catch (err) {
          lastError = err;
          const errText = err instanceof Error ? err.message : String(err);
          // Only fall back to the next model on temporary overload / rate-limit errors
          if (!/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand/i.test(errText)) {
            throw err;
          }
        }
      }

      if (!interaction) {
        throw lastError ?? new Error('All Gemini models are temporarily busy.');
      }

      const reply = interaction.output_text?.trim() || 'No response generated.';
      res.json({
        reply,
        interactionId: interaction.id,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to reach Gemini API.';
      res.status(502).json({ error: message });
    }
  });


  app.post('/api/auth/setup', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
    const friendCode = String(body.friendCode || '').toUpperCase().trim();
    const avatar = sanitizeAvatarValue(body.avatar);
    const password = typeof body.password === 'string' ? body.password : '';
    const autoMessageConfig = sanitizeAutoMessageConfig(body.autoMessageConfig);

    if (!name) {
      res.status(400).json({ error: 'Display name is required.' });
      return;
    }
    if (!CODE_REGEX.test(friendCode)) {
      res.status(400).json({ error: 'Friend Code must be 6 digits (0-9).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    try {
      const accountCode = generateUniqueAccountCode(accountsByCode);
      const { passwordSalt, passwordHash } = hashPassword(password);
      const now = Date.now();
      const record: StoredAccountRecord = {
        accountCode,
        name,
        friendCode,
        avatar,
        passwordSalt,
        passwordHash,
        autoMessageConfig,
        createdAt: now,
        updatedAt: now,
      };
      accountsByCode.set(accountCode, record);
      await persistAccounts();

      const token = signSessionToken(accountCode);
      res.status(201).json({
        accountCode,
        token,
        account: sanitizeAccount(record),
      });
    } catch {
      res.status(500).json({ error: 'Unable to save your account right now.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const accountCode = normalizeAccountCode(body.accountCode);
    const password = typeof body.password === 'string' ? body.password : '';
    const clientIp = req.ip || 'unknown';
    const rateKey = `${clientIp}:${accountCode || 'invalid'}`;

    if (isLoginRateLimited(rateKey)) {
      res.status(429).json({
        error: 'Too many failed login attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    if (!ACCOUNT_CODE_REGEX.test(accountCode) || !password || password.length > 128) {
      recordLoginFailure(rateKey);
      res.status(401).json({ error: 'Invalid 15-character code or password.' });
      return;
    }

    const record = accountsByCode.get(accountCode);
    if (!record) {
      // Perform constant-cost scrypt work to avoid timing differences
      verifyPassword(password, DUMMY_SALT, DUMMY_HASH);
      recordLoginFailure(rateKey);
      res.status(401).json({ error: 'Invalid 15-character code or password.' });
      return;
    }

    const valid = verifyPassword(password, record.passwordSalt, record.passwordHash);
    if (!valid) {
      recordLoginFailure(rateKey);
      res.status(401).json({ error: 'Invalid 15-character code or password.' });
      return;
    }

    loginFailures.delete(rateKey);
    const token = signSessionToken(record.accountCode);
    res.json({
      token,
      account: sanitizeAccount(record),
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const accountCode = verifySessionToken(req.headers.authorization);
    if (!accountCode) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const record = accountsByCode.get(accountCode);
    if (!record) {
      res.status(401).json({ error: 'Account session is no longer valid.' });
      return;
    }
    res.json({ account: sanitizeAccount(record) });
  });

  app.patch('/api/auth/account', async (req, res) => {
    const accountCode = verifySessionToken(req.headers.authorization);
    if (!accountCode) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const record = accountsByCode.get(accountCode);
    if (!record) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.name === 'string') {
      const cleanedName = body.name.trim().slice(0, 40);
      if (cleanedName) record.name = cleanedName;
    }
    if (typeof body.friendCode === 'string') {
      const cleanedCode = body.friendCode.toUpperCase().trim();
      if (CODE_REGEX.test(cleanedCode)) record.friendCode = cleanedCode;
    }
    if ('avatar' in body) {
      record.avatar = sanitizeAvatarValue(body.avatar);
    }
    if (body.autoMessageConfig !== undefined) {
      const cleanedAuto = sanitizeAutoMessageConfig(body.autoMessageConfig);
      if (cleanedAuto) record.autoMessageConfig = cleanedAuto;
    }
    record.updatedAt = Date.now();

    try {
      await persistAccounts();
      res.json({ account: sanitizeAccount(record) });
    } catch {
      res.status(500).json({ error: 'Unable to update account settings.' });
    }
  });

  // Upload endpoint for images, videos, and files (strict 20 MB limit, token-gated serving)
  async function pruneExpiredUploads() {
    try {
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      const entries = await fs.readdir(UPLOADS_DIR);
      const now = Date.now();
      for (const entry of entries) {
        if (!entry.endsWith('.json')) continue;
        const metaPath = path.resolve(UPLOADS_DIR, entry);
        if (!metaPath.startsWith(UPLOADS_DIR + path.sep)) continue;
        try {
          const raw = await fs.readFile(metaPath, 'utf8');
          const parsed = JSON.parse(raw) as StoredUploadRecord;
          if (!parsed?.createdAt || now - parsed.createdAt > UPLOAD_TTL_MS) {
            const binPath = path.resolve(UPLOADS_DIR, `${entry.slice(0, -5)}.bin`);
            await fs.unlink(metaPath).catch(() => {});
            if (binPath.startsWith(UPLOADS_DIR + path.sep)) {
              await fs.unlink(binPath).catch(() => {});
            }
          }
        } catch {
          // Ignore malformed meta entries
        }
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  void pruneExpiredUploads();

  app.post('/api/uploads', async (req, res) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : null;
    if (!buffer || buffer.length === 0) {
      res.status(400).json({ error: 'Upload file is empty or missing.' });
      return;
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({ error: 'File exceeds the 20 MB limit.' });
      return;
    }

    const rawHeaderName =
      typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '';
    let decodedName = rawHeaderName;
    try {
      decodedName = decodeURIComponent(rawHeaderName);
    } catch {
      decodedName = rawHeaderName;
    }

    const fileName = sanitizeUploadFileName(decodedName);
    const { kind, mime } = sanitizeUploadMime(req.headers['content-type'], fileName);
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(16).toString('hex');
    const createdAt = Date.now();

    const binPath = path.resolve(UPLOADS_DIR, `${id}.bin`);
    const metaPath = path.resolve(UPLOADS_DIR, `${id}.json`);
    if (
      !binPath.startsWith(UPLOADS_DIR + path.sep) ||
      !metaPath.startsWith(UPLOADS_DIR + path.sep)
    ) {
      res.status(400).json({ error: 'Invalid upload destination.' });
      return;
    }

    const record: StoredUploadRecord = {
      id,
      token,
      kind,
      fileName,
      fileMime: mime,
      fileSize: buffer.length,
      createdAt,
    };

    try {
      await fs.mkdir(UPLOADS_DIR, { recursive: true });
      await fs.writeFile(binPath, buffer, { mode: 0o600 });
      await fs.writeFile(metaPath, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
      res.status(201).json({
        kind,
        url: `/api/uploads/${id}?token=${token}`,
        fileName,
        fileSize: buffer.length,
        fileMime: mime,
      });
    } catch {
      res.status(500).json({ error: 'Unable to store uploaded file right now.' });
    }
  });

  app.get('/api/uploads/:id', async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!UPLOAD_ID_REGEX.test(id) || !UPLOAD_TOKEN_REGEX.test(token)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const metaPath = path.resolve(UPLOADS_DIR, `${id}.json`);
    const binPath = path.resolve(UPLOADS_DIR, `${id}.bin`);
    if (
      !metaPath.startsWith(UPLOADS_DIR + path.sep) ||
      !binPath.startsWith(UPLOADS_DIR + path.sep)
    ) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    try {
      const rawMeta = await fs.readFile(metaPath, 'utf8');
      const record = JSON.parse(rawMeta) as StoredUploadRecord;
      const providedBuf = Buffer.from(token.toLowerCase(), 'utf8');
      const expectedBuf = Buffer.from(String(record.token || '').toLowerCase(), 'utf8');
      if (
        providedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        res.status(403).json({ error: 'Invalid access token.' });
        return;
      }

      if (Date.now() - record.createdAt > UPLOAD_TTL_MS) {
        res.status(410).json({ error: 'This attachment has expired.' });
        return;
      }

      const forceDownload = req.query.download === '1';
      const canServeInline =
        !forceDownload &&
        (SAFE_INLINE_IMAGE_MIMES.has(record.fileMime) ||
          SAFE_INLINE_VIDEO_MIMES.has(record.fileMime));

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const safeDownloadName = sanitizeUploadFileName(record.fileName).replace(/"/g, '');
      if (canServeInline) {
        res.setHeader('Content-Type', record.fileMime);
        res.setHeader('Content-Disposition', `inline; filename="${safeDownloadName}"`);
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      }

      res.sendFile(binPath, (err) => {
        if (err && !res.headersSent) {
          res.status(404).json({ error: 'File not found.' });
        }
      });
    } catch {
      res.status(404).json({ error: 'File not found.' });
    }
  });

  app.post('/api/auth/change-password', async (req, res) => {
    const accountCode = verifySessionToken(req.headers.authorization);
    if (!accountCode) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const record = accountsByCode.get(accountCode);
    if (!record) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!verifyPassword(currentPassword, record.passwordSalt, record.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const { passwordSalt, passwordHash } = hashPassword(newPassword);
    record.passwordSalt = passwordSalt;
    record.passwordHash = passwordHash;
    record.updatedAt = Date.now();

    try {
      await persistAccounts();
      const token = signSessionToken(record.accountCode);
      res.json({ ok: true, token });
    } catch {
      res.status(500).json({ error: 'Unable to update password right now.' });
    }
  });

  app.get('/api/media/klipy', async (req, res) => {
    const apiKey = process.env.KLIPY_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'KLIPY_API_KEY is not configured in server environment secrets.',
        missingKey: true,
      });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const endpoint = q
      ? `https://api.klipy.com/api/v1/${encodeURIComponent(apiKey)}/gifs/search?q=${encodeURIComponent(q)}&page=1&per_page=18`
      : `https://api.klipy.com/api/v1/${encodeURIComponent(apiKey)}/gifs/trending?page=1&per_page=18`;

    try {
      const upstream = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        res.status(upstream.status === 429 ? 429 : 502).json({
          error:
            upstream.status === 429
              ? 'KLIPY rate limit reached. Please wait a moment and try again.'
              : 'Unable to fetch GIFs from KLIPY right now.',
        });
        return;
      }

      const payload = (await upstream.json()) as {
        data?: { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
      };

      const rawItems = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.data?.data)
        ? payload.data.data
        : [];

      const items: NormalizedMediaItem[] = [];
      for (const item of rawItems) {
        if (!item || item.type === 'ad') continue;
        const f = (item.file ?? item.files ?? {}) as Record<string, Record<string, Record<string, unknown>>>;
        const previewCandidate =
          (f?.sm?.webp?.url as string | undefined) ||
          (f?.sm?.gif?.url as string | undefined) ||
          (f?.xs?.gif?.url as string | undefined) ||
          (f?.md?.webp?.url as string | undefined) ||
          (f?.md?.gif?.url as string | undefined) ||
          (f?.webp?.url as unknown as string | undefined) ||
          (f?.gif?.url as unknown as string | undefined) ||
          (f?.hd?.gif?.url as string | undefined);
        const fullCandidate =
          (f?.md?.gif?.url as string | undefined) ||
          (f?.sm?.gif?.url as string | undefined) ||
          (f?.gif?.url as unknown as string | undefined) ||
          (f?.hd?.gif?.url as string | undefined) ||
          previewCandidate;

        if (!isSafeHttpUrl(previewCandidate) || !isSafeHttpUrl(fullCandidate)) continue;

        items.push({
          id: String(item.id ?? item.slug ?? items.length),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'KLIPY GIF',
          previewUrl: previewCandidate,
          url: fullCandidate,
          provider: 'klipy',
          width: asPositiveNumber(f?.md?.gif?.width ?? f?.sm?.gif?.width),
          height: asPositiveNumber(f?.md?.gif?.height ?? f?.sm?.gif?.height),
        });
      }

      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Network error while reaching KLIPY.' });
    }
  });

  app.get('/api/media/imgflip', async (_req, res) => {
    if (imgflipCache && Date.now() - imgflipCache.fetchedAt < IMGFLIP_CACHE_TTL_MS) {
      res.json({ items: imgflipCache.items });
      return;
    }

    try {
      const upstream = await fetch('https://api.imgflip.com/get_memes', {
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Unable to load memes from Imgflip right now.' });
        return;
      }

      const payload = (await upstream.json()) as {
        success?: boolean;
        data?: { memes?: Array<Record<string, unknown>> };
      };
      const rawMemes = Array.isArray(payload?.data?.memes) ? payload.data.memes : [];

      const items: NormalizedMediaItem[] = [];
      for (const meme of rawMemes) {
        if (!meme || !isSafeHttpUrl(meme.url)) continue;
        items.push({
          id: String(meme.id ?? items.length),
          title: typeof meme.name === 'string' && meme.name.trim() ? meme.name.trim() : 'Meme',
          previewUrl: meme.url,
          url: meme.url,
          provider: 'imgflip',
          width: asPositiveNumber(meme.width),
          height: asPositiveNumber(meme.height),
        });
      }

      imgflipCache = { items, fetchedAt: Date.now() };
      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Network error while reaching Imgflip.' });
    }
  });

  app.get('/api/media/giphy', async (req, res) => {
    const apiKey = process.env.GIPHY_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'GIPHY_API_KEY is not configured in server environment secrets.',
        missingKey: true,
      });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const endpoint = q
      ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}&limit=18&rating=pg-13`
      : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(apiKey)}&limit=18&rating=pg-13`;

    try {
      const upstream = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        res.status(upstream.status === 429 ? 429 : 502).json({
          error:
            upstream.status === 429
              ? 'GIPHY hourly rate limit reached. Try KLIPY or Memes, or check back shortly.'
              : 'Unable to fetch GIFs from GIPHY right now.',
        });
        return;
      }

      const payload = (await upstream.json()) as {
        data?: Array<Record<string, unknown>>;
      };
      const rawItems = Array.isArray(payload?.data) ? payload.data : [];

      const items: NormalizedMediaItem[] = [];
      for (const item of rawItems) {
        if (!item || item.type === 'ad') continue;
        const images = (item.images ?? {}) as Record<string, Record<string, unknown>>;
        const previewCandidate =
          (images?.fixed_width_small?.url as string | undefined) ||
          (images?.fixed_width?.url as string | undefined) ||
          (images?.downsized?.url as string | undefined) ||
          (images?.original?.url as string | undefined);
        const fullCandidate =
          (images?.downsized?.url as string | undefined) ||
          (images?.fixed_width?.url as string | undefined) ||
          (images?.original?.url as string | undefined) ||
          previewCandidate;

        if (!isSafeHttpUrl(previewCandidate) || !isSafeHttpUrl(fullCandidate)) continue;

        items.push({
          id: String(item.id ?? items.length),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'GIPHY GIF',
          previewUrl: previewCandidate,
          url: fullCandidate,
          provider: 'giphy',
          width: asPositiveNumber(images?.fixed_width?.width ?? images?.downsized?.width),
          height: asPositiveNumber(images?.fixed_width?.height ?? images?.downsized?.height),
        });
      }

      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Network error while reaching GIPHY.' });
    }
  });

  app.get('/api/emojis', async (req, res) => {
    const apiKey = process.env.EMOJI_API_KEY?.trim();
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 80) : '';
    const rawCategory =
      typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : 'all';
    const category = EMOJI_GROUP_SET.has(rawCategory) ? (rawCategory as EmojiGroupId) : 'all';

    const parsedLimit = Number(req.query.limit);
    const limit = Number.isFinite(parsedLimit)
      ? Math.max(20, Math.min(400, Math.floor(parsedLimit)))
      : 120;
    const parsedOffset = Number(req.query.offset);
    const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0;

    let catalog: EmojiItem[] = BUILTIN_EMOJI_CATALOG;
    let source: 'emoji-api' | 'builtin' = 'builtin';

    if (apiKey) {
      try {
        catalog = await loadUpstreamEmojis(apiKey);
        source = 'emoji-api';
      } catch {
        catalog = BUILTIN_EMOJI_CATALOG;
        source = 'builtin';
      }
    }

    let filtered =
      category === 'all' ? catalog : catalog.filter((item) => item.group === category);

    if (rawQ) {
      const terms = rawQ.split(/\s+/).filter(Boolean).slice(0, 5);
      const scored: Array<{ item: EmojiItem; score: number }> = [];

      for (const item of filtered) {
        const nameLower = item.name.toLowerCase();
        const slugLower = item.slug.toLowerCase();
        const kws = item.keywords ?? [];

        let totalScore = 0;
        let matchesAll = true;
        for (const term of terms) {
          if (nameLower === term || slugLower === term) {
            totalScore += 100;
          } else if (nameLower.startsWith(term) || slugLower.startsWith(term)) {
            totalScore += 60;
          } else if (nameLower.includes(term) || slugLower.includes(term)) {
            totalScore += 35;
          } else if (kws.some((k) => k === term)) {
            totalScore += 30;
          } else if (kws.some((k) => k.startsWith(term))) {
            totalScore += 20;
          } else if (kws.some((k) => k.includes(term))) {
            totalScore += 10;
          } else {
            matchesAll = false;
            break;
          }
        }
        if (matchesAll) {
          scored.push({ item, score: totalScore });
        }
      }

      scored.sort((a, b) => b.score - a.score);
      filtered = scored.map((entry) => entry.item);
    }

    const total = filtered.length;
    const pageItems = filtered.slice(offset, offset + limit).map((item) => ({
      slug: item.slug,
      character: item.character,
      name: item.name,
      group: item.group,
    }));

    res.json({
      items: pageItems,
      total,
      hasMore: offset + pageItems.length < total,
      source,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Chatter Lite server listening on http://localhost:${port}`);
  });
}

startServer();
