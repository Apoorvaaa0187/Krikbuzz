import Ball from '../models/Ball.js';
import Match from '../models/Match.js';
import Prediction from '../models/Prediction.js';
import User from '../models/User.js';

export const RUN_BUCKETS = ['0-5', '6-10', '11+'];

const bucketPosition = new Map(RUN_BUCKETS.map((bucket, index) => [bucket, index]));

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function pointsForPrediction(predictedBucket, actualBucket) {
  if (predictedBucket === actualBucket) return 10;
  return Math.abs(bucketPosition.get(predictedBucket) - bucketPosition.get(actualBucket)) === 1 ? 3 : 0;
}

export async function getPredictionWindow(match) {
  // A wide or no-ball still has a persisted record, so it marks the over as started.
  const latestDelivery = await Ball.findOne({ matchId: match.matchId, innings: match.currentInnings })
    .sort({ seq: -1 })
    .select('over seq')
    .lean();
  return {
    innings: match.currentInnings,
    over: latestDelivery ? latestDelivery.over + 1 : 1,
  };
}

export async function scorePredictionOver({ matchId, innings, over, inningsEnded = false }) {
  const deliveries = await Ball.find({ matchId, innings, over }).sort({ seq: 1 }).lean();
  const legalBalls = deliveries.reduce((count, delivery) => count + (delivery.legalDelivery ? 1 : 0), 0);
  if (!inningsEnded && legalBalls < 6) return { scored: 0, totalRuns: null };

  const predictions = await Prediction.find({ matchId, innings, over, status: 'pending' }).lean();
  if (predictions.length === 0) return { scored: 0, totalRuns: 0 };

  // A predicted over that never received a delivery because the innings ended is void.
  const totalRuns = deliveries.reduce((sum, delivery) => sum + delivery.runs + (delivery.extras?.runs || 0), 0);
  const actualBucket = bucketForRuns(totalRuns);
  let scored = 0;
  for (const prediction of predictions) {
    const points = deliveries.length === 0 ? 0 : pointsForPrediction(prediction.bucket, actualBucket);
    const result = await Prediction.updateOne(
      { _id: prediction._id, status: 'pending' },
      { $set: { status: 'scored', points, actualBucket: deliveries.length ? actualBucket : null } },
    );
    scored += result.modifiedCount;
  }
  return { scored, totalRuns };
}

export async function scoreEndedInnings(matchId, innings) {
  const pendingOvers = await Prediction.distinct('over', { matchId, innings, status: 'pending' });
  let scored = 0;
  for (const over of pendingOvers) {
    const result = await scorePredictionOver({ matchId, innings, over, inningsEnded: true });
    scored += result.scored;
  }
  return scored;
}

export async function scoreCompletedPredictions({ matchId, currentInnings, currentInningsEnded }) {
  const pending = await Prediction.find({ matchId, status: 'pending' }).select('innings over').lean();
  const overKeys = new Set(pending.map((prediction) => `${prediction.innings}:${prediction.over}`));
  let scored = 0;
  for (const key of overKeys) {
    const [inningsText, overText] = key.split(':');
    const innings = Number(inningsText);
    const over = Number(overText);
    const inningsEnded = innings < currentInnings || (innings === currentInnings && currentInningsEnded);
    const result = await scorePredictionOver({ matchId, innings, over, inningsEnded });
    scored += result.scored;
  }
  return scored;
}

export async function findMyPrediction({ userId, matchId, innings, over }) {
  return Prediction.findOne({ userId, matchId, innings, over }).lean();
}

export async function listMyPredictions({ userId, matchId }) {
  return Prediction.find({ userId, matchId }).sort({ innings: -1, over: -1 }).limit(50).lean();
}

export async function getLeaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: '$userId',
        totalPoints: { $sum: '$points' },
        predictionCount: { $sum: 1 },
        scoredCount: { $sum: { $cond: [{ $eq: ['$status', 'scored'] }, 1, 0] } },
        pendingCount: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
        exactCount: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'scored'] }, { $eq: ['$points', 10] }] }, 1, 0] } },
        adjacentCount: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'scored'] }, { $eq: ['$points', 3] }] }, 1, 0] } },
      },
    },
    { $lookup: { from: User.collection.name, localField: '_id', foreignField: '_id', as: 'user' } },
    { $unwind: '$user' },
    {
      $project: {
        _id: 0,
        userId: '$_id',
        userName: '$user.name',
        totalPoints: 1,
        predictionCount: 1,
        scoredCount: 1,
        pendingCount: 1,
        exactCount: 1,
        adjacentCount: 1,
      },
    },
    { $sort: { totalPoints: -1, exactCount: -1, userName: 1 } },
  ]);

  return rows.map((row, index) => ({ rank: index + 1, ...row }));
}

export async function matchExists(matchId) {
  return Boolean(await Match.exists({ matchId }));
}
