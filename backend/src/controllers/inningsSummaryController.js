import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { getOrGenerateInningsSummary } from '../services/inningsSummaryService.js';

export function createInningsSummaryRouter({ getSummary = getOrGenerateInningsSummary } = {}) {
  const router = Router({ mergeParams: true });
  router.get('/', authenticate, async (request, response, next) => {
    const innings = Number(request.query.innings);
    if (!Number.isSafeInteger(innings) || innings < 1) {
      return response.status(400).json({ message: 'innings must be a positive integer.' });
    }
    try {
      const result = await getSummary(request.params.id, innings);
      if (!result) return response.status(404).json({ message: 'No saved deliveries exist for that innings.' });
      if (result.locked) return response.status(409).json({ message: 'An innings summary is available after the innings is complete.' });
      return response.json({ summary: result.summary });
    } catch (error) {
      if (!error?.reason) console.error('[innings-summary] generation failed', { reason: error?.code || error?.name || 'summary-error' });
      return response.status(503).json({ message: 'The innings summary is temporarily unavailable. Please try again shortly.' });
    }
  });
  return router;
}
