# Krikbuzz Live

A starter project for the Krikbuzz Live cricket match centre. The frontend and backend live in separate folders and can be run independently or together.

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

## Authentication

- `POST /api/auth/signup` accepts `{ "name", "email", "password" }`, creates a fan account, and returns `{ "token", "user" }`.
- `POST /api/auth/login` accepts `{ "email", "password" }` and returns `{ "token", "user" }`.
- `GET /api/auth/me` requires `Authorization: Bearer <token>` and returns the current public user.
- `GET /api/admin` requires a valid token and the `admin` role. Public signup always creates a `fan`; promote an account only through a trusted database/admin operation.

Passwords are hashed with bcryptjs (the bcrypt password hashing algorithm). Password hashes are excluded from regular Mongoose queries and from API responses. Tokens expire after seven days. The frontend stores the token in local storage and validates it with `/api/auth/me` when the app loads.

Run all backend integration tests with `npm test --prefix backend`. They start a temporary MongoDB server, so the tests exercise real Mongoose persistence without needing a running local MongoDB instance. The first run downloads the MongoDB 7.0.5 test binary into the ignored `backend/.cache` folder. The live simulator in a regular app run still requires the configured MongoDB connection.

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
- `backend/src/routes/matches.js` — provides match list and ball replay REST endpoints.
- `backend/src/controllers/authController.js` — validates credentials, hashes passwords, and handles signup/login.
- `backend/src/middleware/authenticate.js` — checks Bearer tokens and loads the user.
- `backend/src/middleware/authorizeRole.js` — enforces server-side role access.
- `backend/src/routes/auth.js` and `backend/src/routes/admin.js` — define authentication and protected routes.
- `backend/test/auth.test.js` — integration coverage for auth, role checks, and health.
- `frontend/index.html` — browser document shell and page metadata.
- `frontend/src/main.jsx` — React entry point and global stylesheet import.
- `frontend/src/App.jsx` — live match centre route and the existing account dashboard/auth pages.
- `frontend/src/matches/LiveMatchCentre.jsx` — real scoreboard, commentary feed, connection status, and reconnecting browser client.
- `frontend/src/auth/AuthContext.jsx` — login session, token validation, and logout.
- `frontend/src/auth/AuthPage.jsx` — responsive signup and login form with API errors.
- `frontend/src/styles.css` — Tailwind import and small global styles.
- `frontend/vite.config.js` — React/Tailwind plugins, dev server, and API proxy.
