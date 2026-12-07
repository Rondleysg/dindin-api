import { CreateOwnerService } from '@domain/auth/services/create-owner-service';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { ArgonPasswordHasher } from '@infrastructure/security/argon-password-hasher';

interface OwnerInput {
  name: string;
  email: string;
  password: string;
}

export const OWNER: Readonly<OwnerInput> = {
  name: 'Dona do Dindin',
  email: 'dona@dindin.dev',
  password: 'uma-senha-bem-comprida',
};

export function createOwner(overrides: Partial<OwnerInput> = {}) {
  return new CreateOwnerService({
    userRepository: new UserRepository(),
    passwordHasher: new ArgonPasswordHasher(),
  }).execute({ ...OWNER, ...overrides });
}
