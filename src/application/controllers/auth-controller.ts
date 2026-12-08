import {
  type CookieOptions,
  type Request,
  type RequestHandler,
  type Response,
  type Router,
} from 'express';
import { type IAuthResult } from '@domain/auth/services/issue-session';
import { type LoginService } from '@domain/auth/services/login-service';
import { type SetupService } from '@domain/auth/services/setup-service';
import { type RefreshSessionService } from '@domain/auth/services/refresh-session-service';
import { type LogoutService } from '@domain/auth/services/logout-service';
import { type GetCurrentUserService } from '@domain/auth/services/get-current-user-service';
import { UnauthorizedError } from '@shared/errors';
import { validateBody } from '@application/middlewares/validator-middleware';
import {
  createLoginRateLimit,
  createSensitiveActionRateLimit,
} from '@application/middlewares/rate-limit';
import {
  loginSchema,
  setupSchema,
  type ILoginBody,
  type ISetupBody,
} from '@application/schemas/auth-schemas';
import { type IController } from './i-controller';
import { requestContext } from './request-context';

export const REFRESH_COOKIE = 'dindin_refresh';

export function refreshCookieOptions(secure: boolean, expires?: Date): CookieOptions {
  return {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api/auth',
    ...(expires ? { expires } : {}),
  };
}

export interface IAuthControllerDeps {
  readonly loginService: LoginService;
  readonly setupService: SetupService;
  readonly refreshSessionService: RefreshSessionService;
  readonly logoutService: LogoutService;
  readonly getCurrentUserService: GetCurrentUserService;
  readonly authMiddleware: RequestHandler;
  /** `true` em produção: o cookie só trafega por HTTPS. */
  readonly secureCookies: boolean;
}

/**
 * O refresh token vive num cookie httpOnly, fora do alcance de JavaScript. O
 * access token vai no corpo e fica só na memória do front.
 *
 * `SameSite=Strict` e `path` restrito a `/api/auth`: o cookie não acompanha
 * nenhuma outra rota, nem requisição vinda de outro site.
 */
export class AuthController implements IController {
  constructor(private readonly deps: IAuthControllerDeps) {}

  initRoutes(router: Router): void {
    router.get('/auth/setup', this.setupStatus);
    router.post(
      '/auth/setup',
      createSensitiveActionRateLimit(),
      validateBody(setupSchema),
      this.setup,
    );
    router.post('/auth/login', createLoginRateLimit(), validateBody(loginSchema), this.login);
    router.post('/auth/refresh', this.refresh);
    router.post('/auth/logout', this.logout);
    router.get('/auth/me', this.deps.authMiddleware, this.me);
  }

  private cookieOptions(expires?: Date): CookieOptions {
    return refreshCookieOptions(this.deps.secureCookies, expires);
  }

  private respondWithSession(res: Response, result: IAuthResult, status = 200): void {
    res.cookie(
      REFRESH_COOKIE,
      result.refreshToken,
      this.cookieOptions(result.refreshTokenExpiresAt),
    );
    res.status(status).json({
      user: result.user,
      accessToken: result.accessToken.token,
      expiresInSeconds: result.accessToken.expiresInSeconds,
    });
  }

  private readRefreshCookie(req: Request): string | undefined {
    const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  /** Público: a tela de entrar pergunta antes de se desenhar. */
  private readonly setupStatus = async (_req: Request, res: Response): Promise<void> => {
    res.status(200).json({ needsSetup: await this.deps.setupService.needsSetup() });
  };

  private readonly setup = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ISetupBody;
    this.respondWithSession(
      res,
      await this.deps.setupService.execute(body, requestContext(req)),
      201,
    );
  };

  private readonly login = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as ILoginBody;
    this.respondWithSession(res, await this.deps.loginService.execute(body, requestContext(req)));
  };

  private readonly refresh = async (req: Request, res: Response): Promise<void> => {
    try {
      this.respondWithSession(
        res,
        await this.deps.refreshSessionService.execute(this.readRefreshCookie(req)),
      );
    } catch (error) {
      // Cookie que não vale mais: apaga, para o navegador parar de mandá-lo.
      if (error instanceof UnauthorizedError) res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw error;
    }
  };

  private readonly logout = async (req: Request, res: Response): Promise<void> => {
    await this.deps.logoutService.execute(this.readRefreshCookie(req));
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
    res.status(204).end();
  };

  private readonly me = async (req: Request, res: Response): Promise<void> => {
    // O authMiddleware roda antes; sem `auth` aqui, a rota foi montada errado.
    const userId = req.auth?.userId;
    if (!userId) throw new UnauthorizedError('Entre para continuar');
    res.status(200).json({ user: await this.deps.getCurrentUserService.execute(userId) });
  };
}
