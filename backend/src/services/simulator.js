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
  return match;
}

export function createSimulator({ broadcastBall = () => {}, onBallStored = () => {}, intervalMs = 3000, random = Math.random } = {}) {
  let interval = null;
  let tickInProgress = false;

  async function tickOnce(matchId = DEMO_MATCH_ID) {
    if (tickInProgress) return null;
    tickInProgress = true;
    try {
      return await withMatchLock(matchId, async () => {
        const match = await Match.findOne({ matchId });
        if (!match || match.status !== 'LIVE') return null;

        const inningsBalls = await Ball.find({ matchId, innings: match.currentInnings }).sort({ seq: 1 }).lean();
        const score = calculateInningsScore(inningsBalls);
        await scoreCompletedPredictions({
          matchId,
          currentInnings: match.currentInnings,
          currentInningsEnded: score.wickets >= 10 || score.legalBalls >= match.oversLimit * 6,
        });
        if (score.wickets >= 10 || score.legalBalls >= match.oversLimit * 6) {
          await scoreEndedInnings(matchId, match.currentInnings);
          await Match.updateOne({ matchId, currentInnings: match.currentInnings }, { $inc: { currentInnings: 1 } });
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
          event,
          random,
        });
        const storedBall = await Ball.create(record);
        const publicBall = storedBall.toObject();

        const updatedScore = calculateInningsScore([...inningsBalls, publicBall]);
        const inningsEnded = updatedScore.wickets >= 10 || updatedScore.legalBalls >= match.oversLimit * 6;
        await scorePredictionOver({
          matchId,
          innings: match.currentInnings,
          over: publicBall.over,
          inningsEnded,
        });
        if (inningsEnded) {
          await scoreEndedInnings(matchId, match.currentInnings);
          await Match.updateOne({ matchId, currentInnings: match.currentInnings }, { $inc: { currentInnings: 1 } });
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
