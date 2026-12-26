import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import WebSocket from 'ws';
import app from '../src/app.js';
import Ball from '../src/models/Ball.js';
import Match from '../src/models/Match.js';
import { attachLiveFeed } from '../src/services/liveFeed.js';
import { calculateInningsScore } from '../src/services/scoreboard.js';
import { createSimulator, ensureDemoMatch } from '../src/services/simulator.js';

process.env.MONGOMS_DOWNLOAD_DIR = fileURLToPath(new URL('../.cache/mongodb-binaries/', import.meta.url));
process.env.MONGOMS_VERSION = '7.0.5';

let mongoServer;
let httpServer;
let liveFeed;
let baseUrl;

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  httpServer = createServer(app);
  liveFeed = attachLiveFeed(httpServer);
  httpServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => httpServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

beforeEach(async () => {
  await Ball.deleteMany({});
  await Match.deleteMany({});
});

after(async () => {
  if (liveFeed) await liveFeed.close();
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

async function createMatch(matchId = 'demo') {
  return Match.create({ matchId, teamA: 'New Zealand', teamB: 'South Africa', status: 'LIVE' });
}

function makeBall(seq, overrides = {}) {
  return {
    matchId: 'demo',
    seq,
    innings: 1,
    over: 1,
    ball: seq,
    batsman: 'A. Mitchell',
    bowler: 'K. Rabada',
    runs: 0,
    extras: { type: null, runs: 0 },
    wickets: [],
    legalDelivery: true,
    commentary: `Delivery ${seq}`,
    timestamp: new Date(),
    ...overrides,
  };
}

function openSocket(matchId, since = 0) {
  return new WebSocket(`ws://127.0.0.1:${httpServer.address().port}/ws?matchId=${matchId}&since=${since}`);
}

function nextMessage(socket) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for a WebSocket message.')), 3000);
    socket.once('message', (data) => {
      clearTimeout(timeout);
      resolve(JSON.parse(data.toString()));
    });
    socket.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function collectMessages(socket, count) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const timeout = setTimeout(() => {
      socket.off('message', handleMessage);
      reject(new Error('Timed out waiting for WebSocket messages.'));
    }, 3000);
    function handleMessage(data) {
      messages.push(JSON.parse(data.toString()));
      if (messages.length === count) {
        clearTimeout(timeout);
        socket.off('message', handleMessage);
        resolve(messages);
      }
    }
    socket.on('message', handleMessage);
    socket.once('error', (error) => {
      clearTimeout(timeout);
      socket.off('message', handleMessage);
      reject(error);
    });
  });
}

function waitForOpen(socket) {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

test('scoreboard counts only legal balls and includes extras and wickets', () => {
  const score = calculateInningsScore([
    makeBall(1, { runs: 4 }),
    makeBall(2, { extras: { type: 'wide', runs: 1 }, legalDelivery: false }),
    makeBall(3, { runs: 1 }),
    makeBall(4, { extras: { type: 'bye', runs: 2 }, wickets: [{ kind: 'run out', playerOut: 'A. Mitchell' }] }),
  ]);
  assert.deepEqual(score, { runs: 8, wickets: 1, legalBalls: 3, overs: '0.3', runRate: 16 });
});

test('simulator allocates increasing sequences and persists before broadcast', async () => {
  await ensureDemoMatch();
  let persistedAtBroadcast;
  const simulator = createSimulator({
    random: () => 0.5,
    broadcastBall: (ball) => { persistedAtBroadcast = Ball.exists({ _id: ball._id }); },
  });
  const first = await simulator.tickOnce();
  const isPersisted = await persistedAtBroadcast;
  const second = await simulator.tickOnce();
  const stored = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();

  assert.ok(isPersisted);
  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2);
  assert.deepEqual(stored.map((ball) => ball.seq), [1, 2]);
});

test('simulator start does not create duplicate running loops', async () => {
  await ensureDemoMatch();
  let finishFirstTick;
  const firstTick = new Promise((resolve) => { finishFirstTick = resolve; });
  const simulator = createSimulator({ intervalMs: 60000, broadcastBall: finishFirstTick });
  assert.equal(simulator.start(), true);
  assert.equal(simulator.start(), false);
  await firstTick;
  simulator.stop();
  assert.equal(await Ball.countDocuments({ matchId: 'demo' }), 1);
});

test('simulator wides do not consume a legal ball in the over', async () => {
  await ensureDemoMatch();
  const wideThenSingle = [0.01, 0.5, 0.5, 0.5];
  const random = () => wideThenSingle.shift() ?? 0.5;
  const simulator = createSimulator({ random });
  const wide = await simulator.tickOnce();
  const single = await simulator.tickOnce();

  assert.equal(wide.legalDelivery, false);
  assert.equal(wide.over, 1);
  assert.equal(wide.ball, 1);
  assert.equal(single.legalDelivery, true);
  assert.equal(single.over, 1);
  assert.equal(single.ball, 1);
});

test('simulator no-balls do not consume a legal ball in the over', async () => {
  await ensureDemoMatch();
  const noBallThenSingle = [0.06, 0.5, 0.5, 0.5];
  const random = () => noBallThenSingle.shift() ?? 0.5;
  const simulator = createSimulator({ random });
  const noBall = await simulator.tickOnce();
  const single = await simulator.tickOnce();

  assert.equal(noBall.extras.type, 'no-ball');
  assert.equal(noBall.legalDelivery, false);
  assert.equal(single.ball, 1);
  assert.equal(single.legalDelivery, true);
});

test('REST replay returns only seq values greater than since in ascending order', async () => {
  await createMatch();
  await Ball.insertMany([makeBall(3), makeBall(1), makeBall(2)]);
  const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=1`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(data.balls.map((ball) => ball.seq), [2, 3]);
});

test('GET matches builds the scoreboard from persisted legal deliveries', async () => {
  await createMatch();
  await Ball.insertMany([
    makeBall(1, { runs: 4 }),
    makeBall(2, { extras: { type: 'wide', runs: 1 }, legalDelivery: false }),
    makeBall(3, { runs: 1 }),
  ]);
  const response = await fetch(`${baseUrl}/api/matches`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.matches[0].matchId, 'demo');
  assert.equal(data.matches[0].runs, 6);
  assert.equal(data.matches[0].legalBalls, 2);
  assert.equal(data.matches[0].overs, '0.2');
  assert.equal(data.matches[0].runRate, 18);
});

test('WebSocket broadcasts each new persisted ball to subscribed fans', async () => {
  await createMatch('ws-live');
  const socket = openSocket('ws-live');
  const ready = waitForOpen(socket);
  await ready;
  const messagePromise = nextMessage(socket);
  const stored = await Ball.create(makeBall(1, { matchId: 'ws-live' }));
  liveFeed.broadcastBall(stored.toObject());
  const message = await messagePromise;

  assert.equal(message.type, 'ball');
  assert.equal(message.seq, 1);
  assert.equal(message.ball.matchId, 'ws-live');
  socket.close();
});

test('WebSocket reconnect replays missed persisted balls from since', async () => {
  await createMatch('ws-reconnect');
  await Ball.create(makeBall(1, { matchId: 'ws-reconnect' }));
  const firstSocket = openSocket('ws-reconnect', 0);
  await waitForOpen(firstSocket);
  const firstMessage = await nextMessage(firstSocket);
  firstSocket.close();
  await new Promise((resolve) => firstSocket.once('close', resolve));

  await Ball.create(makeBall(2, { matchId: 'ws-reconnect', ball: 2 }));
  const reconnect = openSocket('ws-reconnect', firstMessage.seq);
  await waitForOpen(reconnect);
  const replay = await nextMessage(reconnect);
  assert.equal(replay.type, 'ball');
  assert.equal(replay.seq, 2);
  reconnect.close();
});

test('WebSocket sends replay first and then flushes live events buffered during replay', async () => {
  const raceServer = createServer();
  let signalSubscribed;
  let resolveReplay;
  const subscribed = new Promise((resolve) => { signalSubscribed = resolve; });
  const replay = new Promise((resolve) => { resolveReplay = resolve; });
  const raceFeed = attachLiveFeed(raceServer, {
    loadReplay: () => replay,
    onSubscribed: signalSubscribed,
  });
  raceServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => raceServer.once('listening', resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${raceServer.address().port}/ws?matchId=race&since=0`);
  await waitForOpen(socket);
  await subscribed;
  const messagesPromise = collectMessages(socket, 2);
  const liveBall = makeBall(2, { matchId: 'race' });
  raceFeed.broadcastBall(liveBall);
  resolveReplay([makeBall(1, { matchId: 'race' }), liveBall]);

  const messages = await messagesPromise;
  assert.deepEqual(messages.map((message) => message.seq), [1, 2]);
  assert.ok(messages.every((message) => message.type === 'ball'));
  socket.close();
  await raceFeed.close();
  await new Promise((resolve) => raceServer.close(resolve));
});
