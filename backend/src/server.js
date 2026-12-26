import dotenv from 'dotenv';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import app from './app.js';
import { connectToDatabase } from './config/database.js';
import { attachLiveFeed } from './services/liveFeed.js';
import { createSimulator, ensureDemoMatch } from './services/simulator.js';

// Load the project-root .env even when npm starts this app from /backend.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const port = Number(process.env.PORT) || 4000;
const server = createServer(app);
const liveFeed = attachLiveFeed(server);
const simulator = createSimulator({ broadcastBall: liveFeed.broadcastBall });

server.listen(port, () => {
  console.log(`Krikbuzz Live API listening at http://localhost:${port}`);
});

async function connectAndStartDemo() {
  while (true) {
    try {
      await connectToDatabase();
      await ensureDemoMatch();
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
