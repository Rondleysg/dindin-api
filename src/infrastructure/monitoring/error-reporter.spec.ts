import {
  flushErrors,
  type IErrorReporter,
  reportError,
  scrubEvent,
  setErrorReporter,
} from './error-reporter';

describe('error reporter', () => {
  afterEach(() => setErrorReporter(null));

  it('sem reporter configurado, não faz nada', async () => {
    expect(() => reportError(new Error('x'))).not.toThrow();
    await expect(flushErrors()).resolves.toBeUndefined();
  });

  it('manda o erro e o contexto ao reporter configurado', async () => {
    const capture = jest.fn();
    const flush = jest.fn().mockResolvedValue(undefined);
    const reporter: IErrorReporter = { capture, flush };
    setErrorReporter(reporter);
    const error = new Error('x');

    reportError(error, { correlationId: 'abc' });
    await flushErrors(500);

    expect(capture).toHaveBeenCalledWith(error, { correlationId: 'abc' });
    expect(flush).toHaveBeenCalledWith(500);
  });

  it('scrubEvent tira requisição, usuário, breadcrumbs e extras', () => {
    const event = {
      message: 'falhou',
      tags: { correlationId: 'abc' },
      request: { headers: { cookie: 'dindin_refresh=x' }, data: { password: 'p' } },
      user: { email: 'a@b.c', ip_address: '1.2.3.4' },
      breadcrumbs: [{ message: 'GET /api/movements?q=nome' }],
      extra: { body: 'x' },
    };
    expect(scrubEvent(event)).toEqual({ message: 'falhou', tags: { correlationId: 'abc' } });
  });
});
