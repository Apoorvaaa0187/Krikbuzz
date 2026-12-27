import dotenv from 'dotenv';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { connectToDatabase } from './config/database.js';
import { attachLiveFeed } from './services/liveFeed.js';
import { createSimulator, ensureDemoMatch } from './services/simulator.js';
import { createAiCommentary } from './services/aiCommentary.js';
import { getAllowedFrontendOrigins } from './config/origins.js';
import mongoose from 'mongoose';
import { newsService } from './services/newsService.js';

// Load the project-root .env even when npm starts this app from /backend.
const envFilePath = fileURLToPath(new URL('../../.env', import.meta.url));
const envResult = dotenv.config({ path: envFilePath });
// An inherited but empty shell variable otherwise prevents dotenv from loading its file value.
if (!process.env.GEMINI_API_KEY?.trim() && envResult.parsed?.GEMINI_API_KEY?.trim()) {
  process.env.GEMINI_API_KEY = envResult.parsed.GEMINI_API_KEY.trim();
}

const port = Number(process.env.PORT) || 4000;
const server = createServer();
const allowedOrigins = getAllowedFrontendOrigins();
const liveFeed = attachLiveFeed(server, { allowedOrigins });
const aiCommentary = createAiCommentary({ broadcastCommentary: liveFeed.broadcastCommentary });
const simulator = createSimulator({ broadcastBall: liveFeed.broadcastBall, onBallStored: aiCommentary.enqueue });
const app = createApp({
  broadcastChatMessage: liveFeed.broadcastChatMessage,
  allowedOrigins,
  newsService,
  simulateDelivery: (matchId) => simulator.tickOnce(matchId),
});
server.on('request', app);

server.listen(port, () => {
  console.log(JSON.stringify({ level: 'info', event: 'api-listening', port }));
  console.log(JSON.stringify({ level: 'info', event: 'gemini-configuration', keyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()), model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite' }));
  newsService.start();
});

async function connectAndStartDemo() {
  while (true) {
    try {
      await connectToDatabase();
      await ensureDemoMatch();
      await aiCommentary.resumePending();
      simulator.start();
      console.log(JSON.stringify({ level: 'info', event: 'demo-simulator-running', matchId: 'demo' }));
      return;
    } catch (error) {
      console.error(JSON.stringify({ level: 'error', event: 'database-startup-retry', reason: error?.code || error?.name || 'connection-error' }));
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

void connectAndStartDemo();

let stopping = false;
async function stopServer(signal) {
  if (stopping) return;
  stopping = true;
  console.log(JSON.stringify({ level: 'info', event: 'shutdown-started', signal }));
  simulator.stop();
  newsService.stop();
  await liveFeed.close();
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  process.exit(0);
}

process.on('SIGINT', () => { void stopServer('SIGINT'); });
process.on('SIGTERM', () => { void stopServer('SIGTERM'); });
