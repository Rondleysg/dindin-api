import { UnauthorizedError } from '@shared/errors';
import { toUserView, type IUserView } from '@domain/auth/entity/user';
import { type IUserRepository } from '@domain/auth/repository/i-user-repository';

export class GetCurrentUserService {
  constructor(private readonly deps: { readonly userRepository: IUserRepository }) {}

  async execute(userId: string): Promise<IUserView> {
    const user = await this.deps.userRepository.findById(userId);
    // Token válido de um usuário que não existe mais: a sessão não vale.
    if (!user) {
      throw new UnauthorizedError('Sessão inválida');
    }
    return toUserView(user);
  }
}
