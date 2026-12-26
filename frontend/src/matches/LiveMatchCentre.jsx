import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';

async function getJson(path) {
  const response = await fetch(path);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Could not load match data.');
  return data;
}

function scoreFromBalls(match, balls) {
  const observedInnings = balls.reduce((max, ball) => Math.max(max, ball.innings), 1);
  const currentInnings = Math.max(match.currentInnings, observedInnings);
  const inningsNumbers = new Set([...balls.map((ball) => ball.innings), currentInnings]);
  const innings = [...inningsNumbers].sort((a, b) => a - b).map((number) => {
    const inningsBalls = balls.filter((ball) => ball.innings === number);
    const totalRuns = inningsBalls.reduce((sum, ball) => sum + ball.runs + (ball.extras?.runs || 0), 0);
    const totalWickets = inningsBalls.reduce((sum, ball) => sum + (ball.wickets?.length || 0), 0);
    const totalLegalBalls = inningsBalls.reduce((sum, ball) => sum + (ball.legalDelivery ? 1 : 0), 0);
    return {
      innings: number,
      runs: totalRuns,
      wickets: totalWickets,
      legalBalls: totalLegalBalls,
      overs: `${Math.floor(totalLegalBalls / 6)}.${totalLegalBalls % 6}`,
      runRate: totalLegalBalls === 0 ? '0.00' : (totalRuns / (totalLegalBalls / 6)).toFixed(2),
    };
  });
  const current = innings.find((score) => score.innings === currentInnings);
  return {
    ...current,
    currentInnings,
    battingTeam: currentInnings % 2 === 1 ? match.teamA : match.teamB,
    bowlingTeam: currentInnings % 2 === 1 ? match.teamB : match.teamA,
    innings,
  };
}

export default function LiveMatchCentre() {
  const { user, isReady, logout } = useAuth();
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('connecting');
  const lastSeq = useRef(0);
  const scoreboard = useMemo(() => match ? scoreFromBalls(match, balls) : null, [match, balls]);

  useEffect(() => {
    let cancelled = false;
    let reconnectTimer;
    let retryTimer;
    let webSocket;

    async function start() {
      setIsLoading(true);
      setError('');
      try {
        const result = await getJson('/api/matches');
        const selectedMatch = result.matches.find((item) => item.matchId === 'demo') || result.matches[0];
        if (!selectedMatch) throw new Error('The live match is not available yet. The backend is preparing the demo match.');
        const history = await getJson(`/api/matches/${encodeURIComponent(selectedMatch.matchId)}/balls?since=0`);
        if (cancelled) return;
        const orderedBalls = history.balls.sort((a, b) => a.seq - b.seq);
        setMatch(selectedMatch);
        setBalls(orderedBalls);
        lastSeq.current = orderedBalls.at(-1)?.seq || 0;
        setIsLoading(false);

        const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${scheme}//${window.location.host}/ws?matchId=${encodeURIComponent(selectedMatch.matchId)}&since=${lastSeq.current}`;
        function connect() {
          if (cancelled) return;
          setConnection(webSocket ? 'reconnecting' : 'connecting');
          webSocket = new WebSocket(url.replace(/since=\d+/, `since=${lastSeq.current}`));
          webSocket.onopen = () => setConnection('live');
          webSocket.onmessage = (event) => {
            try {
              const message = JSON.parse(event.data);
              if (message.type !== 'ball' || !Number.isSafeInteger(message.seq) || message.seq <= lastSeq.current) return;
              lastSeq.current = message.seq;
              setBalls((existing) => [...existing, message.ball]);
            } catch {
              setConnection('error');
            }
          };
          webSocket.onerror = () => webSocket.close();
          webSocket.onclose = () => {
            if (cancelled) return;
            setConnection('reconnecting');
            reconnectTimer = window.setTimeout(connect, 1500);
          };
        }
        connect();
      } catch (loadError) {
        if (cancelled) return;
        setError(loadError.message);
        setIsLoading(false);
        setConnection('offline');
        retryTimer = window.setTimeout(() => { void start(); }, 5000);
      }
    }

    void start();
    return () => {
      cancelled = true;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(retryTimer);
      if (webSocket && webSocket.readyState < WebSocket.CLOSING) webSocket.close();
    };
  }, []);

  return <main className="min-h-screen bg-[#07130f] text-white">
    <header className="mx-auto flex w-full max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
      <a href="/" className="flex items-center gap-3" aria-label="Krikbuzz Live match centre"><span className="grid size-10 place-items-center rounded-xl bg-lime-300 text-lg font-black text-[#102018]">K</span><span className="text-lg font-bold tracking-tight">krikbuzz<span className="text-lime-300"> live</span></span></a>
      <nav className="flex items-center gap-2 text-sm sm:gap-4">
        <span className={`connection-pill connection-${connection}`}><span className="connection-dot" />{connectionLabel(connection)}</span>
        {isReady && user ? <><a href="/dashboard" className="hidden rounded-lg px-3 py-2 text-white/65 hover:text-lime-200 sm:inline">My account</a><button onClick={logout} className="rounded-lg border border-white/10 px-3 py-2 text-white/60 hover:text-white">Log out</button></> : isReady && <><a href="/login" className="rounded-lg px-2 py-2 text-white/65 hover:text-lime-200">Log in</a><a href="/signup" className="rounded-lg bg-lime-300 px-3 py-2 font-bold text-[#102018] hover:bg-lime-200">Sign up</a></>}
      </nav>
    </header>

    <div className="mx-auto max-w-7xl px-5 pb-12 sm:px-8">
      {isLoading && <LoadingPanel />}
      {!isLoading && error && <section className="mx-auto mt-12 max-w-2xl rounded-3xl border border-rose-300/20 bg-rose-300/[0.06] p-7 sm:p-10"><div className="text-xs font-bold uppercase tracking-[0.2em] text-rose-200">Match centre unavailable</div><h1 className="mt-3 text-2xl font-bold">We couldn’t load the live match.</h1><p className="mt-3 text-sm leading-6 text-white/60">{error}</p><button onClick={() => window.location.reload()} className="mt-6 rounded-xl bg-lime-300 px-5 py-3 text-sm font-bold text-[#102018] hover:bg-lime-200">Try again</button></section>}
      {!isLoading && !error && match && scoreboard && <>
        <section className="match-hero mt-4 overflow-hidden rounded-[2rem] border border-white/10">
          <div className="match-hero-pattern" />
          <div className="relative p-6 sm:p-9 lg:p-11">
            <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-lime-200"><span className="live-dot" />{match.status === 'LIVE' ? 'Live match' : match.status}</div><span className="rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">Innings {scoreboard.currentInnings}</span></div>
            <div className="mt-8 grid gap-7 md:grid-cols-[1fr_auto_1fr] md:items-center md:gap-4">
              <TeamBlock name={scoreboard.battingTeam} label="Batting" align="left" />
              <div className="order-last text-center md:order-none"><div className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/35">Score</div><div className="mt-1 whitespace-nowrap text-6xl font-black leading-none tracking-[-0.06em] sm:text-7xl" aria-live="polite">{scoreboard.runs}<span className="mx-1 text-3xl text-white/40">/</span>{scoreboard.wickets}</div><div className="mt-3 text-sm font-semibold text-white/70">{scoreboard.overs} overs <span className="px-1 text-white/25">·</span> RR {scoreboard.runRate}</div></div>
              <TeamBlock name={scoreboard.bowlingTeam} label="Bowling" align="right" />
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/10 pt-5 text-xs text-white/45"><span>Current innings <strong className="ml-1 text-white/80">{scoreboard.currentInnings}</strong></span><span>Legal balls <strong className="ml-1 text-white/80">{scoreboard.legalBalls}</strong></span><span>Match ID <strong className="ml-1 font-mono text-white/65">{match.matchId}</strong></span></div>
          </div>
        </section>

        <section className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(260px,0.75fr)]">
          <div className="rounded-3xl border border-white/10 bg-white/[0.025]">
            <div className="flex items-end justify-between gap-4 border-b border-white/[0.07] px-5 py-5 sm:px-7"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Ball by ball</p><h2 className="mt-1 text-xl font-bold">Commentary</h2></div><span className="text-xs text-white/35">Newest delivery first</span></div>
            {balls.length === 0 ? <div className="px-5 py-12 text-center text-sm text-white/45">Waiting for the first delivery…</div> : <ol className="divide-y divide-white/[0.06]">{balls.slice(-60).reverse().map((ball) => <CommentaryRow key={`${ball.matchId}-${ball.seq}`} ball={ball} currentInnings={scoreboard.currentInnings} />)}</ol>}
          </div>
          <aside className="space-y-5">
            <div className="rounded-3xl border border-white/10 bg-white/[0.025] p-5 sm:p-6"><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">At the crease</p><h2 className="mt-2 text-xl font-bold">{scoreboard.battingTeam}</h2><p className="mt-2 text-sm leading-6 text-white/50">Innings {scoreboard.currentInnings} is underway. New ball updates are saved to the match feed as they arrive.</p></div>
            <div className="rounded-3xl border border-white/10 bg-white/[0.025] p-5 sm:p-6"><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Innings summary</p><div className="mt-4 space-y-3">{scoreboard.innings.map((innings) => <div key={innings.innings} className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-black/10 px-3 py-3"><div><div className="text-xs text-white/45">Innings {innings.innings}</div><div className="mt-1 text-sm font-semibold">{innings.innings % 2 ? match.teamA : match.teamB}</div></div><div className="text-right"><div className="text-lg font-bold tabular-nums">{innings.runs}/{innings.wickets}</div><div className="text-[11px] text-white/40">{innings.overs} overs</div></div></div>)}</div></div>
          </aside>
        </section>
      </>}
    </div>
  </main>;
}

function TeamBlock({ name, label, align }) {
  const initials = name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  return <div className={`flex items-center gap-4 ${align === 'right' ? 'md:flex-row-reverse md:text-right' : ''}`}><div className="grid size-14 shrink-0 place-items-center rounded-2xl border border-lime-200/15 bg-lime-200/[0.07] text-lg font-black text-lime-200 sm:size-16">{initials}</div><div><div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/35">{label}</div><div className="mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">{name}</div></div></div>;
}

function CommentaryRow({ ball, currentInnings }) {
  const isWicket = ball.wickets?.length > 0;
  const extraLabel = ball.extras?.type ? `${ball.extras.type} +${ball.extras.runs}` : '';
  return <li className="flex gap-4 px-5 py-4 sm:px-7"><div className="w-12 shrink-0 pt-0.5 text-xs font-bold tabular-nums text-white/40">{ball.over}.{ball.ball}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded-md border border-white/10 px-2 py-0.5 text-[10px] font-bold text-white/55">#{ball.seq}</span>{ball.innings !== currentInnings && <span className="text-[10px] text-white/35">INN {ball.innings}</span>}{isWicket && <span className="rounded-md bg-rose-400/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-rose-200">Wicket</span>}{extraLabel && <span className="rounded-md bg-amber-300/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">{extraLabel}</span>}{ball.runs > 0 && <span className="rounded-md bg-lime-300/10 px-2 py-0.5 text-[10px] font-bold text-lime-200">{ball.runs} run{ball.runs === 1 ? '' : 's'}</span>}</div><p className="mt-2 text-sm leading-6 text-white/75">{ball.commentary}</p><p className="mt-1 text-[11px] text-white/35">{ball.batsman} <span className="px-1">·</span> {ball.bowler}</p></div></li>;
}

function LoadingPanel() { return <section className="mt-5 animate-pulse rounded-[2rem] border border-white/10 bg-white/[0.025] p-7 sm:p-10"><div className="h-3 w-28 rounded bg-white/10" /><div className="mt-10 grid gap-8 md:grid-cols-3"><div className="h-14 rounded bg-white/[0.06]" /><div className="mx-auto h-24 w-48 rounded bg-white/[0.06]" /><div className="h-14 rounded bg-white/[0.06]" /></div><p className="mt-8 text-sm text-white/40">Loading live match data…</p></section>; }
function connectionLabel(status) { return ({ live: 'Live updates', connecting: 'Connecting', reconnecting: 'Reconnecting', offline: 'Offline', error: 'Feed error' })[status] || 'Connecting'; }
