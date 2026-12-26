import Ball from '../models/Ball.js';

/** Add runs, wickets and legal deliveries for one innings. */
export function calculateInningsScore(balls = []) {
  const runs = balls.reduce((sum, ball) => sum + Number(ball.runs || 0) + Number(ball.extras?.runs || 0), 0);
  const wickets = balls.reduce((sum, ball) => sum + (Array.isArray(ball.wickets) ? ball.wickets.length : Number(ball.wickets || 0)), 0);
  const legalBalls = balls.reduce((sum, ball) => sum + (ball.legalDelivery ? 1 : 0), 0);
  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  const runRate = legalBalls === 0 ? 0 : Number((runs / (legalBalls / 6)).toFixed(2));
  return { runs, wickets, legalBalls, overs, runRate };
}

export async function getInningsTotals(matchId) {
  const rows = await Ball.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: '$innings',
        runs: { $sum: { $add: ['$runs', { $ifNull: ['$extras.runs', 0] }] } },
        wickets: { $sum: { $size: { $ifNull: ['$wickets', []] } } },
        legalBalls: { $sum: { $cond: ['$legalDelivery', 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return rows.map((row) => {
    const legalBalls = row.legalBalls || 0;
    return {
      innings: row._id,
      runs: row.runs || 0,
      wickets: row.wickets || 0,
      legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls === 0 ? 0 : Number((row.runs / (legalBalls / 6)).toFixed(2)),
    };
  });
}

export function createMatchScoreboard(match, inningsScores) {
  const current = inningsScores.find((score) => score.innings === match.currentInnings) || {
    innings: match.currentInnings,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
  };
  const battingTeam = match.currentInnings % 2 === 1 ? match.teamA : match.teamB;
  const bowlingTeam = match.currentInnings % 2 === 1 ? match.teamB : match.teamA;

  return {
    matchId: match.matchId,
    teamA: match.teamA,
    teamB: match.teamB,
    battingTeam,
    bowlingTeam,
    status: match.status,
    currentInnings: match.currentInnings,
    runs: current.runs,
    wickets: current.wickets,
    legalBalls: current.legalBalls,
    overs: current.overs,
    runRate: current.runRate,
    innings: inningsScores,
  };
}

export async function getMatchScoreboard(match) {
  const inningsScores = await getInningsTotals(match.matchId);
  return createMatchScoreboard(match, inningsScores);
}
