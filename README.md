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

Environment variable names: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `VITE_API_BASE_URL`. Only the backend reads Gemini credentials. `.env.example` contains placeholders, not working credentials.

## Run

```bash
npm run dev
```

Or run the apps separately with `npm run dev:backend` and `npm run dev:frontend`. The frontend is at `http://localhost:5173` and the API is at `http://localhost:4000`.

Check API liveness at `http://localhost:4000/api/health`. It returns `{ "status": "ok" }`. The API starts even if MongoDB is unavailable so the liveness endpoint can still be checked; a database connection error is logged and does not claim the database is connected.

## Live match feed

After MongoDB connects, the backend creates the persistent `demo` match if needed and starts one simulator loop. It saves each delivery to MongoDB before broadcasting it. The loop resumes from the match's next sequence value when the backend restarts. Deliveries carry a per-match increasing `seq`; `over` and `ball` identify the current legal-ball position, so wides and no-balls can share the next legal ball's display number.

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
- `frontend/src/matches/FanChatPanel.jsx` — accessible Fan Zone chat input, history, and request error display.
- `frontend/src/matches/chatKeyboard.js` and `frontend/test/chatKeyboard.test.js` — Enter/Shift+Enter behavior and its small Node test suite.
- `frontend/src/matches/AskMatchPanel.jsx` — accessible authenticated question form and concise answer history.
- `frontend/src/auth/AuthContext.jsx` — login session, token validation, and logout.
- `frontend/src/auth/AuthPage.jsx` — responsive signup and login form with API errors.
- `frontend/src/styles.css` — Tailwind import and small global styles.
- `frontend/vite.config.js` — React/Tailwind plugins, dev server, and API proxy.
