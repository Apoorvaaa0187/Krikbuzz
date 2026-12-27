import { calculateMomentum, groupOvers } from './analytics.js';

export function MatchAnalytics({ balls, currentInnings }) {
  const momentum = calculateMomentum(balls, currentInnings);
  const overs = groupOvers(balls, currentInnings);
  return <section className="match-analytics-grid" aria-label="Live match analytics">
    <MomentumPanel momentum={momentum} />
    <OverDnaPanel current={overs.current} completed={overs.completed} />
  </section>;
}

function MomentumPanel({ momentum }) {
  const points = momentum.history;
  const path = points.map((point, index) => {
    const x = points.length <= 1 ? 100 : index / (points.length - 1) * 200;
    const y = 82 - point.score * 0.64;
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  return <article className="panel analytics-panel" aria-labelledby="momentum-heading">
    <div className="panel-heading"><div><p className="eyebrow">Recent match pattern</p><h2 id="momentum-heading">Match Momentum</h2></div><span className={`momentum-direction momentum-${momentum.direction.toLowerCase()}`}>{momentum.direction}</span></div>
    <div className="momentum-score-row"><strong>{momentum.score}</strong><span>momentum index <small>0–100 · not win probability</small></span></div>
    <svg className="momentum-chart" viewBox="0 0 200 100" role="img" aria-label={`Momentum graph. Current index ${momentum.score}, direction ${momentum.direction}.`}>
      <path d="M 0 50 H 200" className="momentum-midline" />
      {path && <path d={path} className="momentum-line" />}
    </svg>
    <p className="analytics-explanation">{momentum.explanation}</p>
  </article>;
}

function OverDnaPanel({ current, completed }) {
  const recent = completed.slice(-8).reverse();
  return <article className="panel analytics-panel" aria-labelledby="over-dna-heading">
    <div className="panel-heading"><div><p className="eyebrow">Delivery patterns</p><h2 id="over-dna-heading">Over DNA</h2></div><span className="panel-meta">From saved balls</span></div>
    {current ? <OverCard over={current} label={`Current · Innings ${current.innings}, over ${current.over}`} /> : <p className="empty-state compact">Waiting for the current over to begin.</p>}
    {recent.length === 0 ? <p className="empty-state compact">Completed-over patterns will appear here.</p> : <div className="over-dna-list" aria-label="Recent completed overs">{recent.map((over) => <OverCard key={`${over.innings}-${over.over}`} over={over} label={`Inn ${over.innings} · Over ${over.over}`} compact />)}</div>}
  </article>;
}

function OverCard({ over, label, compact = false }) {
  const runs = over.deliveries.map((ball) => ({
    ball,
    label: ball.wickets?.length ? 'W' : ball.extras?.type === 'wide' ? `Wd${ball.extras.runs ? `+${ball.extras.runs}` : ''}` : ball.extras?.type === 'no-ball' ? `Nb${ball.extras.runs ? `+${ball.extras.runs}` : ''}` : String(ball.runs + (ball.extras?.runs || 0)),
  }));
  return <div className={`over-dna-card ${compact ? 'over-dna-compact' : ''}`}>
    <div className="over-dna-top"><strong>{label}</strong><span>{over.totalRuns} runs · {over.wickets} wkts · {over.legalBalls}/6 legal</span></div>
    <div className="over-ball-strip" aria-label={`${runs.length} recorded deliveries`}>{runs.map(({ ball, label: outcome }) => <span key={ball.seq} className={`over-ball ${ball.wickets?.length ? 'over-ball-wicket' : ''} ${ball.legalDelivery ? '' : 'over-ball-extra'}`} title={`Sequence ${ball.seq}: ${outcome}`} aria-label={`Sequence ${ball.seq}: ${outcome}`}>{outcome}</span>)}</div>
    <dl className="over-dna-stats"><div><dt>Dots</dt><dd>{over.dots}</dd></div><div><dt>Singles</dt><dd>{over.singles}</dd></div><div><dt>2s/3s</dt><dd>{over.twosAndThrees}</dd></div><div><dt>Boundaries</dt><dd>{over.boundaries}</dd></div><div><dt>Extras</dt><dd>{over.extras}</dd></div></dl>
    {!compact && <p className="run-distribution">Distribution · 0: {over.distribution.zero} · 1: {over.distribution.one} · 2: {over.distribution.two} · 3: {over.distribution.three} · 4: {over.distribution.four} · 6+: {over.distribution.six}</p>}
  </div>;
}
