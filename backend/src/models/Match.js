import mongoose from 'mongoose';

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    teamA: { type: String, required: true },
    teamB: { type: String, required: true },
    status: { type: String, enum: ['LIVE', 'COMPLETE'], default: 'LIVE' },
    currentInnings: { type: Number, min: 1, default: 1 },
    nextSeq: { type: Number, min: 1, default: 1 },
    oversLimit: { type: Number, min: 1, default: 20 },
  },
  { timestamps: true },
);

export default mongoose.model('Match', matchSchema);
