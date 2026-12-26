import 'dotenv/config';
import app from './app.js';
import { connectToDatabase } from './config/database.js';

const port = Number(process.env.PORT) || 4000;

// Start the API so its liveness endpoint is available even if MongoDB is offline.
// Database connection errors are logged clearly; no successful DB state is implied.
app.listen(port, () => {
  console.log(`Krikbuzz Live API listening at http://localhost:${port}`);
});

connectToDatabase().catch((error) => {
  console.error(`MongoDB connection failed: ${error.message}`);
});
