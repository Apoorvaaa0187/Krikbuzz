import Ball from '../models/Ball.js';
import InningsSummary from '../models/InningsSummary.js';
import Match from '../models/Match.js';
import { calculateInningsScore } from './scoreboard.js';
import { generateGeminiText } from './geminiClient.js';
import { withMatchLock } from './matchLock.js';

const SUMMARY_SCHEMA = {
  type: 'OBJECT',
  properties: { narrative: { type: 'STRING' } },
  required: ['narrative'],
};

function eventsFromBalls(balls) {
  const notable = balls.filter((ball) => ball.wickets?.length || ball.runs === 4 || ball.runs === 6);
  return notable.slice(-12).map((ball) => ({
    over: ball.over,
    ball: ball.ball,
    runs: ball.runs,
    extraRuns: ball.extras?.runs || 0,
    extraType: ball.extras?.type || null,
    wickets: ball.wickets?.map((wicket) => ({ kind: wicket.kind, playerOut: wicket.playerOut })) || [],
    batsman: ball.batsman,
  }));
}

function formatNarrative(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.narrative !== 'string') return '';
    return parsed.narrative.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  } catch {
    return '';
  }
}

export async function getOrGenerateInningsSummary(matchId, innings, { generateText = generateGeminiText } = {}) {
  return withMatchLock(matchId, async () => {
    const match = await Match.findOne({ matchId }).lean();
    if (!match) return null;
    if (innings >= match.currentInnings && match.status !== 'COMPLETE') return { locked: false };

    const balls = await Ball.find({ matchId, innings }).sort({ seq: 1 }).lean();
    if (!balls.length) return null;
    const sourceSeq = balls.at(-1).seq;
    const existing = await InningsSummary.findOne({ matchId, innings }).lean();
    if (existing?.sourceSeq === sourceSeq) return { summary: existing };

    const score = calculateInningsScore(balls);
    const significantEvents = eventsFromBalls(balls).map((event) => {
      const delivery = `${event.over}.${event.ball}`;
      if (event.wickets.length) return `${delivery}: wicket${event.wickets.length > 1 ? 's' : ''} (${event.wickets.map((wicket) => wicket.playerOut).join(', ')})`;
      return `${delivery}: ${event.runs} batter runs${event.extraRuns ? ` and ${event.extraRuns} ${event.extraType} extra runs` : ''}`;
    });
    const evidence = {
      teams: { batting: innings % 2 === 1 ? match.teamA : match.teamB, bowling: innings % 2 === 1 ? match.teamB : match.teamA },
      innings,
      score: { runs: score.runs, wickets: score.wickets, overs: `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`, legalBalls: score.legalBalls, runRate: score.runRate },
      significantEvents,
    };
    const raw = await generateText({
      operation: 'innings-summary',
      timeoutMs: 8000,
      systemInstruction: 'Write a concise cricket innings recap using only the supplied JSON facts. Do not add players, statistics, results, causes, or events. Do not repeat or calculate numeric totals; the application displays those directly from its database. Return JSON with one narrative string.',
      prompt: JSON.stringify(evidence),
      responseSchema: SUMMARY_SCHEMA,
    });
    const narrative = formatNarrative(raw);
    if (!narrative || /\d/.test(narrative)) throw new Error('Summary response could not be read safely.');

    const summaryData = {
      matchId, innings, sourceSeq, runs: score.runs, wickets: score.wickets,
      legalBalls: score.legalBalls, overs: evidence.score.overs, runRate: score.runRate,
      significantEvents, narrative, generatedAt: new Date(),
    };
    try {
      const summary = await InningsSummary.findOneAndUpdate(
        { matchId, innings }, { $set: summaryData }, { upsert: true, returnDocument: 'after', runValidators: true },
      ).lean();
      return { summary };
    } catch (error) {
      if (error?.code !== 11000) throw error;
      return { summary: await InningsSummary.findOne({ matchId, innings }).lean() };
    }
  });
}
