import mongoose from 'mongoose';
import { env } from '@configurations/env/env';
import { logger } from '@infrastructure/logger/logger';

export async function connectDatabase(uri: string = env.MONGO_URI): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  logger.info('MongoDB conectado');
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

/** 1 = connected, no enum de estados do Mongoose. */
export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
