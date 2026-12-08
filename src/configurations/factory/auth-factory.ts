import { type RequestHandler } from 'express';
import { env, isProduction } from '@configurations/env/env';
import { AuthController } from '@application/controllers/auth-controller';
import { createAuthMiddleware } from '@application/middlewares/auth-middleware';
import { LoginService } from '@domain/auth/services/login-service';
import { CreateOwnerService } from '@domain/auth/services/create-owner-service';
import { SetupService } from '@domain/auth/services/setup-service';
import { RefreshSessionService } from '@domain/auth/services/refresh-session-service';
import { LogoutService } from '@domain/auth/services/logout-service';
import { GetCurrentUserService } from '@domain/auth/services/get-current-user-service';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { SessionRepository } from '@infrastructure/database/repositories/session-repository';
import { ArgonPasswordHasher } from '@infrastructure/security/argon-password-hasher';
import { JwtTokenService } from '@infrastructure/security/jwt-token-service';
import { AuditRepository } from '@infrastructure/database/repositories/audit-repository';

export interface IAuthModule {
  readonly controller: AuthController;
  /** As próximas features protegem as próprias rotas com este mesmo middleware. */
  readonly authMiddleware: RequestHandler;
}

export function createAuthModule(): IAuthModule {
  const userRepository = new UserRepository();
  const sessionRepository = new SessionRepository();
  const passwordHasher = new ArgonPasswordHasher();
  const tokenService = new JwtTokenService({
    accessSecret: env.JWT_ACCESS_SECRET,
    accessTtlMinutes: env.ACCESS_TOKEN_TTL_MINUTES,
  });
  const sessionDeps = {
    sessionRepository,
    tokenService,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
  };
  const authMiddleware = createAuthMiddleware(tokenService);
  const auditRepository = new AuditRepository();

  return {
    authMiddleware,
    controller: new AuthController({
      loginService: new LoginService({
        ...sessionDeps,
        userRepository,
        passwordHasher,
        auditRepository,
      }),
      setupService: new SetupService({
        ...sessionDeps,
        userRepository,
        createOwnerService: new CreateOwnerService({ userRepository, passwordHasher }),
        auditRepository,
      }),
      refreshSessionService: new RefreshSessionService({ ...sessionDeps, userRepository }),
      logoutService: new LogoutService({ sessionRepository, tokenService }),
      getCurrentUserService: new GetCurrentUserService({ userRepository }),
      authMiddleware,
      secureCookies: isProduction,
    }),
  };
}
