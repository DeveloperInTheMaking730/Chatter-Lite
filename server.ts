import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import { Pool } from 'pg';
import { WebSocket, WebSocketServer } from 'ws';
import { BUILTIN_EMOJI_CATALOG, EMOJI_GROUP_SET } from './src/lib/emojiData';
import { sanitizeAvatarValue } from './src/lib/avatars';
import type {
  ChatMessage,
  DispatchedScheduledMessage,
  EmojiGroupId,
  EmojiItem,
  GroupHistoryPolicy,
  GroupHistoryShareMode,
  GroupMember,
  GroupRoomRecord,
  MessageKind,
  PollData,
  PollOption,
  ReactionAction,
  ReplyPreview,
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
const GROUP_ID_REGEX = /^GC-[A-Z0-9]{6,16}$/;
const INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,48}$/;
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

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeDatabaseUrl(raw?: string): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  if (/^DATABASE_URL\s*=/i.test(value)) {
    value = value.replace(/^DATABASE_URL\s*=/i, '').trim();
  }

  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  const embeddedMatch = /postgres(?:ql)?:\/\/[^\s'"]+/i.exec(value);
  if (!embeddedMatch) {
    return null;
  }
  value = embeddedMatch[0];

  let parsed: URL | null = null;
  try {
    parsed = new URL(value);
  } catch {
    const authMatch =
      /^(postgres(?:ql)?:\/\/)([^:@\s]+):(.+)@([^/@\s]+(?::\d+)?(?:\/.*)?)$/i.exec(value);
    if (authMatch) {
      const [, scheme, user, pass, rest] = authMatch;
      const repaired = `${scheme}${encodeURIComponent(decodeURIComponentSafe(user))}:${encodeURIComponent(pass)}@${rest}`;
      try {
        parsed = new URL(repaired);
        value = repaired;
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed) return null;
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return null;
  }

  const host = parsed.hostname.trim().toLowerCase();
  if (!host || host === 'base' || host.includes('[') || host.includes(']')) {
    return null;
  }

  return value;
}

async function startServer() {
  await ensureSessionSigningKey();
  const app = express();
  app.use('/api/uploads', express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }));
  app.use('/api/voice/transcribe', express.json({ limit: '12mb' }));
  app.use('/api/groups', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '128kb' }));
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const rawDatabaseUrl = process.env.DATABASE_URL?.trim();
  const databaseUrl = normalizeDatabaseUrl(rawDatabaseUrl);
  const pgPool = databaseUrl
    ? new Pool({
        connectionString: databaseUrl,
        ssl: { rejectUnauthorized: false },
      })
    : null;

  if (pgPool) {
    pgPool.on('error', (err) => {
      console.warn(
        '[groups] PostgreSQL pool error:',
        err instanceof Error ? err.message : String(err)
      );
    });
  }

  let groupSchemaReady = false;
  let groupSchemaPromise: Promise<boolean> | null = null;

  async function ensureGroupSchema(): Promise<boolean> {
    if (!pgPool) return false;
    if (groupSchemaReady) return true;
    if (groupSchemaPromise) return groupSchemaPromise;

    groupSchemaPromise = (async () => {
      try {
        await pgPool.query(`
          CREATE TABLE IF NOT EXISTS group_rooms (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_by_code TEXT NOT NULL,
            created_at BIGINT NOT NULL,
            last_activity BIGINT NOT NULL
          );

          CREATE TABLE IF NOT EXISTS group_members (
            group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
            member_code TEXT NOT NULL,
            member_name TEXT NOT NULL,
            member_avatar TEXT,
            role TEXT NOT NULL DEFAULT 'member',
            joined_at BIGINT NOT NULL,
            PRIMARY KEY (group_id, member_code)
          );

          CREATE INDEX IF NOT EXISTS idx_group_members_member_code
            ON group_members(member_code);

          CREATE TABLE IF NOT EXISTS group_messages (
            id TEXT PRIMARY KEY,
            group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
            sender_code TEXT NOT NULL,
            sender_name TEXT NOT NULL,
            kind TEXT NOT NULL DEFAULT 'text',
            text TEXT NOT NULL DEFAULT '',
            media_url TEXT,
            media_provider TEXT,
            file_name TEXT,
            file_size BIGINT,
            file_mime TEXT,
            audio_data_url TEXT,
            audio_duration_sec INTEGER,
            shared_code TEXT,
            shared_name TEXT,
            reactions JSONB NOT NULL DEFAULT '{}'::jsonb,
            pinned BOOLEAN NOT NULL DEFAULT FALSE,
            pinned_by_code TEXT,
            pinned_by_name TEXT,
            pinned_at BIGINT,
            timestamp BIGINT NOT NULL
          );

          CREATE INDEX IF NOT EXISTS idx_group_messages_group_ts
            ON group_messages(group_id, timestamp ASC);

          CREATE TABLE IF NOT EXISTS group_invites (
            token TEXT PRIMARY KEY,
            group_id TEXT NOT NULL REFERENCES group_rooms(id) ON DELETE CASCADE,
            created_by_code TEXT NOT NULL,
            created_at BIGINT NOT NULL,
            expires_at BIGINT NOT NULL,
            revoked BOOLEAN NOT NULL DEFAULT FALSE
          );

          CREATE INDEX IF NOT EXISTS idx_group_invites_group_id
            ON group_invites(group_id);

          ALTER TABLE group_rooms ADD COLUMN IF NOT EXISTS history_share_mode TEXT NOT NULL DEFAULT 'none';
          ALTER TABLE group_rooms ADD COLUMN IF NOT EXISTS history_share_since BIGINT;
          ALTER TABLE group_members ADD COLUMN IF NOT EXISTS history_visible_since BIGINT NOT NULL DEFAULT 0;
          ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS poll JSONB;
          ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS reply_to JSONB;
          ALTER TABLE group_messages ADD COLUMN IF NOT EXISTS forwarded BOOLEAN NOT NULL DEFAULT FALSE;
          ALTER TABLE group_invites ADD COLUMN IF NOT EXISTS history_share_mode TEXT;
          ALTER TABLE group_invites ADD COLUMN IF NOT EXISTS history_share_since BIGINT;
        `);
        groupSchemaReady = true;
        return true;
      } catch (err) {
        console.warn(
          '[groups] PostgreSQL group tables unavailable:',
          err instanceof Error ? err.message : String(err)
        );
        return false;
      } finally {
        groupSchemaPromise = null;
      }
    })();

    return groupSchemaPromise;
  }

  if (pgPool) {
    void ensureGroupSchema();
  } else if (rawDatabaseUrl) {
    console.warn(
      '[groups] DATABASE_URL is not a valid PostgreSQL connection URL; group chat persistence is disabled until a valid postgresql:// URL is set.'
    );
  } else {
    console.warn('[groups] DATABASE_URL is not set; group chat persistence is disabled until configured.');
  }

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

  function resolveMemberIdentity(
    code: string,
    fallbackName?: string,
    fallbackAvatar?: string
  ): { name: string; avatar?: string } {
    const liveSocket = clientsByCode.get(code);
    if (liveSocket) {
      return {
        name: liveSocket.userName || fallbackName || code,
        avatar: liveSocket.userAvatar ?? sanitizeAvatarValue(fallbackAvatar),
      };
    }
    for (const acc of accountsByCode.values()) {
      if (acc.friendCode === code) {
        return {
          name: acc.name || fallbackName || code,
          avatar: sanitizeAvatarValue(acc.avatar) ?? sanitizeAvatarValue(fallbackAvatar),
        };
      }
    }
    return {
      name: fallbackName?.trim().slice(0, 40) || code,
      avatar: sanitizeAvatarValue(fallbackAvatar),
    };
  }

  const VALID_HISTORY_SHARE_MODES = new Set<GroupHistoryShareMode>([
    'none',
    'hours_24',
    'days_7',
    'days_30',
    'custom_date',
    'all',
  ]);

  function sanitizeHistoryPolicy(raw: unknown): GroupHistoryPolicy | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const obj = raw as Record<string, unknown>;
    const rawMode = typeof obj.mode === 'string' ? obj.mode.trim() : '';
    if (!VALID_HISTORY_SHARE_MODES.has(rawMode as GroupHistoryShareMode)) {
      return undefined;
    }
    const mode = rawMode as GroupHistoryShareMode;
    if (mode === 'custom_date') {
      const rawSince =
        typeof obj.since === 'number' && Number.isFinite(obj.since)
          ? Math.round(obj.since)
          : typeof obj.since === 'string' && /^\d+$/.test(obj.since.trim())
          ? Number(obj.since.trim())
          : NaN;
      if (!Number.isFinite(rawSince) || rawSince < 0) {
        return { mode: 'none' };
      }
      return {
        mode: 'custom_date',
        since: Math.min(Date.now() + 24 * 60 * 60 * 1000, rawSince),
      };
    }
    return { mode };
  }

  function buildHistoryPolicyFromRow(modeRaw: unknown, sinceRaw: unknown): GroupHistoryPolicy {
    const modeStr = typeof modeRaw === 'string' ? modeRaw.trim() : 'none';
    const mode: GroupHistoryShareMode = VALID_HISTORY_SHARE_MODES.has(modeStr as GroupHistoryShareMode)
      ? (modeStr as GroupHistoryShareMode)
      : 'none';
    if (mode === 'custom_date' && sinceRaw != null) {
      const numSince = Number(sinceRaw);
      if (Number.isFinite(numSince) && numSince >= 0) {
        return { mode: 'custom_date', since: numSince };
      }
      return { mode: 'none' };
    }
    return { mode };
  }

  function computeHistoryVisibleSince(policy: GroupHistoryPolicy | undefined, now: number): number {
    if (!policy || policy.mode === 'none') return now;
    if (policy.mode === 'all') return 0;
    if (policy.mode === 'hours_24') return Math.max(0, now - 24 * 60 * 60 * 1000);
    if (policy.mode === 'days_7') return Math.max(0, now - 7 * 24 * 60 * 60 * 1000);
    if (policy.mode === 'days_30') return Math.max(0, now - 30 * 24 * 60 * 60 * 1000);
    if (policy.mode === 'custom_date' && policy.since != null && Number.isFinite(policy.since)) {
      return Math.max(0, Math.min(now, Math.round(policy.since)));
    }
    return now;
  }

  function sanitizeReplyPreview(raw: unknown): ReplyPreview | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim().slice(0, 80) : '';
    const senderCode = typeof r.senderCode === 'string' ? r.senderCode.trim().slice(0, 40) : '';
    if (!id || !senderCode) return undefined;
    const senderName =
      (typeof r.senderName === 'string' ? r.senderName.trim().slice(0, 40) : '') || senderCode;
    const rawKind = r.kind;
    const kind: MessageKind | undefined =
      rawKind === 'voice' ||
      rawKind === 'image' ||
      rawKind === 'video' ||
      rawKind === 'file' ||
      rawKind === 'contact' ||
      rawKind === 'poll' ||
      rawKind === 'text'
        ? rawKind
        : undefined;
    const text = typeof r.text === 'string' ? r.text.trim().slice(0, 200) : '';
    return { id, senderCode, senderName, kind, text };
  }

  function sanitizePollData(raw: unknown, allowExistingVotes = false): PollData | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const obj = raw as Record<string, unknown>;
    const question = typeof obj.question === 'string' ? obj.question.trim().slice(0, 200) : '';
    if (!question) return null;

    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    const options: PollOption[] = [];
    const usedIds = new Set<string>();

    for (let i = 0; i < rawOptions.length && options.length < 8; i++) {
      const item = rawOptions[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const optObj = item as Record<string, unknown>;
      const text = typeof optObj.text === 'string' ? optObj.text.trim().slice(0, 100) : '';
      if (!text) continue;
      const rawId = typeof optObj.id === 'string' ? optObj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : '';
      let id = rawId || `opt_${options.length + 1}`;
      if (usedIds.has(id)) {
        id = `opt_${options.length + 1}_${i}`;
      }
      usedIds.add(id);

      let votes: string[] = [];
      if (allowExistingVotes && Array.isArray(optObj.votes)) {
        const seenVoters = new Set<string>();
        for (const v of optObj.votes) {
          if (typeof v === 'string' && CODE_REGEX.test(v) && !seenVoters.has(v)) {
            seenVoters.add(v);
            votes.push(v);
          }
        }
      }

      options.push({ id, text, votes });
    }

    if (options.length < 2) return null;

    const closed = allowExistingVotes ? Boolean(obj.closed) : false;
    const closedAt =
      closed && typeof obj.closedAt === 'number' && Number.isFinite(obj.closedAt)
        ? Math.round(obj.closedAt)
        : undefined;
    const closedByCode =
      closed && typeof obj.closedByCode === 'string' && CODE_REGEX.test(obj.closedByCode)
        ? obj.closedByCode
        : undefined;

    return {
      question,
      allowMultiple: Boolean(obj.allowMultiple),
      closed,
      closedAt,
      closedByCode,
      options,
    };
  }

  function mapGroupMemberRow(row: Record<string, unknown>): GroupMember {
    return {
      code: String(row.member_code),
      name: String(row.member_name || row.member_code),
      avatar: sanitizeAvatarValue(row.member_avatar),
      role: row.role === 'admin' ? 'admin' : 'member',
      joinedAt: Number(row.joined_at) || Date.now(),
      historyVisibleSince:
        row.history_visible_since != null ? Number(row.history_visible_since) || 0 : 0,
    };
  }

  function mapGroupMessageRow(row: Record<string, unknown>): ChatMessage {
    const rawKind = String(row.kind || 'text');
    const kind: MessageKind =
      rawKind === 'voice' ||
      rawKind === 'image' ||
      rawKind === 'video' ||
      rawKind === 'file' ||
      rawKind === 'contact' ||
      rawKind === 'poll'
        ? rawKind
        : 'text';
    let parsedReactions: Record<string, string[]> | undefined;
    if (row.reactions && typeof row.reactions === 'object' && !Array.isArray(row.reactions)) {
      const cleaned: Record<string, string[]> = {};
      for (const [emoji, users] of Object.entries(row.reactions as Record<string, unknown>)) {
        if (Array.isArray(users)) {
          const validUsers = users.filter((u): u is string => typeof u === 'string' && CODE_REGEX.test(u));
          if (validUsers.length > 0) cleaned[emoji] = validUsers;
        }
      }
      if (Object.keys(cleaned).length > 0) parsedReactions = cleaned;
    }

    const poll = kind === 'poll' ? sanitizePollData(row.poll, true) ?? undefined : undefined;

    return {
      id: String(row.id),
      chatCode: String(row.group_id),
      senderCode: String(row.sender_code),
      senderName: String(row.sender_name || row.sender_code),
      kind,
      text: String(row.text || ''),
      mediaUrl: typeof row.media_url === 'string' && row.media_url ? row.media_url : undefined,
      mediaProvider: isMediaProvider(row.media_provider) ? row.media_provider : undefined,
      fileName: typeof row.file_name === 'string' && row.file_name ? row.file_name : undefined,
      fileSize: row.file_size != null ? Number(row.file_size) : undefined,
      fileMime: typeof row.file_mime === 'string' && row.file_mime ? row.file_mime : undefined,
      audioDataUrl:
        typeof row.audio_data_url === 'string' && row.audio_data_url ? row.audio_data_url : undefined,
      audioDurationSec:
        row.audio_duration_sec != null ? Number(row.audio_duration_sec) : undefined,
      sharedCode:
        typeof row.shared_code === 'string' && row.shared_code ? row.shared_code : undefined,
      sharedName:
        typeof row.shared_name === 'string' && row.shared_name ? row.shared_name : undefined,
      poll,
      replyTo: sanitizeReplyPreview(row.reply_to),
      forwarded: row.forwarded === true ? true : undefined,
      reactions: parsedReactions,
      pinned: Boolean(row.pinned),
      pinnedByCode:
        typeof row.pinned_by_code === 'string' && row.pinned_by_code
          ? row.pinned_by_code
          : undefined,
      pinnedByName:
        typeof row.pinned_by_name === 'string' && row.pinned_by_name
          ? row.pinned_by_name
          : undefined,
      pinnedAt: row.pinned_at != null ? Number(row.pinned_at) : undefined,
      timestamp: Number(row.timestamp) || Date.now(),
      status: 'sent',
    };
  }

  async function isGroupMemberInDb(groupId: string, memberCode: string): Promise<boolean> {
    if (!pgPool || !(await ensureGroupSchema())) return false;
    const res = await pgPool.query(
      'SELECT 1 FROM group_members WHERE group_id = $1 AND member_code = $2 LIMIT 1',
      [groupId, memberCode]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async function getGroupMemberCodesInDb(groupId: string): Promise<string[]> {
    if (!pgPool || !(await ensureGroupSchema())) return [];
    const res = await pgPool.query(
      'SELECT member_code FROM group_members WHERE group_id = $1',
      [groupId]
    );
    return res.rows.map((r) => String(r.member_code));
  }

  async function loadGroupRoomRecord(
    groupId: string,
    messageLimit = 150,
    viewerCode?: string
  ): Promise<GroupRoomRecord | null> {
    if (!pgPool || !(await ensureGroupSchema())) return null;
    const roomRes = await pgPool.query(
      `SELECT id, name, created_by_code, created_at, last_activity, history_share_mode, history_share_since
       FROM group_rooms WHERE id = $1 LIMIT 1`,
      [groupId]
    );
    if (roomRes.rows.length === 0) return null;
    const room = roomRes.rows[0];

    const membersRes = await pgPool.query(
      `SELECT member_code, member_name, member_avatar, role, joined_at, history_visible_since
       FROM group_members WHERE group_id = $1 ORDER BY joined_at ASC`,
      [groupId]
    );

    const members = membersRes.rows.map(mapGroupMemberRow);
    const viewerMember = viewerCode
      ? members.find((m) => m.code === viewerCode)
      : undefined;
    const historyVisibleSince = viewerMember ? Math.max(0, viewerMember.historyVisibleSince ?? 0) : 0;

    const messagesRes = await pgPool.query(
      `SELECT * FROM (
        SELECT * FROM group_messages
        WHERE group_id = $1 AND timestamp >= $2
        ORDER BY timestamp DESC
        LIMIT $3
      ) sub ORDER BY timestamp ASC`,
      [groupId, historyVisibleSince, messageLimit]
    );

    return {
      id: String(room.id),
      name: String(room.name),
      createdByCode: String(room.created_by_code),
      createdAt: Number(room.created_at),
      lastActivity: Number(room.last_activity),
      historyPolicy: buildHistoryPolicyFromRow(room.history_share_mode, room.history_share_since),
      members,
      messages: messagesRes.rows.map(mapGroupMessageRow),
    };
  }

  async function loadGroupsForMember(memberCode: string): Promise<GroupRoomRecord[]> {
    if (!pgPool || !(await ensureGroupSchema())) return [];
    const roomsRes = await pgPool.query(
      `SELECT r.id, r.name, r.created_by_code, r.created_at, r.last_activity
       FROM group_rooms r
       INNER JOIN group_members m ON m.group_id = r.id
       WHERE m.member_code = $1
       ORDER BY r.last_activity DESC
       LIMIT 100`,
      [memberCode]
    );
    const groups: GroupRoomRecord[] = [];
    for (const row of roomsRes.rows) {
      const full = await loadGroupRoomRecord(String(row.id), 100, memberCode);
      if (full) groups.push(full);
    }
    return groups;
  }

  function broadcastToGroupMembers(
    memberCodes: string[],
    payload: unknown,
    excludeCode?: string
  ) {
    for (const code of memberCodes) {
      if (excludeCode && code === excludeCode) continue;
      const sock = clientsByCode.get(code);
      if (sock && sock.readyState === WebSocket.OPEN) {
        sendJson(sock, payload);
      }
    }
  }

  async function syncGroupsForUser(
    socket: ClientSocket,
    userCode: string,
    userName: string,
    userAvatar?: string
  ) {
    if (!pgPool || !(await ensureGroupSchema())) return;
    try {
      await pgPool.query(
        'UPDATE group_members SET member_name = $1, member_avatar = $2 WHERE member_code = $3',
        [userName, userAvatar ?? null, userCode]
      );
      const groups = await loadGroupsForMember(userCode);
      if (socket.readyState === WebSocket.OPEN) {
        sendJson(socket, { type: 'groups_sync', groups });
      }
    } catch (err) {
      console.error('[groups] Failed to sync groups for user:', err);
    }
  }

  function validateGroupMessagePayload(
    raw: Record<string, unknown>,
    senderCode: string,
    senderName: string,
    groupId: string
  ): ChatMessage | null {
    const kind: MessageKind =
      raw.kind === 'voice'
        ? 'voice'
        : raw.kind === 'image'
        ? 'image'
        : raw.kind === 'video'
        ? 'video'
        : raw.kind === 'file'
        ? 'file'
        : raw.kind === 'contact'
        ? 'contact'
        : raw.kind === 'poll'
        ? 'poll'
        : 'text';
    const text = String(raw.text || '').trim().slice(0, 4000);
    const audioDataUrl =
      kind === 'voice' &&
      typeof raw.audioDataUrl === 'string' &&
      raw.audioDataUrl.startsWith('data:audio/') &&
      raw.audioDataUrl.length <= 750_000
        ? raw.audioDataUrl
        : undefined;
    const audioDurationSec =
      kind === 'voice' && typeof raw.audioDurationSec === 'number'
        ? Math.max(0, Math.min(120, Math.round(raw.audioDurationSec)))
        : undefined;
    const isAttachmentKind = kind === 'image' || kind === 'video' || kind === 'file';
    const mediaUrl =
      isAttachmentKind && isSafeMediaOrUploadUrl(raw.mediaUrl)
        ? raw.mediaUrl.trim()
        : undefined;
    const mediaProvider =
      kind === 'image' && isMediaProvider(raw.mediaProvider)
        ? raw.mediaProvider
        : undefined;
    const fileName =
      isAttachmentKind && typeof raw.fileName === 'string'
        ? sanitizeUploadFileName(raw.fileName)
        : undefined;
    const fileMime =
      isAttachmentKind && typeof raw.fileMime === 'string'
        ? raw.fileMime.trim().slice(0, 100) || undefined
        : undefined;
    const fileSize =
      isAttachmentKind &&
      typeof raw.fileSize === 'number' &&
      Number.isFinite(raw.fileSize) &&
      raw.fileSize > 0 &&
      raw.fileSize <= MAX_UPLOAD_BYTES
        ? Math.round(raw.fileSize)
        : undefined;
    const rawSharedCode = kind === 'contact' ? String(raw.sharedCode || '').trim() : '';
    const sharedCode =
      kind === 'contact' && CODE_REGEX.test(rawSharedCode) ? rawSharedCode : undefined;
    const sharedName =
      kind === 'contact' && typeof raw.sharedName === 'string'
        ? raw.sharedName.trim().slice(0, 40) || undefined
        : undefined;
    const poll = kind === 'poll' ? sanitizePollData(raw.poll, false) ?? undefined : undefined;
    const replyTo = sanitizeReplyPreview(raw.replyTo);
    const forwarded = raw.forwarded === true ? true : undefined;
    const id =
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim().slice(0, 80)
        : crypto.randomUUID();
    const timestamp =
      typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp) && raw.timestamp > 0
        ? Math.round(raw.timestamp)
        : Date.now();

    const isPayloadValid =
      (kind === 'text' && Boolean(text)) ||
      (kind === 'voice' && Boolean(audioDataUrl)) ||
      (isAttachmentKind && Boolean(mediaUrl)) ||
      (kind === 'contact' && Boolean(sharedCode)) ||
      (kind === 'poll' && Boolean(poll));

    if (!isPayloadValid) return null;

    return {
      id,
      chatCode: groupId,
      senderCode,
      senderName,
      kind,
      text:
        (kind === 'poll' && poll ? `Poll: ${poll.question}` : text) ||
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
      poll,
      replyTo,
      forwarded,
      timestamp,
      status: 'sent',
    };
  }

  async function saveAndBroadcastGroupMessage(
    groupId: string,
    message: ChatMessage,
    excludeSenderWs = false
  ): Promise<ChatMessage> {
    if (!pgPool || !(await ensureGroupSchema())) {
      throw new Error('PostgreSQL database is unavailable.');
    }

    await pgPool.query(
      `INSERT INTO group_messages (
        id, group_id, sender_code, sender_name, kind, text,
        media_url, media_provider, file_name, file_size, file_mime,
        audio_data_url, audio_duration_sec, shared_code, shared_name, poll, timestamp,
        reply_to, forwarded
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16::jsonb, $17,
        $18::jsonb, $19
      ) ON CONFLICT (id) DO NOTHING`,
      [
        message.id,
        groupId,
        message.senderCode,
        message.senderName,
        message.kind ?? 'text',
        message.text,
        message.mediaUrl ?? null,
        message.mediaProvider ?? null,
        message.fileName ?? null,
        message.fileSize ?? null,
        message.fileMime ?? null,
        message.audioDataUrl ?? null,
        message.audioDurationSec ?? null,
        message.sharedCode ?? null,
        message.sharedName ?? null,
        message.poll ? JSON.stringify(message.poll) : null,
        message.timestamp,
        message.replyTo ? JSON.stringify(message.replyTo) : null,
        message.forwarded === true,
      ]
    );

    await pgPool.query(
      'UPDATE group_rooms SET last_activity = GREATEST(last_activity, $1) WHERE id = $2',
      [message.timestamp, groupId]
    );

    const memberCodes = await getGroupMemberCodesInDb(groupId);
    broadcastToGroupMembers(
      memberCodes,
      {
        type: 'group_message',
        groupId,
        message,
      },
      excludeSenderWs ? message.senderCode : undefined
    );

    return message;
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
        void syncGroupsForUser(ws, code, name, avatar);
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
        const replyTo = sanitizeReplyPreview(event.replyTo);
        const forwarded = event.forwarded === true ? true : undefined;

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
            replyTo,
            forwarded,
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

      if (event.type === 'group_message') {
        const groupId = String(event.groupId || '').toUpperCase().trim();
        if (!GROUP_ID_REGEX.test(groupId) || !pgPool) return;
        const senderCode = ws.userCode;
        const senderName = ws.userName || senderCode;
        void (async () => {
          try {
            const isMember = await isGroupMemberInDb(groupId, senderCode);
            if (!isMember) return;
            const message = validateGroupMessagePayload(event, senderCode, senderName, groupId);
            if (!message) {
              sendJson(ws, {
                type: 'message_ack',
                id: String(event.id || ''),
                toCode: groupId,
                delivered: false,
              });
              return;
            }
            await saveAndBroadcastGroupMessage(groupId, message, true);
            sendJson(ws, {
              type: 'message_ack',
              id: message.id,
              toCode: groupId,
              delivered: true,
            });
          } catch (err) {
            console.error('[groups] WS group_message error:', err);
          }
        })();
        return;
      }

      if (event.type === 'group_typing') {
        const groupId = String(event.groupId || '').toUpperCase().trim();
        if (!GROUP_ID_REGEX.test(groupId) || !pgPool) return;
        const senderCode = ws.userCode;
        const senderName = ws.userName || senderCode;
        const isTyping = Boolean(event.isTyping);
        void (async () => {
          try {
            const isMember = await isGroupMemberInDb(groupId, senderCode);
            if (!isMember) return;
            const memberCodes = await getGroupMemberCodesInDb(groupId);
            broadcastToGroupMembers(
              memberCodes,
              {
                type: 'group_typing',
                groupId,
                fromCode: senderCode,
                fromName: senderName,
                isTyping,
              },
              senderCode
            );
          } catch {
            // Ignore typing broadcast error
          }
        })();
        return;
      }

      if (event.type === 'group_reaction') {
        const groupId = String(event.groupId || '').toUpperCase().trim();
        const messageId = String(event.messageId || '').trim();
        const emoji = String(event.emoji || '').trim();
        const action: ReactionAction = event.action === 'remove' ? 'remove' : 'add';
        if (!GROUP_ID_REGEX.test(groupId) || !messageId || !emoji || emoji.length > 32 || !pgPool) {
          return;
        }
        const senderCode = ws.userCode;
        void (async () => {
          try {
            const isMember = await isGroupMemberInDb(groupId, senderCode);
            if (!isMember) return;
            const msgRes = await pgPool.query(
              'SELECT reactions FROM group_messages WHERE id = $1 AND group_id = $2 LIMIT 1',
              [messageId, groupId]
            );
            if (msgRes.rows.length === 0) return;
            const rawReactions = msgRes.rows[0].reactions;
            const reactionsMap: Record<string, string[]> =
              rawReactions && typeof rawReactions === 'object' && !Array.isArray(rawReactions)
                ? { ...(rawReactions as Record<string, string[]>) }
                : {};
            const currentUsers = Array.isArray(reactionsMap[emoji]) ? reactionsMap[emoji] : [];
            if (action === 'add') {
              if (!currentUsers.includes(senderCode)) {
                reactionsMap[emoji] = [...currentUsers, senderCode];
              }
            } else {
              const filtered = currentUsers.filter((c) => c !== senderCode);
              if (filtered.length > 0) {
                reactionsMap[emoji] = filtered;
              } else {
                delete reactionsMap[emoji];
              }
            }
            await pgPool.query(
              'UPDATE group_messages SET reactions = $1::jsonb WHERE id = $2 AND group_id = $3',
              [JSON.stringify(reactionsMap), messageId, groupId]
            );
            const memberCodes = await getGroupMemberCodesInDb(groupId);
            broadcastToGroupMembers(
              memberCodes,
              {
                type: 'group_reaction',
                groupId,
                messageId,
                fromCode: senderCode,
                emoji,
                action,
              },
              senderCode
            );
          } catch (err) {
            console.error('[groups] WS group_reaction error:', err);
          }
        })();
        return;
      }

      if (event.type === 'group_pin_message') {
        const groupId = String(event.groupId || '').toUpperCase().trim();
        const messageId = typeof event.messageId === 'string' ? event.messageId.trim() : '';
        if (!GROUP_ID_REGEX.test(groupId) || !messageId || messageId.length > 80 || !pgPool) {
          return;
        }
        const senderCode = ws.userCode;
        const senderName = ws.userName || senderCode;
        const pinned = Boolean(event.pinned);
        const now = Date.now();
        const pinnedAt =
          typeof event.pinnedAt === 'number' &&
          Number.isFinite(event.pinnedAt) &&
          event.pinnedAt > 0 &&
          event.pinnedAt <= now + 60_000
            ? Math.round(event.pinnedAt)
            : now;

        void (async () => {
          try {
            const isMember = await isGroupMemberInDb(groupId, senderCode);
            if (!isMember) return;
            await pgPool.query(
              `UPDATE group_messages
               SET pinned = $1, pinned_by_code = $2, pinned_by_name = $3, pinned_at = $4
               WHERE id = $5 AND group_id = $6`,
              [
                pinned,
                pinned ? senderCode : null,
                pinned ? senderName : null,
                pinned ? pinnedAt : null,
                messageId,
                groupId,
              ]
            );
            const memberCodes = await getGroupMemberCodesInDb(groupId);
            broadcastToGroupMembers(
              memberCodes,
              {
                type: 'group_pin_message',
                groupId,
                messageId,
                fromCode: senderCode,
                fromName: senderName,
                pinned,
                pinnedAt,
              },
              senderCode
            );
          } catch (err) {
            console.error('[groups] WS group_pin_message error:', err);
          }
        })();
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

  app.post('/api/voice/transcribe', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const audioDataUrl = typeof body.audioDataUrl === 'string' ? body.audioDataUrl.trim() : '';
    const match = /^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      audioDataUrl
    );
    if (!match) {
      res.status(400).json({ error: 'A valid base64 audio data URL is required.' });
      return;
    }

    let mimeType = match[1].toLowerCase();
    if (mimeType === 'audio/x-m4a' || mimeType === 'audio/m4a') {
      mimeType = 'audio/mp4';
    } else if (mimeType === 'audio/x-wav') {
      mimeType = 'audio/wav';
    }
    const base64Data = match[2].replace(/\s+/g, '');
    const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
    if (!base64Data || estimatedBytes <= 0) {
      res.status(400).json({ error: 'Audio recording is empty.' });
      return;
    }
    if (estimatedBytes > 10 * 1024 * 1024) {
      res.status(413).json({ error: 'Audio recording is too large to transcribe (max 10 MB).' });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const audioPart = {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      };

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            audioPart,
            {
              text: 'Transcribe the spoken words accurately with natural punctuation. Return only the transcribed text, or an empty string if there is no clear speech.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      res.json({ transcript });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to transcribe voice message.';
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

  // Permanent Group Chat REST API backed by PostgreSQL
  function resolveGroupCallerCode(
    req: express.Request,
    fallbackRaw?: unknown
  ): string | null {
    const accountCode = verifySessionToken(req.headers.authorization);
    if (accountCode) {
      const account = accountsByCode.get(accountCode);
      if (account && CODE_REGEX.test(account.friendCode)) {
        return account.friendCode;
      }
    }
    const headerCode =
      typeof req.headers['x-friend-code'] === 'string' ? req.headers['x-friend-code'].trim() : '';
    if (CODE_REGEX.test(headerCode)) return headerCode;

    const candidate = typeof fallbackRaw === 'string' ? fallbackRaw.trim() : '';
    if (CODE_REGEX.test(candidate)) return candidate;
    return null;
  }

  app.get('/api/groups', async (req, res) => {
    if (!pgPool) {
      res.json({ groups: [], dbConfigured: false });
      return;
    }
    if (!(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is currently unavailable.' });
      return;
    }

    const memberCode = resolveGroupCallerCode(req, req.query.memberCode);
    if (!memberCode) {
      res.status(400).json({ error: 'A valid 6-digit Friend Code is required.' });
      return;
    }

    try {
      const groups = await loadGroupsForMember(memberCode);
      res.json({ groups, dbConfigured: true });
    } catch (err) {
      console.error('[groups] GET /api/groups error:', err);
      res.status(500).json({ error: 'Failed to load group chats.' });
    }
  });

  app.post('/api/groups', async (req, res) => {
    if (!pgPool) {
      res.status(503).json({
        error: 'Group chats require DATABASE_URL (PostgreSQL) to be configured in server secrets.',
      });
      return;
    }
    if (!(await ensureGroupSchema())) {
      res.status(503).json({ error: 'Unable to initialize PostgreSQL tables for group chats.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
    const creatorCode = resolveGroupCallerCode(req, body.creatorCode);
    if (!name) {
      res.status(400).json({ error: 'Group name is required.' });
      return;
    }
    if (!creatorCode) {
      res.status(400).json({ error: 'Creator 6-digit Friend Code is required.' });
      return;
    }

    const rawMemberCodes = Array.isArray(body.memberCodes) ? body.memberCodes : [];
    const memberSet = new Set<string>([creatorCode]);
    for (const raw of rawMemberCodes) {
      const code = String(raw || '').trim();
      if (CODE_REGEX.test(code)) {
        memberSet.add(code);
        if (memberSet.size >= 50) break;
      }
    }

    if (memberSet.size < 2) {
      res.status(400).json({ error: 'Add at least one valid 6-digit Friend Code to create a group.' });
      return;
    }

    const rawFriendNames =
      body.memberNames && typeof body.memberNames === 'object' && !Array.isArray(body.memberNames)
        ? (body.memberNames as Record<string, unknown>)
        : {};

    const historyPolicy = sanitizeHistoryPolicy(body.historyPolicy) ?? { mode: 'none' };
    const now = Date.now();
    const groupId = `GC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const creatorInfo = resolveMemberIdentity(
      creatorCode,
      typeof body.creatorName === 'string' ? body.creatorName : undefined,
      typeof body.creatorAvatar === 'string' ? body.creatorAvatar : undefined
    );

    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO group_rooms (
          id, name, created_by_code, created_at, last_activity, history_share_mode, history_share_since
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          groupId,
          name,
          creatorCode,
          now,
          now,
          historyPolicy.mode,
          historyPolicy.mode === 'custom_date' ? historyPolicy.since ?? null : null,
        ]
      );

      for (const code of memberSet) {
        const isCreator = code === creatorCode;
        const hintName =
          typeof rawFriendNames[code] === 'string' ? String(rawFriendNames[code]) : undefined;
        const resolved = isCreator ? creatorInfo : resolveMemberIdentity(code, hintName);
        await client.query(
          `INSERT INTO group_members (
            group_id, member_code, member_name, member_avatar, role, joined_at, history_visible_since
          ) VALUES ($1, $2, $3, $4, $5, $6, 0)`,
          [groupId, code, resolved.name, resolved.avatar ?? null, isCreator ? 'admin' : 'member', now]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[groups] POST /api/groups error:', err);
      res.status(500).json({ error: 'Failed to create group chat.' });
      return;
    } finally {
      client.release();
    }

    const group = await loadGroupRoomRecord(groupId, 150, creatorCode);
    if (!group) {
      res.status(500).json({ error: 'Group created but could not be loaded.' });
      return;
    }

    broadcastToGroupMembers(
      group.members.map((m) => m.code),
      { type: 'group_joined', group },
      creatorCode
    );

    res.status(201).json({ group });
  });

  app.get('/api/groups/invite/:token', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const token = String(req.params.token || '').trim();
    if (!INVITE_TOKEN_REGEX.test(token)) {
      res.status(400).json({ error: 'Invalid invite token.' });
      return;
    }

    try {
      const inviteRes = await pgPool.query(
        `SELECT i.token, i.group_id, i.expires_at, i.revoked,
                i.history_share_mode AS invite_history_mode,
                i.history_share_since AS invite_history_since,
                r.name AS group_name,
                r.history_share_mode AS room_history_mode,
                r.history_share_since AS room_history_since,
                (SELECT COUNT(*)::int FROM group_members m WHERE m.group_id = r.id) AS member_count
         FROM group_invites i
         INNER JOIN group_rooms r ON r.id = i.group_id
         WHERE i.token = $1
         LIMIT 1`,
        [token]
      );

      if (inviteRes.rows.length === 0) {
        res.status(404).json({ error: 'Group invite link not found.' });
        return;
      }

      const row = inviteRes.rows[0];
      const expiresAt = Number(row.expires_at) || 0;
      if (Boolean(row.revoked) || expiresAt <= Date.now()) {
        res.status(410).json({ error: 'This group invite link has expired or been revoked.' });
        return;
      }

      const historyPolicy = row.invite_history_mode
        ? buildHistoryPolicyFromRow(row.invite_history_mode, row.invite_history_since)
        : buildHistoryPolicyFromRow(row.room_history_mode, row.room_history_since);

      res.json({
        invite: {
          token: String(row.token),
          groupId: String(row.group_id),
          groupName: String(row.group_name),
          memberCount: Number(row.member_count) || 1,
          expiresAt,
          historyPolicy,
        },
      });
    } catch (err) {
      console.error('[groups] GET invite preview error:', err);
      res.status(500).json({ error: 'Failed to verify group invite.' });
    }
  });

  app.post('/api/groups/invite/:token/join', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const token = String(req.params.token || '').trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    if (!INVITE_TOKEN_REGEX.test(token) || !callerCode) {
      res.status(400).json({ error: 'Valid invite token and 6-digit Friend Code are required.' });
      return;
    }

    try {
      const inviteRes = await pgPool.query(
        `SELECT i.token, i.group_id, i.expires_at, i.revoked,
                i.history_share_mode AS invite_history_mode,
                i.history_share_since AS invite_history_since,
                r.history_share_mode AS room_history_mode,
                r.history_share_since AS room_history_since
         FROM group_invites i
         INNER JOIN group_rooms r ON r.id = i.group_id
         WHERE i.token = $1
         LIMIT 1`,
        [token]
      );
      if (inviteRes.rows.length === 0) {
        res.status(404).json({ error: 'Group invite link not found.' });
        return;
      }

      const invite = inviteRes.rows[0];
      const expiresAt = Number(invite.expires_at) || 0;
      if (Boolean(invite.revoked) || expiresAt <= Date.now()) {
        res.status(410).json({ error: 'This group invite link has expired or been revoked.' });
        return;
      }

      const groupId = String(invite.group_id);
      const alreadyMember = await isGroupMemberInDb(groupId, callerCode);
      const existingMemberCodes = alreadyMember ? [] : await getGroupMemberCodesInDb(groupId);

      if (!alreadyMember) {
        const now = Date.now();
        const effectivePolicy = invite.invite_history_mode
          ? buildHistoryPolicyFromRow(invite.invite_history_mode, invite.invite_history_since)
          : buildHistoryPolicyFromRow(invite.room_history_mode, invite.room_history_since);
        const historyVisibleSince = computeHistoryVisibleSince(effectivePolicy, now);

        const resolved = resolveMemberIdentity(
          callerCode,
          typeof body.callerName === 'string' ? body.callerName : undefined,
          typeof body.callerAvatar === 'string' ? body.callerAvatar : undefined
        );
        await pgPool.query(
          `INSERT INTO group_members (
            group_id, member_code, member_name, member_avatar, role, joined_at, history_visible_since
          ) VALUES ($1, $2, $3, $4, 'member', $5, $6)
          ON CONFLICT (group_id, member_code) DO NOTHING`,
          [groupId, callerCode, resolved.name, resolved.avatar ?? null, now, historyVisibleSince]
        );
      }

      const group = await loadGroupRoomRecord(groupId, 150, callerCode);
      if (!group) {
        res.status(404).json({ error: 'Group chat no longer exists.' });
        return;
      }

      if (!alreadyMember && existingMemberCodes.length > 0) {
        broadcastToGroupMembers(
          existingMemberCodes,
          { type: 'group_members_updated', groupId, members: group.members },
          callerCode
        );
      }

      res.json({ group, alreadyMember });
    } catch (err) {
      console.error('[groups] POST join invite error:', err);
      res.status(500).json({ error: 'Failed to join group chat via invite.' });
    }
  });

  app.get('/api/groups/:groupId/messages', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const memberCode = resolveGroupCallerCode(req, req.query.memberCode);
    if (!GROUP_ID_REGEX.test(groupId) || !memberCode) {
      res.status(400).json({ error: 'Valid group ID and Friend Code are required.' });
      return;
    }

    try {
      const isMember = await isGroupMemberInDb(groupId, memberCode);
      if (!isMember) {
        res.status(403).json({ error: 'You are not a member of this group chat.' });
        return;
      }

      const group = await loadGroupRoomRecord(groupId, 200, memberCode);
      if (!group) {
        res.status(404).json({ error: 'Group chat not found.' });
        return;
      }

      res.json({ group, messages: group.messages });
    } catch (err) {
      console.error('[groups] GET messages error:', err);
      res.status(500).json({ error: 'Failed to load group messages.' });
    }
  });

  app.post('/api/groups/:groupId/messages', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const senderCode = resolveGroupCallerCode(req, body.senderCode);
    if (!GROUP_ID_REGEX.test(groupId) || !senderCode) {
      res.status(400).json({ error: 'Valid group ID and sender Friend Code are required.' });
      return;
    }

    try {
      const isMember = await isGroupMemberInDb(groupId, senderCode);
      if (!isMember) {
        res.status(403).json({ error: 'You are not a member of this group chat.' });
        return;
      }

      const identity = resolveMemberIdentity(
        senderCode,
        typeof body.senderName === 'string' ? body.senderName : undefined
      );
      const message = validateGroupMessagePayload(body, senderCode, identity.name, groupId);
      if (!message) {
        res.status(400).json({ error: 'Invalid or empty group message payload.' });
        return;
      }

      await saveAndBroadcastGroupMessage(groupId, message, true);
      res.status(201).json({ message });
    } catch (err) {
      console.error('[groups] POST message error:', err);
      res.status(500).json({ error: 'Failed to save group message.' });
    }
  });

  app.post('/api/groups/:groupId/members', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    if (!GROUP_ID_REGEX.test(groupId) || !callerCode) {
      res.status(400).json({ error: 'Valid group ID and caller Friend Code are required.' });
      return;
    }

    const rawMemberCodes = Array.isArray(body.memberCodes) ? body.memberCodes : [];
    const candidateCodes = Array.from(
      new Set(
        rawMemberCodes
          .map((c) => String(c || '').trim())
          .filter((c) => CODE_REGEX.test(c))
      )
    ).slice(0, 25);

    if (candidateCodes.length === 0) {
      res.status(400).json({ error: 'Provide at least one valid 6-digit Friend Code.' });
      return;
    }

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can add friends to this group.' });
        return;
      }

      const roomPolicyRes = await pgPool.query(
        'SELECT history_share_mode, history_share_since FROM group_rooms WHERE id = $1 LIMIT 1',
        [groupId]
      );
      if (roomPolicyRes.rows.length === 0) {
        res.status(404).json({ error: 'Group chat not found.' });
        return;
      }

      const defaultRoomPolicy = buildHistoryPolicyFromRow(
        roomPolicyRes.rows[0].history_share_mode,
        roomPolicyRes.rows[0].history_share_since
      );
      const effectivePolicy = sanitizeHistoryPolicy(body.historyPolicy) ?? defaultRoomPolicy;

      const existingCodes = new Set(await getGroupMemberCodesInDb(groupId));
      const newlyAdded: string[] = [];
      const now = Date.now();
      const historyVisibleSince = computeHistoryVisibleSince(effectivePolicy, now);
      const rawFriendNames =
        body.memberNames && typeof body.memberNames === 'object' && !Array.isArray(body.memberNames)
          ? (body.memberNames as Record<string, unknown>)
          : {};

      for (const code of candidateCodes) {
        if (existingCodes.has(code)) continue;
        const hintName =
          typeof rawFriendNames[code] === 'string' ? String(rawFriendNames[code]) : undefined;
        const resolved = resolveMemberIdentity(code, hintName);
        await pgPool.query(
          `INSERT INTO group_members (
            group_id, member_code, member_name, member_avatar, role, joined_at, history_visible_since
          ) VALUES ($1, $2, $3, $4, 'member', $5, $6)
          ON CONFLICT (group_id, member_code) DO NOTHING`,
          [groupId, code, resolved.name, resolved.avatar ?? null, now, historyVisibleSince]
        );
        newlyAdded.push(code);
      }

      const group = await loadGroupRoomRecord(groupId, 150, callerCode);
      if (!group) {
        res.status(404).json({ error: 'Group chat not found.' });
        return;
      }

      if (newlyAdded.length > 0) {
        for (const addedCode of newlyAdded) {
          const memberGroupView = await loadGroupRoomRecord(groupId, 150, addedCode);
          if (memberGroupView) {
            broadcastToGroupMembers([addedCode], { type: 'group_joined', group: memberGroupView });
          }
        }
        const existingMemberList = Array.from(existingCodes);
        broadcastToGroupMembers(
          existingMemberList,
          { type: 'group_members_updated', groupId, members: group.members },
          callerCode
        );
      }

      res.json({ group });
    } catch (err) {
      console.error('[groups] POST members error:', err);
      res.status(500).json({ error: 'Failed to add members to group chat.' });
    }
  });

  app.patch('/api/groups/:groupId/history-policy', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    if (!GROUP_ID_REGEX.test(groupId) || !callerCode) {
      res.status(400).json({ error: 'Valid group ID and caller Friend Code are required.' });
      return;
    }

    const historyPolicy = sanitizeHistoryPolicy(body.historyPolicy);
    if (!historyPolicy) {
      res.status(400).json({ error: 'Provide a valid history sharing policy.' });
      return;
    }
    const applyToExistingMembers = Boolean(body.applyToExistingMembers);

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can update message history sharing.' });
        return;
      }

      await pgPool.query(
        `UPDATE group_rooms
         SET history_share_mode = $1, history_share_since = $2
         WHERE id = $3`,
        [
          historyPolicy.mode,
          historyPolicy.mode === 'custom_date' ? historyPolicy.since ?? null : null,
          groupId,
        ]
      );

      if (applyToExistingMembers) {
        const cutoff = computeHistoryVisibleSince(historyPolicy, Date.now());
        await pgPool.query(
          `UPDATE group_members
           SET history_visible_since = LEAST(history_visible_since, $1)
           WHERE group_id = $2`,
          [cutoff, groupId]
        );
      }

      const group = await loadGroupRoomRecord(groupId, 150, callerCode);
      if (!group) {
        res.status(404).json({ error: 'Group chat not found.' });
        return;
      }

      const memberCodes = await getGroupMemberCodesInDb(groupId);
      broadcastToGroupMembers(memberCodes, {
        type: 'group_history_policy_updated',
        groupId,
        historyPolicy,
      });

      if (applyToExistingMembers) {
        for (const code of memberCodes) {
          if (code === callerCode) continue;
          const sock = clientsByCode.get(code);
          if (sock && sock.readyState === WebSocket.OPEN) {
            const memberView = await loadGroupRoomRecord(groupId, 150, code);
            if (memberView) {
              sendJson(sock, { type: 'group_joined', group: memberView });
            }
          }
        }
      }

      res.json({ group });
    } catch (err) {
      console.error('[groups] PATCH history-policy error:', err);
      res.status(500).json({ error: 'Failed to update message history policy.' });
    }
  });

  app.post('/api/groups/:groupId/polls/:messageId/vote', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const messageId = String(req.params.messageId || '').trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    const optionId = typeof body.optionId === 'string' ? body.optionId.trim().slice(0, 64) : '';
    if (!GROUP_ID_REGEX.test(groupId) || !messageId || messageId.length > 80 || !callerCode || !optionId) {
      res.status(400).json({ error: 'Valid group ID, poll ID, option ID, and Friend Code are required.' });
      return;
    }

    const client = await pgPool.connect();
    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can vote in group polls.' });
        return;
      }

      await client.query('BEGIN');
      const msgRes = await client.query(
        `SELECT poll FROM group_messages
         WHERE id = $1 AND group_id = $2 AND kind = 'poll'
         FOR UPDATE`,
        [messageId, groupId]
      );
      if (msgRes.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const poll = sanitizePollData(msgRes.rows[0].poll, true);
      if (!poll) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Poll data is unavailable.' });
        return;
      }
      if (poll.closed) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'This poll has been closed.' });
        return;
      }

      const targetOpt = poll.options.find((opt) => opt.id === optionId);
      if (!targetOpt) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'Invalid poll option.' });
        return;
      }

      const alreadyVotedThisOption = targetOpt.votes.includes(callerCode);
      const nextOptions = poll.options.map((opt) => {
        if (poll.allowMultiple) {
          if (opt.id !== optionId) return opt;
          return {
            ...opt,
            votes: alreadyVotedThisOption
              ? opt.votes.filter((c) => c !== callerCode)
              : [...opt.votes, callerCode],
          };
        }
        const withoutMe = opt.votes.filter((c) => c !== callerCode);
        if (opt.id === optionId && !alreadyVotedThisOption) {
          return { ...opt, votes: [...withoutMe, callerCode] };
        }
        return { ...opt, votes: withoutMe };
      });

      const updatedPoll: PollData = {
        ...poll,
        options: nextOptions,
      };

      await client.query(
        'UPDATE group_messages SET poll = $1::jsonb WHERE id = $2 AND group_id = $3',
        [JSON.stringify(updatedPoll), messageId, groupId]
      );
      await client.query('COMMIT');

      const memberCodes = await getGroupMemberCodesInDb(groupId);
      broadcastToGroupMembers(memberCodes, {
        type: 'group_poll_updated',
        groupId,
        messageId,
        poll: updatedPoll,
      });

      res.json({ poll: updatedPoll });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[groups] POST poll vote error:', err);
      res.status(500).json({ error: 'Failed to record poll vote.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/groups/:groupId/polls/:messageId/close', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const messageId = String(req.params.messageId || '').trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    if (!GROUP_ID_REGEX.test(groupId) || !messageId || messageId.length > 80 || !callerCode) {
      res.status(400).json({ error: 'Valid group ID, poll ID, and Friend Code are required.' });
      return;
    }
    const closed = body.closed !== undefined ? Boolean(body.closed) : true;

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can manage group polls.' });
        return;
      }

      const msgRes = await pgPool.query(
        `SELECT m.sender_code, m.poll, r.created_by_code
         FROM group_messages m
         INNER JOIN group_rooms r ON r.id = m.group_id
         WHERE m.id = $1 AND m.group_id = $2 AND m.kind = 'poll'
         LIMIT 1`,
        [messageId, groupId]
      );
      if (msgRes.rows.length === 0) {
        res.status(404).json({ error: 'Poll not found.' });
        return;
      }

      const row = msgRes.rows[0];
      if (callerCode !== String(row.sender_code) && callerCode !== String(row.created_by_code)) {
        res.status(403).json({ error: 'Only the poll creator or group creator can close or reopen this poll.' });
        return;
      }

      const poll = sanitizePollData(row.poll, true);
      if (!poll) {
        res.status(404).json({ error: 'Poll data is unavailable.' });
        return;
      }

      const updatedPoll: PollData = {
        ...poll,
        closed,
        closedAt: closed ? Date.now() : undefined,
        closedByCode: closed ? callerCode : undefined,
      };

      await pgPool.query(
        'UPDATE group_messages SET poll = $1::jsonb WHERE id = $2 AND group_id = $3',
        [JSON.stringify(updatedPoll), messageId, groupId]
      );

      const memberCodes = await getGroupMemberCodesInDb(groupId);
      broadcastToGroupMembers(memberCodes, {
        type: 'group_poll_updated',
        groupId,
        messageId,
        poll: updatedPoll,
      });

      res.json({ poll: updatedPoll });
    } catch (err) {
      console.error('[groups] POST poll close error:', err);
      res.status(500).json({ error: 'Failed to update poll status.' });
    }
  });

  app.get('/api/groups/:groupId/invite', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const callerCode = resolveGroupCallerCode(req, req.query.memberCode);
    if (!GROUP_ID_REGEX.test(groupId) || !callerCode) {
      res.status(400).json({ error: 'Valid group ID and Friend Code are required.' });
      return;
    }

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can view invite links.' });
        return;
      }

      const now = Date.now();
      const existingRes = await pgPool.query(
        `SELECT i.token, i.group_id, i.created_at, i.expires_at,
                i.history_share_mode AS invite_history_mode,
                i.history_share_since AS invite_history_since,
                r.history_share_mode AS room_history_mode,
                r.history_share_since AS room_history_since
         FROM group_invites i
         INNER JOIN group_rooms r ON r.id = i.group_id
         WHERE i.group_id = $1 AND i.revoked = FALSE AND i.expires_at > $2
         ORDER BY i.created_at DESC
         LIMIT 1`,
        [groupId, now]
      );

      if (existingRes.rows.length === 0) {
        res.json({ invite: null });
        return;
      }

      const row = existingRes.rows[0];
      const historyPolicy = row.invite_history_mode
        ? buildHistoryPolicyFromRow(row.invite_history_mode, row.invite_history_since)
        : buildHistoryPolicyFromRow(row.room_history_mode, row.room_history_since);

      res.json({
        invite: {
          token: String(row.token),
          groupId: String(row.group_id),
          createdAt: Number(row.created_at),
          expiresAt: Number(row.expires_at),
          historyPolicy,
        },
      });
    } catch (err) {
      console.error('[groups] GET invite error:', err);
      res.status(500).json({ error: 'Failed to load group invite link.' });
    }
  });

  app.post('/api/groups/:groupId/invite', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode);
    if (!GROUP_ID_REGEX.test(groupId) || !callerCode) {
      res.status(400).json({ error: 'Valid group ID and caller Friend Code are required.' });
      return;
    }

    const rawHours =
      typeof body.expiresInHours === 'number' && Number.isFinite(body.expiresInHours)
        ? body.expiresInHours
        : 168;
    const expiresInHours = Math.max(1, Math.min(24 * 30, Math.round(rawHours)));
    const regenerate = Boolean(body.regenerate);
    const requestedHistoryPolicy = sanitizeHistoryPolicy(body.historyPolicy);

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can create invite links.' });
        return;
      }

      const roomRes = await pgPool.query(
        'SELECT history_share_mode, history_share_since FROM group_rooms WHERE id = $1 LIMIT 1',
        [groupId]
      );
      if (roomRes.rows.length === 0) {
        res.status(404).json({ error: 'Group chat not found.' });
        return;
      }
      const roomPolicy = buildHistoryPolicyFromRow(
        roomRes.rows[0].history_share_mode,
        roomRes.rows[0].history_share_since
      );

      const now = Date.now();
      if (!regenerate && !requestedHistoryPolicy) {
        const existingRes = await pgPool.query(
          `SELECT token, group_id, created_at, expires_at, history_share_mode, history_share_since
           FROM group_invites
           WHERE group_id = $1 AND revoked = FALSE AND expires_at > $2
           ORDER BY created_at DESC
           LIMIT 1`,
          [groupId, now]
        );
        if (existingRes.rows.length > 0) {
          const row = existingRes.rows[0];
          const historyPolicy = row.history_share_mode
            ? buildHistoryPolicyFromRow(row.history_share_mode, row.history_share_since)
            : roomPolicy;
          res.json({
            invite: {
              token: String(row.token),
              groupId: String(row.group_id),
              createdAt: Number(row.created_at),
              expiresAt: Number(row.expires_at),
              historyPolicy,
            },
          });
          return;
        }
      } else {
        await pgPool.query(
          'UPDATE group_invites SET revoked = TRUE WHERE group_id = $1 AND revoked = FALSE',
          [groupId]
        );
      }

      const token = crypto.randomBytes(18).toString('base64url');
      const expiresAt = now + expiresInHours * 60 * 60 * 1000;
      const effectivePolicy = requestedHistoryPolicy ?? roomPolicy;

      await pgPool.query(
        `INSERT INTO group_invites (
          token, group_id, created_by_code, created_at, expires_at, revoked, history_share_mode, history_share_since
        ) VALUES ($1, $2, $3, $4, $5, FALSE, $6, $7)`,
        [
          token,
          groupId,
          callerCode,
          now,
          expiresAt,
          requestedHistoryPolicy ? requestedHistoryPolicy.mode : null,
          requestedHistoryPolicy?.mode === 'custom_date' ? requestedHistoryPolicy.since ?? null : null,
        ]
      );

      res.status(201).json({
        invite: {
          token,
          groupId,
          createdAt: now,
          expiresAt,
          historyPolicy: effectivePolicy,
        },
      });
    } catch (err) {
      console.error('[groups] POST invite error:', err);
      res.status(500).json({ error: 'Failed to generate group invite link.' });
    }
  });

  app.delete('/api/groups/:groupId/invite', async (req, res) => {
    if (!pgPool || !(await ensureGroupSchema())) {
      res.status(503).json({ error: 'PostgreSQL database is unavailable.' });
      return;
    }

    const groupId = String(req.params.groupId || '').toUpperCase().trim();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const callerCode = resolveGroupCallerCode(req, body.callerCode ?? req.query.memberCode);
    if (!GROUP_ID_REGEX.test(groupId) || !callerCode) {
      res.status(400).json({ error: 'Valid group ID and Friend Code are required.' });
      return;
    }

    try {
      const isMember = await isGroupMemberInDb(groupId, callerCode);
      if (!isMember) {
        res.status(403).json({ error: 'Only group members can revoke invite links.' });
        return;
      }

      await pgPool.query(
        'UPDATE group_invites SET revoked = TRUE WHERE group_id = $1 AND revoked = FALSE',
        [groupId]
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('[groups] DELETE invite error:', err);
      res.status(500).json({ error: 'Failed to revoke invite links.' });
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
