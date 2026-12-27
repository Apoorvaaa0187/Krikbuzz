import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import Match from '../models/Match.js';
import { answerMatchQuestion } from '../services/askMatchService.js';

export const MAX_ASK_QUESTION_LENGTH = 300;

export function sanitizeQuestion(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function createAskMatchRouter({ answerQuestion = answerMatchQuestion } = {}) {
  const router = Router({ mergeParams: true });
  router.use(requireDatabase);
  router.post('/', authenticate, async (request, response, next) => {
    const question = sanitizeQuestion(request.body?.question);
    if (!question) return response.status(400).json({ message: 'Question cannot be empty.' });
    if ([...question].length > MAX_ASK_QUESTION_LENGTH) {
      return response.status(413).json({ message: `Questions must be ${MAX_ASK_QUESTION_LENGTH} characters or fewer.` });
    }

    try {
      const matchExists = await Match.exists({ matchId: request.params.id });
      if (!matchExists) return response.status(404).json({ message: 'Match not found.' });
      const result = await answerQuestion({ matchId: request.params.id, user: request.user, question });
      const answer = typeof result?.answer === 'string' && result.answer.trim()
        ? result.answer.trim()
        : 'That information is not available in the saved match data.';
      return response.json({ answer });
    } catch (error) {
      // Provider details are logged by the Gemini client. Never send them to the browser.
      if (!error?.reason) console.error('[ask-match] answer service failed', { reason: 'unexpected-answer-error' });
      return response.status(503).json({ message: 'Ask Match is temporarily unavailable. Please try again shortly.' });
    }
  });
  return router;
}
