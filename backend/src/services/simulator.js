import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { calculateInningsScore } from './scoreboard.js';
import { createBallRecord, createDeliveryEvent } from './deliveryFactory.js';
import { scoreCompletedPredictions, scoreEndedInnings, scorePredictionOver } from './predictionService.js';
import { withMatchLock } from './matchLock.js';

export const DEMO_MATCH_ID = 'demo';
const TEAM_A = 'New Zealand';
const TEAM_B = 'South Africa';

export async function ensureDemoMatch() {
  let match = await Match.findOneAndUpdate(
    { matchId: DEMO_MATCH_ID },
    { $setOnInsert: { matchId: DEMO_MATCH_ID, teamA: TEAM_A, teamB: TEAM_B, currentInnings: 1, nextSeq: 1, oversLimit: 20, status: 'LIVE' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );

  const lastBall = await Ball.findOne({ matchId: DEMO_MATCH_ID }).sort({ seq: -1 }).select('seq').lean();
  if (lastBall && match.nextSeq <= lastBall.seq) {
    match = await Match.findOneAndUpdate(
      { matchId: DEMO_MATCH_ID },
      { $set: { nextSeq: lastBall.seq + 1 } },
      { returnDocument: 'after' },
    );
  }
  match = await repairInvalidInnings(match);
  return match;
}

function inningsIsComplete(score, oversLimit) {
  return score.wickets >= 10 || score.legalBalls >= oversLimit * 6;
}

async function repairInvalidInnings(match) {
  if (Number.isInteger(match.currentInnings) && match.currentInnings >= 1 && match.currentInnings <= 2) return match;

  // Keep every saved delivery. Rebuild only the match pointer from innings 1/2 facts.
  const savedBalls = await Ball.find({ matchId: match.matchId, innings: { $in: [1, 2] } }).sort({ seq: 1 }).lean();
  const firstScore = calculateInningsScore(savedBalls.filter((ball) => ball.innings === 1));
  const secondScore = calculateInningsScore(savedBalls.filter((ball) => ball.innings === 2));
  let currentInnings = 1;
  let status = match.status;
  if (inningsIsComplete(secondScore, match.oversLimit)) {
    currentInnings = 2;
    status = 'COMPLETE';
  } else if (inningsIsComplete(firstScore, match.oversLimit) || savedBalls.some((ball) => ball.innings === 2)) {
    currentInnings = 2;
  }
  const repaired = await Match.findOneAndUpdate(
    { matchId: match.matchId, currentInnings: match.currentInnings },
    { $set: { currentInnings, status } },
    { returnDocument: 'after' },
  );
  return repaired || Match.findOne({ matchId: match.matchId });
}

export function createSimulator({ broadcastBall = () => {}, onBallStored = () => {}, intervalMs = 3000, random = Math.random } = {}) {
  let interval = null;
  let tickInProgress = false;

  async function tickOnce(matchId = DEMO_MATCH_ID) {
    if (tickInProgress) return null;
    tickInProgress = true;
    try {
      return await withMatchLock(matchId, async () => {
        let match = await Match.findOne({ matchId });
        if (!match || match.status !== 'LIVE') return null;
        match = await repairInvalidInnings(match);
        if (!match || match.status !== 'LIVE') return null;

        const inningsBalls = await Ball.find({ matchId, innings: match.currentInnings }).sort({ seq: 1 }).lean();
        const score = calculateInningsScore(inningsBalls);
        await scoreCompletedPredictions({
          matchId,
          currentInnings: match.currentInnings,
          currentInningsEnded: score.wickets >= 10 || score.legalBalls >= match.oversLimit * 6,
        });
        if (inningsIsComplete(score, match.oversLimit)) {
          await finishInnings(match, score);
          return null;
        }

        const updatedMatch = await Match.findOneAndUpdate(
          { matchId },
          { $inc: { nextSeq: 1 } },
          { returnDocument: 'after' },
        );
        const seq = updatedMatch.nextSeq - 1;
        const event = createDeliveryEvent(random);
        const record = createBallRecord({
          matchId,
          seq,
          innings: match.currentInnings,
          legalBalls: score.legalBalls,
          priorInningsBalls: inningsBalls,
          event,
          random,
        });
        const storedBall = await Ball.create(record);
        const publicBall = storedBall.toObject();

        const updatedScore = calculateInningsScore([...inningsBalls, publicBall]);
        const inningsEnded = inningsIsComplete(updatedScore, match.oversLimit);
        await scorePredictionOver({
          matchId,
          innings: match.currentInnings,
          over: publicBall.over,
          inningsEnded,
        });
        if (inningsEnded) {
          await finishInnings(match, updatedScore);
        }

        // Only persisted balls are broadcast. Reconnecting clients can replay from MongoDB.
        broadcastBall(publicBall);
        // Background work starts after the live delivery has been broadcast and is never awaited.
        queueMicrotask(() => {
          try {
            void Promise.resolve(onBallStored(publicBall)).catch(() => {
              console.error('[ai-commentary] could not queue stored ball', { matchId: publicBall.matchId, ballSeq: publicBall.seq });
            });
          } catch {
            console.error('[ai-commentary] could not queue stored ball', { matchId: publicBall.matchId, ballSeq: publicBall.seq });
          }
        });
        return publicBall;
      });
    } finally {
      tickInProgress = false;
    }
  }

  function start() {
    if (interval) return false;
    void tickOnce().catch((error) => console.error(JSON.stringify({ level: 'error', event: 'demo-ball-store-failed', reason: error?.code || error?.name || 'storage-error' })));
    interval = setInterval(() => {
      void tickOnce().catch((error) => console.error(JSON.stringify({ level: 'error', event: 'demo-ball-store-failed', reason: error?.code || error?.name || 'storage-error' })));
    }, intervalMs);
    return true;
  }

  function stop() {
    if (interval) clearInterval(interval);
    interval = null;
  }

  return { start, stop, tickOnce };
}

async function finishInnings(match, score) {
  await scoreEndedInnings(match.matchId, match.currentInnings);
  if (match.currentInnings === 1) {
    await Match.updateOne({ matchId: match.matchId, currentInnings: 1, status: 'LIVE' }, { $set: { currentInnings: 2 } });
    return;
  }
  // Innings two finishes the match; never increment beyond the valid innings range.
  await Match.updateOne({ matchId: match.matchId, currentInnings: 2, status: 'LIVE' }, { $set: { currentInnings: 2, status: 'COMPLETE' } });
}
