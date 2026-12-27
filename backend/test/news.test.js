import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { createNewsService } from '../src/services/newsService.js';

const feedUrl = 'https://feeds.example.test/cricket.xml';
const items = [
  { title: 'Older headline', link: 'https://news.example.test/story/older', isoDate: '2026-12-24T08:00:00Z', contentSnippet: 'Older description.' },
  { title: 'Newest headline', link: 'https://news.example.test/story/newest', isoDate: '2026-12-25T08:00:00Z', contentSnippet: 'Newest description.', mediaThumbnail: [{ $: { url: 'https://images.example.test/thumb.jpg', width: '160', height: '90' } }], mediaContent: [{ $: { url: 'https://images.example.test/cricket-large.jpg', width: '1280', height: '720' } }] },
  { title: 'Duplicate URL', link: 'https://news.example.test/story/newest#top', isoDate: '2026-12-25T07:00:00Z' },
  { title: 'Unsafe link', link: 'http://news.example.test/story/insecure', isoDate: '2026-12-25T09:00:00Z' },
  { title: 'Missing publication time', link: 'https://news.example.test/story/no-date' },
];

function makeService({ feed = { title: 'BBC Sport', items }, now = () => Date.parse('2026-12-25T09:00:00Z'), logger = () => {} } = {}) {
  let fetchCount = 0;
  let fails = false;
  const service = createNewsService({
    feedUrl,
    fetchImpl: async () => {
      fetchCount += 1;
      if (fails) return { ok: false, status: 503 };
      return { ok: true, text: async () => '<rss><channel /></rss>' };
    },
    parseXml: async () => feed,
    refreshMs: 600_000,
    now,
    logger,
  });
  return { service, getFetchCount: () => fetchCount, failNext: () => { fails = true; } };
}

test('news service sorts newest first, sanitizes metadata, and deduplicates article URLs', async () => {
  const { service, getFetchCount } = makeService();
  const result = await service.getNews();
  assert.equal(getFetchCount(), 1);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].title, 'Newest headline');
  assert.equal(result.items[0].source, 'BBC Sport');
  assert.equal(result.items[0].description, 'Newest description.');
  assert.equal(result.items[0].imageUrl, 'https://images.example.test/cricket-large.jpg');
  assert.equal(result.stale, false);
  assert.equal(result.error, null);
});

test('RSS parser prefers a larger media content image over the thumbnail', async () => {
  const xml = '<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>BBC Sport</title><item><title>Clear image headline</title><link>https://news.example.test/story/clear</link><pubDate>Fri, 25 Dec 2026 08:00:00 GMT</pubDate><media:thumbnail url="https://images.example.test/small.jpg" width="160" height="90"/><media:content url="https://images.example.test/large.jpg" width="1280" height="720" medium="image"/></item></channel></rss>';
  const service = createNewsService({
    feedUrl,
    fetchImpl: async () => ({ ok: true, text: async () => xml }),
    now: () => Date.parse('2026-12-25T09:00:00Z'),
  });
  const result = await service.getNews();
  assert.equal(result.items[0].imageUrl, 'https://images.example.test/large.jpg');
});

test('news service caches successful data and keeps it with a stale flag when refresh fails', async () => {
  const logged = [];
  const { service, failNext } = makeService({ logger: (entry) => logged.push(entry) });
  const initial = await service.getNews();
  failNext();
  const stale = await service.getNews({ forceRefresh: true });
  assert.deepEqual(stale.items, initial.items);
  assert.equal(stale.lastSuccessfulRefresh, initial.lastSuccessfulRefresh);
  assert.equal(stale.stale, true);
  assert.equal(stale.error, 'source-unavailable');
  assert.equal(logged.length, 1);
  assert.equal(logged[0].event, 'cricket-news-refresh-failed');
});

test('news service coalesces cache reads until refresh is due', async () => {
  let clock = Date.parse('2026-12-25T09:00:00Z');
  const { service, getFetchCount } = makeService({ now: () => clock });
  await service.getNews();
  clock += 30_000;
  await service.getNews();
  assert.equal(getFetchCount(), 1);
  clock += 600_000;
  await service.getNews();
  assert.equal(getFetchCount(), 2);
});

test('GET /api/news returns metadata and manual refresh requests the provider', async () => {
  const requestedRefreshes = [];
  const httpServer = createServer(createApp({
    newsService: { getNews: async ({ forceRefresh }) => {
      requestedRefreshes.push(forceRefresh);
      return { items: [], lastSuccessfulRefresh: null, stale: false, error: null };
    } },
  }));
  httpServer.listen(0, '127.0.0.1');
  await new Promise((resolve) => httpServer.once('listening', resolve));
  try {
    const origin = `http://127.0.0.1:${httpServer.address().port}`;
    const ordinary = await fetch(`${origin}/api/news`);
    assert.equal(ordinary.status, 200);
    assert.equal(ordinary.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await ordinary.json(), { items: [], lastSuccessfulRefresh: null, stale: false, error: null });
    const forced = await fetch(`${origin}/api/news?refresh=1`);
    assert.equal(forced.status, 200);
    assert.deepEqual(requestedRefreshes, [false, true]);
  } finally {
    await new Promise((resolve, reject) => httpServer.close((error) => error ? reject(error) : resolve()));
  }
});
