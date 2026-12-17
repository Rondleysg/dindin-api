import { createHash } from 'node:crypto';
import { isAllowedRedirectUri, matchesPkce, parseScope } from './oauth';

describe('isAllowedRedirectUri', () => {
  it.each([
    'https://claude.ai/api/mcp/auth_callback',
    'http://localhost:6274/oauth/callback',
    'http://127.0.0.1:33418/callback',
  ])('aceita %s', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(true);
  });

  it.each([
    'http://claude.ai/callback',
    'https://claude.ai/callback#fragmento',
    'https://usuario:senha@claude.ai/callback',
    'javascript:alert(1)',
    'não é url',
  ])('recusa %s', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(false);
  });
});

describe('matchesPkce', () => {
  const verifier = 'a'.repeat(43);
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  it('confere o SHA-256 do verificador', () => {
    expect(matchesPkce(verifier, challenge)).toBe(true);
    expect(matchesPkce('b'.repeat(43), challenge)).toBe(false);
  });

  it('recusa verificador curto ou com caractere fora do permitido', () => {
    const short = 'a'.repeat(42);
    expect(matchesPkce(short, createHash('sha256').update(short).digest('base64url'))).toBe(false);
    const odd = `${'a'.repeat(42)}!`;
    expect(matchesPkce(odd, createHash('sha256').update(odd).digest('base64url'))).toBe(false);
  });
});

describe('parseScope', () => {
  it('sem pedido, só ler; annotate leva read junto; o desconhecido some', () => {
    expect(parseScope(undefined)).toEqual(['read']);
    expect(parseScope('annotate')).toEqual(['read', 'annotate']);
    expect(parseScope('read admin')).toEqual(['read']);
  });
});
