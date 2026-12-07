# dindin-api

API do **Dindin**: finanças pessoais com Open Finance.

> **A tese:** o lançamento do banco é o fato. O Dindin não digita nem recalcula o que o banco já sabe: lê as contas pela Pluggy. O que o banco não sabe (de quem é cada gasto, o que é transferência minha, o que vem pela frente) é anotação editável por cima.

O front é o [dindin-web](https://github.com/Rondleysg/dindin-web).

## Stack

Node 22+ · TypeScript strict · Express 5 · MongoDB 7 + Mongoose 8 · Zod · Pino · Jest + Supertest + `mongodb-memory-server`

## Como rodar

```bash
cp .env.example .env
npm install
docker compose up -d mongo     # Mongo local na porta 27018
npm run dev                    # http://localhost:3334
```

Crie a conta (uma só; a senha é pedida sem eco):

```bash
npm run user:create -- --name "Seu Nome" --email voce@exemplo.com
```

```bash
curl http://localhost:3334/api/health          # liveness  -> 200
curl http://localhost:3334/api/health/ready    # readiness -> 200 com o Mongo de pé, 503 sem ele
```

As portas fogem das padrão (3333, 27017 e 5173) para conviver com outros projetos locais.

| Comando                           | O que faz                                 |
| --------------------------------- | ----------------------------------------- |
| `npm run dev`                     | Servidor com hot reload (`tsx watch`)     |
| `npm run build` / `npm start`     | Build para `dist/` e execução de produção |
| `npm run typecheck`               | `tsc --noEmit` sobre `src/` e `test/`     |
| `npm run lint` / `npm run format` | ESLint (type-checked) e Prettier          |
| `npm test` / `npm run test:cov`   | Jest, com e sem cobertura                 |

## Arquitetura

Monólito modular:

```
src/
  application/      controllers, middlewares           (HTTP)
  domain/           entidades, serviços, contratos     (regra de negócio)
    shared/errors/  AppError -> Validation / NotFound / Business
  infrastructure/   Mongoose, logger, clientes HTTP    (I/O)
  configurations/   env (Zod), server.ts (composition root)
```

Aliases: `@domain/*`, `@application/*`, `@infrastructure/*`, `@configurations/*` e `@shared/*` (→ `src/domain/shared/*`). Ao mudar um alias, atualize `tsconfig.json` e `jest.config.mjs`.

## Convenções

| Regra                                               | Por quê                                                                                                                |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Dinheiro é sempre inteiro em centavos**           | Float perde centavo                                                                                                    |
| **`process.env` só em `configurations/env/env.ts`** | Validado por Zod no boot: configuração errada derruba o processo, em vez de subir degradado                            |
| **Sem `console.log`**, só o `logger` (Pino)         | O ESLint bloqueia. O `redact` esconde senha, tokens, a chave da Pluggy e `paymentData` (nome e documento de terceiros) |
| **Named exports apenas**                            | Exceção: config de ferramenta (`eslint.config.mjs`, `jest.config.mjs`)                                                 |
| **Erro esperado estende `AppError`**                | A mensagem vai ao cliente. Qualquer outro erro vira 500 genérico, e o detalhe só aparece no log                        |
| **Um usuário só**                                   | Sem cadastro e sem `userId` nas coleções (etapa 1)                                                                     |

## Status

A numeração das etapas é única para este repositório e o [dindin-web](https://github.com/Rondleysg/dindin-web).

| Etapa                                  | Entrega                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| 0 — Fundação                           | ✅ Toolchain, env validado por Zod, hierarquia de erros, logger com `redact`, health/ready, Docker, CI |
| 1 — Login de um usuário só             | ⏳                                                                                                     |
| 2 — Conexões, contas e extrato         | ⏳ Começa com o spike da Pluggy                                                                        |
| 3 — Classificação, categorias e regras | ⏳                                                                                                     |
| 4 — Cartões e faturas                  | ⏳                                                                                                     |
| 5 — Pessoas e rateio                   | ⏳                                                                                                     |
| 6 — Assinaturas, receitas e o mês      | ⏳                                                                                                     |
| 7 — Endurecimento e uso diário         | ⏳                                                                                                     |

### O que a etapa 1 entregou

| Rota                     | O que faz                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `POST /api/auth/login`   | E-mail e senha → `{ user, accessToken, expiresInSeconds }` + cookie `dindin_refresh` |
| `POST /api/auth/refresh` | Troca o refresh token do cookie por um par novo                                      |
| `POST /api/auth/logout`  | Encerra a sessão do cookie e o apaga. Sempre 204                                     |
| `GET /api/auth/me`       | O usuário do `Authorization: Bearer <accessToken>`                                   |

**Por que o refresh token é opaco e o access token não.** O access token é verificado em toda requisição, sem ir ao banco, e vale 15 minutos. O refresh token é 256 bits aleatórios. O banco guarda só o SHA-256 dele, numa sessão que o Mongo apaga sozinho quando expira (índice TTL).

**Rotação com detecção de roubo.** Cada refresh token vale uma vez: trocá-lo revoga a sessão numa operação atômica (`findOneAndUpdate`). Assim, dois refresh simultâneos com o mesmo token não ganham os dois. Se um token já trocado volta, alguém o copiou. Como não dá para saber qual lado é o legítimo, todas as sessões caem.

**O cookie** é `HttpOnly`, `SameSite=Strict`, `Secure` em produção e restrito a `Path=/api/auth`. Nenhuma outra rota o recebe. Por causa do `SameSite=Strict`, o web e a API precisam estar no mesmo site, como `app.exemplo.com` e `api.exemplo.com`.

**Login que não entrega quem existe.** E-mail desconhecido e senha errada têm a mesma resposta e o mesmo custo: sem usuário, o argon2 verifica um hash de mentira. São 10 tentativas erradas por IP a cada 15 minutos, e as certas não contam.

### O que a etapa 0 entregou

| Peça                                                                 | Onde                                                                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Env com Zod, testável sem efeito colateral                           | `configurations/env/env-schema.ts` (`parseEnv`) e `env.ts`             |
| Erros do domínio → HTTP                                              | `domain/shared/errors/`, `application/middlewares/error-middleware.ts` |
| JSON malformado → 400 e corpo acima de 100 kb → 413, sem cair no 500 | `error-middleware.ts`                                                  |
| Remoção de operadores do Mongo do corpo (`$gt`, `a.b`)               | `application/middlewares/sanitize-middleware.ts`                       |
| `x-correlation-id` em toda resposta e em todo erro                   | `configurations/server.ts`                                             |
| Liveness × readiness                                                 | `application/controllers/health-controller.ts`                         |
| `redact` cobrindo os dados da Pluggy antes de a Pluggy existir       | `infrastructure/logger/redact-paths.ts`, com teste                     |

## Licença

[MIT](LICENSE)
