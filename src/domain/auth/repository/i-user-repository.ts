import { type IUser } from '@domain/auth/entity/user';

export interface ICreateUserParams {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
}

/**
 * O Dindin tem um usuário só. Não há `userId` em nenhuma outra coleção: a
 * conta existe para proteger o acesso, não para separar dados.
 */
export interface IUserRepository {
  count(): Promise<number>;
  findByEmail(email: string): Promise<IUser | null>;
  findById(id: string): Promise<IUser | null>;
  create(params: ICreateUserParams): Promise<IUser>;
}
