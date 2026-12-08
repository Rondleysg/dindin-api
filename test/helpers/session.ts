import request from 'supertest';
import { type Express } from 'express';
import { OWNER } from './owner';

/** Entra como a dona e devolve o header `Authorization`. */
export async function bearer(app: Express): Promise<string> {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email: OWNER.email, password: OWNER.password });
  if (response.status !== 200) throw new Error(`Login falhou: ${response.status}`);
  return `Bearer ${(response.body as { accessToken: string }).accessToken}`;
}
