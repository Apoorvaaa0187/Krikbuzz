import mongoose from 'mongoose';

const chatRateLimitSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    timestamps: { type: [Date], default: [] },
    allowed: { type: Boolean, default: true },
    updatedAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

export default mongoose.model('ChatRateLimit', chatRateLimitSchema);
