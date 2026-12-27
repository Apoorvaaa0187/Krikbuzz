# Krikbuzz Live

A simulator-driven full-stack cricket match centre. React/Vite serves the responsive fan experience, Express and MongoDB persist the match, and standard `ws` WebSockets stream deliveries, chat, and AI commentary.

## Requirements

- Node.js 20 or newer
- npm
- MongoDB, local or hosted

## Setup

```bash
npm install
npm install --prefix backend
npm install --prefix frontend
```

Copy `.env.example` to `.env` and set `MONGODB_URI` to your MongoDB connection string. `PORT` defaults to `4000`. The frontend proxy defaults to `http://localhost:4000`; change `VITE_API_BASE_URL` if the API runs elsewhere.

Set `JWT_SECRET` to a long random value before using authentication. For example, generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Never commit `.env` or share the secret.

Fan chat uses Gemini for moderation. Set `GEMINI_API_KEY` to a Google AI Studio API key in `.env`; `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. The server makes a moderation request with an eight-second timeout before saving. If the key is missing, the request times out, or Gemini returns an invalid result, chat fails closed with HTTP 503 and no message is saved. The key stays on the backend and is never sent to the browser. Safe backend logs identify missing configuration, timeouts, network failures, and provider HTTP status without logging credentials or response bodies.

Environment variable names: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `FRONTEND_ORIGINS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_API_BASE_URL`, `CRICKET_NEWS_RSS_URL`, and `VITE_API_BASE_URL`. Only the backend reads Gemini credentials. `.env.example` contains placeholders and local defaults, not working credentials.

## Run

```bash
npm run dev
```

Or run the apps separately with `npm run dev:backend` and `npm run dev:frontend`. The frontend is at `http://localhost:5173` and the API is at `http://localhost:4000`.

Check API liveness at `http://localhost:4000/api/health`. It returns `{ "status": "ok" }`. The API starts even if MongoDB is unavailable so the liveness endpoint can still be checked; a database connection error is logged and does not claim the database is connected.

## Live match feed

After MongoDB connects, the backend creates the persistent `demo` match if needed and starts one simulator loop. It saves each delivery to MongoDB before broadcasting it. The loop resumes from the match's next sequence value when the backend restarts. The match has at most two innings: finishing the first moves to innings two; finishing the second marks the match `COMPLETE` and stops delivery generation. `over` and `ball` identify the legal-ball position. Wides and no-balls keep that position for the repeated legal ball, while `deliveryInOver` identifies their distinct physical order. They do not advance legal balls or scoreboard overs.

If an older demo record has an invalid `currentInnings` such as 59, startup repairs only the match's current innings/status from saved innings 1 and 2. It does not delete or rewrite balls, accounts, predictions, or chat. Historical balls outside innings 1 and 2 remain in MongoDB/replay history, but are omitted from the scoreboard and match-centre innings display.

- `GET /api/matches` returns match metadata and calculated innings scoreboards.
- `GET /api/matches/:id/balls?since=<seq>` returns `{ "balls": [...] }` in increasing sequence order, with only balls after `since` (defaults to `0`).
- `GET /api/health` remains a database-independent liveness check.
- `ws://localhost:4000/ws?matchId=demo&since=0` streams JSON `{ "type": "ball", "seq": 1, "ball": { ... } }` messages.

On WebSocket connect, the backend subscribes the client first, loads saved history after `since`, sends that history in order, and then flushes live events buffered while history loaded. The browser reconnects with its latest sequence, so it can request missed deliveries without duplicates. The match centre uses the REST API for initial score/history and the WebSocket for subsequent updates.

The admin-only `POST /api/matches/:id/simulate` endpoint manually requests one delivery through the same persisted simulator path. It requires an admin Bearer token and returns `{ "ball": ... }` with HTTP 201 when a delivery is created. It returns 401/403 for missing or insufficient credentials, 404 for an unknown match, and 409 if the match is not live or a simulator tick is already in progress. The autonomous `demo` loop remains enabled independently.

## Predictions and leaderboard

- `POST /api/matches/:id/predictions` requires a fan Bearer token and accepts `{ "innings": 1, "over": 2, "bucket": "6-10" }`. The only buckets are `0-5`, `6-10`, and `11+`.
- `GET /api/matches/:id/predictions` requires a fan Bearer token and returns that fan’s recent picks and results.
- `GET /api/matches/:id/leaderboard` returns ranked users with total points and prediction statistics.

A fan can predict only the next upcoming over and only once per match/innings/over. The server checks the latest persisted delivery in the current innings; even a wide or no-ball locks that over. A unique MongoDB index prevents duplicate picks. Once six legal deliveries complete the over, its total runs (including extras) determine the actual bucket. Exact picks earn 10 points, adjacent buckets earn 3, and other picks earn 0. If the innings ends during an over, that partial over is scored; a predicted over with no deliveries is marked scored for zero points. See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, model details, and lifecycle.

## Fan chat

- `GET /api/matches/:id/chat?limit=50` returns recent saved chat messages in chronological order. `limit` can be 1–100; older pages can be requested with the returned `nextCursor` (`before` and `beforeId`).
- `POST /api/matches/:id/chat` requires a fan Bearer token and accepts `{ "text": "What a great shot!" }`. Text is normalized and limited to 500 characters. Empty messages return 400, oversized messages 413, abusive content 422, moderation outages 503, and rate-limited users 429.
- Each fan can submit at most five messages in a rolling ten-second window. MongoDB atomically enforces this limit across concurrent requests.
- The existing `/ws?matchId=demo&since=0` endpoint continues to send ball events as `{ "type": "ball", "seq": 1, "ball": { ... } }`. Saved chat is sent separately as `{ "type": "chat", "message": { ... } }`; chat does not use a ball sequence number. A message is broadcast only after MongoDB confirms the save, and only to sockets subscribed to that match.

The Fan Zone displays chronological history, live WebSocket updates, and server errors such as moderation rejection or the rate limit. REST history loads independently of the socket connection, so it remains available during reconnects. See [ARCHITECTURE.md](ARCHITECTURE.md) for the event flow.

## AI commentary and Ask Match

- Each simulator ball is first stored with its factual fallback commentary and broadcast immediately. A background worker then asks Gemini for a short line using only that saved delivery and its persisted innings score context. Successful commentary replaces the ball’s `commentary` field and is saved before a separate WebSocket `{ "type": "commentary", "matchId": "demo", "ballSeq": 12, "commentary": "..." }` event is broadcast. The event does not advance ball replay sequence state.
- Commentary generation is asynchronous, uses an atomic status on the ball to avoid duplicate work, and resumes interrupted pending work after a backend restart. If Gemini fails, the original fallback stays in MongoDB and continues to display.
- `POST /api/matches/:id/ask` requires a valid Bearer token and accepts `{ "question": "Who is currently batting?" }`. It returns `{ "answer": "..." }`; questions are limited to 300 characters. Answers use saved match metadata, computed scoreboard totals, recent persisted deliveries, leaderboard data, and the signed-in user’s predictions. If those records cannot support an answer, Ask Match says that the information is unavailable.
- `GEMINI_API_KEY` and `GEMINI_MODEL` are shared by moderation, commentary, and Ask Match. Keep the key in the ignored project-root `.env`; never put it in `.env.example` or frontend variables. Moderation and commentary use an eight-second timeout; Ask Match uses twelve seconds. Gemini errors are logged with safe reason/status details, while the API returns a generic error without provider details.

## Latest cricket news

The `/news` page displays recent BBC Sport Cricket headlines and short RSS excerpts, with links to the publisher’s article. It does not scrape article pages or reproduce full stories. The official BBC developer feed listing identifies the cricket RSS feed: [BBC Sport feeds](https://support.bbc.co.uk/platform/feeds/SportFeeds.htm).

- `GET /api/news` returns `{ "items": [...], "lastSuccessfulRefresh": "...", "stale": false, "error": null }`. Each item contains `title`, `description`, `url`, `source`, `publishedAt`, and optional `imageUrl`.
- `GET /api/news?refresh=1` asks the backend to refresh immediately. The cache otherwise refreshes every ten minutes and is shared across requests in the backend process.
- When the feed is unreachable, existing cached stories remain visible with `stale: true` and `error: "source-unavailable"`. If there is no successful cache yet, the page shows an unavailable state instead of inventing headlines.
- `CRICKET_NEWS_RSS_URL` defaults to `https://feeds.bbci.co.uk/sport/cricket/rss.xml`. Set it only to a trusted RSS feed URL. The frontend never calls the publisher directly.

## Authentication

- `POST /api/auth/signup` accepts `{ "name", "email", "password" }`, creates a fan account, and returns `{ "token", "user" }`.
- `POST /api/auth/login` accepts `{ "email", "password" }` and returns `{ "token", "user" }`.
- `GET /api/auth/me` requires `Authorization: Bearer <token>` and returns the current public user.
- `GET /api/admin` requires a valid token and the `admin` role. Public signup always creates a `fan`; promote an account only through a trusted database/admin operation.

Passwords are hashed with bcryptjs (the bcrypt password hashing algorithm). Password hashes are excluded from regular Mongoose queries and from API responses. Tokens expire after seven days. The frontend stores the token in local storage and validates it with `/api/auth/me` when the app loads.

## API contract summary

| Method and path | Access | Successful response |
| --- | --- | --- |
| `GET /api/health` | Public; database-independent | Exactly `{ "status": "ok" }` |
| `GET /api/news[?refresh=1]` | Public | `{ "items": [...], "lastSuccessfulRefresh", "stale", "error" }` |
| `POST /api/auth/signup` | Public | HTTP 201 `{ "token", "user" }`; role is always `fan` |
| `POST /api/auth/login` | Public | HTTP 200 `{ "token", "user" }` |
| `GET /api/matches` | Public | `{ "matches": [...] }` with persisted scoreboard values |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ "balls": [...] }`, ascending `seq` and `seq > since` |
| `GET /ws?matchId=<id>&since=<seq>` | Public WebSocket | Ordered `{ "type": "ball", "seq", "ball" }`; separate `chat` and `commentary` events have no ball `seq` |
| `POST /api/matches/:id/predictions` | Fan Bearer token | HTTP 201 `{ "prediction": ... }`; duplicate/locked pick is 409 |
| `GET /api/matches/:id/leaderboard` | Public | `{ "leaderboard": [...] }` |
| `POST /api/matches/:id/chat` | Fan Bearer token | HTTP 201 `{ "message": ... }`; abusive is 422, rate limit is 429, moderation outage is 503 |
| `POST /api/matches/:id/ask` | Any authenticated user | HTTP 200 `{ "answer": "..." }`; Gemini outage is 503 |
| `POST /api/matches/:id/simulate` | Admin Bearer token | HTTP 201 `{ "ball": ... }` |

Validation errors use 400 (or 413 for oversized chat/question bodies), unknown matches use 404, missing/invalid credentials use 401, insufficient roles use 403, and duplicate/locked/conflicting writes use 409. The server never accepts `role: "admin"` from public signup.

Run all backend integration tests with `npm test --prefix backend`. They start a temporary MongoDB server, so the tests exercise real Mongoose persistence without needing a running local MongoDB instance. The first run downloads the MongoDB 7.0.5 test binary into the ignored `backend/.cache` folder. The live simulator in a regular app run still requires the configured MongoDB connection.

Run all checks with `npm test --prefix backend`, `npm test --prefix frontend`, and `npm run build --prefix frontend`. No lint script is currently configured in either package.

## Main files

- `package.json` — root development commands for running both apps.
- `.env.example` — names and local defaults for environment settings. Keep actual credentials in the ignored `.env` file.
- `.gitignore` — excludes dependencies, build output, logs, and environment files.
- `backend/src/app.js` — creates the Express app and mounts API routes.
- `backend/src/server.js` — loads environment settings, starts the API, and initiates MongoDB connection.
- `backend/src/config/database.js` — contains the Mongoose connection function.
- `backend/src/routes/health.js` — implements the liveness endpoint.
- `backend/src/models/User.js` — stores users, password hashes, and the fan/admin role.
- `backend/src/models/Match.js` and `backend/src/models/Ball.js` — store match configuration and each delivery.
- `backend/src/services/simulator.js` — creates the persistent demo match and stores simulated deliveries.
- `backend/src/services/deliveryFactory.js` — creates realistic cricket delivery outcomes and commentary.
- `backend/src/services/scoreboard.js` — calculates runs, wickets, legal balls, overs, and run rate.
- `backend/src/services/liveFeed.js` — serves `/ws`, sequences replay before buffered live updates, and cleans up subscriptions.
- `backend/src/models/ChatMessage.js` and `backend/src/models/ChatRateLimit.js` — persist chat messages and atomic rolling-window rate-limit state.
- `backend/src/controllers/chatController.js` and `backend/src/services/chatService.js` — validate chat requests, enforce fan access and rate limits, save messages, and paginate history.
- `backend/src/services/geminiModeration.js` — calls Gemini with a short timeout and fails closed when moderation is unavailable.
- `backend/src/services/geminiClient.js` — shared Gemini `generateContent` client for moderation, commentary, and Ask Match, with safe provider diagnostics.
- `backend/src/services/newsService.js` — reads BBC Sport Cricket RSS, sanitizes and sorts headline metadata, and keeps a ten-minute cache with stale fallback.
- `backend/src/controllers/newsController.js` — serves cached news and explicit refresh requests through `GET /api/news`.
- `frontend/src/news/LatestNewsPage.jsx` — renders the responsive headlines page with source links, refresh, and feed status.
- `backend/src/services/aiCommentary.js` — asynchronously claims stored balls, persists generated commentary or keeps the fallback, and broadcasts updates.
- `backend/src/services/askMatchService.js` and `backend/src/controllers/askMatchController.js` — build a bounded MongoDB evidence snapshot and serve authenticated Ask Match questions.
- `backend/src/routes/matches.js` — provides match list and ball replay REST endpoints.
- `backend/src/models/Prediction.js` — stores a unique fan prediction and scoring result.
- `backend/src/services/predictionService.js` — finds the next open over, scores picks, and ranks leaderboard entries.
- `backend/src/services/matchLock.js` — serializes prediction submissions against simulator deliveries per match.
- `backend/src/controllers/predictionController.js` and `backend/src/routes/predictions.js` — implement prediction and leaderboard endpoints.
- `backend/test/matches.test.js` — integration tests for simulator, feed, predictions, scoring, and leaderboard.
- `backend/src/controllers/authController.js` — validates credentials, hashes passwords, and handles signup/login.
- `backend/src/middleware/authenticate.js` — checks Bearer tokens and loads the user.
- `backend/src/middleware/authorizeRole.js` — enforces server-side role access.
- `backend/src/routes/auth.js` and `backend/src/routes/admin.js` — define authentication and protected routes.
- `backend/test/auth.test.js` — integration coverage for auth, role checks, and health.
- `frontend/index.html` — browser document shell and page metadata.
- `frontend/src/main.jsx` — React entry point and global stylesheet import.
- `frontend/src/App.jsx` — live match centre route and the existing account dashboard/auth pages.
- `frontend/src/matches/LiveMatchCentre.jsx` — real scoreboard, commentary feed, connection status, and reconnecting browser client.
- `frontend/src/matches/analytics.js` and `MatchAnalytics.jsx` — deterministic momentum and over DNA from the same stored ball history and live persisted ball events.
- `frontend/src/matches/FanChatPanel.jsx` — accessible Fan Zone chat input, history, and request error display.
- `frontend/src/matches/chatKeyboard.js` and `frontend/test/chatKeyboard.test.js` — Enter/Shift+Enter behavior and its small Node test suite.
- `frontend/src/matches/AskMatchPanel.jsx` — accessible authenticated question form and concise answer history.
- `frontend/src/auth/AuthContext.jsx` — login session, token validation, and logout.
- `frontend/src/auth/AuthPage.jsx` — responsive signup and login form with API errors.
- `frontend/src/styles.css` — Tailwind import and small global styles.
- `frontend/vite.config.js` — React/Tailwind plugins, dev server, and API proxy.

## Live analytics and notifications

The live match centre derives momentum and Over DNA from the ordered ball records returned by `GET /api/matches/:id/balls`, then appends only newer persisted ball events from `/ws`. Refresh loads the same database records and reconstructs the views. Momentum is a deterministic recent-delivery index, not a win probability. The last 12 deliveries are scored as `runs including extras × 1.5 + boundary bonus 3 + extra runs × 0.5 − wickets × 12 − legal dot penalty 1.5`; the average event impact is scaled around 50 and clamped to 0–100. The graph shows the rolling score for the most recent 60 deliveries. Direction changes only when the index moves by more than two points.

Over DNA groups deliveries by innings and over. Runs include all extras. Legal-ball count and dots use `legalDelivery`, so wides and no-balls remain visible in the over and run distribution but do not consume a legal-ball slot. Completed overs appear in the recent timeline; the active partial over is shown separately. Each saved wicket creates one in-app notification, and the innings-complete notification is emitted when the first saved ball of the next innings arrives. Reconnect replay is sequence-deduplicated before notification handling.

When a later innings begins, signed-in users can request an AI recap for a completed innings. The server composes the prompt from stored deliveries and computed totals, stores the result by match and innings, and reuses it when the source sequence has not changed. Score totals shown next to the narrative come directly from MongoDB. If Gemini is unavailable or returns unsafe numeric claims, the API returns a safe 503 rather than fabricating an AI recap.

The production frontend registers a service worker that caches only same-origin static assets under `/assets/`, `/icons/`, and the web manifest. It deliberately excludes `/api/`, `/ws`, and page navigations, so authenticated API responses are never cached.

## Production deployment (Vercel + Render + MongoDB Atlas)

1. **MongoDB Atlas:** create a database and a least-privilege application user. Add Render’s outbound IP ranges to the Atlas Network Access allow-list, then copy the SRV connection URI. Keep the database password in Render environment settings, not Git.
2. **Render:** create a Blueprint from this repository using `render.yaml`. Set `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, and `FRONTEND_ORIGINS` in the Render service settings. Use the exact deployed Vercel origin in `FRONTEND_ORIGINS` (comma-separated if multiple origins are required). Render supplies `PORT`; the backend listens on it. The health check is `/api/health`; WebSockets use `wss://<render-service>/ws`.
3. **Vercel:** import the repository with the repository root as the project root so `vercel.json` is used. Set `VITE_API_BASE_URL` to the deployed Render service origin, such as `https://krikbuzz-live-api.onrender.com` (no `/api` suffix), and deploy. Vite embeds this value at build time; redeploy after changing it.
4. **Allow the frontend:** add the exact Vercel production origin (and any chosen preview origin) to Render’s `FRONTEND_ORIGINS`, then redeploy the backend. The API and WebSocket service both reject browser origins outside this list. Local development defaults allow `http://localhost:5173` and `http://127.0.0.1:5173`.
5. **Verify:** visit the Render `/api/health` URL; sign up and log in from Vercel; confirm `/api/auth/me`, live ball events, and `wss` in browser DevTools. Check Render logs for MongoDB connectivity and simulator startup. A successful deploy cannot be claimed until those checks pass in the deployed services.

Gemini uses `GEMINI_MODEL` and `GEMINI_API_BASE_URL`; the default API base is Google’s Gemini v1beta endpoint. Provider quota errors such as HTTP 429 are not bypassed. Moderation remains fail-closed, and commentary/Ask Match/summary report safe unavailable states when the configured provider cannot respond.

## Additional endpoint

- `GET /api/matches/:id/summary?innings=1` requires a Bearer token and returns a persisted AI recap for a completed innings. It returns 400 for an invalid innings number, 401 for missing/invalid auth, 404 when there are no saved deliveries, 409 while the innings is still active, and 503 when Gemini cannot provide a safe recap.

## Deployment configuration files

- `render.yaml` defines the Node backend service, build/start commands, health check, and environment variable names. Values marked `sync: false` must be entered in Render’s dashboard.
- `vercel.json` builds `frontend/dist` and rewrites client routes such as `/dashboard` to the SPA entry point.
- `frontend/public/manifest.webmanifest`, `frontend/public/sw.js`, and `frontend/public/icons/krikbuzz-icon.svg` provide install metadata and static-only caching.
