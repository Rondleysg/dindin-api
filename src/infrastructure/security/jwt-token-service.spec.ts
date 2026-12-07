import jwt from 'jsonwebtoken';
import { JwtTokenService } from './jwt-token-service';

const SECRET = 'segredo-de-teste-com-mais-de-32-caracteres';
const service = new JwtTokenService({ accessSecret: SECRET, accessTtlMinutes: 15 });

describe('JwtTokenService', () => {
  it('assina e verifica o access token, devolvendo o userId', () => {
    const { token, expiresInSeconds } = service.signAccessToken('user-1');

    expect(expiresInSeconds).toBe(900);
    expect(service.verifyAccessToken(token)).toBe('user-1');
  });

  it('recusa token assinado com outro segredo', () => {
    const other = new JwtTokenService({ accessSecret: 'y'.repeat(40), accessTtlMinutes: 15 });

    expect(() => service.verifyAccessToken(other.signAccessToken('u').token)).toThrow(
      'Token inválido',
    );
  });

  it('avisa quando o token expirou', () => {
    const expired = jwt.sign({ sub: 'u', exp: Math.floor(Date.now() / 1000) - 10 }, SECRET, {
      issuer: 'dindin-api',
      audience: 'dindin-web',
    });

    expect(() => service.verifyAccessToken(expired)).toThrow('Token expirado');
  });

  it('recusa `alg: none`', () => {
    const unsigned = jwt.sign({ sub: 'u' }, '', {
      algorithm: 'none',
      issuer: 'dindin-api',
      audience: 'dindin-web',
    });

    expect(() => service.verifyAccessToken(unsigned)).toThrow('Token inválido');
  });

  it('recusa token sem `sub`', () => {
    const anonymous = jwt.sign({}, SECRET, { issuer: 'dindin-api', audience: 'dindin-web' });

    expect(() => service.verifyAccessToken(anonymous)).toThrow('Token inválido');
  });

  it('gera refresh tokens aleatórios e um hash estável', () => {
    const a = service.generateRefreshToken();
    const b = service.generateRefreshToken();

    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(service.hashRefreshToken(a)).toBe(service.hashRefreshToken(a));
    expect(service.hashRefreshToken(a)).not.toContain(a);
  });
});
