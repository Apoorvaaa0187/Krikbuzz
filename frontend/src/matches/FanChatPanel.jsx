import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { handleChatKeyDown } from './chatKeyboard.js';
import { apiUrl } from '../api.js';

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Chat request failed.');
  return data;
}

export default function FanChatPanel({ matchId, messages, isLoading, error, onSendMessage }) {
  const { user, token, isReady } = useAuth();
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const sendingRef = useRef(false);
  const endOfMessages = useRef(null);
  const canChat = isReady && user?.role === 'fan';

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [messages.length]);

  async function sendMessage(event) {
    event.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || !canChat || sendingRef.current) return;
    sendingRef.current = true;
    setIsSending(true);
    setSendError('');
    try {
      const data = await readJson(await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/chat`), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: cleanText }),
      }));
      onSendMessage(data.message);
      setText('');
    } catch (requestError) {
      setSendError(requestError.message);
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  }

  return <section className="rounded-3xl border border-white/10 bg-white/[0.025]" aria-labelledby="fan-chat-heading">
    <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-5 sm:px-6"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-300">Fan zone</p><h2 id="fan-chat-heading" className="mt-1 text-xl font-bold">Fan Chat</h2></div><span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-white/60">{messages.length} messages</span></div>

    <div className="chat-message-list px-4 py-3 sm:px-5" role="log" aria-label="Fan chat messages" aria-live="polite" aria-relevant="additions">
      {isLoading && <div className="space-y-3 py-3" role="status"><div className="h-12 animate-pulse rounded-xl bg-white/[0.04]" /><div className="h-12 animate-pulse rounded-xl bg-white/[0.04]" /><p className="text-xs text-white/60">Loading chat history…</p></div>}
      {!isLoading && messages.length === 0 && <div className="grid min-h-28 place-items-center text-center"><div><p className="text-sm text-white/65">The fan zone is quiet.</p><p className="mt-1 text-xs text-white/65">Start the conversation.</p></div></div>}
      {!isLoading && messages.map((message) => <article key={message._id} className="chat-message-row"><div className="flex min-w-0 items-baseline justify-between gap-3"><strong className="truncate text-xs font-semibold text-lime-100">{message.userName}</strong><time className="shrink-0 text-[10px] text-white/65" dateTime={message.createdAt}>{formatTime(message.createdAt)}</time></div><p className="mt-1 break-words text-sm leading-5 text-white/75">{message.text}</p></article>)}
      <div ref={endOfMessages} />
    </div>

    {(error || sendError) && <p role="alert" className="mx-4 mb-3 rounded-xl border border-rose-300/15 bg-rose-300/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200 sm:mx-5">{sendError || error}</p>}
    <form onSubmit={sendMessage} className="border-t border-white/[0.07] p-4 sm:p-5">
      {canChat ? <><label htmlFor="fan-chat-text" className="sr-only">Write a chat message</label><div className="flex items-end gap-2"><textarea id="fan-chat-text" aria-describedby="fan-chat-help" rows={2} maxLength={500} value={text} onChange={(event) => setText(event.target.value)} onKeyDown={handleChatKeyDown} placeholder="Share a thought with the fans…" className="chat-input min-h-12 flex-1 resize-none" /><button type="submit" disabled={!text.trim() || isSending} className="grid size-12 shrink-0 place-items-center rounded-xl bg-lime-300 text-lg font-bold text-[#102018] hover:bg-lime-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime-200 disabled:cursor-not-allowed disabled:opacity-40" aria-label={isSending ? 'Sending chat message' : 'Send chat message'}>{isSending ? '…' : '↑'}</button></div><div id="fan-chat-help" className="mt-2 flex items-center justify-between text-[10px] text-white/60"><span>Enter sends · Shift+Enter adds a line</span><span aria-live="polite">{text.length}/500</span></div></> : <p className="text-center text-xs text-white/60">{!isReady ? 'Checking account…' : user ? 'Fan accounts can join the conversation.' : <><a className="text-lime-200 hover:text-lime-100" href="/login">Log in</a> to join the fan chat.</>}</p>}
    </form>
  </section>;
}

function formatTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}
