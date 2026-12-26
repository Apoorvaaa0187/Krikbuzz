import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true, index: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan', required: true },
  },
  { timestamps: true },
);

export default mongoose.model('User', userSchema);
