declare global {
  namespace Express {
    interface Request {
      /** Preenchido pelo `authMiddleware` nas rotas protegidas. */
      auth?: { readonly userId: string };
    }
  }
}

export {};
