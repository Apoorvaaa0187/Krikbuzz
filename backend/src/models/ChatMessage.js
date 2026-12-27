import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userName: { type: String, required: true, trim: true, maxlength: 80 },
    text: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

chatMessageSchema.index({ matchId: 1, createdAt: -1, _id: -1 });

export default mongoose.model('ChatMessage', chatMessageSchema);
