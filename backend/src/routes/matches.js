import { Router } from 'express';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { listBallsSince, listMatches } from '../services/matchService.js';

const matchesRouter = Router();
matchesRouter.use(requireDatabase);

matchesRouter.get('/', async (_request, response, next) => {
  try {
    response.json({ matches: await listMatches() });
  } catch (error) {
    next(error);
  }
});

matchesRouter.get('/:id/balls', async (request, response, next) => {
  const sinceText = request.query.since ?? '0';
  const since = Number(sinceText);
  if (!Number.isSafeInteger(since) || since < 0) {
    return response.status(400).json({ message: 'since must be a non-negative integer.' });
  }

  try {
    const balls = await listBallsSince(request.params.id, since);
    if (balls === null) return response.status(404).json({ message: 'Match not found.' });
    return response.json({ balls });
  } catch (error) {
    return next(error);
  }
});

export default matchesRouter;
