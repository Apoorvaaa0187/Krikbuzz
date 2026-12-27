import Match from '../models/Match.js';
import Ball from '../models/Ball.js';
import { getMatchScoreboard } from './scoreboard.js';
import { getPredictionWindow } from './predictionService.js';

export async function listMatches() {
  const matches = await Match.find({}).sort({ createdAt: 1 }).lean();
  return Promise.all(matches.map(async (match) => ({
    ...await getMatchScoreboard(match),
    predictionWindow: await getPredictionWindow(match),
    oversLimit: match.oversLimit,
  })));
}

export async function listBallsSince(matchId, since) {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) return null;
  return Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
}
