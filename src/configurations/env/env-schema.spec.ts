import { parseEnv } from './env-schema';

const SECRET = 'x'.repeat(32);
const minimal = { MONGO_URI: 'mongodb://x', JWT_ACCESS_SECRET: SECRET };

describe('parseEnv', () => {
  it('recusa um segredo de JWT curto', () => {
    const result = parseEnv({ ...minimal, JWT_ACCESS_SECRET: 'curto' });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.join('\n')).toContain('JWT_ACCESS_SECRET');
    }
  });

  it('recusa a falta de MONGO_URI, apontando o campo', () => {
    const result = parseEnv({});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.join('\n')).toContain('MONGO_URI');
    }
  });

  it('recusa valor fora do enum', () => {
    const result = parseEnv({ ...minimal, LOG_LEVEL: 'verbose' });

    expect(result.success).toBe(false);
  });

  it('aplica os padrões', () => {
    const result = parseEnv(minimal);

    expect(result).toEqual({
      success: true,
      env: {
        NODE_ENV: 'development',
        PORT: 3334,
        MONGO_URI: 'mongodb://x',
        CORS_ORIGINS: ['http://localhost:5174'],
        LOG_LEVEL: 'info',
        JWT_ACCESS_SECRET: SECRET,
        ACCESS_TOKEN_TTL_MINUTES: 15,
        REFRESH_TOKEN_TTL_DAYS: 30,
        PLUGGY_BASE_URL: 'https://api.pluggy.ai',
      },
    });
  });

  it('separa as origens de CORS e descarta vazios', () => {
    const result = parseEnv({
      ...minimal,
      CORS_ORIGINS: 'https://a.dev, https://b.dev,,',
    });

    expect(result.success && result.env.CORS_ORIGINS).toEqual(['https://a.dev', 'https://b.dev']);
  });

  it('devolve o env congelado', () => {
    const result = parseEnv(minimal);

    expect(result.success && Object.isFrozen(result.env)).toBe(true);
  });

  describe('Pluggy', () => {
    it('trata as credenciais vazias como ausentes', () => {
      const result = parseEnv({ ...minimal, PLUGGY_CLIENT_ID: '', PLUGGY_CLIENT_SECRET: '' });

      expect(result.success && result.env.PLUGGY_CLIENT_ID).toBeUndefined();
    });

    it('aceita as duas credenciais juntas', () => {
      const result = parseEnv({
        ...minimal,
        PLUGGY_CLIENT_ID: 'id',
        PLUGGY_CLIENT_SECRET: 'segredo',
      });

      expect(result.success && result.env.PLUGGY_CLIENT_SECRET).toBe('segredo');
    });

    it('recusa só uma das credenciais', () => {
      const result = parseEnv({ ...minimal, PLUGGY_CLIENT_ID: 'id' });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.issues.join('\n')).toContain('PLUGGY_CLIENT_SECRET');
      }
    });
  });
});
