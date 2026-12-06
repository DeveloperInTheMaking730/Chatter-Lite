import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT) || 8080;
const CODE_REGEX = /^[A-Z0-9]{6}$/;

const wss = new WebSocketServer({ port: PORT });

// Active clients mapped by their 6-character Friend Code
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

function notifyPresence(targetCode, online, name) {
  const subscribers = subscribersByTarget.get(targetCode);
  if (!subscribers) return;

  for (const subCode of subscribers) {
    const subscriberSocket = clientsByCode.get(subCode);
    sendJson(subscriberSocket, {
      type: 'peer_status',
      code: targetCode,
      name,
      online,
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
      clientsByCode.set(code, ws);

      sendJson(ws, { type: 'registered', code, name });
      notifyPresence(code, true, name);
      return;
    }

    if (!ws.userCode) return;

    // 2. Lookup peer online status and subscribe to presence updates
    if (event.type === 'lookup') {
      const targetCode = String(event.targetCode || '').toUpperCase().trim();
      if (!CODE_REGEX.test(targetCode)) return;

      subscribePresence(ws.userCode, targetCode);

      const targetSocket = clientsByCode.get(targetCode);
      sendJson(ws, {
        type: 'peer_status',
        code: targetCode,
        name: targetSocket?.userName,
        online: Boolean(targetSocket && targetSocket.readyState === WebSocket.OPEN),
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
      const kind = event.kind === 'voice' ? 'voice' : 'text';
      const text = String(event.text || '').trim();
      const audioDataUrl =
        kind === 'voice' && typeof event.audioDataUrl === 'string' && event.audioDataUrl.startsWith('data:audio/')
          ? event.audioDataUrl
          : undefined;
      const audioDurationSec =
        kind === 'voice' && typeof event.audioDurationSec === 'number'
          ? Math.max(0, Math.min(120, Math.round(event.audioDurationSec)))
          : undefined;
      const id = String(event.id || '');
      const timestamp = typeof event.timestamp === 'number' ? event.timestamp : Date.now();

      if (!CODE_REGEX.test(toCode) || !id) return;
      if (kind === 'text' && !text) return;
      if (kind === 'voice' && !audioDataUrl) return;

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
          text: text || 'Voice message',
          audioDataUrl,
          audioDurationSec,
          timestamp,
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
    }
  });

  ws.on('close', () => {
    if (ws.userCode && clientsByCode.get(ws.userCode) === ws) {
      clientsByCode.delete(ws.userCode);
      notifyPresence(ws.userCode, false, ws.userName);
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
