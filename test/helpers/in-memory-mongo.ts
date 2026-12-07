import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '@infrastructure/database/mongo-connection';

let server: MongoMemoryServer | null = null;

export async function startInMemoryMongo(): Promise<void> {
  server = await MongoMemoryServer.create();
  await connectDatabase(server.getUri());
}

export async function stopInMemoryMongo(): Promise<void> {
  await disconnectDatabase();
  await server?.stop();
  server = null;
}
