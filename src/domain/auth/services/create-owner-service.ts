import { BusinessError } from '@shared/errors';
import { normalizeEmail } from '@domain/auth/entity/email';
import { assertAcceptablePassword } from '@domain/auth/entity/password-policy';
import { toUserView, type IUser, type IUserView } from '@domain/auth/entity/user';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { type IPasswordHasher } from './i-password-hasher';

export interface ICreateOwnerInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

export const MAX_NAME_LENGTH = 80;
export const OWNER_EXISTS_MESSAGE = 'O Dindin já tem uma conta. Ele é de uma pessoa só.';

/**
 * Cria a única conta do Dindin, pela tela de primeiro acesso ou pelo script
 * `npm run user:create`.
 *
 * A checagem de "já existe alguém" recusa cedo, antes do argon2. Quem garante
 * a conta única é o índice do banco: dois primeiros acessos ao mesmo tempo
 * passam pela checagem, mas só um grava.
 */
export class CreateOwnerService {
  constructor(
    private readonly deps: {
      readonly userRepository: IUserRepository;
      readonly passwordHasher: IPasswordHasher;
    },
  ) {}

  async execute(input: ICreateOwnerInput): Promise<IUserView> {
    return toUserView(await this.createOwner(input));
  }

  async createOwner(input: ICreateOwnerInput): Promise<IUser> {
    if ((await this.deps.userRepository.count()) > 0) {
      throw new BusinessError(OWNER_EXISTS_MESSAGE);
    }

    const name = input.name.trim().replace(/\s+/g, ' ');
    if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
      throw new BusinessError(`Nome precisa ter entre 1 e ${MAX_NAME_LENGTH} caracteres`);
    }
    const email = normalizeEmail(input.email);
    assertAcceptablePassword(input.password);

    const user = await this.deps.userRepository.create({
      name,
      email,
      passwordHash: await this.deps.passwordHasher.hash(input.password),
    });
    if (!user) throw new BusinessError(OWNER_EXISTS_MESSAGE);
    return user;
  }
}
