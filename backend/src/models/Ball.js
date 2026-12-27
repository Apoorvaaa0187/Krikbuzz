import mongoose from 'mongoose';

const extrasSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['wide', 'no-ball', 'bye', 'leg-bye', null], default: null },
    runs: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const wicketSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true },
    playerOut: { type: String, required: true },
  },
  { _id: false },
);

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, min: 1 },
    over: { type: Number, required: true, min: 1 },
    ball: { type: Number, required: true, min: 1, max: 6 },
    // Physical delivery order within the over; differs from `ball` after wides/no-balls.
    deliveryInOver: { type: Number, min: 1 },
    batsman: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, required: true, min: 0, default: 0 },
    extras: { type: extrasSchema, default: () => ({}) },
    wickets: { type: [wicketSchema], default: [] },
    legalDelivery: { type: Boolean, required: true, default: true },
    commentary: { type: String, required: true },
    aiCommentaryStatus: { type: String, enum: ['pending', 'generating', 'generated', 'fallback'], default: 'pending', index: true },
    timestamp: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, innings: 1, seq: 1 });

export default mongoose.model('Ball', ballSchema);
