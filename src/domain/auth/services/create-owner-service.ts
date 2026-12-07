import { BusinessError } from '@shared/errors';
import { normalizeEmail } from '@domain/auth/entity/email';
import { assertAcceptablePassword } from '@domain/auth/entity/password-policy';
import { toUserView, type IUserView } from '@domain/auth/entity/user';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { type IPasswordHasher } from './i-password-hasher';

export interface ICreateOwnerInput {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

const MAX_NAME_LENGTH = 80;

/**
 * Cria a única conta do Dindin. Não há rota de cadastro: isto roda pelo
 * script `npm run user:create`, uma vez, por quem tem acesso ao servidor.
 *
 * A checagem de "já existe alguém" é a garantia de que o script não vira um
 * jeito de criar uma segunda conta. O índice único de e-mail cobre só a
 * corrida improvável de duas execuções simultâneas com o mesmo e-mail.
 */
export class CreateOwnerService {
  constructor(
    private readonly deps: {
      readonly userRepository: IUserRepository;
      readonly passwordHasher: IPasswordHasher;
    },
  ) {}

  async execute(input: ICreateOwnerInput): Promise<IUserView> {
    if ((await this.deps.userRepository.count()) > 0) {
      throw new BusinessError('O Dindin já tem um usuário. Ele é de uma pessoa só.');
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
    return toUserView(user);
  }
}
