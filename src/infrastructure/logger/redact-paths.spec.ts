import pino from 'pino';
import { Writable } from 'node:stream';
import { REDACT_PATHS } from './redact-paths';

function captureLog(payload: object): string {
  let output = '';
  const sink = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });
  pino({ redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' } }, sink).info(payload, 'x');
  return output;
}

describe('REDACT_PATHS', () => {
  it('esconde a chave e o segredo da Pluggy, no topo e um nível abaixo', () => {
    const output = captureLog({
      apiKey: 'chave-topo',
      clientSecret: 'segredo-topo',
      pluggy: { apiKey: 'chave-aninhada', clientSecret: 'segredo-aninhado' },
    });

    expect(output).not.toMatch(/chave-topo|segredo-topo|chave-aninhada|segredo-aninhado/);
  });

  it('esconde os dados de pagador e recebedor', () => {
    const output = captureLog({
      transaction: { paymentData: { payer: { documentNumber: '123.456.789-00' } } },
    });

    expect(output).not.toContain('123.456.789-00');
  });

  it('esconde o header X-API-KEY de uma requisição logada', () => {
    const output = captureLog({ request: { headers: { 'X-API-KEY': 'chave-header' } } });

    expect(output).not.toContain('chave-header');
  });

  it('esconde senha e tokens', () => {
    const output = captureLog({
      password: 'senha-secreta',
      user: { refreshToken: 'token-secreto' },
    });

    expect(output).not.toMatch(/senha-secreta|token-secreto/);
  });
});
