import { Router } from 'express';
import { requireDatabase } from '../middleware/requireDatabase.js';
import { listBallsSince, listMatches } from '../services/matchService.js';
import predictionsRouter from './predictions.js';
import { readLeaderboard } from '../controllers/predictionController.js';
import { createChatRouter } from '../controllers/chatController.js';
import { createAskMatchRouter } from '../controllers/askMatchController.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRole } from '../middleware/authorizeRole.js';
import Match from '../models/Match.js';
import { createInningsSummaryRouter } from '../controllers/inningsSummaryController.js';

export function createMatchesRouter({ moderateChat, broadcastChatMessage, answerQuestion, simulateDelivery, summarizeInnings } = {}) {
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

  matchesRouter.post('/:id/simulate', authenticate, authorizeRole('admin'), async (request, response, next) => {
    try {
      if (!(await Match.exists({ matchId: request.params.id }))) {
        return response.status(404).json({ message: 'Match not found.' });
      }
      if (typeof simulateDelivery !== 'function') {
        return response.status(503).json({ message: 'Manual simulation is unavailable.' });
      }
      const ball = await simulateDelivery(request.params.id);
      if (!ball) {
        return response.status(409).json({ message: 'A delivery could not be simulated because the match is not live or a delivery is already in progress.' });
      }
      return response.status(201).json({ ball });
    } catch (error) {
      return next(error);
    }
  });

  matchesRouter.get('/:id/leaderboard', readLeaderboard);
  matchesRouter.use('/:id/summary', createInningsSummaryRouter({ getSummary: summarizeInnings }));
  matchesRouter.use('/:id/predictions', predictionsRouter);
  matchesRouter.use('/:id/chat', createChatRouter({ moderateChat, broadcastChatMessage }));
  matchesRouter.use('/:id/ask', createAskMatchRouter({ answerQuestion }));

  return matchesRouter;
}

export default createMatchesRouter();
