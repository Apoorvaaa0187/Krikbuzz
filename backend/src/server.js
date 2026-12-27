import dotenv from 'dotenv';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { connectToDatabase } from './config/database.js';
import { attachLiveFeed } from './services/liveFeed.js';
import { createSimulator, ensureDemoMatch } from './services/simulator.js';
import { createAiCommentary } from './services/aiCommentary.js';

// Load the project-root .env even when npm starts this app from /backend.
const envFilePath = fileURLToPath(new URL('../../.env', import.meta.url));
const envResult = dotenv.config({ path: envFilePath });
// An inherited but empty shell variable otherwise prevents dotenv from loading its file value.
if (!process.env.GEMINI_API_KEY?.trim() && envResult.parsed?.GEMINI_API_KEY?.trim()) {
  process.env.GEMINI_API_KEY = envResult.parsed.GEMINI_API_KEY.trim();
}

const port = Number(process.env.PORT) || 4000;
const server = createServer();
const liveFeed = attachLiveFeed(server);
const aiCommentary = createAiCommentary({ broadcastCommentary: liveFeed.broadcastCommentary });
const simulator = createSimulator({ broadcastBall: liveFeed.broadcastBall, onBallStored: aiCommentary.enqueue });
const app = createApp({
  broadcastChatMessage: liveFeed.broadcastChatMessage,
  simulateDelivery: (matchId) => simulator.tickOnce(matchId),
});
server.on('request', app);

server.listen(port, () => {
  console.log(`Krikbuzz Live API listening at http://localhost:${port}`);
  console.log(`[chat-moderation] Gemini key ${process.env.GEMINI_API_KEY?.trim() ? 'configured' : 'missing'}; model ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}`);
});

async function connectAndStartDemo() {
  while (true) {
    try {
      await connectToDatabase();
      await ensureDemoMatch();
      await aiCommentary.resumePending();
      simulator.start();
      console.log('Demo match simulator is running.');
      return;
    } catch (error) {
      console.error(`Demo match startup is waiting for MongoDB: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

void connectAndStartDemo();

function stopServer() {
  simulator.stop();
  void liveFeed.close();
  server.close(() => process.exit(0));
}

process.on('SIGINT', stopServer);
process.on('SIGTERM', stopServer);
