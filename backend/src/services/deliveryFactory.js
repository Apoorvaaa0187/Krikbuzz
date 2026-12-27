const BATTERS = ['A. Mitchell', 'D. Conway', 'K. Williamson', 'T. Latham', 'G. Phillips', 'M. Santner'];
const BOWLERS = ['K. Rabada', 'M. Jansen', 'K. Maharaj', 'A. Nortje'];

function choose(values, random) {
  return values[Math.floor(random() * values.length)];
}

export function createDeliveryEvent(random = Math.random) {
  const roll = random();
  if (roll < 0.055) {
    return { runs: 0, extras: { type: 'wide', runs: 1 }, wickets: [], legalDelivery: false, commentary: 'Wide down the leg side. An extra run for the batting side.' };
  }
  if (roll < 0.09) {
    return { runs: 0, extras: { type: 'no-ball', runs: 1 }, wickets: [], legalDelivery: false, commentary: 'No-ball called. One extra run and the delivery will be bowled again.' };
  }
  if (roll < 0.145) {
    const kind = choose(['bowled', 'caught', 'lbw', 'run out'], random);
    const batter = choose(BATTERS, random);
    return { runs: 0, extras: { type: null, runs: 0 }, wickets: [{ kind, playerOut: batter }], legalDelivery: true, commentary: `WICKET! ${batter} is ${kind}. A big moment in the match.` };
  }
  if (roll < 0.42) return { runs: 0, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Good length and no run. Dot ball.' };
  if (roll < 0.68) return { runs: 1, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Worked into the gap for a single.' };
  if (roll < 0.8) return { runs: 2, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'They come back for two. Good running between the wickets.' };
  if (roll < 0.91) return { runs: 4, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Four! That races away to the boundary.' };
  if (roll < 0.96) return { runs: 6, extras: { type: null, runs: 0 }, wickets: [], legalDelivery: true, commentary: 'Six! Sent high and over the rope.' };
  const type = roll < 0.98 ? 'bye' : 'leg-bye';
  return { runs: 0, extras: { type, runs: 1 }, wickets: [], legalDelivery: true, commentary: `They take a ${type} and keep the strike moving.` };
}

export function createBallRecord({ matchId, seq, innings, legalBalls, priorInningsBalls = [], event, timestamp = new Date(), random = Math.random }) {
  const over = Math.floor(legalBalls / 6) + 1;
  const ball = (legalBalls % 6) + 1;
  const deliveryInOver = priorInningsBalls.reduce((count, priorBall) => count + (priorBall.over === over ? 1 : 0), 0) + 1;
  return {
    matchId,
    seq,
    innings,
    over,
    ball,
    deliveryInOver,
    batsman: event.wickets?.[0]?.playerOut || choose(BATTERS, random),
    bowler: BOWLERS[Math.floor(Math.floor(legalBalls / 6) % BOWLERS.length)],
    runs: event.runs,
    extras: event.extras,
    wickets: event.wickets,
    legalDelivery: event.legalDelivery,
    commentary: event.commentary,
    timestamp,
  };
}
