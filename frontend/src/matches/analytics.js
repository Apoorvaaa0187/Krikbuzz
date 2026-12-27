const MOMENTUM_WINDOW = 12;
const MOMENTUM_HISTORY_LIMIT = 60;

function deliveryRuns(ball) {
  return Number(ball.runs || 0) + Number(ball.extras?.runs || 0);
}

function deliveryImpact(ball) {
  const totalRuns = deliveryRuns(ball);
  const wicketPenalty = (ball.wickets?.length || 0) * 12;
  const boundaryBonus = ball.runs >= 4 ? 3 : 0;
  const dotPenalty = ball.legalDelivery && totalRuns === 0 ? 1.5 : 0;
  const extraBonus = (ball.extras?.runs || 0) * 0.5;
  return totalRuns * 1.5 + boundaryBonus + extraBonus - wicketPenalty - dotPenalty;
}

function scoreForWindow(balls) {
  if (!balls.length) return 50;
  const averageImpact = balls.reduce((total, ball) => total + deliveryImpact(ball), 0) / balls.length;
  return Math.round(Math.max(0, Math.min(100, 50 + averageImpact * 3)));
}

export function calculateMomentum(balls = [], innings) {
  const selectedInnings = innings ?? Math.max(1, ...balls.map((ball) => ball.innings || 1));
  const ordered = balls.filter((ball) => ball.innings === selectedInnings).slice().sort((a, b) => a.seq - b.seq);
  const start = Math.max(0, ordered.length - MOMENTUM_HISTORY_LIMIT);
  const history = ordered.slice(start).map((ball, index, recent) => ({
    seq: ball.seq,
    score: scoreForWindow(recent.slice(Math.max(0, index - MOMENTUM_WINDOW + 1), index + 1)),
  }));
  const score = history.at(-1)?.score ?? 50;
  const previousScore = history.at(-2)?.score ?? score;
  const difference = score - previousScore;
  const direction = difference > 2 ? 'Rising' : difference < -2 ? 'Falling' : 'Stable';
  const recent = ordered.slice(-MOMENTUM_WINDOW);
  const totalRuns = recent.reduce((sum, ball) => sum + deliveryRuns(ball), 0);
  const wickets = recent.reduce((sum, ball) => sum + (ball.wickets?.length || 0), 0);
  const boundaries = recent.filter((ball) => ball.runs >= 4).length;
  const dots = recent.filter((ball) => ball.legalDelivery && deliveryRuns(ball) === 0).length;
  let explanation = `Last ${recent.length} deliveries: ${totalRuns} runs, ${wickets} wickets.`;
  if (wickets) explanation += ` ${wickets} wicket${wickets === 1 ? '' : 's'} pull momentum down.`;
  else if (boundaries) explanation += ` ${boundaries} boundary${boundaries === 1 ? '' : 'ies'} lift momentum.`;
  else if (dots) explanation += ` ${dots} dot ball${dots === 1 ? '' : 's'} apply pressure.`;
  return { score, direction, history, explanation };
}

export function summarizeOver(balls = []) {
  const ordered = balls.slice().sort((a, b) => a.seq - b.seq);
  const totalRuns = ordered.reduce((sum, ball) => sum + deliveryRuns(ball), 0);
  const legalBalls = ordered.reduce((sum, ball) => sum + (ball.legalDelivery ? 1 : 0), 0);
  const distribution = { zero: 0, one: 0, two: 0, three: 0, four: 0, six: 0 };
  for (const ball of ordered) {
    const runs = deliveryRuns(ball);
    if (runs === 0) distribution.zero += 1;
    else if (runs === 1) distribution.one += 1;
    else if (runs === 2) distribution.two += 1;
    else if (runs === 3) distribution.three += 1;
    else if (runs === 4) distribution.four += 1;
    else if (runs >= 6) distribution.six += 1;
  }
  return {
    innings: ordered[0]?.innings ?? 1,
    over: ordered[0]?.over ?? 1,
    totalRuns,
    wickets: ordered.reduce((sum, ball) => sum + (ball.wickets?.length || 0), 0),
    legalBalls,
    dots: ordered.filter((ball) => ball.legalDelivery && deliveryRuns(ball) === 0).length,
    singles: distribution.one,
    twosAndThrees: distribution.two + distribution.three,
    boundaries: ordered.filter((ball) => ball.runs === 4 || ball.runs === 6).length,
    extras: ordered.reduce((sum, ball) => sum + (ball.extras?.runs || 0), 0),
    distribution,
    deliveries: ordered,
  };
}

export function groupOvers(balls = [], currentInnings = 1) {
  const groups = new Map();
  for (const ball of balls) {
    const key = `${ball.innings}:${ball.over}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ball);
  }
  const overs = [...groups.values()].map(summarizeOver).sort((a, b) => a.innings - b.innings || a.over - b.over);
  return {
    current: overs.find((over) => over.innings === currentInnings && over.legalBalls < 6) || null,
    completed: overs.filter((over) => over.legalBalls >= 6 || over.innings < currentInnings),
  };
}
