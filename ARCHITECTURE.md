# Krikbuzz Live Architecture

## System overview

```mermaid
flowchart LR
  Browser[React match centre]
  API[Express REST API]
  WS[WebSocket service: ws]
  Simulator[Demo match simulator]
  Prediction[Prediction and scoring service]
  Chat[Chat controller and Gemini moderation]
  Commentary[Async AI commentary worker]
  Ask[Ask Match controller]
  Gemini[Gemini API]
  Mongo[(MongoDB)]

  Browser -->|GET matches, balls, leaderboard| API
  Browser -->|POST prediction with Bearer JWT| API
  Browser -->|POST chat with Bearer JWT| API
  Browser -->|chat events| WS
  API --> Mongo
  Chat -->|moderate through Gemini before save| Gemini[Gemini API]
  Chat -->|persist accepted message and rate window| Mongo
  Chat -->|broadcast saved chat event| WS
  Simulator -->|enqueue after ball broadcast| Commentary
  Commentary -->|read stored ball and score| Mongo
  Commentary -->|save generated line| Mongo
  Commentary -->|commentary event| WS
  Browser -->|POST question with Bearer JWT| Ask
  Ask -->|build evidence from saved records| Mongo
  Ask --> Gemini
  Simulator -->|persist Ball first| Mongo
  Simulator -->|broadcast saved ball| WS
  WS -->|ordered ball messages| Browser
  Prediction -->|read deliveries, score pending entries| Mongo
  API --> Prediction
  API -->|match metadata and current window| Browser
```

The browser reads the initial match and delivery history over REST. It then opens `/ws` using its latest sequence number. The backend subscribes that socket to the match before querying replay history. Balls received during the query are buffered, replay is sent in sequence order, and buffered events are flushed afterward. The socket and REST API both read the same MongoDB delivery records. Chat uses a separate event shape and does not participate in ball sequence replay; it is buffered during initial ball replay and then delivered to subscribers of the same match.

## Backend modules

- `backend/src/server.js` creates the HTTP server, attaches the `ws` service, loads the project-root environment file, connects MongoDB, and starts the demo match simulator.
- `backend/src/app.js` mounts authentication, match, health, and admin routes.
- `backend/src/services/simulator.js` creates the `demo` match idempotently and runs a guarded three-second delivery loop.
- `backend/src/services/deliveryFactory.js` creates cricket outcomes and commentary.
- `backend/src/services/scoreboard.js` calculates innings totals and run rate from persisted balls.
- `backend/src/services/liveFeed.js` handles match subscriptions, replay, buffered live deliveries, and disconnect cleanup.
- `backend/src/controllers/chatController.js` checks the fan role, validates chat requests, and coordinates moderation, persistence, and broadcast.
- `backend/src/services/chatService.js` normalizes message text, atomically reserves a rolling rate-limit slot, writes chat records, and reads paginated history.
- `backend/src/services/geminiModeration.js` calls Gemini with an eight-second timeout. Missing credentials, provider errors, timeouts, or malformed classifications fail closed and log only safe diagnostic details.
- `backend/src/services/matchLock.js` serializes the simulator and prediction writes for one match within this Node process.
- `backend/src/services/predictionService.js` finds the next prediction window, scores completed overs, and builds leaderboard statistics.

## MongoDB models

| Model | Purpose | Important fields and indexes |
| --- | --- | --- |
| `User` | Existing M1 account and role | Name, normalized unique email, hidden password hash, `fan` or `admin` role |
| `Match` | Match identity and simulator state | Unique `matchId`, teams, status, current innings, next sequence, innings overs limit |
| `Ball` | One persisted delivery | Match id, increasing `seq`, innings, over, ball position, players, runs, extras, wickets, legality, commentary, AI commentary state, timestamp. Unique compound index on `(matchId, seq)`. |
| `Prediction` | A fan’s pick for one over | User id, match id, innings, over, selected bucket, actual bucket, points, pending/scored status, created time. Unique compound index on `(userId, matchId, innings, over)`. |
| `ChatMessage` | One accepted fan message | Match id, user id, display name, sanitized text, created time. Indexed by `(matchId, createdAt, _id)` for chronological history. |
| `ChatRateLimit` | Rolling send timestamps per fan | Unique user id, recent timestamps and update time. Updated atomically in MongoDB to enforce five messages per ten seconds across concurrent requests. |

`over` is one-based and `ball` is the next legal-ball position from 1 through 6. A wide or no-ball is still persisted with `legalDelivery: false` and the same position as the next legal delivery. Its `seq` is distinct, so it can lock an over without incrementing the scoreboard’s legal-ball count.

## API and WebSocket contracts

- `GET /api/matches` returns match metadata, calculated innings scoreboards, and the next prediction window.
- `GET /api/matches/:id/balls?since=<seq>` returns `{ "balls": [...] }`, ascending by sequence and strictly after `since`.
- `POST /api/matches/:id/predictions` requires a Bearer token belonging to a fan. Body: `{ "innings": 1, "over": 2, "bucket": "6-10" }`.
- `GET /api/matches/:id/predictions` requires a fan token and returns that fan’s recent predictions for the match.
- `GET /api/matches/:id/leaderboard` returns ranked users with points and prediction counts.
- `POST /api/matches/:id/chat` requires a fan Bearer token and accepts `{ "text": "What a great shot!" }`. It returns `{ "message": <saved message> }` after moderation and persistence.
- `GET /api/matches/:id/chat?limit=50` returns `{ "messages": [...], "nextCursor": ... }` in chronological order; pass the cursor’s `before` and `beforeId` values to fetch an older page.
- `GET /api/health` remains an exact liveness response and does not depend on MongoDB availability.
- `/ws?matchId=demo&since=0` sends `{ "type": "ball", "seq": <integer>, "ball": <persisted delivery> }` messages.
- The same WebSocket sends chat as `{ "type": "chat", "message": <persisted message> }`. Chat events have no `seq`, so ball reconnect cursors remain independent.
- `POST /api/matches/:id/ask` requires a Bearer token, accepts `{ "question": "Who is currently batting?" }`, and returns `{ "answer": "..." }`.
- A commentary update is `{ "type": "commentary", "matchId": "demo", "ballSeq": <ball sequence>, "commentary": "..." }`. It identifies a ball with `ballSeq` and does not advance the socket’s ball replay cursor.

## Fan chat lifecycle

1. The browser sends text with the signed-in fan’s Bearer token. The API trims the text, folds whitespace, removes control characters, rejects empty messages, and limits the result to 500 characters.
2. A MongoDB update pipeline atomically filters timestamps older than ten seconds and records a new send timestamp only when fewer than five remain. Concurrent requests for the same account therefore share the same server-side limit. A rejected moderation attempt also consumes a slot, reducing abusive retry bursts.
3. The backend asks Gemini to classify the message as abusive or not. The key comes only from `GEMINI_API_KEY` on the server. An eight-second timeout and strict JSON result are used. If Gemini is unavailable or its response cannot be interpreted, the API returns 503 and does not save or broadcast the message. An abusive classification returns 422.
4. For an allowed message, MongoDB creates a `ChatMessage` with the authenticated user id and name. Only after that write succeeds does the controller broadcast it. This makes the saved record the source of truth and prevents phantom messages.
5. The WebSocket service sends the chat event only to sockets subscribed to the message’s `matchId`. During a socket’s initial ball replay, chat events go into a separate buffer and flush after replay; chat does not change `lastSeq`. The frontend also merges live events and REST history by message id to avoid showing the same saved record twice.
6. `GET /api/matches/:id/chat` reads recent records from MongoDB and returns them oldest-to-newest. A cursor can request older messages without changing the WebSocket live stream.

## AI commentary and Ask Match

1. The simulator writes a ball with a factual fallback line and broadcasts the saved ball immediately. It queues commentary work in a microtask and does not await Gemini.
2. The commentary worker atomically changes that ball’s `aiCommentaryStatus` from `pending` to `generating`. A second worker or duplicate enqueue cannot claim the same ball.
3. It reads the persisted delivery, match teams, and innings totals through that ball sequence. Gemini receives only those facts and is instructed to produce one short line without adding names or statistics. The saved ball is updated before a separate commentary WebSocket event is broadcast.
4. On provider or parsing failure, the worker marks the ball `fallback`; the original delivery commentary remains stored and visible. At startup, interrupted `generating` rows return to `pending` and are queued again.
5. Ask Match authenticates the user and validates a question up to 300 characters. Its evidence is built from MongoDB match metadata, aggregate innings totals, the latest 80 persisted deliveries, leaderboard rows, and that user’s saved predictions. Gemini must return both a support decision and an answer; unsupported questions receive a fixed unavailable-information response. Provider failures return a generic 503 without raw provider details.

## Prediction lifecycle

1. The client derives the next possible over from the selected match and the latest delivery currently shown. The server independently checks the same window from the latest persisted ball in the match’s current innings.
2. A request must contain a positive integer innings and over and one of `0-5`, `6-10`, or `11+`. Only the current innings’ next upcoming over is open. A previously started over returns `409`; a future or invalid position returns `400`.
3. The simulator and prediction endpoint take the same per-match process lock. If the prediction write gets the lock first, it is saved before the delivery. If the simulator gets the lock first, it persists the delivery and the later prediction request sees that the over has started. MongoDB’s unique compound index is the final duplicate guard.
4. After each saved delivery, the simulator checks whether that over has six legal deliveries. Wides and no-balls count toward the actual run total, but not the six-legal-delivery threshold. It then sets the prediction’s `actualBucket` and points: 10 for an exact bucket, 3 for a neighboring bucket, otherwise 0.
5. When an innings ends early, predictions for an over with deliveries are scored using its partial total. A prediction for an over that never received a delivery is marked scored with zero points and no actual bucket. Updates only match `status: pending`, preventing double scoring.
6. At simulator start and before each new ball, completed pending predictions are reconciled from MongoDB. This recovers scoring if the process stopped after a delivery was saved but before its prediction result was written.

## Scaling note

The per-match lock coordinates operations inside one backend process, which fits the single-server demo simulator. If the service is later deployed with multiple backend processes, use a MongoDB transaction or a database-backed lease/lock to coordinate prediction writes with simulator deliveries across processes. The unique prediction index still prevents duplicate predictions across processes.
