import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { calculateInningsScore } from './scoreboard.js';
import { generateGeminiText } from './geminiClient.js';

const COMMENTARY_SCHEMA = {
  type: 'OBJECT',
  properties: { commentary: { type: 'STRING' } },
  required: ['commentary'],
};

function oneLine(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200).trim() : '';
}

async function loadBallEvidence(ball) {
  const [match, inningsBalls] = await Promise.all([
    Match.findOne({ matchId: ball.matchId }).select('teamA teamB status currentInnings').lean(),
    Ball.find({ matchId: ball.matchId, innings: ball.innings, seq: { $lte: ball.seq } }).sort({ seq: 1 }).lean(),
  ]);
  const storedBall = inningsBalls.find((item) => item.seq === ball.seq);
  if (!match || !storedBall) throw new Error('Stored ball evidence is unavailable.');

  const score = calculateInningsScore(inningsBalls);
  const evidence = {
    teams: { batting: ball.innings % 2 === 1 ? match.teamA : match.teamB, bowling: ball.innings % 2 === 1 ? match.teamB : match.teamA },
    matchStatus: match.status,
    innings: ball.innings,
    score: {
      runs: score.runs,
      wickets: score.wickets,
      legalBalls: score.legalBalls,
      overs: `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`,
      runRate: score.runRate,
    },
    delivery: {
      over: storedBall.over,
      ball: storedBall.ball,
      batsman: storedBall.batsman,
      bowler: storedBall.bowler,
      runs: storedBall.runs,
      extras: storedBall.extras,
      wickets: storedBall.wickets,
      legalDelivery: storedBall.legalDelivery,
    },
  };
  return { storedBall, evidence };
}

export async function generateBallCommentary(_ball, evidence) {
  const raw = await generateGeminiText({
    operation: 'ball-commentary',
    timeoutMs: 8000,
    systemInstruction: [
      'Write one short, natural cricket commentary line for a live match.',
      'Use only facts explicitly present in the JSON evidence. Do not invent events, names, runs, wickets, overs, or statistics.',
      'Mention the delivery outcome and one useful match situation detail when the evidence supports it.',
      'Return a JSON object with a single commentary string and no other text.',
    ].join(' '),
    prompt: JSON.stringify(evidence),
    responseSchema: COMMENTARY_SCHEMA,
  });
  const result = JSON.parse(raw);
  const commentary = oneLine(result.commentary);
  if (!commentary) throw new Error('Commentary response was empty.');
  return commentary;
}

/** Queue persisted balls for idempotent, asynchronous commentary generation. */
export function createAiCommentary({ broadcastCommentary = () => {}, generateCommentary = generateBallCommentary, concurrency = 2 } = {}) {
  const queue = [];
  const queued = new Set();
  let active = 0;

  function pump() {
    while (active < concurrency && queue.length > 0) {
      const job = queue.shift();
      queued.delete(`${job.matchId}:${job.seq}`);
      active += 1;
      void processJob(job).finally(() => {
        active -= 1;
        pump();
      });
    }
  }

  async function processJob(job) {
    let claimedBall;
    try {
      claimedBall = await Ball.findOneAndUpdate(
        { matchId: job.matchId, seq: job.seq, aiCommentaryStatus: 'pending' },
        { $set: { aiCommentaryStatus: 'generating' } },
        { returnDocument: 'after' },
      ).lean();
      if (!claimedBall) return;

      const { storedBall, evidence } = await loadBallEvidence(claimedBall);
      const commentary = oneLine(await generateCommentary(storedBall, evidence));
      if (!commentary) throw new Error('Commentary generator returned an empty line.');

      const updatedBall = await Ball.findOneAndUpdate(
        { _id: claimedBall._id, aiCommentaryStatus: 'generating' },
        { $set: { commentary, aiCommentaryStatus: 'generated' } },
        { returnDocument: 'after' },
      ).lean();
      if (updatedBall) broadcastCommentary({ matchId: updatedBall.matchId, ballSeq: updatedBall.seq, commentary: updatedBall.commentary });
    } catch (error) {
      if (claimedBall) {
        await Ball.updateOne(
          { _id: claimedBall._id, aiCommentaryStatus: 'generating' },
          { $set: { aiCommentaryStatus: 'fallback' } },
        ).catch(() => {});
      }
      console.error('[ai-commentary] generation failed; stored fallback remains active', {
        reason: error?.reason || 'generation-error',
        matchId: job.matchId,
        ballSeq: job.seq,
      });
    }
  }

  function enqueue(ball) {
    if (!ball?.matchId || !Number.isSafeInteger(ball.seq)) return;
    const key = `${ball.matchId}:${ball.seq}`;
    if (queued.has(key)) return;
    queued.add(key);
    queue.push({ matchId: ball.matchId, seq: ball.seq });
    pump();
  }

  async function resumePending() {
    // A process crash can leave a claimed record in generating state. Reclaim it safely.
    await Ball.updateMany({ aiCommentaryStatus: 'generating' }, { $set: { aiCommentaryStatus: 'pending' } });
    const pending = await Ball.find({ aiCommentaryStatus: 'pending' }).select('matchId seq').sort({ timestamp: 1, seq: 1 }).lean();
    for (const ball of pending) enqueue(ball);
  }

  return { enqueue, resumePending };
}
