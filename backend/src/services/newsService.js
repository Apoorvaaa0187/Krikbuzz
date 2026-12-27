import Parser from 'rss-parser';

const DEFAULT_FEED_URL = 'https://feeds.bbci.co.uk/sport/cricket/rss.xml';
const DEFAULT_REFRESH_MS = 10 * 60 * 1000;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const parser = new Parser({
  customFields: { item: [['media:content', 'mediaContent', { keepArray: true }], ['media:thumbnail', 'mediaThumbnail', { keepArray: true }]] },
  timeout: 8000,
});

function secureUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function plainText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
    .replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function bestImageUrl(item) {
  const values = [item.mediaContent, item.mediaThumbnail, item.enclosure]
    .flatMap((value) => value == null ? [] : Array.isArray(value) ? value : [value]);
  const candidates = values.map((value) => {
    const attributes = value?.$ || value || {};
    return {
      url: secureUrl(attributes.url || attributes.href),
      width: Number(attributes.width) || 0,
      height: Number(attributes.height) || 0,
    };
  }).filter((candidate) => candidate.url);
  candidates.sort((first, second) => second.width * second.height - first.width * first.height);
  return candidates[0]?.url || null;
}

function mapFeed(feed, feedUrl) {
  const source = plainText(feed.title, 80) || new URL(feedUrl).hostname;
  const seen = new Set();
  return (Array.isArray(feed.items) ? feed.items : []).map((item) => {
    const url = secureUrl(item.link);
    const title = plainText(item.title, 220);
    const published = new Date(item.isoDate || item.pubDate || '');
    if (!url || !title || Number.isNaN(published.getTime())) return null;
    const key = url.replace(/#.*$/, '').toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const imageUrl = bestImageUrl(item);
    const description = plainText(item.contentSnippet || item.summary || '', 280);
    return {
      title,
      description,
      url,
      source,
      publishedAt: published.toISOString(),
      ...(imageUrl ? { imageUrl } : {}),
    };
  }).filter(Boolean).sort((first, second) => new Date(second.publishedAt) - new Date(first.publishedAt)).slice(0, 40);
}

export function createNewsService({
  feedUrl = process.env.CRICKET_NEWS_RSS_URL || DEFAULT_FEED_URL,
  fetchImpl = globalThis.fetch,
  parseXml = (xml) => parser.parseString(xml),
  refreshMs = DEFAULT_REFRESH_MS,
  now = () => Date.now(),
  logger = (entry) => console.error(JSON.stringify(entry)),
} = {}) {
  let items = [];
  let lastSuccessfulRefresh = null;
  let lastAttempt = 0;
  let lastError = '';
  let refreshPromise = null;
  let timer = null;

  async function refresh() {
    if (refreshPromise) return refreshPromise;
    lastAttempt = now();
    refreshPromise = (async () => {
      try {
        if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');
        const response = await fetchImpl(feedUrl, {
          headers: { accept: 'application/rss+xml, application/xml, text/xml', 'user-agent': 'KrikbuzzLiveNews/1.0 (RSS reader)' },
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw Object.assign(new Error('RSS source returned an error'), { status: response.status });
        const xml = await response.text();
        if (Buffer.byteLength(xml, 'utf8') > MAX_FEED_BYTES) throw new Error('RSS source exceeded size limit');
        const feed = await parseXml(xml);
        const freshItems = mapFeed(feed, feedUrl);
        if (!freshItems.length) throw new Error('RSS source contained no valid articles');
        items = freshItems;
        lastSuccessfulRefresh = new Date(now()).toISOString();
        lastError = '';
      } catch (error) {
        lastError = 'source-unavailable';
        logger({ level: 'warn', event: 'cricket-news-refresh-failed', reason: error?.name || 'source-error', status: Number.isInteger(error?.status) ? error.status : undefined });
      } finally {
        refreshPromise = null;
      }
      return snapshot();
    })();
    return refreshPromise;
  }

  function snapshot() {
    const old = !lastSuccessfulRefresh || now() - new Date(lastSuccessfulRefresh).getTime() >= refreshMs;
    return {
      items: items.slice(),
      lastSuccessfulRefresh,
      stale: Boolean(lastError) || old,
      error: lastError || null,
    };
  }

  async function getNews({ forceRefresh = false } = {}) {
    const due = !lastAttempt || now() - lastAttempt >= refreshMs;
    if (forceRefresh || due) await refresh();
    return snapshot();
  }

  function start() {
    if (timer) return false;
    void refresh();
    timer = setInterval(() => { void refresh(); }, refreshMs);
    timer.unref?.();
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { getNews, refresh, start, stop };
}

export const newsService = createNewsService();
