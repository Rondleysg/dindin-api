import { CreateOwnerService } from '@domain/auth/services/create-owner-service';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { ArgonPasswordHasher } from '@infrastructure/security/argon-password-hasher';

export const OWNER = {
  name: 'Dona do Dindin',
  email: 'dona@dindin.dev',
  password: 'uma-senha-bem-comprida',
} as const;

export function createOwner(overrides: Partial<typeof OWNER> = {}) {
  return new CreateOwnerService({
    userRepository: new UserRepository(),
    passwordHasher: new ArgonPasswordHasher(),
  }).execute({ ...OWNER, ...overrides });
}
