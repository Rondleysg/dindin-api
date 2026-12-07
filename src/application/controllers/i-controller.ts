import { type Router } from 'express';

/** Cada controller registra as próprias rotas no router de `/api`. */
export interface IController {
  initRoutes(router: Router): void;
}
