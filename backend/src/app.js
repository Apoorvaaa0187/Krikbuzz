import express from 'express';
import authRouter from './routes/auth.js';
import adminRouter from './routes/admin.js';
import healthRouter from './routes/health.js';
import matchesRouter from './routes/matches.js';

const app = express();

app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/health', healthRouter);
app.use('/api/matches', matchesRouter);

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(500).json({ message: 'Something went wrong. Please try again.' });
});

export default app;
