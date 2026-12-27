import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import WebSocket from 'ws';
import app, { createApp } from '../src/app.js';
import Ball from '../src/models/Ball.js';
import ChatMessage from '../src/models/ChatMessage.js';
import ChatRateLimit from '../src/models/ChatRateLimit.js';
import Match from '../src/models/Match.js';
import Prediction from '../src/models/Prediction.js';
import InningsSummary from '../src/models/InningsSummary.js';
import User from '../src/models/User.js';
import { attachLiveFeed } from '../src/services/liveFeed.js';
import { createToken } from '../src/utils/tokens.js';
import { scoreEndedInnings, scorePredictionOver } from '../src/services/predictionService.js';
import { calculateInningsScore, getMatchScoreboard } from '../src/services/scoreboard.js';
import { createSimulator, ensureDemoMatch } from '../src/services/simulator.js';
import { createBallRecord } from '../src/services/deliveryFactory.js';
import { createAiCommentary } from '../src/services/aiCommentary.js';
import { createAskMatchAnswerer, INFORMATION_UNAVAILABLE } from '../src/services/askMatchService.js';
import { getOrGenerateInningsSummary } from '../src/services/inningsSummaryService.js';

process.env.MONGOMS_DOWNLOAD_DIR = fileURLToPath(new URL('../.cache/mongodb-binaries/', import.meta.url));
process.env.MONGOMS_VERSION = '7.0.5';
process.env.JWT_SECRET = 'm1-m4-integration-test-secret';

let mongoServer;
let httpServer;
let liveFeed;
let baseUrl;
let chatServer;
let chatLiveFeed;
let chatBaseUrl;
let moderationAbusive = false;
let askAnswerMode = 'supported';
let summaryResponse = { summary: { innings: 1, runs: 24, wickets: 1, overs: '4.0', runRate: 6, narrative: 'The innings featured a boundary and one wicket.' } };
let capturedAskEvidence;
let simulateDelivery = async (matchId) => ({ matchId, seq: 17, commentary: 'Administrative test delivery.' });

before(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  httpServer = createServer(app);
  liveFeed = attachLiveFeed(httpServer);
  httpServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => httpServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  chatServer = createServer();
  chatLiveFeed = attachLiveFeed(chatServer);
  chatServer.on('request', createApp({
    moderateChat: async () => ({ abusive: moderationAbusive }),
    broadcastChatMessage: chatLiveFeed.broadcastChatMessage,
    answerQuestion: createAskMatchAnswerer({
      generateText: async ({ prompt }) => {
        const { question, evidence } = JSON.parse(prompt);
        capturedAskEvidence = evidence;
        if (askAnswerMode === 'unavailable') return JSON.stringify({ supported: false, answer: INFORMATION_UNAVAILABLE });
        if (askAnswerMode === 'error') throw new Error('private Gemini provider details');
        if (question.toLowerCase().includes('who is batting')) {
          const team = evidence.match.currentInnings % 2 === 1 ? evidence.match.teamA : evidence.match.teamB;
          return JSON.stringify({ supported: true, answer: `${team} are batting.` });
        }
        const last = evidence.recentDeliveries.at(-1);
        return last
          ? JSON.stringify({ supported: true, answer: `${last.batsman} faced the last saved delivery.` })
          : JSON.stringify({ supported: false, answer: INFORMATION_UNAVAILABLE });
      },
    }),
    summarizeInnings: async () => summaryResponse,
    simulateDelivery: (...args) => simulateDelivery(...args),
  }));
  chatServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => chatServer.once('listening', resolve));
  chatBaseUrl = `http://127.0.0.1:${chatServer.address().port}`;
});

beforeEach(async () => {
  await Ball.deleteMany({});
  await Match.deleteMany({});
  await Prediction.deleteMany({});
  await InningsSummary.deleteMany({});
  await User.deleteMany({});
  await ChatMessage.deleteMany({});
  await ChatRateLimit.deleteMany({});
  moderationAbusive = false;
  askAnswerMode = 'supported';
  summaryResponse = { summary: { innings: 1, runs: 24, wickets: 1, overs: '4.0', runRate: 6, narrative: 'The innings featured a boundary and one wicket.' } };
  capturedAskEvidence = undefined;
  simulateDelivery = async (matchId) => ({ matchId, seq: 17, commentary: 'Administrative test delivery.' });
});

after(async () => {
  if (liveFeed) await liveFeed.close();
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  if (chatLiveFeed) await chatLiveFeed.close();
  if (chatServer) await new Promise((resolve) => chatServer.close(resolve));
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

function openChatSocket(matchId) {
  return new WebSocket(`ws://127.0.0.1:${chatServer.address().port}/ws?matchId=${matchId}&since=0`);
}

async function createUser(name, role = 'fan') {
  return User.create({ name, email: `${name.toLowerCase().replaceAll(' ', '.') }@example.com`, password: 'test-hash', role });
}

async function postPrediction(user, body, matchId = 'demo') {
  return fetch(`${baseUrl}/api/matches/${matchId}/predictions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${createToken(user)}` },
    body: JSON.stringify(body),
  });
}

async function postChat(user, text, matchId = 'demo') {
  return fetch(`${chatBaseUrl}/api/matches/${matchId}/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${createToken(user)}` },
    body: JSON.stringify({ text }),
  });
}

async function postAsk(user, question, matchId = 'demo') {
  return fetch(`${chatBaseUrl}/api/matches/${matchId}/ask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${createToken(user)}` },
    body: JSON.stringify({ question }),
  });
}

function nextMessage(socket, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timed out waiting for a WebSocket message.')), timeoutMs);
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
    makeBall(3, { runs: 2, extras: { type: 'no-ball', runs: 1 }, legalDelivery: false }),
    makeBall(4, { extras: { type: 'bye', runs: 2 }, wickets: [{ kind: 'run out', playerOut: 'A. Mitchell' }] }),
    makeBall(5, { extras: { type: 'leg-bye', runs: 3 } }),
    makeBall(6),
  ]);
  assert.deepEqual(score, { runs: 13, wickets: 1, legalBalls: 4, overs: '0.4', runRate: 19.5 });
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
  assert.equal(wide.deliveryInOver, 1);
  assert.equal(single.legalDelivery, true);
  assert.equal(single.over, 1);
  assert.equal(single.ball, 1);
  assert.equal(single.deliveryInOver, 2);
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
  assert.equal(noBall.deliveryInOver, 1);
  assert.equal(single.deliveryInOver, 2);
});

test('delivery labels keep legal ball position stable while physical delivery number advances', () => {
  const prior = Array.from({ length: 5 }, (_, index) => ({ over: 14, ball: index + 1, legalDelivery: true }));
  const wide = createBallRecord({ matchId: 'demo', seq: 90, innings: 1, legalBalls: 83, priorInningsBalls: prior, event: { runs: 0, extras: { type: 'wide', runs: 1 }, wickets: [], legalDelivery: false, commentary: 'Wide.' }, random: () => 0.5 });
  const nextLegal = createBallRecord({ matchId: 'demo', seq: 91, innings: 1, legalBalls: 83, priorInningsBalls: [...prior, wide], event: { runs: 1, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Single.' }, random: () => 0.5 });

  assert.equal(wide.over, 14);
  assert.equal(wide.ball, 6);
  assert.equal(wide.deliveryInOver, 6);
  assert.equal(nextLegal.over, 14);
  assert.equal(nextLegal.ball, 6);
  assert.equal(nextLegal.deliveryInOver, 7);
});

test('a one-over demo match transitions from innings one to two and then completes', async () => {
  await Match.create({ matchId: 'short-match', teamA: 'New Zealand', teamB: 'South Africa', currentInnings: 1, nextSeq: 1, oversLimit: 1 });
  const simulator = createSimulator({ random: () => 0.5 });

  for (let delivery = 0; delivery < 6; delivery += 1) await simulator.tickOnce('short-match');
  let match = await Match.findOne({ matchId: 'short-match' }).lean();
  assert.equal(match.currentInnings, 2);
  assert.equal(match.status, 'LIVE');

  for (let delivery = 0; delivery < 6; delivery += 1) await simulator.tickOnce('short-match');
  match = await Match.findOne({ matchId: 'short-match' }).lean();
  assert.equal(match.currentInnings, 2);
  assert.equal(match.status, 'COMPLETE');
  assert.equal(await simulator.tickOnce('short-match'), null);
  assert.equal(await Ball.countDocuments({ matchId: 'short-match' }), 12);
  assert.equal(await Ball.countDocuments({ matchId: 'short-match', innings: { $gt: 2 } }), 0);
});

test('demo repair caps an old invalid innings pointer without deleting stored deliveries', async () => {
  await Match.create({ matchId: 'demo', teamA: 'New Zealand', teamB: 'South Africa', currentInnings: 59, nextSeq: 1, oversLimit: 1, status: 'LIVE' });
  const saved = Array.from({ length: 13 }, (_, index) => {
    const seq = index + 1;
    const innings = seq <= 6 ? 1 : seq <= 12 ? 2 : 59;
    const ball = innings === 1 ? seq : innings === 2 ? seq - 6 : 1;
    return makeBall(seq, { innings, over: innings === 59 ? 13 : 1, ball });
  });
  await Ball.insertMany(saved);

  const repaired = await ensureDemoMatch();
  const scoreboard = await getMatchScoreboard(repaired);
  assert.equal(repaired.currentInnings, 2);
  assert.equal(repaired.status, 'COMPLETE');
  assert.equal(repaired.nextSeq, 14);
  assert.equal(scoreboard.innings.length, 2);
  assert.equal(scoreboard.currentInnings, 2);
  assert.equal(await Ball.countDocuments({ matchId: 'demo' }), 13);
  assert.equal(await Ball.countDocuments({ matchId: 'demo', innings: 59 }), 1);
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
    makeBall(3, { runs: 2, extras: { type: 'no-ball', runs: 1 }, legalDelivery: false }),
    makeBall(4, { extras: { type: 'bye', runs: 2 }, wickets: [{ kind: 'run out', playerOut: 'A. Mitchell' }] }),
    makeBall(5, { extras: { type: 'leg-bye', runs: 3 } }),
    makeBall(6),
  ]);
  const response = await fetch(`${baseUrl}/api/matches`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.matches[0].matchId, 'demo');
  assert.equal(data.matches[0].runs, 13);
  assert.equal(data.matches[0].wickets, 1);
  assert.equal(data.matches[0].legalBalls, 4);
  assert.equal(data.matches[0].overs, '0.4');
  assert.equal(data.matches[0].runRate, 19.5);
});

test('prediction submission requires an authenticated fan', async () => {
  await createMatch();
  const unauthenticated = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ innings: 1, over: 1, bucket: '0-5' }),
  });
  const admin = await createUser('Admin User', 'admin');
  const forbidden = await postPrediction(admin, { innings: 1, over: 1, bucket: '0-5' });
  assert.equal(unauthenticated.status, 401);
  assert.equal(forbidden.status, 403);
});

test('fan can submit one valid prediction and cannot submit a duplicate', async () => {
  await createMatch();
  const fan = await createUser('Fan One');
  const first = await postPrediction(fan, { innings: 1, over: 1, bucket: '6-10' });
  const firstBody = await first.json();
  const duplicate = await postPrediction(fan, { innings: 1, over: 1, bucket: '11+' });

  assert.equal(first.status, 201);
  assert.equal(firstBody.prediction.bucket, '6-10');
  assert.equal(firstBody.prediction.status, 'pending');
  assert.equal(firstBody.prediction.points, 0);
  assert.equal(duplicate.status, 409);
  assert.equal(await Prediction.countDocuments({ userId: fan._id, matchId: 'demo' }), 1);
});

test('prediction rejects invalid buckets, innings and over values', async () => {
  await createMatch();
  const fan = await createUser('Fan Invalid');
  assert.equal((await postPrediction(fan, { innings: 1, over: 1, bucket: '5-10' })).status, 400);
  assert.equal((await postPrediction(fan, { innings: 2, over: 1, bucket: '0-5' })).status, 400);
  assert.equal((await postPrediction(fan, { innings: 1, over: 21, bucket: '0-5' })).status, 400);
});

test('the first wide delivery locks that over for prediction', async () => {
  await createMatch();
  await Ball.create(makeBall(1, { extras: { type: 'wide', runs: 1 }, legalDelivery: false }));
  const fan = await createUser('Fan Wide');

  const locked = await postPrediction(fan, { innings: 1, over: 1, bucket: '0-5' });
  const nextOver = await postPrediction(fan, { innings: 1, over: 2, bucket: '6-10' });
  assert.equal(locked.status, 409);
  assert.equal(nextOver.status, 201);
});

test('the first no-ball delivery locks that over for prediction', async () => {
  await createMatch();
  await Ball.create(makeBall(1, { extras: { type: 'no-ball', runs: 1 }, legalDelivery: false }));
  const fan = await createUser('Fan No Ball');

  const locked = await postPrediction(fan, { innings: 1, over: 1, bucket: '0-5' });
  assert.equal(locked.status, 409);
});

test('a new innings begins with over one even when the previous innings has deliveries', async () => {
  await createMatch();
  await Match.updateOne({ matchId: 'demo' }, { $set: { currentInnings: 2 } });
  await Ball.create(makeBall(1, { innings: 1 }));
  const fan = await createUser('Fan New Innings');

  const response = await postPrediction(fan, { innings: 2, over: 1, bucket: '11+' });
  assert.equal(response.status, 201);
});

test('exact and adjacent bucket scoring is applied once after six legal balls', async () => {
  await ensureDemoMatch();
  const exactFan = await createUser('Exact Fan');
  const lowFan = await createUser('Low Fan');
  const highFan = await createUser('High Fan');
  await Prediction.create([
    { userId: exactFan._id, matchId: 'demo', innings: 1, over: 1, bucket: '6-10' },
    { userId: lowFan._id, matchId: 'demo', innings: 1, over: 1, bucket: '0-5' },
    { userId: highFan._id, matchId: 'demo', innings: 1, over: 1, bucket: '11+' },
  ]);
  await Ball.insertMany(Array.from({ length: 6 }, (_, index) => makeBall(index + 1, { ball: index + 1, runs: index === 5 ? 2 : 1 })));

  const firstScore = await scorePredictionOver({ matchId: 'demo', innings: 1, over: 1 });
  const secondScore = await scorePredictionOver({ matchId: 'demo', innings: 1, over: 1 });
  const scored = await Prediction.find({ matchId: 'demo' }).lean();
  const byUser = new Map(scored.map((prediction) => [prediction.userId.toString(), prediction]));

  assert.equal(firstScore.scored, 3);
  assert.equal(secondScore.scored, 0);
  assert.equal(byUser.get(exactFan._id.toString()).points, 10);
  assert.equal(byUser.get(lowFan._id.toString()).points, 3);
  assert.equal(byUser.get(highFan._id.toString()).points, 3);
  assert.ok(scored.every((prediction) => prediction.status === 'scored' && prediction.actualBucket === '6-10'));
});

test('simulator automatically scores predictions when an over ends', async () => {
  await ensureDemoMatch();
  const fan = await createUser('Fan Auto Score');
  await Prediction.create({ userId: fan._id, matchId: 'demo', innings: 1, over: 1, bucket: '6-10' });
  const simulator = createSimulator({ random: () => 0.5 });
  for (let delivery = 0; delivery < 6; delivery += 1) await simulator.tickOnce();

  const scored = await Prediction.findOne({ userId: fan._id, matchId: 'demo' }).lean();
  assert.equal(scored.status, 'scored');
  assert.equal(scored.actualBucket, '6-10');
  assert.equal(scored.points, 10);
});

test('an innings ending scores its partial over and voids an unplayed prediction', async () => {
  await createMatch();
  const fan = await createUser('Fan Partial');
  await Prediction.create([
    { userId: fan._id, matchId: 'demo', innings: 1, over: 1, bucket: '0-5' },
    { userId: fan._id, matchId: 'demo', innings: 1, over: 2, bucket: '0-5' },
  ]);
  await Ball.insertMany([makeBall(1, { ball: 1, runs: 1 }), makeBall(2, { ball: 2, runs: 2 })]);

  await scoreEndedInnings('demo', 1);
  const scored = await Prediction.find({ userId: fan._id }).sort({ over: 1 }).lean();
  assert.equal(scored[0].status, 'scored');
  assert.equal(scored[0].points, 10);
  assert.equal(scored[0].actualBucket, '0-5');
  assert.equal(scored[1].status, 'scored');
  assert.equal(scored[1].points, 0);
  assert.equal(scored[1].actualBucket, null);
});

test('leaderboard ranks users and includes prediction statistics', async () => {
  await createMatch();
  const topFan = await createUser('Top Fan');
  const secondFan = await createUser('Second Fan');
  await Prediction.create([
    { userId: topFan._id, matchId: 'demo', innings: 1, over: 1, bucket: '6-10', points: 10, status: 'scored', actualBucket: '6-10' },
    { userId: topFan._id, matchId: 'demo', innings: 1, over: 2, bucket: '0-5', points: 0, status: 'pending' },
    { userId: secondFan._id, matchId: 'demo', innings: 1, over: 1, bucket: '0-5', points: 3, status: 'scored', actualBucket: '6-10' },
  ]);

  const response = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.leaderboard[0].userName, 'Top Fan');
  assert.equal(data.leaderboard[0].totalPoints, 10);
  assert.equal(data.leaderboard[0].predictionCount, 2);
  assert.equal(data.leaderboard[0].pendingCount, 1);
  assert.equal(data.leaderboard[0].exactCount, 1);
  assert.equal(data.leaderboard[1].userName, 'Second Fan');
  assert.equal(data.leaderboard[1].totalPoints, 3);
});

test('authenticated fans can save sanitized chat messages and read them chronologically', async () => {
  await createMatch();
  const fan = await createUser('Chat Fan');
  const response = await postChat(fan, '  Great\tshot!\n');
  const body = await response.json();
  const stored = await ChatMessage.findById(body.message._id).lean();
  const historyResponse = await fetch(`${chatBaseUrl}/api/matches/demo/chat`);
  const history = await historyResponse.json();

  assert.equal(response.status, 201);
  assert.equal(body.message.userName, 'Chat Fan');
  assert.equal(body.message.text, 'Great shot!');
  assert.equal(stored.text, 'Great shot!');
  assert.deepEqual(history.messages.map((message) => message.text), ['Great shot!']);
});

test('chat rejects unauthenticated, empty and oversized submissions', async () => {
  await createMatch();
  const unauthenticated = await fetch(`${chatBaseUrl}/api/matches/demo/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Hello fans' }),
  });
  const fan = await createUser('Chat Validation');
  const empty = await postChat(fan, ' \t\n ');
  const oversized = await postChat(fan, 'x'.repeat(501));

  assert.equal(unauthenticated.status, 401);
  assert.equal(empty.status, 400);
  assert.equal(oversized.status, 413);
});

test('chat rate limit permits five messages and rejects the sixth within ten seconds', async () => {
  await createMatch();
  const fan = await createUser('Chat Rate');
  const responses = [];
  for (let index = 0; index < 6; index += 1) responses.push(await postChat(fan, `Message ${index + 1}`));

  assert.deepEqual(responses.slice(0, 5).map((response) => response.status), [201, 201, 201, 201, 201]);
  assert.equal(responses[5].status, 429);
  assert.equal(await ChatMessage.countDocuments({ userId: fan._id }), 5);
});

test('Gemini moderation rejection returns 422 without saving the message', async () => {
  await createMatch();
  const fan = await createUser('Chat Mod');
  moderationAbusive = true;
  const response = await postChat(fan, 'A message flagged by the moderation test double');

  assert.equal(response.status, 422);
  assert.equal(await ChatMessage.countDocuments({ userId: fan._id }), 0);
});

test('chat fails closed when moderation is unavailable', async () => {
  await createMatch();
  const fan = await createUser('Chat Offline');
  const unavailableAppServer = createServer();
  unavailableAppServer.on('request', createApp({ moderateChat: async () => { throw new Error('provider detail must stay hidden'); } }));
  unavailableAppServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => unavailableAppServer.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${unavailableAppServer.address().port}/api/matches/demo/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${createToken(fan)}` },
    body: JSON.stringify({ text: 'A normal message while Gemini is unavailable' }),
  });

  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /provider detail/);
  assert.equal(await ChatMessage.countDocuments({ userId: fan._id }), 0);
  await new Promise((resolve) => unavailableAppServer.close(resolve));
});

test('chat WebSocket broadcasts saved messages only to clients in the same match', async () => {
  await createMatch('demo');
  await createMatch('other-match');
  const fan = await createUser('Chat Live');
  const demoSocket = openChatSocket('demo');
  const otherSocket = openChatSocket('other-match');
  await Promise.all([waitForOpen(demoSocket), waitForOpen(otherSocket)]);
  const demoMessage = nextMessage(demoSocket);
  const otherReceivedMessage = nextMessage(otherSocket, 250).then(() => true, () => false);
  const response = await postChat(fan, 'Saved before it was broadcast');
  const saved = (await response.json()).message;
  const event = await demoMessage;
  const otherReceived = await otherReceivedMessage;
  const persistedAtReceipt = await ChatMessage.exists({ _id: saved._id });

  assert.equal(response.status, 201);
  assert.equal(event.type, 'chat');
  assert.equal(event.message._id, saved._id);
  assert.equal(Object.hasOwn(event, 'seq'), false);
  assert.equal(Boolean(persistedAtReceipt), true);
  assert.equal(otherReceived, false);
  demoSocket.close();
  otherSocket.close();
});

test('simulator broadcasts a stored ball without waiting for background commentary work', async () => {
  await ensureDemoMatch();
  let releaseBackground;
  let markQueued;
  const background = new Promise((resolve) => { releaseBackground = resolve; });
  const queued = new Promise((resolve) => { markQueued = resolve; });
  let broadcastBall;
  const simulator = createSimulator({
    random: () => 0.5,
    broadcastBall: (ball) => { broadcastBall = ball; },
    onBallStored: () => { markQueued(); return background; },
  });

  const stored = await simulator.tickOnce();
  await queued;
  assert.equal(stored.seq, 1);
  assert.equal(broadcastBall.seq, 1);
  assert.equal(Boolean(await Ball.exists({ matchId: 'demo', seq: 1 })), true);
  releaseBackground();
});

test('AI commentary claims each ball once, saves it, and is available from ball history', async () => {
  await createMatch();
  const storedBall = await Ball.create(makeBall(1, { commentary: 'Stored factual fallback.' }));
  let generationCount = 0;
  let startGeneration;
  let finishGeneration;
  const generationStarted = new Promise((resolve) => { startGeneration = resolve; });
  const generationGate = new Promise((resolve) => { finishGeneration = resolve; });
  let broadcastGenerated;
  const generatedEvent = new Promise((resolve) => { broadcastGenerated = resolve; });
  const commentary = createAiCommentary({
    generateCommentary: async (ball, evidence) => {
      generationCount += 1;
      assert.equal(ball.seq, 1);
      assert.equal(evidence.delivery.batsman, storedBall.batsman);
      startGeneration();
      await generationGate;
      return 'A crisp boundary lifts the saved innings score.';
    },
    broadcastCommentary: broadcastGenerated,
  });

  commentary.enqueue(storedBall.toObject());
  commentary.enqueue(storedBall.toObject());
  await generationStarted;
  assert.equal((await Ball.findById(storedBall._id).lean()).commentary, 'Stored factual fallback.');
  finishGeneration();
  const event = await generatedEvent;
  const reloaded = await Ball.findById(storedBall._id).lean();
  const response = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
  const history = await response.json();

  assert.equal(generationCount, 1);
  assert.equal(event.ballSeq, 1);
  assert.equal(event.commentary, reloaded.commentary);
  assert.equal(reloaded.aiCommentaryStatus, 'generated');
  assert.equal(history.balls[0].commentary, 'A crisp boundary lifts the saved innings score.');
});

test('AI commentary failure keeps the persisted fallback commentary', async () => {
  await createMatch();
  const storedBall = await Ball.create(makeBall(1, { commentary: 'Factual fallback stays visible.' }));
  let finishFailure;
  const failed = new Promise((resolve) => { finishFailure = resolve; });
  const commentary = createAiCommentary({
    generateCommentary: async () => { throw new Error('provider detail must stay hidden'); },
  });
  commentary.enqueue(storedBall.toObject());

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const current = await Ball.findById(storedBall._id).lean();
    if (current.aiCommentaryStatus === 'fallback') { finishFailure(); break; }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await failed;
  const reloaded = await Ball.findById(storedBall._id).lean();
  assert.equal(reloaded.commentary, 'Factual fallback stays visible.');
  assert.equal(reloaded.aiCommentaryStatus, 'fallback');
});

test('Ask Match answers from saved match evidence for authenticated users', async () => {
  await createMatch();
  const fan = await createUser('Ask Fan');
  await Ball.create(makeBall(1, { runs: 4, batsman: 'D. Conway', commentary: 'Four to the boundary.' }));

  const response = await postAsk(fan, 'Who is batting?');
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.answer, 'New Zealand are batting.');
  assert.equal(capturedAskEvidence.currentScore.runs, 4);
  assert.equal(capturedAskEvidence.recentDeliveries[0].batsman, 'D. Conway');
});

test('Ask Match reports unavailable information rather than inventing an answer', async () => {
  await createMatch();
  const fan = await createUser('Ask Unknown');
  askAnswerMode = 'unavailable';
  const response = await postAsk(fan, 'What was the score in a different match last year?');
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.answer, INFORMATION_UNAVAILABLE);
});

test('Ask Match requires authentication and validates empty or oversized questions', async () => {
  await createMatch();
  const unauthenticated = await fetch(`${chatBaseUrl}/api/matches/demo/ask`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'Who is batting?' }),
  });
  const fan = await createUser('Ask Validate');
  const empty = await postAsk(fan, '  \n ');
  const oversized = await postAsk(fan, 'q'.repeat(301));

  assert.equal(unauthenticated.status, 401);
  assert.equal(empty.status, 400);
  assert.equal(oversized.status, 413);
});

test('Ask Match hides Gemini failures from the client', async () => {
  await createMatch();
  const fan = await createUser('Ask Offline');
  askAnswerMode = 'error';
  const response = await postAsk(fan, 'Who is batting?');
  const body = await response.text();

  assert.equal(response.status, 503);
  assert.doesNotMatch(body, /private Gemini provider details/);
});

test('innings summary requires auth and returns saved summary data for a completed innings', async () => {
  const user = await createUser('Summary Fan');
  const unauthorized = await fetch(`${chatBaseUrl}/api/matches/demo/summary?innings=1`);
  assert.equal(unauthorized.status, 401);

  const response = await fetch(`${chatBaseUrl}/api/matches/demo/summary?innings=1`, {
    headers: { authorization: `Bearer ${createToken(user)}` },
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.summary.runs, 24);
  assert.equal(data.summary.narrative, 'The innings featured a boundary and one wicket.');
});

test('AI innings summary uses stored scores and reuses its persisted result', async () => {
  await Match.create({ matchId: 'demo', teamA: 'New Zealand', teamB: 'South Africa', currentInnings: 2, nextSeq: 7 });
  await Ball.insertMany(Array.from({ length: 6 }, (_, index) => ({
    matchId: 'demo', seq: index + 1, innings: 1, over: 1, ball: index + 1,
    batsman: 'Stored Batter', bowler: 'Stored Bowler', runs: index === 5 ? 4 : 1,
    extras: { runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Saved delivery.',
  })));
  let generationCount = 0;
  const generateText = async ({ prompt }) => {
    generationCount += 1;
    const evidence = JSON.parse(prompt);
    assert.equal(evidence.score.runs, 9);
    assert.equal(evidence.score.overs, '1.0');
    return JSON.stringify({ narrative: 'The innings included a late boundary.' });
  };
  const first = await getOrGenerateInningsSummary('demo', 1, { generateText });
  const second = await getOrGenerateInningsSummary('demo', 1, { generateText });
  assert.equal(first.summary.runs, 9);
  assert.equal(first.summary.legalBalls, 6);
  assert.equal(second.summary.narrative, 'The innings included a late boundary.');
  assert.equal(generationCount, 1);
  assert.equal(await InningsSummary.countDocuments({ matchId: 'demo', innings: 1 }), 1);
});

test('WebSocket sends commentary updates as a separate event without changing ball sequence state', async () => {
  await createMatch('commentary-live');
  const socket = openSocket('commentary-live');
  await waitForOpen(socket);
  const message = nextMessage(socket);
  liveFeed.broadcastCommentary({ matchId: 'commentary-live', ballSeq: 12, commentary: 'A saved commentary update.' });
  const event = await message;

  assert.equal(event.type, 'commentary');
  assert.equal(event.ballSeq, 12);
  assert.equal(Object.hasOwn(event, 'seq'), false);
  socket.close();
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

test('WebSocket reconnect replays several missed persisted balls from since in order', async () => {
  await createMatch('ws-reconnect');
  await Ball.create(makeBall(1, { matchId: 'ws-reconnect' }));
  await Ball.create(makeBall(2, { matchId: 'ws-reconnect', ball: 2 }));
  const firstSocket = openSocket('ws-reconnect', 0);
  await waitForOpen(firstSocket);
  const firstMessage = await nextMessage(firstSocket);
  firstSocket.close();
  await new Promise((resolve) => firstSocket.once('close', resolve));

  await Ball.create(makeBall(3, { matchId: 'ws-reconnect', ball: 3 }));
  await Ball.create(makeBall(4, { matchId: 'ws-reconnect', ball: 4 }));
  const reconnect = openSocket('ws-reconnect', firstMessage.seq);
  const replayPromise = collectMessages(reconnect, 3);
  await waitForOpen(reconnect);
  const replay = await replayPromise;
  assert.deepEqual(replay.map((message) => message.seq), [2, 3, 4]);
  assert.ok(replay.every((message) => message.type === 'ball'));
  reconnect.close();
});

test('two simultaneous WebSocket clients both receive each live ball', async () => {
  await createMatch('ws-two-fans');
  const firstSocket = openSocket('ws-two-fans');
  const secondSocket = openSocket('ws-two-fans');
  await Promise.all([waitForOpen(firstSocket), waitForOpen(secondSocket)]);
  const firstMessagePromise = nextMessage(firstSocket);
  const secondMessagePromise = nextMessage(secondSocket);
  const stored = await Ball.create(makeBall(1, { matchId: 'ws-two-fans' }));
  liveFeed.broadcastBall(stored.toObject());
  const [firstMessage, secondMessage] = await Promise.all([firstMessagePromise, secondMessagePromise]);
  assert.equal(firstMessage.seq, 1);
  assert.equal(secondMessage.seq, 1);
  firstSocket.close();
  secondSocket.close();
});

test('admin-only match simulation route rejects fans and returns a simulated delivery for admins', async () => {
  await createMatch('demo');
  const simulator = createSimulator({ broadcastBall: chatLiveFeed.broadcastBall, random: () => 0.5 });
  simulateDelivery = (matchId) => simulator.tickOnce(matchId);
  const fan = await createUser('Simulation Fan');
  const admin = await createUser('Simulation Admin', 'admin');
  const noToken = await fetch(`${chatBaseUrl}/api/matches/demo/simulate`, { method: 'POST' });
  assert.equal(noToken.status, 401);
  const fanResponse = await fetch(`${chatBaseUrl}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${createToken(fan)}` },
  });
  assert.equal(fanResponse.status, 403);
  const adminResponse = await fetch(`${chatBaseUrl}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${createToken(admin)}` },
  });
  assert.equal(adminResponse.status, 201);
  const result = await adminResponse.json();
  assert.equal(result.ball.matchId, 'demo');
  assert.equal(result.ball.seq, 1);
  assert.equal((await Ball.find({ matchId: 'demo' })).length, 1);

  const unknownMatch = await fetch(`${chatBaseUrl}/api/matches/not-found/simulate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${createToken(admin)}` },
  });
  assert.equal(unknownMatch.status, 404);
  await Match.updateOne({ matchId: 'demo' }, { $set: { status: 'COMPLETE' } });
  const completedMatch = await fetch(`${chatBaseUrl}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { authorization: `Bearer ${createToken(admin)}` },
  });
  assert.equal(completedMatch.status, 409);
});

test('demo restart recovery continues from the persisted sequence', async () => {
  await createMatch('demo');
  await Ball.create(makeBall(7, { matchId: 'demo', over: 2, ball: 1 }));
  const recoveredMatch = await ensureDemoMatch();
  assert.equal(recoveredMatch.nextSeq, 8);
  const simulator = createSimulator({ random: () => 0.5 });
  const nextBall = await simulator.tickOnce();
  assert.equal(nextBall.seq, 8);
  assert.equal(await Ball.countDocuments({ matchId: 'demo', seq: 8 }), 1);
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
  const messagesPromise = collectMessages(socket, 3);
  const liveBall = makeBall(2, { matchId: 'race' });
  raceFeed.broadcastBall(liveBall);
  raceFeed.broadcastCommentary({ matchId: 'race', ballSeq: 2, commentary: 'Commentary buffered during ball replay.' });
  resolveReplay([makeBall(1, { matchId: 'race' }), liveBall]);

  const messages = await messagesPromise;
  assert.deepEqual(messages.slice(0, 2).map((message) => message.seq), [1, 2]);
  assert.ok(messages.slice(0, 2).every((message) => message.type === 'ball'));
  assert.deepEqual(messages[2], { type: 'commentary', matchId: 'race', ballSeq: 2, commentary: 'Commentary buffered during ball replay.' });
  socket.close();
  await raceFeed.close();
  await new Promise((resolve) => raceServer.close(resolve));
});

test('WebSocket rejects an origin outside its configured allow-list', async () => {
  const server = createServer();
  const feed = attachLiveFeed(server, { allowedOrigins: ['https://krikbuzz.example'], loadReplay: async () => [] });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`;
  const allowedSocket = new WebSocket(url, { origin: 'https://krikbuzz.example' });
  await new Promise((resolve, reject) => {
    allowedSocket.once('open', resolve);
    allowedSocket.once('error', reject);
  });
  allowedSocket.close();
  const deniedSocket = new WebSocket(url, { origin: 'https://unlisted.example' });
  const deniedError = await new Promise((resolve) => deniedSocket.once('error', resolve));
  assert.match(deniedError.message, /Unexpected server response: 403/);
  await feed.close();
  await new Promise((resolve) => server.close(resolve));
});
