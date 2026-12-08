import express from 'express';
import request from 'supertest';
import { createApp } from '@configurations/server';
import { errorMiddleware } from '@application/middlewares/error-middleware';
import { BusinessError, ValidationError } from '@shared/errors';
import { setErrorReporter } from '@infrastructure/monitoring/error-reporter';

const ready = { isDatabaseReady: () => true };

function appThrowing(error: unknown): express.Express {
  const app = express();
  app.get('/boom', () => {
    throw error;
  });
  app.use(errorMiddleware);
  return app;
}

describe('respostas de erro', () => {
  it('rota inexistente devolve 404 em JSON com correlationId', async () => {
    const response = await request(createApp({ health: ready })).get('/api/nao-existe');

    expect(response.status).toBe(404);
    expect(response.body.code).toBe('NOT_FOUND');
    expect(response.body.correlationId).toBe(response.headers['x-correlation-id']);
  });

  it('reaproveita o x-correlation-id recebido', async () => {
    const response = await request(createApp({ health: ready }))
      .get('/api/health')
      .set('x-correlation-id', 'abc-123');

    expect(response.headers['x-correlation-id']).toBe('abc-123');
  });

  it('JSON malformado devolve 400', async () => {
    const response = await request(createApp({ health: ready }))
      .post('/api/health')
      .set('content-type', 'application/json')
      .send('{"quebrado":');

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('MALFORMED_JSON');
  });

  it('corpo acima do limite devolve 413', async () => {
    const response = await request(createApp({ health: ready }))
      .post('/api/health')
      .set('content-type', 'application/json')
      .send(JSON.stringify({ texto: 'x'.repeat(200_000) }));

    expect(response.status).toBe(413);
    expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('AppError devolve o status, o código e os detalhes', async () => {
    const response = await request(
      appThrowing(new ValidationError('Valor inválido', { field: 'amountCents' })),
    ).get('/boom');

    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Valor inválido',
      details: { field: 'amountCents' },
    });
  });

  it('AppError sem detalhes não inclui o campo', async () => {
    const response = await request(appThrowing(new BusinessError('Já existe'))).get('/boom');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ code: 'BUSINESS_RULE_VIOLATION', message: 'Já existe' });
  });

  it('erro inesperado vira 500 sem vazar a mensagem original', async () => {
    const response = await request(appThrowing(new Error('senha do banco: hunter2'))).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
  });

  describe('reporte de erros (Sentry)', () => {
    const capture = jest.fn();
    beforeEach(() => setErrorReporter({ capture, flush: () => Promise.resolve() }));
    afterEach(() => setErrorReporter(null));

    it('erro inesperado vai ao reporter, com o correlationId', async () => {
      const error = new Error('defeito');
      const app = express();
      app.use((req, _res, next) => {
        req.id = 'corr-1';
        next();
      });
      app.get('/boom', () => {
        throw error;
      });
      app.use(errorMiddleware);

      await request(app).get('/boom').expect(500);

      expect(capture).toHaveBeenCalledWith(error, { correlationId: 'corr-1', route: '/boom' });
    });

    it('erro esperado (AppError) não vai', async () => {
      await request(appThrowing(new BusinessError('regra')))
        .get('/boom')
        .expect(409);
      expect(capture).not.toHaveBeenCalled();
    });
  });
});
