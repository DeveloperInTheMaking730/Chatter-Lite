import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT) || 8080;
const CODE_REGEX = /^[A-Z0-9]{6}$/;

function isSafeHttpUrl(raw) {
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

function isMediaProvider(raw) {
  return raw === 'klipy' || raw === 'imgflip' || raw === 'giphy';
}

const wss = new WebSocketServer({ port: PORT });

// Active clients mapped by their 6-character Friend Code
function sanitizeReplyPreview(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 80) : '';
  const senderCode = typeof raw.senderCode === 'string' ? raw.senderCode.trim().slice(0, 40) : '';
  if (!id || !senderCode) return undefined;
  const senderName =
    (typeof raw.senderName === 'string' ? raw.senderName.trim().slice(0, 40) : '') || senderCode;
  const kind = ['text', 'voice', 'image', 'video', 'file', 'contact', 'poll'].includes(raw.kind)
    ? raw.kind
    : undefined;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 200) : '';
  return { id, senderCode, senderName, kind, text };
}

const clientsByCode = new Map();
// Presence subscriptions: targetCode -> Set<subscriberCode>
const subscribersByTarget = new Map();

function sendJson(socket, payload) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function subscribePresence(subscriberCode, targetCode) {
  if (!subscribersByTarget.has(targetCode)) {
    subscribersByTarget.set(targetCode, new Set());
  }
  subscribersByTarget.get(targetCode).add(subscriberCode);
}

function notifyPresence(targetCode, online, name, presence) {
  const subscribers = subscribersByTarget.get(targetCode);
  if (!subscribers) return;

  const resolvedPresence = presence ?? (online ? 'online' : 'offline');

  for (const subCode of subscribers) {
    const subscriberSocket = clientsByCode.get(subCode);
    sendJson(subscriberSocket, {
      type: 'peer_status',
      code: targetCode,
      name,
      online,
      presence: resolvedPresence,
    });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      return;
    }

    // 1. Register user with Display Name + 6-char Friend Code
    if (event.type === 'register') {
      const code = String(event.code || '').toUpperCase().trim();
      const name = String(event.name || '').trim().slice(0, 40);

      if (!CODE_REGEX.test(code) || !name) {
        sendJson(ws, {
          type: 'register_error',
          message: 'Friend Code must be 6 alphanumeric characters and name is required.',
        });
        return;
      }

      const existing = clientsByCode.get(code);
      if (existing && existing !== ws && existing.readyState === WebSocket.OPEN) {
        existing.close(4001, 'Replaced by a newer session');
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

    // 1b. Update online/away presence state
    if (event.type === 'set_presence') {
      const presence = event.presence === 'away' ? 'away' : 'online';
      ws.userPresence = presence;
      notifyPresence(ws.userCode, true, ws.userName, presence);
      return;
    }

    // 2. Lookup peer online status and subscribe to presence updates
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

    // 3. Forward connection request to target Friend Code
    if (event.type === 'connect_request') {
      const toCode = String(event.toCode || '').toUpperCase().trim();
      const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
      if (!CODE_REGEX.test(toCode)) return;

      subscribePresence(ws.userCode, toCode);
      const recipient = clientsByCode.get(toCode);
      const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

      if (delivered) {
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

    // 4. Forward accept/decline response back to requester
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

    // 5. Route 1-on-1 message to target Friend Code
    if (event.type === 'message') {
      const toCode = String(event.toCode || '').toUpperCase().trim();
      const kind =
        event.kind === 'voice'
          ? 'voice'
          : event.kind === 'image'
          ? 'image'
          : 'text';
      const text = String(event.text || '').trim();
      const audioDataUrl =
        kind === 'voice' && typeof event.audioDataUrl === 'string' && event.audioDataUrl.startsWith('data:audio/')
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
      const id = String(event.id || '');
      const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
      const isAutoMessage = Boolean(event.isAutoMessage);
      const replyTo = sanitizeReplyPreview(event.replyTo);
      const forwarded = event.forwarded === true ? true : undefined;

      if (!CODE_REGEX.test(toCode) || !id) return;
      if (kind === 'text' && !text) return;
      if (kind === 'voice' && !audioDataUrl) return;
      if (kind === 'image' && !mediaUrl) return;

      subscribePresence(ws.userCode, toCode);

      const recipient = clientsByCode.get(toCode);
      const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

      if (delivered) {
        sendJson(recipient, {
          type: 'message',
          id,
          fromCode: ws.userCode,
          fromName: ws.userName || ws.userCode,
          toCode,
          kind,
          text:
            text ||
            (kind === 'voice' ? 'Voice message' : kind === 'image' ? 'GIF / Meme' : ''),
          audioDataUrl,
          audioDurationSec,
          mediaUrl,
          mediaProvider,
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

    // 6. Forward emoji reaction to target Friend Code
    if (event.type === 'reaction') {
      const toCode = String(event.toCode || '').toUpperCase().trim();
      const messageId = String(event.messageId || '').trim();
      const emoji = String(event.emoji || '').trim();
      const action = event.action === 'remove' ? 'remove' : 'add';

      if (!CODE_REGEX.test(toCode) || !messageId || !emoji || emoji.length > 16) return;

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

    // 7. Forward typing indicator to target Friend Code
    if (event.type === 'typing') {
      const toCode = String(event.toCode || '').toUpperCase().trim();
      const recipient = clientsByCode.get(toCode);

      if (recipient && recipient.readyState === WebSocket.OPEN) {
        sendJson(recipient, {
          type: 'typing',
          fromCode: ws.userCode,
          fromName: ws.userName || ws.userCode,
          toCode,
          isTyping: Boolean(event.isTyping),
        });
      }
      return;
    }

    // 8. Forward voice/video call signaling events
    if (event.type === 'call_invite') {
      const toCode = String(event.toCode || '').toUpperCase().trim();
      const callId = String(event.callId || '').trim();
      const callType = event.callType === 'video' ? 'video' : 'voice';
      const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
      if (!CODE_REGEX.test(toCode) || !callId) return;

      subscribePresence(ws.userCode, toCode);
      const recipient = clientsByCode.get(toCode);
      const delivered = Boolean(recipient && recipient.readyState === WebSocket.OPEN);

      if (delivered) {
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
    }
  });

  ws.on('close', () => {
    if (ws.userCode && clientsByCode.get(ws.userCode) === ws) {
      clientsByCode.delete(ws.userCode);
      notifyPresence(ws.userCode, false, ws.userName, 'offline');
    }
  });
});

// Prune dead connections every 30s
const heartbeat = setInterval(() => {
  wss.clients.forEach((client) => {
    if (client.isAlive === false) {
      client.terminate();
      return;
    }
    client.isAlive = false;
    client.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(heartbeat));

console.log(`Chatter Lite standalone WebSocket server running on ws://localhost:${PORT}`);
