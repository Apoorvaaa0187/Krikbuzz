import mongoose from 'mongoose';

/** Connect Mongoose using the URI supplied by the environment. */
export async function connectToDatabase() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set. Copy .env.example to .env and configure it.');
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB.');
}
