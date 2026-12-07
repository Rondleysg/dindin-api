import request from 'supertest';
import { createApp } from '@configurations/server';
import { startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';

describe('health', () => {
  it('GET /api/health responde 200 sem depender do banco', async () => {
    const app = createApp({ health: { isDatabaseReady: () => false } });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready responde 503 com o banco fora', async () => {
    const app = createApp({ health: { isDatabaseReady: () => false } });

    const response = await request(app).get('/api/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'unavailable', checks: { database: 'down' } });
  });

  describe('com o Mongo de pé', () => {
    beforeAll(startInMemoryMongo);
    afterAll(stopInMemoryMongo);

    it('GET /api/health/ready responde 200', async () => {
      const response = await request(createApp()).get('/api/health/ready');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: 'ok', checks: { database: 'up' } });
    });
  });
});
