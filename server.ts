import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSocket extends WebSocket {
  userCode?: string;
  userName?: string;
  isAlive?: boolean;
}

const CODE_REGEX = /^[A-Z0-9]{6}$/;

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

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

  function notifyPresence(targetCode: string, online: boolean, name?: string) {
    const subscribers = subscribersByTarget.get(targetCode);
    if (!subscribers) return;

    for (const subCode of subscribers) {
      const subSocket = clientsByCode.get(subCode);
      if (subSocket) {
        sendJson(subSocket, {
          type: 'peer_status',
          code: targetCode,
          name,
          online,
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
        clientsByCode.set(code, ws);

        sendJson(ws, { type: 'registered', code, name });
        notifyPresence(code, true, name);
        return;
      }

      if (!ws.userCode) return;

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

        if (delivered && recipient) {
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
      }
    });

    ws.on('close', () => {
      if (ws.userCode && clientsByCode.get(ws.userCode) === ws) {
        clientsByCode.delete(ws.userCode);
        notifyPresence(ws.userCode, false, ws.userName);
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
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeUsers: clientsByCode.size });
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
