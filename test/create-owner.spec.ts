import { clearDatabase, startInMemoryMongo, stopInMemoryMongo } from './helpers/in-memory-mongo';
import { createOwner, OWNER } from './helpers/owner';

describe('CreateOwnerService', () => {
  beforeAll(startInMemoryMongo);
  afterAll(stopInMemoryMongo);
  beforeEach(clearDatabase);

  it('cria a conta com o e-mail normalizado e o nome sem espaços sobrando', async () => {
    const user = await createOwner({ name: '  Dona   do  Dindin ', email: ' DONA@Dindin.dev ' });

    expect(user).toEqual({ id: expect.any(String), name: 'Dona do Dindin', email: OWNER.email });
  });

  it('recusa uma segunda conta', async () => {
    await createOwner();

    await expect(createOwner({ email: 'outra@dindin.dev' })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it.each([
    ['senha curta', { password: 'curta' }],
    ['e-mail inválido', { email: 'sem-arroba' }],
    ['nome vazio', { name: '   ' }],
  ])('recusa %s', async (_case, overrides) => {
    await expect(createOwner(overrides)).rejects.toMatchObject({
      statusCode: expect.any(Number),
    });
  });
});
