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

## Run

```bash
npm run dev
```

Or run the apps separately with `npm run dev:backend` and `npm run dev:frontend`. The frontend is at `http://localhost:5173` and the API is at `http://localhost:4000`.

Check API liveness at `http://localhost:4000/api/health`. It returns `{ "status": "ok" }`. The API starts even if MongoDB is unavailable so the liveness endpoint can still be checked; a database connection error is logged and does not claim the database is connected.

## Main files

- `package.json` — root development commands for running both apps.
- `.env.example` — names and local defaults for environment settings. Keep actual credentials in the ignored `.env` file.
- `.gitignore` — excludes dependencies, build output, logs, and environment files.
- `backend/src/app.js` — creates the Express app and mounts API routes.
- `backend/src/server.js` — loads environment settings, starts the API, and initiates MongoDB connection.
- `backend/src/config/database.js` — contains the Mongoose connection function.
- `backend/src/routes/health.js` — implements the liveness endpoint.
- `frontend/index.html` — browser document shell and page metadata.
- `frontend/src/main.jsx` — React entry point and global stylesheet import.
- `frontend/src/App.jsx` — landing page component.
- `frontend/src/styles.css` — Tailwind import and small global styles.
- `frontend/vite.config.js` — React/Tailwind plugins, dev server, and API proxy.
