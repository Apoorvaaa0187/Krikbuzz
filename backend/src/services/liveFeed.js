import { WebSocketServer, WebSocket } from 'ws';
import Ball from '../models/Ball.js';

function sendBall(client, ball) {
  if (client.webSocket.readyState !== WebSocket.OPEN || ball.seq <= client.lastSeq) return;
  client.webSocket.send(JSON.stringify({ type: 'ball', seq: ball.seq, ball }));
  client.lastSeq = ball.seq;
}

/** Attach /ws and replay persisted balls before flushing events buffered during replay. */
export function attachLiveFeed(server, { loadReplay, onSubscribed } = {}) {
  const webSocketServer = new WebSocketServer({ noServer: true });
  const subscribers = new Map();
  const readReplay = loadReplay || ((matchId, since) => Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean());

  server.on('upgrade', (request, socket, head) => {
    let url;
    try {
      url = new URL(request.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const matchId = url.searchParams.get('matchId');
    const sinceText = url.searchParams.get('since') ?? '0';
    const since = Number(sinceText);
    if (!matchId || !Number.isSafeInteger(since) || since < 0) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
      const client = { webSocket, matchId, lastSeq: since, ready: false, buffer: [] };
      if (!subscribers.has(matchId)) subscribers.set(matchId, new Set());
      subscribers.get(matchId).add(client);
      webSocket.on('close', () => {
        const group = subscribers.get(matchId);
        group?.delete(client);
        if (group?.size === 0) subscribers.delete(matchId);
      });
      webSocket.on('error', () => {
        webSocket.close();
      });

      onSubscribed?.({ matchId, since });
      Promise.resolve()
        .then(() => readReplay(matchId, since))
        .then((balls) => {
          for (const ball of [...balls].sort((a, b) => a.seq - b.seq)) sendBall(client, ball);
          client.ready = true;
          client.buffer.sort((a, b) => a.seq - b.seq);
          for (const ball of client.buffer) sendBall(client, ball);
          client.buffer = [];
        })
        .catch(() => webSocket.close(1011, 'Could not load match replay'));
    });
  });

  function broadcastBall(ball) {
    for (const client of subscribers.get(ball.matchId) || []) {
      if (client.ready) sendBall(client, ball);
      else client.buffer.push(ball);
    }
  }

  return {
    broadcastBall,
    close: () => new Promise((resolve) => {
      for (const webSocket of webSocketServer.clients) webSocket.close(1001, 'Server stopping');
      webSocketServer.close(() => resolve());
    }),
  };
}
