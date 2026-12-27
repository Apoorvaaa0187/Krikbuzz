import Match from '../models/Match.js';
import Prediction from '../models/Prediction.js';
import { withMatchLock } from '../services/matchLock.js';
import {
  RUN_BUCKETS,
  findMyPrediction,
  getLeaderboard,
  getPredictionWindow,
  listMyPredictions,
  matchExists,
} from '../services/predictionService.js';

function validPosition(value) {
  return Number.isSafeInteger(value) && value >= 1;
}

export async function createPrediction(request, response, next) {
  const { innings, over, bucket } = request.body || {};
  if (!validPosition(innings) || !validPosition(over) || !RUN_BUCKETS.includes(bucket)) {
    return response.status(400).json({ message: 'Use a valid innings, over, and run bucket.' });
  }

  try {
    const prediction = await withMatchLock(request.params.id, async () => {
      const match = await Match.findOne({ matchId: request.params.id });
      if (!match) return { status: 404, message: 'Match not found.' };
      if (match.status !== 'LIVE') return { status: 409, message: 'Predictions are closed for this match.' };
      if (innings !== match.currentInnings || over > match.oversLimit) {
        return { status: 400, message: 'Predictions must be for a valid over in the current innings.' };
      }

      const upcoming = await getPredictionWindow(match);
      if (over < upcoming.over) return { status: 409, message: 'That over has already started and predictions are locked.' };
      if (over !== upcoming.over) return { status: 400, message: `Predict the next upcoming over: ${upcoming.over}.` };

      try {
        const savedPrediction = await Prediction.create({
          userId: request.user._id,
          matchId: match.matchId,
          innings,
          over,
          bucket,
          points: 0,
          status: 'pending',
        });
        return { prediction: savedPrediction.toObject() };
      } catch (error) {
        if (error?.code === 11000) return { status: 409, message: 'You already predicted this over.' };
        throw error;
      }
    });

    if (prediction.status) return response.status(prediction.status).json({ message: prediction.message });
    return response.status(201).json({ prediction: prediction.prediction });
  } catch (error) {
    return next(error);
  }
}

export async function readMyPrediction(request, response, next) {
  if (request.query.innings === undefined && request.query.over === undefined) {
    try {
      if (!(await matchExists(request.params.id))) return response.status(404).json({ message: 'Match not found.' });
      const predictions = await listMyPredictions({ userId: request.user._id, matchId: request.params.id });
      return response.json({ predictions });
    } catch (error) {
      return next(error);
    }
  }
  const innings = Number(request.query.innings);
  const over = Number(request.query.over);
  if (!validPosition(innings) || !validPosition(over)) {
    return response.status(400).json({ message: 'innings and over must be positive integers.' });
  }

  try {
    if (!(await matchExists(request.params.id))) return response.status(404).json({ message: 'Match not found.' });
    const prediction = await findMyPrediction({ userId: request.user._id, matchId: request.params.id, innings, over });
    return response.json({ prediction });
  } catch (error) {
    return next(error);
  }
}

export async function readLeaderboard(request, response, next) {
  try {
    if (!(await matchExists(request.params.id))) return response.status(404).json({ message: 'Match not found.' });
    return response.json({ leaderboard: await getLeaderboard(request.params.id) });
  } catch (error) {
    return next(error);
  }
}
