import express from 'express';
import authRouter from './routes/auth.js';
import adminRouter from './routes/admin.js';
import healthRouter from './routes/health.js';
import { createMatchesRouter } from './routes/matches.js';
import { createCorsMiddleware, getAllowedFrontendOrigins } from './config/origins.js';
import { createNewsRouter } from './controllers/newsController.js';

function logRequestError(error) {
  console.error('[api] request failed', {
    name: error?.name || 'Error',
    code: typeof error?.code === 'string' || typeof error?.code === 'number' ? error.code : undefined,
  });
}

export function createApp(dependencies = {}) {
  const app = express();

  app.use(createCorsMiddleware(dependencies.allowedOrigins || getAllowedFrontendOrigins()));
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/health', healthRouter);
  app.use('/api/news', createNewsRouter({ service: dependencies.newsService }));
  app.use('/api/matches', createMatchesRouter(dependencies));

  app.use((error, _request, response, _next) => {
    logRequestError(error);
    response.status(500).json({ message: 'Something went wrong. Please try again.' });
  });

  return app;
}

export default createApp();
