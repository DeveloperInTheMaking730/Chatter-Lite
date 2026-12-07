import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs/promises';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { BUILTIN_EMOJI_CATALOG, EMOJI_GROUP_SET } from './src/lib/emojiData';
import type { EmojiGroupId, EmojiItem } from './src/types/chat';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSocket extends WebSocket {
  userCode?: string;
  userName?: string;
  userPresence?: 'online' | 'away';
  isAlive?: boolean;
}

type MediaProvider = 'klipy' | 'imgflip' | 'giphy';

interface NormalizedMediaItem {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  provider: MediaProvider;
  width?: number;
  height?: number;
}

interface StoredAccountRecord {
  accountCode: string;
  name: string;
  friendCode: string;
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
const ACCOUNT_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const IMGFLIP_CACHE_TTL_MS = 10 * 60 * 1000;
const EMOJI_CACHE_TTL_MS = 60 * 60 * 1000;
const DATA_DIR = path.resolve(__dirname, '.data');
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const DUMMY_SALT = 'chatter_lite_dummy_salt_v1';
const DUMMY_HASH = crypto.scryptSync('dummy-fallback-password', DUMMY_SALT, 64).toString('hex');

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
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(authHeader: unknown): string | null {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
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

function isMediaProvider(raw: unknown): raw is MediaProvider {
  return raw === 'klipy' || raw === 'imgflip' || raw === 'giphy';
}

function asPositiveNumber(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : undefined;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));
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
    presence?: 'online' | 'away' | 'offline'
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
          online,
          presence: resolvedPresence,
        });
      }
    }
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
        ws.userPresence = 'online';
        clientsByCode.set(code, ws);

        sendJson(ws, { type: 'registered', code, name });
        notifyPresence(code, true, name, 'online');
        return;
      }

      if (!ws.userCode) return;

      if (event.type === 'set_presence') {
        const presence = event.presence === 'away' ? 'away' : 'online';
        ws.userPresence = presence;
        notifyPresence(ws.userCode, true, ws.userName, presence);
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
        const mediaUrl =
          kind === 'image' && isSafeHttpUrl(event.mediaUrl)
            ? event.mediaUrl.trim()
            : undefined;
        const mediaProvider =
          kind === 'image' && isMediaProvider(event.mediaProvider)
            ? event.mediaProvider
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
          (kind === 'image' && Boolean(mediaUrl)) ||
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
            toCode,
            kind,
            text:
              text ||
              (kind === 'voice'
                ? 'Voice message'
                : kind === 'image'
                ? 'GIF / Meme'
                : kind === 'contact'
                ? `Friend Code: ${sharedCode}`
                : ''),
            audioDataUrl,
            audioDurationSec,
            mediaUrl,
            mediaProvider,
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
      }
    });

    ws.on('close', () => {
      if (ws.userCode && clientsByCode.get(ws.userCode) === ws) {
        const closedCode = ws.userCode;
        clientsByCode.delete(closedCode);
        notifyPresence(closedCode, false, ws.userName, 'offline');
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

  app.post('/api/auth/setup', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '';
    const friendCode = String(body.friendCode || '').toUpperCase().trim();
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
      } catch (err) {
        const statusErr = err as Error & { statusCode?: number };
        res.status(statusErr.statusCode || 502).json({
          error: statusErr.message || 'Unable to load emoji library right now.',
        });
        return;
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
