import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '@infrastructure/database/mongo-connection';

let server: MongoMemoryServer | null = null;

export async function startInMemoryMongo(): Promise<void> {
  server = await MongoMemoryServer.create();
  await connectDatabase(server.getUri());
  // Índices únicos precisam existir antes do primeiro teste que conta com eles.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

export async function clearDatabase(): Promise<void> {
  const collections = await mongoose.connection.db?.collections();
  await Promise.all((collections ?? []).map((collection) => collection.deleteMany({})));
}

export async function stopInMemoryMongo(): Promise<void> {
  await disconnectDatabase();
  await server?.stop();
  server = null;
}
