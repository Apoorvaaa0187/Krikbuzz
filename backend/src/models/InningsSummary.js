import mongoose from 'mongoose';

const inningsSummarySchema = new mongoose.Schema({
  matchId: { type: String, required: true },
  innings: { type: Number, required: true, min: 1 },
  sourceSeq: { type: Number, required: true, min: 1 },
  runs: { type: Number, required: true, min: 0 },
  wickets: { type: Number, required: true, min: 0 },
  legalBalls: { type: Number, required: true, min: 0 },
  overs: { type: String, required: true },
  runRate: { type: Number, required: true, min: 0 },
  significantEvents: { type: [String], default: [] },
  narrative: { type: String, required: true, maxlength: 600 },
  generatedAt: { type: Date, default: Date.now },
}, { versionKey: false });

inningsSummarySchema.index({ matchId: 1, innings: 1 }, { unique: true });

export default mongoose.model('InningsSummary', inningsSummarySchema);
