import { UnauthorizedError } from '@shared/errors';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';
import { type IPasswordHasher } from './i-password-hasher';
import { issueSession, type IAuthResult, type IIssueSessionDeps } from './issue-session';

export interface ILoginInput {
  readonly email: string;
  readonly password: string;
}

/** A mesma mensagem para e-mail desconhecido e senha errada: não confirma quem existe. */
export const INVALID_CREDENTIALS_MESSAGE = 'E-mail ou senha incorretos';

export class LoginService {
  /** Hash de uma senha qualquer, calculado uma vez, para o caminho do e-mail desconhecido. */
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly deps: IIssueSessionDeps & {
      readonly userRepository: IUserRepository;
      readonly passwordHasher: IPasswordHasher;
    },
  ) {}

  async execute(input: ILoginInput, now: Date = new Date()): Promise<IAuthResult> {
    // Sem normalizeEmail aqui: um e-mail malformado só não é encontrado. Lançar
    // 422 diria ao atacante algo que o 401 não diz.
    const user = await this.deps.userRepository.findByEmail(input.email.trim().toLowerCase());

    // Verifica uma senha mesmo sem usuário: sem isso, o tempo de resposta
    // denunciaria quais e-mails existem.
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const matches = await this.deps.passwordHasher.verify(hash, input.password);

    if (!user || !matches) {
      throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
    }
    return issueSession(this.deps, user, now);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= this.deps.passwordHasher.hash('senha-que-nenhum-usuario-tem');
    return this.dummyHash;
  }
}
