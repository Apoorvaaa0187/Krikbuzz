import mongoose from 'mongoose';
import ChatMessage from '../models/ChatMessage.js';
import ChatRateLimit from '../models/ChatRateLimit.js';
import Match from '../models/Match.js';

export const MAX_CHAT_LENGTH = 500;
export const CHAT_RATE_LIMIT = 5;
export const CHAT_RATE_WINDOW_MS = 10_000;

export function sanitizeChatText(input) {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function findMatch(matchId) {
  return Match.findOne({ matchId }).lean();
}

/** Use one atomic MongoDB update so concurrent requests cannot exceed the limit. */
export async function reserveChatRateSlot(userId, now = new Date()) {
  const cutoff = new Date(now.getTime() - CHAT_RATE_WINDOW_MS);
  try {
    const state = await ChatRateLimit.findOneAndUpdate(
      { userId },
      [
        {
          $set: {
            timestamps: {
              $filter: {
                input: { $ifNull: ['$timestamps', []] },
                as: 'sentAt',
                cond: { $gt: ['$$sentAt', cutoff] },
              },
            },
          },
        },
        { $set: { allowed: { $lt: [{ $size: '$timestamps' }, CHAT_RATE_LIMIT] } } },
        {
          $set: {
            timestamps: {
              $cond: ['$allowed', { $concatArrays: ['$timestamps', [now]] }, '$timestamps'],
            },
            updatedAt: now,
          },
        },
      ],
      { upsert: true, returnDocument: 'after', updatePipeline: true },
    ).lean();
    return state.allowed;
  } catch (error) {
    // Two first-time requests can race to create the single per-user rate document.
    if (error?.code === 11000) return reserveChatRateSlot(userId, now);
    throw error;
  }
}

export async function createChatMessage({ matchId, user, text }) {
  return ChatMessage.create({
    matchId,
    userId: user._id,
    userName: user.name,
    text,
  });
}

export async function listChatMessages({ matchId, limit = 50, before, beforeId }) {
  const query = { matchId };
  if (before) {
    const beforeDate = new Date(before);
    if (Number.isNaN(beforeDate.getTime())) return null;
    if (beforeId) {
      if (!mongoose.isValidObjectId(beforeId)) return null;
      query.$or = [
        { createdAt: { $lt: beforeDate } },
        { createdAt: beforeDate, _id: { $lt: new mongoose.Types.ObjectId(beforeId) } },
      ];
    } else {
      query.createdAt = { $lt: beforeDate };
    }
  }
  const descendingMessages = await ChatMessage.find(query).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  const messages = descendingMessages.reverse();
  const oldest = messages[0];
  const hasMore = descendingMessages.length === limit;
  return {
    messages,
    nextCursor: hasMore && oldest ? { before: oldest.createdAt.toISOString(), beforeId: oldest._id.toString() } : null,
  };
}
