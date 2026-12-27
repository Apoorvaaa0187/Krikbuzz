import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import AskMatchPanel from './AskMatchPanel.jsx';
import FanChatPanel from './FanChatPanel.jsx';
import PredictionsPanel from './PredictionsPanel.jsx';
import { MatchAnalytics } from './MatchAnalytics.jsx';
import { apiUrl, webSocketUrl } from '../api.js';

async function getJson(path) {
  const response = await fetch(apiUrl(path));
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Could not load match data.');
  return data;
}

function scoreFromBalls(match, balls) {
  const validBalls = balls.filter((ball) => ball.innings === 1 || ball.innings === 2);
  const currentInnings = match.currentInnings === 1 || match.currentInnings === 2
    ? match.currentInnings
    : validBalls.some((ball) => ball.innings === 2) ? 2 : 1;
  const inningsNumbers = new Set([...validBalls.map((ball) => ball.innings), currentInnings]);
  const innings = [...inningsNumbers].sort((first, second) => first - second).map((number) => {
    const inningsBalls = validBalls.filter((ball) => ball.innings === number);
    const runs = inningsBalls.reduce((sum, ball) => sum + ball.runs + (ball.extras?.runs || 0), 0);
    const wickets = inningsBalls.reduce((sum, ball) => sum + (ball.wickets?.length || 0), 0);
    const legalBalls = inningsBalls.reduce((sum, ball) => sum + (ball.legalDelivery ? 1 : 0), 0);
    return {
      innings: number,
      runs,
      wickets,
      legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate: legalBalls === 0 ? '0.00' : (runs / (legalBalls / 6)).toFixed(2),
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
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatError, setChatError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('connecting');
  const lastSeq = useRef(0);
  const ballsRef = useRef([]);
  const notificationIds = useRef(new Set());
  const [notifications, setNotifications] = useState([]);
  const scoreboard = useMemo(() => match ? scoreFromBalls(match, balls) : null, [match, balls]);
  const displayBalls = useMemo(() => balls.filter((ball) => ball.innings === 1 || ball.innings === 2), [balls]);
  const nextPredictionOver = useMemo(() => {
    if (!scoreboard) return 1;
    const lastCurrentInningsBall = displayBalls.filter((ball) => ball.innings === scoreboard.currentInnings).at(-1);
    return lastCurrentInningsBall ? lastCurrentInningsBall.over + 1 : 1;
  }, [displayBalls, scoreboard]);

  useEffect(() => {
    let cancelled = false;
    let reconnectTimer;
    let retryTimer;
    let webSocket;

    async function loadChatHistory(matchId) {
      try {
        const data = await getJson(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=50`);
        if (cancelled) return;
        setChatMessages((current) => mergeChatMessages(current, data.messages));
        setChatError('');
      } catch (historyError) {
        if (!cancelled) setChatError(historyError.message);
      } finally {
        if (!cancelled) setChatLoading(false);
      }
    }

    async function start() {
      setIsLoading(true);
      setError('');
      try {
        const result = await getJson('/api/matches');
        const selectedMatch = result.matches.find((item) => item.matchId === 'demo') || result.matches[0];
        if (!selectedMatch) throw new Error('The demo match is not ready yet. The backend will create it after MongoDB connects.');
        const history = await getJson(`/api/matches/${encodeURIComponent(selectedMatch.matchId)}/balls?since=0`);
        if (cancelled) return;
        const orderedBalls = history.balls.sort((first, second) => first.seq - second.seq);
        setMatch(selectedMatch);
        setBalls(orderedBalls);
        ballsRef.current = orderedBalls;
        lastSeq.current = orderedBalls.at(-1)?.seq || 0;
        setIsLoading(false);
        void loadChatHistory(selectedMatch.matchId);

        function connect() {
          if (cancelled) return;
          setConnection(webSocket ? 'reconnecting' : 'connecting');
          const url = webSocketUrl(`/ws?matchId=${encodeURIComponent(selectedMatch.matchId)}&since=${lastSeq.current}`);
          webSocket = new WebSocket(url);
          webSocket.onopen = () => setConnection('live');
          webSocket.onmessage = (event) => {
            try {
              const message = JSON.parse(event.data);
              if (message.type === 'chat' && message.message?._id) {
                setChatMessages((existing) => mergeChatMessages(existing, [message.message]));
                return;
              }
              if (message.type === 'commentary' && message.matchId === selectedMatch.matchId && Number.isSafeInteger(message.ballSeq)) {
                setBalls((existing) => existing.map((ball) => ball.seq === message.ballSeq
                  ? { ...ball, commentary: message.commentary, aiCommentaryStatus: 'generated' }
                  : ball));
                return;
              }
              if (message.type === 'ball' && Number.isSafeInteger(message.seq) && message.seq > lastSeq.current && message.ball) {
                const previousInnings = ballsRef.current.reduce((max, ball) => Math.max(max, ball.innings === 1 || ball.innings === 2 ? ball.innings : 0), 0);
                const addNotification = (id, text) => {
                  const key = `${selectedMatch.matchId}:${id}`;
                  if (notificationIds.current.has(key)) return;
                  notificationIds.current.add(key);
                  setNotifications((existing) => [{ id: key, text }, ...existing].slice(0, 4));
                };
                if (previousInnings > 0 && message.ball.innings > previousInnings) {
                  addNotification(`innings-${previousInnings}`, `Innings ${previousInnings} is complete.`);
                }
                if (message.ball.wickets?.length) addNotification(`wicket-${message.seq}`, `Wicket in innings ${message.ball.innings}, over ${message.ball.over}.`);
                lastSeq.current = message.seq;
                ballsRef.current = [...ballsRef.current, message.ball];
                setBalls(ballsRef.current);
              }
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

  useEffect(() => {
    if (!match?.matchId) return undefined;
    const timer = window.setInterval(() => {
      void getJson('/api/matches')
        .then((result) => {
          const latestMatch = result.matches.find((item) => item.matchId === match.matchId);
          if (latestMatch) setMatch(latestMatch);
        })
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [match?.matchId]);

  return <main id="main-content" tabIndex={-1} className="min-h-screen overflow-x-clip bg-[#07130f] text-white">
    <a className="skip-link" href="#main-content">Skip to match content</a>
    <header className="site-header">
      <a href="/" className="brand-lockup" aria-label="Krikbuzz Live home">
        <span className="brand-mark" aria-hidden="true">K</span>
        <span>Krikbuzz <span className="text-lime-300">Live</span></span>
      </a>
      <nav aria-label="Main navigation" className="site-nav">
        <a href="#scoreboard" className="nav-link">Live Match</a>
        <a href="#match-insights" className="nav-link">Insights</a>
        <a href="#fan-zone" className="nav-link">Fan Zone</a>
        <a href="/news" className="nav-link">Latest News</a>
        <span className={`connection-pill connection-${connection}`} role="status" aria-live="polite">
          <span className="connection-dot" aria-hidden="true" />{connectionLabel(connection)}
        </span>
        {isReady && user ? <>
          <a href="/dashboard" className="nav-link hidden sm:inline-flex">My account</a>
          <button onClick={logout} className="nav-button">Log out</button>
        </> : isReady && <>
          <a href="/login" className="nav-link">Log in</a>
          <a href="/signup" className="nav-cta">Sign up</a>
        </>}
      </nav>
    </header>

    <div className="page-container">
      {isLoading && <LoadingPanel />}
      {!isLoading && error && <section className="page-error" role="alert">
        <p className="eyebrow text-rose-200">Match centre unavailable</p>
        <h1 className="mt-3 text-2xl font-bold">We couldn’t load the live match.</h1>
        <p className="mt-3 text-sm leading-6 text-white/70">{error}</p>
        <button onClick={() => window.location.reload()} className="primary-button mt-6">Try again</button>
      </section>}

      {!isLoading && !error && match && scoreboard && <>
        <section id="scoreboard" className="scoreboard-card" aria-labelledby="match-title">
          <div className="scoreboard-topline">
            <div>
              <span className="demo-badge"><span className="live-dot" aria-hidden="true" />LIVE DEMO MATCH</span>
              <p className="mt-3 text-sm text-white/65">{match.teamA} vs {match.teamB}</p>
            </div>
            <span className="innings-badge">Innings {scoreboard.currentInnings}</span>
          </div>
          <h1 id="match-title" className="sr-only">{match.teamA} versus {match.teamB} live demo match</h1>

          <div className="scoreboard-main">
            <TeamBlock name={scoreboard.battingTeam} label="Batting" align="left" />
            <div className="score-display" role="group" aria-label={`Score ${scoreboard.runs} runs for ${scoreboard.wickets} wickets after ${scoreboard.overs} overs`}>
              <div className="score-label">LIVE SCORE</div>
              <div key={`${scoreboard.runs}-${scoreboard.wickets}`} className="score-value" aria-live="off">{scoreboard.runs}<span>/</span>{scoreboard.wickets}</div>
              <div className="score-overs">{scoreboard.overs} overs</div>
            </div>
            <TeamBlock name={scoreboard.bowlingTeam} label="Bowling" align="right" />
          </div>

          <dl className="score-metrics" aria-label="Current innings statistics">
            <div><dt>Run rate</dt><dd>{scoreboard.runRate}</dd></div>
            <div><dt>Legal balls</dt><dd>{scoreboard.legalBalls}</dd></div>
            <div><dt>Current over</dt><dd>{balls.filter((ball) => ball.innings === scoreboard.currentInnings).at(-1)?.over || 1}</dd></div>
            <div><dt>Match status</dt><dd>{match.status === 'LIVE' ? 'In progress' : match.status}</dd></div>
          </dl>
          <div className="recent-ball-sequence" aria-label="Recent ball sequence">
            <span className="recent-ball-title">Recent balls</span>
            {displayBalls.slice(-6).map((ball) => <span key={ball.seq} className={`recent-ball ${ball.wickets?.length ? 'recent-ball-wicket' : ''}`} aria-label={`Over ${ball.over}, ball ${ball.ball}${ball.legalDelivery ? '' : `, extra delivery ${ball.deliveryInOver || ''}`}, sequence ${ball.seq}: ${ball.runs + (ball.extras?.runs || 0)} runs${ball.wickets?.length ? ', wicket' : ''}`}>
              {ball.wickets?.length ? 'W' : ball.extras?.type === 'wide' ? 'Wd' : ball.extras?.type === 'no-ball' ? 'Nb' : ball.runs + (ball.extras?.runs || 0)}
            </span>)}
          </div>
        </section>

        {notifications.length > 0 && <section className="live-notifications" aria-label="Match notifications" role="status" aria-live="polite">{notifications.map((notification) => <div key={notification.id} className="live-notification"><span>{notification.text}</span><button type="button" aria-label={`Dismiss notification: ${notification.text}`} onClick={() => setNotifications((current) => current.filter((item) => item.id !== notification.id))}>Dismiss</button></div>)}</section>}

        <section className="match-grid" aria-label="Live match features">
          <div className="match-column match-column-commentary">
            <section className="panel commentary-panel" aria-labelledby="commentary-title">
              <div className="panel-heading">
                <div><p className="eyebrow">Ball by ball</p><h2 id="commentary-title">Live commentary</h2></div>
                <span className="panel-meta">Latest delivery first</span>
              </div>
              {displayBalls.length === 0
                ? <div className="empty-state">Waiting for the first delivery…</div>
                : <>
                  <ol className="commentary-list" aria-label="Latest ball-by-ball commentary">
                    {displayBalls.slice(-12).reverse().map((ball) => <CommentaryRow key={`${ball.matchId}-${ball.seq}`} ball={ball} currentInnings={scoreboard.currentInnings} />)}
                  </ol>
                  {displayBalls.length > 12 && <details className="older-commentary">
                    <summary>Show {displayBalls.length - 12} earlier deliveries</summary>
                    <ol className="commentary-list" aria-label="Earlier ball-by-ball commentary">
                      {displayBalls.slice(0, -12).reverse().map((ball) => <CommentaryRow key={`${ball.matchId}-${ball.seq}`} ball={ball} currentInnings={scoreboard.currentInnings} />)}
                    </ol>
                  </details>}
                </>}
            </section>
            <div id="match-insights"><MatchAnalytics balls={displayBalls} currentInnings={scoreboard.currentInnings} /></div>
            <InningsSummary match={match} matchId={match.matchId} innings={scoreboard.innings} currentInnings={scoreboard.currentInnings} />
          </div>

          <aside id="fan-zone" className="match-column match-column-fan" aria-label="Fan Zone">
            <PredictionsPanel matchId={match.matchId} innings={scoreboard.currentInnings} over={nextPredictionOver} lastSeq={balls.at(-1)?.seq || 0} />
            <FanChatPanel
              matchId={match.matchId}
              messages={chatMessages}
              isLoading={chatLoading}
              error={chatError}
              onSendMessage={(message) => setChatMessages((existing) => mergeChatMessages(existing, [message]))}
            />
            <AskMatchPanel matchId={match.matchId} />
          </aside>
        </section>
      </>}
    </div>
  </main>;
}

function mergeChatMessages(existing, incoming) {
  const messagesById = new Map(existing.map((message) => [message._id, message]));
  for (const message of incoming) messagesById.set(message._id, message);
  return [...messagesById.values()].sort((first, second) => {
    const timeDifference = new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime();
    return timeDifference || first._id.localeCompare(second._id);
  });
}

function TeamBlock({ name, label, align }) {
  const initials = name.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  return <div className={`team-block team-block-${label.toLowerCase()} ${align === 'right' ? 'team-block-right' : ''}`}>
    <div className="team-mark" aria-hidden="true">{initials}</div>
    <div className="min-w-0"><div className="team-label">{label}</div><div className="team-name">{name}</div></div>
  </div>;
}

function CommentaryRow({ ball, currentInnings }) {
  const isWicket = ball.wickets?.length > 0;
  const extraLabel = ball.extras?.type ? `${ball.extras.type} +${ball.extras.runs}` : '';
  const totalRuns = ball.runs + (ball.extras?.runs || 0);
  return <li className="commentary-row">
    <div className="commentary-over">{ball.over}.{ball.ball}{ball.legalDelivery === false && <small className="commentary-delivery-index">Extra delivery {ball.deliveryInOver || ''}</small>}</div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="sequence-tag">#{ball.seq}</span>
        {ball.innings !== currentInnings && <span className="commentary-innings">INN {ball.innings}</span>}
        {isWicket && <span className="wicket-tag">Wicket</span>}
        {ball.aiCommentaryStatus === 'generated' && <span className="sequence-tag">AI commentary</span>}
        {extraLabel && <span className="extra-tag">{extraLabel}</span>}
        {totalRuns > 0 && <span className="run-tag">{totalRuns} run{totalRuns === 1 ? '' : 's'} total</span>}
      </div>
      <p className="commentary-text">{ball.commentary}</p>
      <p className="commentary-players">{ball.batsman} <span aria-hidden="true">·</span> {ball.bowler}</p>
    </div>
  </li>;
}

function InningsSummary({ match, matchId, innings, currentInnings }) {
  const { user, token } = useAuth();
  const [summaries, setSummaries] = useState({});
  const [summaryLoading, setSummaryLoading] = useState(null);
  const [summaryError, setSummaryError] = useState('');

  async function loadSummary(number) {
    if (!token || summaryLoading) return;
    setSummaryLoading(number);
    setSummaryError('');
    try {
      const response = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/summary?innings=${number}`), {
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not load this innings summary.');
      setSummaries((existing) => ({ ...existing, [number]: data.summary }));
    } catch (requestError) {
      setSummaryError(requestError.message);
    } finally {
      setSummaryLoading(null);
    }
  }

  return <section className="panel summary-panel" aria-labelledby="innings-summary-title">
    <div className="panel-heading"><div><p className="eyebrow">Match overview</p><h2 id="innings-summary-title">Innings summary</h2></div></div>
    <div className="summary-list">{innings.map((score) => <article key={score.innings} className="summary-row">
      <div><p className="summary-overline">Innings {score.innings}</p><h3>{score.innings % 2 ? match.teamA : match.teamB}</h3></div>
      <div className="summary-score"><strong>{score.runs}/{score.wickets}</strong><span>{score.overs} overs</span></div>
      {score.innings < currentInnings && <button type="button" disabled={!user || summaryLoading !== null} onClick={() => void loadSummary(score.innings)} className="summary-ai-button">{summaryLoading === score.innings ? 'Writing…' : summaries[score.innings] ? 'Refresh AI recap' : 'AI recap'}</button>}
      {summaries[score.innings] && <div className="innings-ai-summary"><p className="text-sm leading-5 text-white/80">{summaries[score.innings].narrative}</p><p className="mt-2 text-[10px] text-white/60">Database score: {summaries[score.innings].runs}/{summaries[score.innings].wickets} · {summaries[score.innings].overs} overs · RR {summaries[score.innings].runRate}</p></div>}
    </article>)}</div>
    {!user && <p className="px-4 pb-3 text-xs text-white/60"><a href="/login" className="text-lime-200 hover:text-lime-100">Log in</a> to generate an AI recap after an innings ends.</p>}
    {summaryError && <p className="px-4 pb-3 text-xs text-rose-200" role="alert">{summaryError}</p>}
  </section>;
}

function LoadingPanel() {
  return <section className="loading-panel" role="status" aria-live="polite" aria-busy="true">
    <div className="loading-kicker" />
    <div className="loading-score"><div /><div /><div /></div>
    <p>Loading the live demo match…</p>
  </section>;
}

function connectionLabel(status) {
  return ({ live: 'Live updates', connecting: 'Connecting', reconnecting: 'Reconnecting', offline: 'Offline', error: 'Feed error' })[status] || 'Connecting';
}
