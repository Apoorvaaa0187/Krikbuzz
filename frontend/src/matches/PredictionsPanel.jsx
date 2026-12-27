import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { apiUrl } from '../api.js';

const BUCKETS = [
  { value: '0-5', label: '0–5', detail: 'runs in the over' },
  { value: '6-10', label: '6–10', detail: 'runs in the over' },
  { value: '11+', label: '11+', detail: 'runs in the over' },
];

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Could not load predictions.');
  return data;
}

export default function PredictionsPanel({ matchId, innings, over, lastSeq }) {
  const { user, token, isReady } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('');
  const [predictions, setPredictions] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLeaderboardLoading, setIsLeaderboardLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [leaderboardError, setLeaderboardError] = useState('');
  const canPredict = isReady && user?.role === 'fan';
  const currentPrediction = useMemo(
    () => predictions.find((prediction) => prediction.innings === innings && prediction.over === over),
    [predictions, innings, over],
  );

  const loadPredictions = useCallback(async () => {
    if (!canPredict || !token) {
      setPredictions([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const data = await readJson(await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/predictions`), {
        headers: { authorization: `Bearer ${token}` },
      }));
      setPredictions(data.predictions);
      setError('');
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setIsLoading(false);
    }
  }, [canPredict, token, matchId]);

  const loadLeaderboard = useCallback(async () => {
    setIsLeaderboardLoading(true);
    try {
      const data = await readJson(await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`)));
      setLeaderboard(data.leaderboard);
      setLeaderboardError('');
    } catch (loadError) {
      setLeaderboardError(loadError.message);
    } finally {
      setIsLeaderboardLoading(false);
    }
  }, [matchId]);

  useEffect(() => { void loadPredictions(); }, [loadPredictions, innings, over, lastSeq]);
  useEffect(() => { setSelectedBucket(''); setError(''); }, [innings, over]);
  useEffect(() => {
    void loadLeaderboard();
    const timer = window.setInterval(() => { void loadLeaderboard(); }, 10000);
    return () => window.clearInterval(timer);
  }, [loadLeaderboard, lastSeq]);

  async function submitPrediction() {
    if (!selectedBucket || !canPredict) return;
    setIsSubmitting(true);
    setError('');
    try {
      const data = await readJson(await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/predictions`), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ innings, over, bucket: selectedBucket }),
      }));
      setPredictions((existing) => [data.prediction, ...existing.filter((item) => !(item.innings === innings && item.over === over))]);
      setSelectedBucket('');
    } catch (submitError) {
      setError(submitError.message);
      void loadPredictions();
    } finally {
      setIsSubmitting(false);
    }
  }

  return <section className="space-y-5" aria-labelledby="predictions-heading">
    <div className="rounded-3xl border border-lime-200/15 bg-gradient-to-br from-lime-300/[0.08] to-white/[0.02] p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Fan predictions</p><h2 id="predictions-heading" className="mt-2 text-xl font-bold">Predict over {over}</h2><p className="mt-1 text-xs text-white/65">How many total runs will the batting team score?</p></div><span className="rounded-lg border border-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/65">Innings {innings}</span></div>

      {!isReady && <p className="mt-5 text-sm text-white/60">Checking your account…</p>}
      {isReady && !user && <div className="mt-5 rounded-xl border border-white/[0.07] bg-black/10 p-4"><p className="text-sm text-white/60">Sign in as a fan to predict this over.</p><div className="mt-3 flex gap-3 text-sm"><a className="font-semibold text-lime-200" href="/login">Log in</a><a className="text-white/65 hover:text-white" href="/signup">Create an account</a></div></div>}
      {isReady && user && user.role !== 'fan' && <p className="mt-5 text-sm text-white/65">Predictions are available to fan accounts.</p>}
      {canPredict && <>
        {isLoading ? <p className="mt-5 text-sm text-white/65" role="status">Loading your prediction…</p> : <>
          <div className="mt-5 grid grid-cols-3 gap-2">{BUCKETS.map((bucket) => <button key={bucket.value} type="button" disabled={Boolean(currentPrediction) || isSubmitting} aria-label={`${bucket.label} ${bucket.detail}`} aria-pressed={selectedBucket === bucket.value} onClick={() => setSelectedBucket(bucket.value)} className={`min-w-0 rounded-xl border px-2 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 sm:px-3 ${selectedBucket === bucket.value ? 'border-lime-300/60 bg-lime-300/10 text-lime-100' : 'border-white/10 bg-black/10 text-white/75 hover:border-white/25'} disabled:cursor-not-allowed disabled:opacity-50`}><span className="block text-lg font-extrabold">{bucket.label}</span><span className="mt-0.5 block text-[10px] leading-4 text-white/65">{bucket.detail}</span></button>)}</div>
          {currentPrediction ? <p className="mt-4 rounded-xl border border-lime-300/15 bg-lime-300/[0.06] px-3 py-3 text-sm text-lime-100" role="status" aria-live="polite">Prediction submitted: <strong>{currentPrediction.bucket}</strong>. It locks when the first delivery of this over is recorded.</p> : <button type="button" disabled={!selectedBucket || isSubmitting} onClick={submitPrediction} className="mt-4 min-h-11 w-full rounded-xl bg-lime-300 px-4 py-3 text-sm font-bold text-[#102018] hover:bg-lime-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 disabled:cursor-not-allowed disabled:opacity-40">{isSubmitting ? 'Submitting…' : `Predict over ${over}`}</button>}
        </>}
      </>}
      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-300/15 bg-rose-300/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200">{error}</p>}

      <div className="mt-5 border-t border-white/[0.07] pt-4"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/60">Your recent results</p>{!canPredict ? <p className="mt-2 text-xs text-white/65">Your submitted predictions and points will appear here.</p> : predictions.length === 0 ? <p className="mt-2 text-xs text-white/65">No predictions yet. Choose a bucket for the next over.</p> : <ul className="mt-3 space-y-2">{predictions.slice(0, 4).map((prediction) => <li key={prediction._id} className="flex items-center justify-between gap-2 text-xs"><span className="text-white/65">Inn {prediction.innings} · Over {prediction.over} <span className="text-white/65">· {prediction.bucket}</span></span><span className={prediction.status === 'scored' ? 'font-semibold text-lime-200' : 'text-white/60'}>{prediction.status === 'scored' ? prediction.actualBucket ? `${prediction.points} pts · ${prediction.actualBucket} actual` : 'Over not played · 0 pts' : 'Locked · awaiting result'}</span></li>)}</ul>}</div>
    </div>

    <div className="rounded-3xl border border-white/10 bg-white/[0.025] p-5 sm:p-6" role="region" aria-labelledby="leaderboard-heading">
      <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Match standings</p><h2 id="leaderboard-heading" className="mt-1 text-lg font-bold">Leaderboard</h2></div><span className="text-[10px] text-white/65">Refreshes every 10 seconds</span></div>
      {leaderboardError ? <p role="alert" className="mt-4 text-xs leading-5 text-rose-100">{leaderboardError}</p> : isLeaderboardLoading && leaderboard.length === 0 ? <p className="mt-4 text-xs text-white/65" role="status">Loading leaderboard…</p> : leaderboard.length === 0 ? <p className="mt-4 text-xs text-white/65">No predictions yet. Be the first on the board.</p> : <ol className="mt-4 space-y-2">{leaderboard.slice(0, 8).map((row) => <li key={row.userId} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.06] bg-black/10 px-3 py-2.5"><span className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${row.rank === 1 ? 'bg-lime-300 text-[#102018]' : 'bg-white/[0.06] text-white/65'}`}>{row.rank}</span><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{row.userName}</div><div className="text-[10px] text-white/65">{row.scoredCount}/{row.predictionCount} scored · {row.exactCount} exact</div></div><div className="shrink-0 text-right"><span className="text-lg font-extrabold tabular-nums">{row.totalPoints}</span><span className="ml-1 text-[10px] text-white/65">pts</span></div></li>)}</ol>}
    </div>
  </section>;
}
