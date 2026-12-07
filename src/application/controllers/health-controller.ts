import { type Request, type Response, type Router } from 'express';
import { type IController } from './i-controller';

export interface IHealthDeps {
  /** Injetado para que o teste de "banco fora" não dependa de derrubar o Mongo. */
  readonly isDatabaseReady: () => boolean;
}

/**
 * Liveness e readiness, separados de propósito.
 *
 * `/health` responde se o processo está de pé, e é o que o healthcheck do
 * container usa: reiniciar o container não conserta um banco fora. `/ready`
 * reflete a dependência real, e é para onde o uptime check aponta.
 */
export class HealthController implements IController {
  constructor(private readonly deps: IHealthDeps) {}

  initRoutes(router: Router): void {
    router.get('/health', this.liveness);
    router.get('/health/ready', this.readiness);
  }

  private readonly liveness = (_req: Request, res: Response): void => {
    res.status(200).json({ status: 'ok' });
  };

  private readonly readiness = (_req: Request, res: Response): void => {
    const database = this.deps.isDatabaseReady() ? 'up' : 'down';
    res.status(database === 'up' ? 200 : 503).json({
      status: database === 'up' ? 'ok' : 'unavailable',
      checks: { database },
    });
  };
}
