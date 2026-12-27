import { authorizeRole } from '../middleware/authorizeRole.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireDatabase } from '../middleware/requireDatabase.js';
import {
  MAX_CHAT_LENGTH,
  createChatMessage,
  findMatch,
  listChatMessages,
  reserveChatRateSlot,
  sanitizeChatText,
} from '../services/chatService.js';
import { moderateChatText } from '../services/geminiModeration.js';
import { Router } from 'express';

export function createChatRouter({ moderateChat = moderateChatText, broadcastChatMessage = () => {} } = {}) {
  const chatRouter = Router({ mergeParams: true });
  chatRouter.use(requireDatabase);

  chatRouter.get('/', async (request, response, next) => {
    const limit = request.query.limit === undefined ? 50 : Number(request.query.limit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return response.status(400).json({ message: 'limit must be an integer from 1 to 100.' });
    }
    if (request.query.beforeId && !request.query.before) {
      return response.status(400).json({ message: 'before is required when beforeId is supplied.' });
    }

    try {
      if (!(await findMatch(request.params.id))) return response.status(404).json({ message: 'Match not found.' });
      const result = await listChatMessages({
        matchId: request.params.id,
        limit,
        before: request.query.before,
        beforeId: request.query.beforeId,
      });
      if (!result) return response.status(400).json({ message: 'Chat history cursor is invalid.' });
      return response.json(result);
    } catch (error) {
      return next(error);
    }
  });

  chatRouter.post('/', authenticate, authorizeRole('fan'), async (request, response, next) => {
    const text = sanitizeChatText(request.body?.text);
    if (!text) return response.status(400).json({ message: 'Message text cannot be empty.' });
    if ([...text].length > MAX_CHAT_LENGTH) {
      return response.status(413).json({ message: `Messages must be ${MAX_CHAT_LENGTH} characters or fewer.` });
    }

    try {
      const match = await findMatch(request.params.id);
      if (!match) return response.status(404).json({ message: 'Match not found.' });

      const rateSlotAvailable = await reserveChatRateSlot(request.user._id);
      if (!rateSlotAvailable) return response.status(429).json({ message: 'Chat rate limit reached. Wait a few seconds before sending again.' });

      let moderation;
      try {
        moderation = await moderateChat(text);
      } catch (error) {
        // Production Gemini logs a safe reason itself; this also covers unexpected adapter failures.
        if (!error?.reason) console.error('[chat-moderation] moderator adapter failed', { reason: 'unexpected-adapter-error' });
        return response.status(503).json({ message: 'Chat moderation is offline. Your message was not saved. Please try again shortly.' });
      }
      if (typeof moderation?.abusive !== 'boolean') {
        console.error('[chat-moderation] moderator returned an invalid decision', { reason: 'invalid-adapter-result' });
        return response.status(503).json({ message: 'Chat moderation is offline. Your message was not saved. Please try again shortly.' });
      }
      if (moderation.abusive) {
        return response.status(422).json({ message: 'This message was rejected by chat moderation.' });
      }

      const savedMessage = await createChatMessage({ matchId: match.matchId, user: request.user, text });
      const message = savedMessage.toObject();
      // Only publish the MongoDB record after persistence succeeded.
      broadcastChatMessage(message);
      return response.status(201).json({ message });
    } catch (error) {
      return next(error);
    }
  });

  return chatRouter;
}
