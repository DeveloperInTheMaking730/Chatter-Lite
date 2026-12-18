import type {
  ChatLocationData,
  ChatLocationPoint,
  ChatMessage,
  E2EEEnvelope,
  EncryptedFileMeta,
  MediaProvider,
  MessageFontStyle,
  MessageKind,
  QuinnGoInsight,
  QuotedMessageRef,
  WrappedGroupKeyEntry,
} from '../types/chat';
import {
  compressBytesForTransport,
  decompressBytesFromTransport,
} from './imageCompression';

export interface E2EEIdentity {
  friendCode: string;
  publicKeySpki: string;
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  createdAt: number;
}

export interface DecryptedMessageContent {
  kind: MessageKind;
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
  location?: ChatLocationData;
  forwarded?: boolean;
  allowCopy?: boolean;
}

interface StoredIdbRecord {
  friendCode: string;
  publicKeySpki: string;
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  createdAt: number;
}

interface StoredJwkFallback {
  friendCode: string;
  publicKeySpki: string;
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
  createdAt: number;
}

const IDB_NAME = 'chatterlite_e2ee_v1';
const IDB_STORE = 'identities';
const JWK_STORAGE_PREFIX = 'chatterlite_e2ee_jwk_v1:';
const PEER_KEYS_STORAGE_PREFIX = 'chatterlite_e2ee_peers_v1:';

const identityPromiseCache = new Map<string, Promise<E2EEIdentity>>();
const importedPublicKeyCache = new Map<string, Promise<CryptoKey>>();
const dmAesKeyCache = new Map<string, Promise<CryptoKey>>();
const groupRoomKeyCache = new Map<string, CryptoKey>();
const decryptedBlobUrlCache = new Map<string, Promise<string>>();

function requireSubtle(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto API is unavailable in this browser context.');
  }
  return crypto.subtle;
}

export function isE2EESupported(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function encodeUtf8(value: string): ArrayBuffer {
  return toArrayBuffer(new TextEncoder().encode(value));
}

function decodeUtf8(buffer: ArrayBuffer): string {
  return new TextDecoder().decode(buffer);
}

function openKeyDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'friendCode' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbIdentity(friendCode: string): Promise<StoredIdbRecord | null> {
  const db = await openKeyDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(friendCode);
      req.onsuccess = () => {
        const result = req.result as StoredIdbRecord | undefined;
        resolve(result && result.publicKeySpki && result.privateKey && result.publicKey ? result : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeIdbIdentity(record: StoredIdbRecord): Promise<boolean> {
  const db = await openKeyDatabase();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function readJwkFallbackIdentity(friendCode: string): Promise<E2EEIdentity | null> {
  try {
    const raw = localStorage.getItem(`${JWK_STORAGE_PREFIX}${friendCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredJwkFallback;
    if (!parsed?.publicKeySpki || !parsed.publicJwk || !parsed.privateJwk) return null;
    const subtle = requireSubtle();
    const [publicKey, privateKey] = await Promise.all([
      subtle.importKey(
        'jwk',
        parsed.publicJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        []
      ),
      subtle.importKey(
        'jwk',
        parsed.privateJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveBits']
      ),
    ]);
    return {
      friendCode,
      publicKeySpki: parsed.publicKeySpki,
      publicKey,
      privateKey,
      createdAt: parsed.createdAt || Date.now(),
    };
  } catch {
    return null;
  }
}

export async function ensureE2EEIdentity(friendCode: string): Promise<E2EEIdentity> {
  const cleanCode = friendCode.trim();
  const cached = identityPromiseCache.get(cleanCode);
  if (cached) return cached;

  const promise = (async (): Promise<E2EEIdentity> => {
    const subtle = requireSubtle();

    const fromIdb = await readIdbIdentity(cleanCode);
    if (fromIdb) {
      return fromIdb;
    }

    const fromFallback = await readJwkFallbackIdentity(cleanCode);
    if (fromFallback) {
      await writeIdbIdentity(fromFallback);
      return fromFallback;
    }

    const extractableForBackup = typeof indexedDB === 'undefined';
    let keyPair: CryptoKeyPair;
    try {
      keyPair = (await subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits']
      )) as CryptoKeyPair;
    } catch {
      keyPair = (await subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        extractableForBackup,
        ['deriveBits']
      )) as CryptoKeyPair;
    }

    const spkiBuf = await subtle.exportKey('spki', keyPair.publicKey);
    const publicKeySpki = bytesToBase64(new Uint8Array(spkiBuf));
    const createdAt = Date.now();

    const record: StoredIdbRecord = {
      friendCode: cleanCode,
      publicKeySpki,
      publicKey: keyPair.publicKey,
      privateKey: keyPair.privateKey,
      createdAt,
    };

    const storedInIdb = await writeIdbIdentity(record);

    try {
      const [publicJwk, privateJwk] = await Promise.all([
        subtle.exportKey('jwk', keyPair.publicKey),
        subtle.exportKey('jwk', keyPair.privateKey),
      ]);
      const backup: StoredJwkFallback = {
        friendCode: cleanCode,
        publicKeySpki,
        publicJwk,
        privateJwk,
        createdAt,
      };
      localStorage.setItem(`${JWK_STORAGE_PREFIX}${cleanCode}`, JSON.stringify(backup));
    } catch {
      if (!storedInIdb) {
        // Keypair remains live in memory for this session
      }
    }

    return record;
  })();

  identityPromiseCache.set(cleanCode, promise);
  promise.catch(() => {
    identityPromiseCache.delete(cleanCode);
  });
  return promise;
}

export async function importPeerPublicKey(spkiBase64: string): Promise<CryptoKey> {
  const cleaned = spkiBase64.trim();
  const cached = importedPublicKeyCache.get(cleaned);
  if (cached) return cached;

  const promise = (async () => {
    const subtle = requireSubtle();
    const raw = base64ToBytes(cleaned);
    if (raw.byteLength < 60 || raw.byteLength > 256) {
      throw new Error('Invalid E2EE public key length.');
    }
    return subtle.importKey(
      'spki',
      toArrayBuffer(raw),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
  })();

  importedPublicKeyCache.set(cleaned, promise);
  promise.catch(() => {
    importedPublicKeyCache.delete(cleaned);
  });
  return promise;
}

export function isValidSpkiPublicKeyFormat(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  return trimmed.length >= 80 && trimmed.length <= 320 && /^[A-Za-z0-9+/=]+$/.test(trimmed);
}

export function loadCachedPeerPublicKeys(myCode: string): Record<string, string> {
  if (!myCode) return {};
  try {
    const raw = localStorage.getItem(`${PEER_KEYS_STORAGE_PREFIX}${myCode}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [code, key] of Object.entries(parsed)) {
      if (/^\d{6}$/.test(code) && isValidSpkiPublicKeyFormat(key)) {
        out[code] = key;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedPeerPublicKeys(myCode: string, keys: Record<string, string>): void {
  if (!myCode) return;
  try {
    localStorage.setItem(`${PEER_KEYS_STORAGE_PREFIX}${myCode}`, JSON.stringify(keys));
  } catch {
    // Ignore localStorage quota errors
  }
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicKeySpki: string,
  saltStr: string,
  infoStr: string
): Promise<CryptoKey> {
  const cacheKey = `${saltStr}|${infoStr}|${peerPublicKeySpki}`;
  const cached = dmAesKeyCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async () => {
    const subtle = requireSubtle();
    const peerPublicKey = await importPeerPublicKey(peerPublicKeySpki);
    const sharedBits = await subtle.deriveBits(
      { name: 'ECDH', public: peerPublicKey },
      myPrivateKey,
      256
    );
    const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: encodeUtf8(saltStr),
        info: encodeUtf8(infoStr),
      },
      hkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })();

  dmAesKeyCache.set(cacheKey, promise);
  promise.catch(() => {
    dmAesKeyCache.delete(cacheKey);
  });
  return promise;
}

async function deriveDmSharedAesKey(
  identity: E2EEIdentity,
  peerCode: string,
  peerPublicKeySpki: string
): Promise<CryptoKey> {
  const pair = [identity.friendCode, peerCode].sort().join(':');
  return deriveSharedAesKey(
    identity.privateKey,
    peerPublicKeySpki,
    `chatter-e2ee-dm-v1:${pair}`,
    'aes-gcm-256'
  );
}

async function deriveSelfAesKey(identity: E2EEIdentity): Promise<CryptoKey> {
  return deriveSharedAesKey(
    identity.privateKey,
    identity.publicKeySpki,
    `chatter-e2ee-self-v1:${identity.friendCode}`,
    'aes-gcm-256'
  );
}

function buildPayloadObject(content: DecryptedMessageContent): DecryptedMessageContent {
  return {
    kind: content.kind,
    text: content.text,
    ...(content.fontStyle ? { fontStyle: content.fontStyle } : {}),
    ...(content.replyTo ? { replyTo: content.replyTo } : {}),
    ...(content.audioDataUrl ? { audioDataUrl: content.audioDataUrl } : {}),
    ...(content.audioDurationSec != null ? { audioDurationSec: content.audioDurationSec } : {}),
    ...(content.mediaUrl ? { mediaUrl: content.mediaUrl } : {}),
    ...(content.mediaProvider ? { mediaProvider: content.mediaProvider } : {}),
    ...(content.fileName ? { fileName: content.fileName } : {}),
    ...(content.fileSize != null ? { fileSize: content.fileSize } : {}),
    ...(content.fileMime ? { fileMime: content.fileMime } : {}),
    ...(content.fileEncryption ? { fileEncryption: content.fileEncryption } : {}),
    ...(content.sharedCode ? { sharedCode: content.sharedCode } : {}),
    ...(content.sharedName ? { sharedName: content.sharedName } : {}),
    ...(content.location ? { location: content.location } : {}),
    ...(content.forwarded ? { forwarded: true } : {}),
    ...(content.allowCopy === false ? { allowCopy: false } : {}),
  };
}

function sanitizeChatLocationPayload(raw: unknown): ChatLocationData | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as Record<string, unknown>;
  const lat = typeof obj.lat === 'number' && Number.isFinite(obj.lat) ? obj.lat : NaN;
  const lng = typeof obj.lng === 'number' && Number.isFinite(obj.lng) ? obj.lng : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return undefined;
  }
  const sessionId =
    typeof obj.sessionId === 'string' && obj.sessionId.trim().length > 0
      ? obj.sessionId.trim().slice(0, 80)
      : 'loc';
  const startedAt =
    typeof obj.startedAt === 'number' && Number.isFinite(obj.startedAt)
      ? obj.startedAt
      : Date.now();
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
      ? obj.updatedAt
      : startedAt;
  const rawTrail = Array.isArray(obj.trail) ? obj.trail : [];
  const trail: ChatLocationPoint[] = [];
  for (const pt of rawTrail.slice(-250)) {
    if (!pt || typeof pt !== 'object' || Array.isArray(pt)) continue;
    const p = pt as Record<string, unknown>;
    if (
      typeof p.lat === 'number' &&
      Number.isFinite(p.lat) &&
      p.lat >= -90 &&
      p.lat <= 90 &&
      typeof p.lng === 'number' &&
      Number.isFinite(p.lng) &&
      p.lng >= -180 &&
      p.lng <= 180
    ) {
      trail.push({
        lat: p.lat,
        lng: p.lng,
        t: typeof p.t === 'number' && Number.isFinite(p.t) ? p.t : updatedAt,
        ...(typeof p.accuracyMeters === 'number' && Number.isFinite(p.accuracyMeters)
          ? { accuracyMeters: p.accuracyMeters }
          : {}),
      });
    }
  }
  if (trail.length === 0) {
    trail.push({ lat, lng, t: updatedAt });
  }

  let quinnGo: QuinnGoInsight | undefined;
  if (obj.quinnGo && typeof obj.quinnGo === 'object' && !Array.isArray(obj.quinnGo)) {
    const qg = obj.quinnGo as Record<string, unknown>;
    if (typeof qg.summary === 'string' && qg.summary.trim().length > 0) {
      quinnGo = {
        fetchedAt:
          typeof qg.fetchedAt === 'number' && Number.isFinite(qg.fetchedAt)
            ? qg.fetchedAt
            : updatedAt,
        summary: qg.summary.trim().slice(0, 2000),
        senderLabel: typeof qg.senderLabel === 'string' ? qg.senderLabel.slice(0, 48) : 'Sender',
        peerLabel: typeof qg.peerLabel === 'string' ? qg.peerLabel.slice(0, 48) : 'Peer',
        forwardEtaMin:
          typeof qg.forwardEtaMin === 'number' && Number.isFinite(qg.forwardEtaMin)
            ? qg.forwardEtaMin
            : null,
        forwardDistanceKm:
          typeof qg.forwardDistanceKm === 'number' && Number.isFinite(qg.forwardDistanceKm)
            ? qg.forwardDistanceKm
            : null,
        reverseEtaMin:
          typeof qg.reverseEtaMin === 'number' && Number.isFinite(qg.reverseEtaMin)
            ? qg.reverseEtaMin
            : null,
        reverseDistanceKm:
          typeof qg.reverseDistanceKm === 'number' && Number.isFinite(qg.reverseDistanceKm)
            ? qg.reverseDistanceKm
            : null,
        twoWayAvailable: Boolean(qg.twoWayAvailable),
      };
    }
  }

  return {
    sessionId,
    active: Boolean(obj.active),
    lat,
    lng,
    ...(typeof obj.accuracyMeters === 'number' && Number.isFinite(obj.accuracyMeters)
      ? { accuracyMeters: obj.accuracyMeters }
      : {}),
    ...(typeof obj.speedMps === 'number' && Number.isFinite(obj.speedMps)
      ? { speedMps: obj.speedMps }
      : { speedMps: null }),
    ...(typeof obj.headingDeg === 'number' && Number.isFinite(obj.headingDeg)
      ? { headingDeg: obj.headingDeg }
      : { headingDeg: null }),
    startedAt,
    updatedAt,
    trail,
    ...(quinnGo ? { quinnGo } : {}),
  };
}

function validateDecryptedPayload(raw: unknown): DecryptedMessageContent {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid decrypted message structure.');
  }
  const obj = raw as Record<string, unknown>;
  const validKinds = new Set<MessageKind>([
    'text',
    'voice',
    'image',
    'video',
    'file',
    'contact',
    'poll',
    'location',
  ]);
  const kind: MessageKind =
    typeof obj.kind === 'string' && validKinds.has(obj.kind as MessageKind)
      ? (obj.kind as MessageKind)
      : 'text';

  let fileEncryption: EncryptedFileMeta | undefined;
  if (obj.fileEncryption && typeof obj.fileEncryption === 'object' && !Array.isArray(obj.fileEncryption)) {
    const fe = obj.fileEncryption as Record<string, unknown>;
    if (
      typeof fe.keyB64 === 'string' &&
      typeof fe.ivB64 === 'string' &&
      typeof fe.mime === 'string' &&
      typeof fe.name === 'string' &&
      (fe.kind === 'image' || fe.kind === 'video' || fe.kind === 'file')
    ) {
      fileEncryption = {
        keyB64: fe.keyB64,
        ivB64: fe.ivB64,
        mime: fe.mime,
        name: fe.name,
        kind: fe.kind,
        ...(fe.compression === 'gzip' ? { compression: 'gzip' as const } : {}),
        ...(typeof fe.originalSize === 'number' && Number.isFinite(fe.originalSize)
          ? { originalSize: Math.round(fe.originalSize) }
          : {}),
        ...(typeof fe.compressedSize === 'number' && Number.isFinite(fe.compressedSize)
          ? { compressedSize: Math.round(fe.compressedSize) }
          : {}),
      };
    }
  }

  return {
    kind,
    text: typeof obj.text === 'string' ? obj.text : '',
    fontStyle: typeof obj.fontStyle === 'string' ? (obj.fontStyle as MessageFontStyle) : undefined,
    replyTo:
      obj.replyTo && typeof obj.replyTo === 'object' && !Array.isArray(obj.replyTo)
        ? (obj.replyTo as QuotedMessageRef)
        : undefined,
    audioDataUrl: typeof obj.audioDataUrl === 'string' ? obj.audioDataUrl : undefined,
    audioDurationSec:
      typeof obj.audioDurationSec === 'number' && Number.isFinite(obj.audioDurationSec)
        ? obj.audioDurationSec
        : undefined,
    mediaUrl: typeof obj.mediaUrl === 'string' ? obj.mediaUrl : undefined,
    mediaProvider: typeof obj.mediaProvider === 'string' ? (obj.mediaProvider as MediaProvider) : undefined,
    fileName: typeof obj.fileName === 'string' ? obj.fileName : undefined,
    fileSize:
      typeof obj.fileSize === 'number' && Number.isFinite(obj.fileSize)
        ? obj.fileSize
        : undefined,
    fileMime: typeof obj.fileMime === 'string' ? obj.fileMime : undefined,
    fileEncryption,
    sharedCode: typeof obj.sharedCode === 'string' ? obj.sharedCode : undefined,
    sharedName: typeof obj.sharedName === 'string' ? obj.sharedName : undefined,
    location: kind === 'location' ? sanitizeChatLocationPayload(obj.location) : undefined,
    forwarded: obj.forwarded === true ? true : undefined,
    allowCopy: obj.allowCopy === false ? false : undefined,
  };
}

export async function encryptDirectMessage(params: {
  identity: E2EEIdentity;
  recipientCode: string;
  recipientPublicKey: string;
  messageId: string;
  content: DecryptedMessageContent;
}): Promise<E2EEEnvelope> {
  const { identity, recipientCode, recipientPublicKey, messageId, content } = params;
  const subtle = requireSubtle();
  const aesKey = await deriveDmSharedAesKey(identity, recipientCode, recipientPublicKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encodeUtf8(`dm:${messageId}:${identity.friendCode}->${recipientCode}`);
  const plaintext = encodeUtf8(JSON.stringify(buildPayloadObject(content)));

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    aesKey,
    plaintext
  );

  return {
    v: 1,
    alg: 'ECDH-P256-AES256-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    senderPublicKey: identity.publicKeySpki,
  };
}

export async function encryptForSelf(params: {
  identity: E2EEIdentity;
  messageId: string;
  recipientCode: string;
  content: DecryptedMessageContent;
}): Promise<E2EEEnvelope> {
  const { identity, messageId, recipientCode, content } = params;
  const subtle = requireSubtle();
  const aesKey = await deriveSelfAesKey(identity);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encodeUtf8(`self:${messageId}:${identity.friendCode}->${recipientCode}`);
  const plaintext = encodeUtf8(JSON.stringify(buildPayloadObject(content)));

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    aesKey,
    plaintext
  );

  return {
    v: 1,
    alg: 'ECDH-P256-AES256-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    senderPublicKey: identity.publicKeySpki,
  };
}

export async function decryptDirectEnvelope(params: {
  identity: E2EEIdentity;
  senderCode: string;
  recipientCode: string;
  messageId: string;
  envelope: E2EEEnvelope;
  fallbackPeerPublicKey?: string;
  isSelfCopy?: boolean;
}): Promise<DecryptedMessageContent> {
  const {
    identity,
    senderCode,
    recipientCode,
    messageId,
    envelope,
    fallbackPeerPublicKey,
    isSelfCopy,
  } = params;
  const subtle = requireSubtle();
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  if (isSelfCopy) {
    const selfKey = await deriveSelfAesKey(identity);
    const aad = encodeUtf8(`self:${messageId}:${senderCode}->${recipientCode}`);
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
      selfKey,
      toArrayBuffer(ciphertext)
    );
    return validateDecryptedPayload(JSON.parse(decodeUtf8(plainBuf)));
  }

  const peerCode = senderCode === identity.friendCode ? recipientCode : senderCode;
  const peerPub =
    senderCode === identity.friendCode
      ? fallbackPeerPublicKey
      : envelope.senderPublicKey || fallbackPeerPublicKey;

  if (!peerPub || !isValidSpkiPublicKeyFormat(peerPub)) {
    throw new Error('Peer E2EE key is not available yet.');
  }

  const aesKey = await deriveDmSharedAesKey(identity, peerCode, peerPub);
  const aad = encodeUtf8(`dm:${messageId}:${senderCode}->${recipientCode}`);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    aesKey,
    toArrayBuffer(ciphertext)
  );
  return validateDecryptedPayload(JSON.parse(decodeUtf8(plainBuf)));
}

export async function generateGroupRoomKey(): Promise<Uint8Array> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function importRawAesGcmKey(rawKeyBytes: Uint8Array): Promise<CryptoKey> {
  const subtle = requireSubtle();
  return subtle.importKey(
    'raw',
    toArrayBuffer(rawKeyBytes),
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function wrapGroupKeyForMember(params: {
  identity: E2EEIdentity;
  groupId: string;
  recipientCode: string;
  recipientPublicKey: string;
  rawRoomKey: Uint8Array;
  keyVersion?: number;
}): Promise<WrappedGroupKeyEntry> {
  const {
    identity,
    groupId,
    recipientCode,
    recipientPublicKey,
    rawRoomKey,
    keyVersion = 1,
  } = params;
  const subtle = requireSubtle();
  const pair = [identity.friendCode, recipientCode].sort().join(':');
  const wrapAesKey = await deriveSharedAesKey(
    identity.privateKey,
    recipientPublicKey,
    `chatter-e2ee-gkey-v1:${pair}`,
    `group:${groupId}:v${keyVersion}`
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encodeUtf8(
    `gkey:${groupId}:${identity.friendCode}->${recipientCode}:v${keyVersion}`
  );
  const wrappedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    wrapAesKey,
    toArrayBuffer(rawRoomKey)
  );

  return {
    wrappedKey: bytesToBase64(new Uint8Array(wrappedBuf)),
    iv: bytesToBase64(iv),
    senderCode: identity.friendCode,
    senderPublicKey: identity.publicKeySpki,
    keyVersion,
  };
}

export async function unwrapGroupKeyEntry(params: {
  identity: E2EEIdentity;
  groupId: string;
  entry: WrappedGroupKeyEntry;
}): Promise<{ cryptoKey: CryptoKey; rawBytes: Uint8Array }> {
  const { identity, groupId, entry } = params;
  const subtle = requireSubtle();
  const pair = [identity.friendCode, entry.senderCode].sort().join(':');
  const wrapAesKey = await deriveSharedAesKey(
    identity.privateKey,
    entry.senderPublicKey,
    `chatter-e2ee-gkey-v1:${pair}`,
    `group:${groupId}:v${entry.keyVersion}`
  );
  const iv = base64ToBytes(entry.iv);
  const wrapped = base64ToBytes(entry.wrappedKey);
  const aad = encodeUtf8(
    `gkey:${groupId}:${entry.senderCode}->${identity.friendCode}:v${entry.keyVersion}`
  );
  const rawBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    wrapAesKey,
    toArrayBuffer(wrapped)
  );
  const rawBytes = new Uint8Array(rawBuf);
  const cryptoKey = await importRawAesGcmKey(rawBytes);
  groupRoomKeyCache.set(`${groupId}:v${entry.keyVersion}`, cryptoKey);
  return { cryptoKey, rawBytes };
}

export function setCachedGroupRoomKey(groupId: string, keyVersion: number, key: CryptoKey): void {
  groupRoomKeyCache.set(`${groupId}:v${keyVersion}`, key);
}

export function getCachedGroupRoomKey(groupId: string, keyVersion = 1): CryptoKey | null {
  return groupRoomKeyCache.get(`${groupId}:v${keyVersion}`) ?? null;
}

export async function getRawBytesFromGroupKey(key: CryptoKey): Promise<Uint8Array> {
  const subtle = requireSubtle();
  const raw = await subtle.exportKey('raw', key);
  return new Uint8Array(raw);
}

export async function importAndCacheGroupRoomKey(
  groupId: string,
  keyVersion: number,
  rawBytes: Uint8Array
): Promise<CryptoKey> {
  const cryptoKey = await importRawAesGcmKey(rawBytes);
  groupRoomKeyCache.set(`${groupId}:v${keyVersion}`, cryptoKey);
  return cryptoKey;
}

export async function encryptGroupMessage(params: {
  identity: E2EEIdentity;
  groupId: string;
  roomKey: CryptoKey;
  keyVersion?: number;
  messageId: string;
  content: DecryptedMessageContent;
}): Promise<E2EEEnvelope> {
  const { identity, groupId, roomKey, keyVersion = 1, messageId, content } = params;
  const subtle = requireSubtle();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encodeUtf8(`grp:${messageId}:${identity.friendCode}->${groupId}:v${keyVersion}`);
  const plaintext = encodeUtf8(JSON.stringify(buildPayloadObject(content)));

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    roomKey,
    plaintext
  );

  return {
    v: 1,
    alg: 'GROUP-AES256-GCM',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    senderPublicKey: identity.publicKeySpki,
    keyVersion,
  };
}

export async function decryptGroupEnvelope(params: {
  groupId: string;
  senderCode: string;
  messageId: string;
  envelope: E2EEEnvelope;
  roomKey: CryptoKey;
}): Promise<DecryptedMessageContent> {
  const { groupId, senderCode, messageId, envelope, roomKey } = params;
  const subtle = requireSubtle();
  const keyVersion = envelope.keyVersion ?? 1;
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const aad = encodeUtf8(`grp:${messageId}:${senderCode}->${groupId}:v${keyVersion}`);

  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: aad },
    roomKey,
    toArrayBuffer(ciphertext)
  );
  return validateDecryptedPayload(JSON.parse(decodeUtf8(plainBuf)));
}

export async function decryptChatMessageIfNeeded(params: {
  identity: E2EEIdentity | null;
  message: ChatMessage;
  peerCode?: string;
  peerPublicKey?: string;
  isGroup?: boolean;
  groupWrappedKeys?: Record<string, WrappedGroupKeyEntry>;
}): Promise<ChatMessage> {
  const { identity, message, peerCode, peerPublicKey, isGroup, groupWrappedKeys } = params;
  if (!message.e2ee) {
    return message;
  }
  if (!identity) {
    return { ...message, e2eeStatus: 'key_pending' };
  }

  try {
    if (message.e2ee.alg === 'GROUP-AES256-GCM' || isGroup) {
      const keyVersion = message.e2ee.keyVersion ?? 1;
      let roomKey = getCachedGroupRoomKey(message.chatCode, keyVersion);
      if (!roomKey) {
        const myWrapped = groupWrappedKeys?.[identity.friendCode];
        if (myWrapped && (myWrapped.keyVersion ?? 1) === keyVersion) {
          const unwrapped = await unwrapGroupKeyEntry({
            identity,
            groupId: message.chatCode,
            entry: myWrapped,
          });
          roomKey = unwrapped.cryptoKey;
        }
      }
      if (!roomKey) {
        return { ...message, e2eeStatus: 'key_pending' };
      }
      const decrypted = await decryptGroupEnvelope({
        groupId: message.chatCode,
        senderCode: message.senderCode,
        messageId: message.id,
        envelope: message.e2ee,
        roomKey,
      });
      return {
        ...message,
        ...decrypted,
        forwarded: message.forwarded || decrypted.forwarded ? true : undefined,
        allowCopy:
          message.allowCopy === false || decrypted.allowCopy === false ? false : undefined,
        e2eeStatus: 'decrypted',
      };
    }

    const targetPeerCode = peerCode || message.chatCode;
    const recipientCode =
      message.senderCode === identity.friendCode ? targetPeerCode : identity.friendCode;
    const decrypted = await decryptDirectEnvelope({
      identity,
      senderCode: message.senderCode,
      recipientCode,
      messageId: message.id,
      envelope: message.e2ee,
      fallbackPeerPublicKey: peerPublicKey,
    });
    return {
      ...message,
      ...decrypted,
      forwarded: message.forwarded || decrypted.forwarded ? true : undefined,
      allowCopy:
        message.allowCopy === false || decrypted.allowCopy === false ? false : undefined,
      e2eeStatus: 'decrypted',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('not available yet')) {
      return { ...message, e2eeStatus: 'key_pending' };
    }
    return { ...message, e2eeStatus: 'decrypt_failed' };
  }
}

export async function encryptFileForUpload(
  file: File,
  kind: 'image' | 'video' | 'file',
  mimeOverride?: string
): Promise<{
  encryptedBlob: Blob;
  meta: EncryptedFileMeta;
}> {
  const subtle = requireSubtle();
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importRawAesGcmKey(rawKey);
  const rawPlainBytes = new Uint8Array(await file.arrayBuffer());

  let payloadBytes: Uint8Array = rawPlainBytes;
  let compressionMeta: Pick<
    EncryptedFileMeta,
    'compression' | 'originalSize' | 'compressedSize'
  > = {};

  if (kind === 'image') {
    const transportPacked = await compressBytesForTransport(rawPlainBytes);
    payloadBytes = transportPacked.bytes;
    if (transportPacked.compression === 'gzip') {
      compressionMeta = {
        compression: 'gzip',
        originalSize: transportPacked.originalSize,
        compressedSize: transportPacked.compressedSize,
      };
    }
  }

  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(payloadBytes)
  );

  return {
    encryptedBlob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    meta: {
      keyB64: bytesToBase64(rawKey),
      ivB64: bytesToBase64(iv),
      mime: mimeOverride || file.type || 'application/octet-stream',
      name: file.name || 'attachment',
      kind,
      ...compressionMeta,
    },
  };
}

export function decryptUploadedFileToBlobUrl(
  url: string,
  meta: EncryptedFileMeta
): Promise<string> {
  const cacheKey = `${url}|${meta.ivB64}|${meta.keyB64.slice(0, 16)}|${meta.compression ?? 'none'}`;
  const cached = decryptedBlobUrlCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async () => {
    const subtle = requireSubtle();
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to download encrypted attachment (${res.status}).`);
    }
    const cipherBuf = await res.arrayBuffer();
    const rawKey = base64ToBytes(meta.keyB64);
    const iv = base64ToBytes(meta.ivB64);
    const key = await importRawAesGcmKey(rawKey);
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      cipherBuf
    );
    const decryptedBytes = new Uint8Array(plainBuf);
    const restoredBytes =
      meta.compression === 'gzip'
        ? await decompressBytesFromTransport(decryptedBytes, 'gzip')
        : decryptedBytes;
    const decryptedBlob = new Blob([toArrayBuffer(restoredBytes)], {
      type: meta.mime || 'application/octet-stream',
    });
    return URL.createObjectURL(decryptedBlob);
  })();

  decryptedBlobUrlCache.set(cacheKey, promise);
  promise.catch(() => {
    decryptedBlobUrlCache.delete(cacheKey);
  });
  return promise;
}

export function clearDecryptedBlobUrlCache(): void {
  const entries = Array.from(decryptedBlobUrlCache.values());
  decryptedBlobUrlCache.clear();
  for (const promise of entries) {
    void promise
      .then((blobUrl) => {
        if (blobUrl.startsWith('blob:')) {
          URL.revokeObjectURL(blobUrl);
        }
      })
      .catch(() => {
        // Ignore failed decryption entries
      });
  }
}

export async function computeSafetyFingerprint(
  codeA: string,
  publicKeyA: string,
  codeB: string,
  publicKeyB: string
): Promise<string> {
  const subtle = requireSubtle();
  const pairs = [
    `${codeA}:${publicKeyA}`,
    `${codeB}:${publicKeyB}`,
  ].sort();
  const digest = new Uint8Array(
    await subtle.digest('SHA-256', encodeUtf8(`chatter-e2ee-fingerprint-v1:${pairs.join('|')}`))
  );

  // Format 12 groups of 5 digits (60 digits total)
  const digits: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = digest[i * 2 % digest.length];
    const b = digest[(i * 2 + 1) % digest.length];
    const c = digest[(i * 2 + 2) % digest.length];
    const val = ((a << 16) | (b << 8) | c) % 100000;
    digits.push(val.toString().padStart(5, '0'));
  }
  return `${digits.slice(0, 4).join(' ')}\n${digits.slice(4, 8).join(' ')}\n${digits
    .slice(8, 12)
    .join(' ')}`;
}
