import { useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { handleAskMatchKeyDown } from './chatKeyboard.js';
import { apiUrl } from '../api.js';

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Ask Match could not answer right now.');
  return data;
}

export default function AskMatchPanel({ matchId }) {
  const { user, token, isReady } = useAuth();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState('');
  const requestInFlight = useRef(false);

  async function askQuestion(event) {
    event.preventDefault();
    const cleanQuestion = question.trim();
    if (!cleanQuestion || !token || requestInFlight.current) return;

    requestInFlight.current = true;
    setIsAsking(true);
    setError('');
    try {
      const result = await readJson(await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/ask`), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ question: cleanQuestion }),
      }));
      setTurns((current) => [...current.slice(-3), { question: cleanQuestion, answer: result.answer }]);
      setQuestion('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      requestInFlight.current = false;
      setIsAsking(false);
    }
  }

  return <section className="mt-5 rounded-3xl border border-lime-200/15 bg-lime-200/[0.035] p-5 sm:p-6" aria-labelledby="ask-match-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Match assistant</p><h2 id="ask-match-heading" className="mt-1 text-xl font-bold">Ask Match</h2><p className="mt-1 text-xs text-white/60">Answers use saved match and ball data.</p></div>
      {!isReady && <span className="text-xs text-white/60">Checking account…</span>}
    </div>

    {turns.length > 0 && <ol className="mt-4 space-y-3" aria-live="polite">{turns.map((turn, index) => <li key={`${turn.question}-${index}`} className="rounded-2xl border border-white/[0.07] bg-black/15 p-3 sm:p-4"><p className="text-xs font-semibold text-lime-100">You asked: {turn.question}</p><p className="mt-2 text-sm leading-6 text-white/80">{turn.answer}</p></li>)}</ol>}
    {isAsking && <p className="mt-4 text-sm text-white/65" role="status">Checking the saved match data…</p>}
    {error && <p className="mt-4 rounded-xl border border-rose-300/15 bg-rose-300/[0.06] px-3 py-2.5 text-sm text-rose-200" role="alert">{error}</p>}
    {!turns.length && !isAsking && !error && <p className="mt-4 text-sm text-white/60">Try “Who is currently batting?” or ask about the saved score.</p>}

    <form onSubmit={askQuestion} className="mt-4 border-t border-white/[0.07] pt-4">
      {user ? <><label htmlFor="ask-match-question" className="sr-only">Ask a question about this match</label><div className="flex items-end gap-2"><textarea id="ask-match-question" aria-describedby="ask-match-help" rows={2} maxLength={300} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={handleAskMatchKeyDown} placeholder="Ask about the current innings…" className="chat-input min-h-12 flex-1 resize-none" /><button type="submit" disabled={!question.trim() || isAsking} aria-label={isAsking ? 'Asking about the match' : 'Ask Match'} className="min-h-12 shrink-0 rounded-xl bg-lime-300 px-4 text-sm font-bold text-[#102018] hover:bg-lime-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 disabled:cursor-not-allowed disabled:opacity-40">{isAsking ? 'Asking…' : 'Ask'}</button></div><p id="ask-match-help" className="mt-2 text-[10px] text-white/60">Enter asks · Shift+Enter adds a line · 300 characters max</p></> : <p className="text-center text-xs text-white/60"><a href="/login" className="text-lime-200 hover:text-lime-100">Log in</a> to ask about this match.</p>}
    </form>
  </section>;
}
