import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { apiUrl } from '../api.js';

export default function LatestNewsPage() {
  const { user, isReady, logout } = useAuth();
  const [news, setNews] = useState({ items: [], lastSuccessfulRefresh: null, stale: false, error: null });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [requestError, setRequestError] = useState('');
  const [visibleArticleCount, setVisibleArticleCount] = useState(8);

  const loadNews = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    setRequestError('');
    try {
      const response = await fetch(apiUrl(`/api/news${forceRefresh ? '?refresh=1' : ''}`), { cache: 'no-store' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || 'Latest cricket news is unavailable.');
      setNews(result);
      if (forceRefresh) setVisibleArticleCount(8);
    } catch (error) {
      setRequestError(error.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadNews(); }, [loadNews]);

  const [featured, ...articles] = news.items;
  return <main id="main-content" tabIndex={-1} className="news-page">
    <a className="skip-link" href="#main-content">Skip to cricket news</a>
    <header className="site-header news-header">
      <a href="/" className="brand-lockup" aria-label="Krikbuzz Live home"><span className="brand-mark" aria-hidden="true">K</span><span>Krikbuzz <span className="text-lime-300">Live</span></span></a>
      <nav aria-label="Main navigation" className="site-nav news-nav">
        <a href="/#scoreboard" className="nav-link">Live Match</a>
        <a href="/#match-insights" className="nav-link">Match Insights</a>
        <a href="/#fan-zone" className="nav-link">Fan Zone</a>
        <a href="/news" className="nav-link" aria-current="page">Latest News</a>
        {isReady && user ? <><a href="/dashboard" className="nav-link">My Account</a><button onClick={() => { logout(); window.location.assign('/'); }} className="nav-button">Log out</button></> : isReady && <a href="/login" className="nav-link">Log in</a>}
      </nav>
    </header>

    <div className="news-container">
      <section className="news-heading-row" aria-labelledby="latest-news-heading">
        <div><p className="eyebrow">Around the cricket world</p><h1 id="latest-news-heading">Latest Cricket News</h1><p>Recent headlines from BBC Sport Cricket. Follow each link to read the original story.</p></div>
        <button type="button" className="news-refresh-button" disabled={isRefreshing} onClick={() => void loadNews(true)}>{isRefreshing ? 'Refreshing…' : 'Refresh news'}</button>
      </section>

      {news.lastSuccessfulRefresh && <p className="news-freshness" role="status">Last successful update: <time dateTime={news.lastSuccessfulRefresh}>{formatTimestamp(news.lastSuccessfulRefresh)}</time>{news.stale && <span className="news-stale-tag"> · Showing cached stories; refresh is delayed</span>}</p>}
      {requestError && <p className="news-error" role="alert">{requestError}</p>}
      {news.error && <p className={news.items.length ? 'news-stale-notice' : 'news-error'} role={news.items.length ? 'status' : 'alert'}>{news.items.length ? 'The news source could not be refreshed. Previously loaded stories are still available.' : 'The news source is currently unavailable. Try refreshing in a little while.'}</p>}
      {isLoading && <div className="news-loading" role="status" aria-live="polite">Loading recent cricket headlines…</div>}
      {!isLoading && !requestError && !news.error && !featured && <section className="news-empty"><h2>No stories available</h2><p>The feed has not returned any recent articles yet.</p></section>}

      {featured && <>
        <a className="featured-news" href={featured.url} target="_blank" rel="noreferrer noopener" aria-label={`Read full story from ${featured.source}: ${featured.title}`}>
          {featured.imageUrl ? <img src={featured.imageUrl} alt="" fetchPriority="high" /> : <div className="news-image-placeholder" aria-hidden="true"><span>CRICKET · NEWS</span></div>}
          <div className="featured-news-copy"><span className="news-source-pill">{featured.source}</span><h2>{featured.title}</h2>{featured.description && <p>{featured.description}</p>}<div className="news-story-meta"><time dateTime={featured.publishedAt}>{relativeTime(featured.publishedAt)}</time><span>Read full story ↗</span></div></div>
        </a>

        <section className="news-section" aria-labelledby="more-news-heading">
          <div className="news-section-heading"><div><p className="eyebrow">From the feed</p><h2 id="more-news-heading">More cricket stories</h2></div><span>{news.items.length} articles</span></div>
          <div className="news-grid">{articles.slice(0, visibleArticleCount).map((article) => <NewsCard key={article.url} article={article} />)}</div>
          {articles.length > visibleArticleCount && <button type="button" className="news-more-button" onClick={() => setVisibleArticleCount((count) => count + 8)}>Show more stories <span aria-hidden="true">↓</span></button>}
        </section>
      </>}
      <footer className="news-footer">Headlines and excerpts are provided by BBC Sport Cricket. Article rights and full reporting remain with the publisher.</footer>
    </div>
  </main>;
}

function NewsCard({ article }) {
  return <article className="news-card">
    <a className="news-card-link" href={article.url} target="_blank" rel="noreferrer noopener" aria-label={`Read full story from ${article.source}: ${article.title}`}>
      {article.imageUrl ? <img className="news-card-image" src={article.imageUrl} alt="" loading="lazy" /> : <div className="news-card-placeholder" aria-hidden="true">CRICKET</div>}
      <div className="news-card-copy"><div className="news-card-meta"><span>{article.source}</span><time dateTime={article.publishedAt}>{relativeTime(article.publishedAt)}</time></div><h3>{article.title}</h3>{article.description && <p>{article.description}</p>}<span className="news-read-link">Read full story <span aria-hidden="true">↗</span></span></div>
    </a>
  </article>;
}

function relativeTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Publication time unavailable';
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const options = seconds > -3600 && seconds < 3600 ? ['minute', 60] : seconds > -86400 && seconds <= -3600 ? ['hour', 3600] : ['day', 86400];
  const amount = Math.round(seconds / options[1]);
  return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(amount, options[0]);
}

function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'time unavailable';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
