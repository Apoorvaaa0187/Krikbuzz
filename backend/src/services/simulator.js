import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import { calculateInningsScore } from './scoreboard.js';
import { createBallRecord, createDeliveryEvent } from './deliveryFactory.js';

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

export function createSimulator({ broadcastBall = () => {}, intervalMs = 3000, random = Math.random } = {}) {
  let interval = null;
  let tickInProgress = false;

  async function tickOnce() {
    if (tickInProgress) return null;
    tickInProgress = true;
    try {
      const match = await Match.findOne({ matchId: DEMO_MATCH_ID });
      if (!match || match.status !== 'LIVE') return null;

      const inningsBalls = await Ball.find({ matchId: DEMO_MATCH_ID, innings: match.currentInnings }).sort({ seq: 1 }).lean();
      const score = calculateInningsScore(inningsBalls);
      if (score.wickets >= 10 || score.legalBalls >= match.oversLimit * 6) {
        await Match.updateOne({ matchId: DEMO_MATCH_ID, currentInnings: match.currentInnings }, { $inc: { currentInnings: 1 } });
        return null;
      }

      const updatedMatch = await Match.findOneAndUpdate(
        { matchId: DEMO_MATCH_ID },
        { $inc: { nextSeq: 1 } },
        { returnDocument: 'after' },
      );
      const seq = updatedMatch.nextSeq - 1;
      const event = createDeliveryEvent(random);
      const record = createBallRecord({
        matchId: DEMO_MATCH_ID,
        seq,
        innings: match.currentInnings,
        legalBalls: score.legalBalls,
        event,
        random,
      });
      const storedBall = await Ball.create(record);
      const publicBall = storedBall.toObject();

      const updatedScore = calculateInningsScore([...inningsBalls, publicBall]);
      if (updatedScore.wickets >= 10 || updatedScore.legalBalls >= match.oversLimit * 6) {
        await Match.updateOne({ matchId: DEMO_MATCH_ID, currentInnings: match.currentInnings }, { $inc: { currentInnings: 1 } });
      }
      // Only persisted balls are broadcast. Reconnecting clients can replay from MongoDB.
      broadcastBall(publicBall);
      return publicBall;
    } finally {
      tickInProgress = false;
    }
  }

  function start() {
    if (interval) return false;
    void tickOnce().catch((error) => console.error(`Demo ball could not be stored: ${error.message}`));
    interval = setInterval(() => {
      void tickOnce().catch((error) => console.error(`Demo ball could not be stored: ${error.message}`));
    }, intervalMs);
    return true;
  }

  function stop() {
    if (interval) clearInterval(interval);
    interval = null;
  }

  return { start, stop, tickOnce };
}
