import { ArgonPasswordHasher } from './argon-password-hasher';

const hasher = new ArgonPasswordHasher();

describe('ArgonPasswordHasher', () => {
  it('gera argon2id e confere a senha certa, não a errada', async () => {
    const hash = await hasher.hash('uma-senha-bem-comprida');

    expect(hash).toMatch(/^\$argon2id\$/);
    await expect(hasher.verify(hash, 'uma-senha-bem-comprida')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'outra-senha-qualquer')).resolves.toBe(false);
  });

  it('não lança com um hash malformado', async () => {
    await expect(hasher.verify('nao-e-hash', 'qualquer')).resolves.toBe(false);
  });
});
