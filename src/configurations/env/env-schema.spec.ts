import { parseEnv } from './env-schema';

describe('parseEnv', () => {
  it('recusa a falta de MONGO_URI, apontando o campo', () => {
    const result = parseEnv({});

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.issues.join('\n')).toContain('MONGO_URI');
    }
  });

  it('recusa valor fora do enum', () => {
    const result = parseEnv({ MONGO_URI: 'mongodb://x', LOG_LEVEL: 'verbose' });

    expect(result.success).toBe(false);
  });

  it('aplica os padrões', () => {
    const result = parseEnv({ MONGO_URI: 'mongodb://x' });

    expect(result).toEqual({
      success: true,
      env: {
        NODE_ENV: 'development',
        PORT: 3334,
        MONGO_URI: 'mongodb://x',
        CORS_ORIGINS: ['http://localhost:5174'],
        LOG_LEVEL: 'info',
      },
    });
  });

  it('separa as origens de CORS e descarta vazios', () => {
    const result = parseEnv({
      MONGO_URI: 'mongodb://x',
      CORS_ORIGINS: 'https://a.dev, https://b.dev,,',
    });

    expect(result.success && result.env.CORS_ORIGINS).toEqual(['https://a.dev', 'https://b.dev']);
  });

  it('devolve o env congelado', () => {
    const result = parseEnv({ MONGO_URI: 'mongodb://x' });

    expect(result.success && Object.isFrozen(result.env)).toBe(true);
  });
});
