# Desenvolvimento da dindin-api

Para quem quer mexer no código. Para instalar e usar o Dindin, veja o [README](../README.md).

> **A tese:** o lançamento do banco é o fato. O Dindin não digita nem recalcula o que o banco já sabe: lê as contas pela Pluggy. O que o banco não sabe (de quem é cada gasto, o que é transferência minha, o que vem pela frente) é anotação editável por cima.

## Stack

Node 22+ · TypeScript strict · Express 5 · MongoDB 7 + Mongoose 8 · Zod · Pino · Jest + Supertest + `mongodb-memory-server`

## Como rodar

```bash
cp .env.example .env
npm install
docker compose up -d mongo     # Mongo local na porta 27018
npm run dev                    # http://localhost:3334
```

Crie a conta pela tela, no primeiro acesso, ou pelo terminal (a senha é pedida sem eco):

```bash
npm run user:create -- --name "Seu Nome" --email voce@exemplo.com
```

Sem `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET`, a API sobe com o **provedor falso**, que serve o item de sandbox gravado pelo spike (`test/fixtures/pluggy/sandbox/`). Para conectá-lo, cole na tela de Conexões o `id` de `test/fixtures/pluggy/sandbox/item.json`.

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
| `npm run pluggy:spike`            | Despeja um item da Pluggy (ver etapa 2)   |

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

| Etapa                                  | Entrega                                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| 0 — Fundação                           | ✅ Toolchain, env validado por Zod, hierarquia de erros, logger com `redact`, health/ready, Docker, CI   |
| 1 — Login de um usuário só             | ✅ Login, refresh rotativo em cookie, logout, rota protegida, rate limit                                 |
| 2 — Conexões, contas e extrato         | ✅ Spike da Pluggy, adaptador e provedor falso, sync incremental, extrato unificado                      |
| 3 — Classificação, categorias e regras | ✅ Anotação editável, detecção de fatura e transferência, regras, categorias, contas manuais             |
| 4 — Cartões e faturas                  | ✅ Faturas fechadas lidas do banco, aberta e futuras derivadas, compras parceladas, parcelas projetadas  |
| 5 — Pessoas e rateio                   | ✅ Pessoas, rateio do movimento e da compra parcelada, agenda por parcela, recebimentos, data de início  |
| 6 — Assinaturas, receitas e o mês      | ✅ Recorrências que reconhecem o real e projetam o resto, assinatura prevista na fatura, resumo do mês   |
| 7 — Endurecimento e uso diário         | ✅ Sync automático a cada 1 h, avisos de conexão, exportação, exclusão total, auditoria, Sentry opcional |

### Depois da etapa 7: primeiro acesso

| Rota                   | O que faz                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `GET /api/auth/setup`  | `{ needsSetup }`: `true` enquanto o Dindin não tem conta. Pública                             |
| `POST /api/auth/setup` | Nome, e-mail e senha → cria a conta e já devolve a sessão, como o login (201). Com conta, 409 |

- A trava da conta única é o campo `owner: true` com índice único em `users`. A checagem de contagem só recusa cedo; dois pedidos simultâneos passam por ela, e o índice deixa gravar um.
- O pedido registra `ACCOUNT_CREATED` na auditoria e usa o limite das ações sensíveis (5 erros por IP a cada 15 min).
- `npm run user:create` continua, para criar a conta sem expor a tela (ver [DEPLOY.md](../DEPLOY.md#criar-a-conta)).

### O que a etapa 7 entregou

| Rota                   | O que faz                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /api/connections` | Cada conexão agora traz `alerts`: o que fazer por ela, do mais grave ao mais leve               |
| `GET /api/export`      | Tudo o que o Dindin guarda, num JSON só, como anexo (`dindin-AAAA-MM-DD.json`)                  |
| `DELETE /api/account`  | Apaga tudo, inclusive os itens na Pluggy. Pede a senha e a frase `EXCLUIR TUDO`                 |
| `GET /api/audit`       | Os últimos 50 registros de acesso: logins certos e errados, exportações, tentativas de exclusão |

- **Sync automático**: um job dentro do processo da API sincroniza as conexões a cada `SYNC_INTERVAL_HOURS` (1 por padrão; 0 desliga), começando 30 s depois do boot.
  - Só lê (`GET`) da Pluggy. Quem atualiza o item no banco é a própria Pluggy, a cada 24 h no Meu Pluggy.
  - Duas travas: uma rodada não começa enquanto a anterior roda, e cada conexão usa o mesmo lock do botão "Sincronizar", que vale entre processos.
  - Uma conexão sincronizada na última hora fica para a próxima rodada; a falha de uma não para as outras.
- **Avisos da conexão** (`alerts`):
  - `REAUTHORIZE`: o item está em `LOGIN_ERROR`. No Meu Pluggy, é o consentimento de 1 ano que venceu (`USER_AUTHORIZATION_EXPIRED`);
  - `CONSENT_EXPIRED` e `CONSENT_EXPIRING`, este a partir de 30 dias antes;
  - `OUTDATED`: a Pluggy não conseguiu atualizar na última tentativa;
  - `STALE`: sem sincronizar há mais de 48 h.
- **Exportação**: todas as coleções, menos as sessões, e sem o hash da senha. Uma coleção nova entra sozinha. A exportação fica registrada na auditoria.
- **Exclusão**: com a senha de novo, porque um access token roubado não basta.
  - A Pluggy vem primeiro (`DELETE /items/{id}`). Se ela falhar, nada é apagado aqui, e dá para tentar de novo.
  - Depois, todas as coleções, inclusive o usuário e as sessões.
  - Fica só um registro `ACCOUNT_DELETED`, sem IP nem navegador.
  - O consentimento no banco pode precisar de revogação manual: ver [DEPLOY.md](../DEPLOY.md#revogar-o-consentimento).
- **Auditoria**: login certo e errado, exportação e exclusão, com IP e navegador. Nunca o e-mail ou a senha tentados. O Mongo apaga o que passa de 180 dias.
- **Sentry opcional**: com `SENTRY_DSN`, os erros inesperados (500, `uncaughtException`, `unhandledRejection`) vão ao Sentry. Sem integrações automáticas e sem dado pessoal: nada de requisição, cookies, usuário ou breadcrumbs. Sem DSN, o SDK nem é carregado.
- Documentos novos: [SECURITY.md](../SECURITY.md), [DEPLOY.md](../DEPLOY.md) e [BACKUP.md](../BACKUP.md).

### O que a etapa 6 entregou

| Rota                                    | O que faz                                                                                                                         |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/recurrences`                  | As assinaturas e receitas recorrentes, cada uma com as ocorrências de cinco meses atrás até o próximo                             |
| `POST /api/recurrences`                 | Cria uma (`kind`, `name`, `amountCents`, `dayOfMonth`, `contains` e, opcionais, conta, variação, categoria, rateio, início e fim) |
| `PATCH` e `DELETE /api/recurrences/:id` | Muda ou apaga; os dois reclassificam tudo                                                                                         |
| `GET /api/dashboard?month=AAAA-MM`      | O resumo do mês (sem `month`, o corrente)                                                                                         |

**A recorrência não é lançamento: é uma regra que reconhece o real e projeta só o que falta.**

- **Reconhecer**: um movimento é a cobrança quando tem o trecho (na descrição ou na contraparte), o sentido certo (saída numa assinatura, entrada numa receita), a conta, se ela foi dada, e o valor dentro da variação (15% por padrão, nunca menos de R$ 2,00).
  - Ele vira a ocorrência do mês cuja data esperada fica mais perto: o salário do dia 1 pago em 30/01 é o de fevereiro.
  - Num mês, fica só a cobrança mais perto do dia; as outras seguem como gasto comum.
- **Anotar**: na precedência, a recorrência fica abaixo da minha correção e da detecção pelos fatos, e acima das regras.
  - A cobrança ganha a classificação, a categoria e, numa assinatura, o rateio padrão, repartido no valor real.
  - O rateio padrão aparece com `scope: 'RECURRENCE'` e vale até eu ratear o movimento à mão.
- **Projetar**: a ocorrência vista é o movimento; a que não veio fica esperada até o mês acabar, e perdida depois. **Uma cobrança nunca conta duas vezes**, por construção.
- **Na fatura**: a assinatura de cartão ainda não cobrada entra como item `EXPECTED` na fatura aberta ou futura em que vai cair. Nunca entra numa fechada, e abre no máximo a fatura seguinte à aberta.

**O resumo do mês declara o eixo de cada número**, como no Contaí: o dia do lançamento (`MOVEMENT_DATE`), o mês em que a fatura vence (`COMPETENCIA`), o dia em que o dinheiro entrou (`CASH_DATE`) e o acumulado (`LIFETIME`).

- **Receita** (`CASH_DATE`): a que entrou e a recorrente que ainda não veio.
- **Meu gasto** (`MOVEMENT_DATE`): gastos − estornos − a parte dos outros, em todas as contas. As categorias somam o mesmo valor.
- **Faturas** (`COMPETENCIA`): as que vencem no mês, cheias, com o que já foi pago e o que falta. O que os outros devem não abate a fatura.
- **Fora do cartão** (`MOVEMENT_DATE`): o que saiu da conta e as assinaturas fora do cartão que ainda vão sair.
- **Pessoas**: o que vence no mês (`COMPETENCIA`), o que entrou (`CASH_DATE`) e tudo o que falta receber (`LIFETIME`).
- **Empréstimos**: as parcelas previstas no mês (`COMPETENCIA`), as que entraram e o dinheiro emprestado que saiu da conta (`CASH_DATE`).
- **Sobra**:
  - realizada = receita + o que entrou das pessoas e dos empréstimos − faturas do mês − gastos fora do cartão − o dinheiro emprestado;
  - projetada = a realizada mais o que ainda é esperado no mês;
  - quando tudo o que era esperado acontece, as duas se encontram.
- Antes da data de início, nada conta.

### O que a etapa 5 entregou

| Rota                              | O que faz                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GET /api/people`                 | As pessoas, com o saldo de cada uma                                                                                    |
| `POST /api/people`                | Cria uma pessoa (`name`, `openingBalanceCents` opcional)                                                               |
| `GET /api/people/:id`             | A pessoa, o saldo, a agenda (a parte dela em cada parcela, com o vencimento) e os recebimentos                         |
| `PATCH /api/people/:id`           | Renomeia, muda o saldo inicial, arquiva (só com saldo zero) ou desarquiva                                              |
| `PUT /api/movements/:id/split`    | O rateio de um gasto: `shares: [{ personId, amountCents }]`, com `personId: null` para a minha parte                   |
| `DELETE /api/movements/:id/split` | Tira o rateio                                                                                                          |
| `PUT /api/movements/:id/label`    | O apelido de um lançamento (`label`, ou `null` para voltar ao nome do banco). Numa parcela, vale para a compra inteira |
| `GET` e `PATCH /api/settings`     | A data de início do saldo das pessoas (`startDate`, ou `null` para contar tudo)                                        |

**O mês de cada pessoa** (`month`, em `GET /api/people` e `GET /api/people/:id`, com `?month=AAAA-MM`; sem ele, o mês atual) diz quanto cobrar e por quê (`buildPersonMonth`):

- no rateio, o que ela pagou, os estornos e o saldo inicial negativo quitam as dívidas da mais antiga para a mais nova. Entra o que vence até o fim do mês e ainda não foi coberto;
- nos empréstimos de pé, entra o que falta de cada parcela que vence até o fim do mês. O dado como perdido fica de fora;
- `toChargeCents` = `dueCents` (vence no mês e ainda não venceu) + `overdueCents` (venceu antes do mês ou antes de hoje). `items` lista cada linha para a pessoa conferir;
- o crédito do rateio (`creditCents`) não abate o empréstimo.

**O apelido** troca, na tela e na cobrança das pessoas, o nome que o banco escreve ("MP*MERCADOLIV OSASCO BR") por um que eu entendo ("caixa de som"). Como o rateio, mora no lançamento solto (`manual.label`) ou na compra parcelada (`purchase_labels`, pela chave da compra), e vale para todas as parcelas, inclusive as projetadas. O nome do banco continua guardado: o apelido só aparece no lugar dele, como `label` nas views e como a descrição da agenda das pessoas.

**O rateio é uma anotação, e é editável.** A fatura vem do banco; o rateio só mexe no saldo das pessoas, que não é guardado: sai, a cada leitura, do saldo inicial, dos rateios e dos recebimentos. Mudar um rateio muda o saldo na hora e não toca na fatura.

- **Σ das partes = valor**, quando o rateio é salvo. Num movimento solto, o valor dele. Numa parcela de cartão, o rateio vai para a **compra inteira** (a chave da etapa 4) e soma o total estimado dela; vale para todas as parcelas, inclusive as projetadas.
- **Só gasto ou estorno se rateia.** O estorno rateado devolve a parte da pessoa. Se o movimento depois for reclassificado (ignorado, transferência), o rateio fica guardado mas para de contar.
- **A agenda** (`buildShareSchedule`) divide cada parcela na proporção do rateio, pelo maior resto (`allocateByLargestRemainder`). A parte da pessoa vence com a parcela: na conta, na data do movimento; no cartão, no vencimento da fatura em que a parcela cai. Os valores salvos são pesos: se o banco corrigir o valor de uma parcela, a proporção se mantém.

**O recebimento** é um movimento classificado `PERSON_REPAYMENT`, com a pessoa:

- escolher a pessoa num Pix recebido (`PATCH /movements/:id/annotation` com `personId`) já o marca como recebimento;
- "sempre que" com pessoa cria a regra **contraparte → pessoa**, que pega os próximos na importação;
- em dinheiro, é um lançamento manual numa conta manual com `personId`;
- recebimento sem pessoa vai para "a revisar".

**O saldo** (`buildLedger`) separa o que venceu (saldo inicial + partes vencidas até hoje), o que vai vencer, o que foi pago, o que está vencido e não pago, e o total que falta. Pagar a mais vira crédito: saldo negativo. Uma saída classificada como recebimento (eu devolvendo a quem pagou a mais) entra negativa.

**A data de início** corta o saldo: só contam a parte que vence nela ou depois e o recebimento com data nela ou depois. O que vem antes é o saldo inicial de cada pessoa, copiado à mão.

### O que a etapa 4 entregou

| Rota                                | O que faz                                                                                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/cards`                    | Os cartões (contas `CREDIT`), com limite, usado e disponível como o banco reporta, a fatura aberta e a última fechada                                             |
| `GET /api/cards/:id/bills`          | As faturas do cartão, da mais nova para a mais velha: as futuras com parcelas, a aberta e as fechadas                                                             |
| `GET /api/cards/:id/bills/:AAAA-MM` | Uma fatura pela competência (o mês do vencimento): o resumo, os itens (lançamentos e parcelas projetadas), as compras parceladas desses itens e os meses vizinhos |

**O sistema não calcula a fatura fechada: ele a lê.** O sync lê `/bills` de cada cartão e grava total, mínimo, encargos (juros, multa, IOF), fechamento e vencimento. O resto é derivado a cada leitura, sem nada gravado:

- **Em que fatura cai cada lançamento.** O `billId` do banco, quando há. Sem ele (pendente, parcela futura), a primeira fatura derivada que fecha no dia ou depois. As derivadas seguem a última do banco, mês a mês.
- **A aberta e as futuras.** O total delas é a soma dos itens (compras menos estornos, mais as parcelas projetadas), sem os pagamentos de fatura.
- **Se a fechada foi paga.** Pelos pagamentos de fatura no cartão entre o fechamento dela e o da seguinte: `PAID`, `PARTIAL`, `UNPAID` ou `OVERDUE`. Os `payments` que a Pluggy manda com a fatura não servem: num banco real, eles são os de uma fatura de dois meses antes. É só leitura: um pagamento a mais ou parcial não é erro, é o que o banco registrou.

**A compra parcelada** (`groupInstallments`) junta as parcelas pela data da compra, que vem com a hora e é igual em toda parcela (a parcela pendente às vezes traz só o dia, à meia-noite UTC, e esse zero é lido como data, sem fuso), pelo número de parcelas, pelo sentido e pelo valor da parcela, a menos de centavos de arredondamento. A descrição não entra: o mesmo banco escreve uma na parcela lançada e outra na futura. Duas compras iguais no mesmo dia viram duas. A chave da compra é estável entre syncs: é nela que o rateio da etapa 5 mora.

**A parcela projetada** (`projectInstallments`) é a que o banco ainda não mostrou, depois da última vista, uma por fatura, com o valor dela. Nos dados reais, parte dos bancos já lança as parcelas futuras (e aí não há nada a projetar) e parte lança uma por mês. A decisão é por compra, sem configurar o cartão. Quando a parcela real chega, a projetada some: nunca as duas. As anteriores à primeira vista não são projetadas, e compra com estorno parcelado do mesmo valor não projeta nada.

**Nos dados reais**, nenhum número de parcela se repetiu nem apareceu como real e projetado ao mesmo tempo, e cada leitura de fatura leva poucos milissegundos.

### O que a etapa 3 entregou

| Rota                                  | O que faz                                                                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATCH /api/movements/:id/annotation` | `{ classification?, categoryId?, rule? }` → corrige um lançamento. `AUTO` devolve o campo ao automático; `categoryId: null` é "sem categoria". Com `rule`, cria a regra "sempre que…" |
| `PATCH /api/movements/annotations`    | `{ ids, classification?, categoryId? }` → a mesma correção em até 200 lançamentos                                                                                                     |
| `GET /api/movements`                  | Ganhou os filtros `review=true` (fila de revisão), `classification` e `categoryId` (`none` = sem categoria). Cada item traz a `annotation`                                            |
| `POST /api/movements`                 | Lançamento manual `{ accountId, date, amountCents, description, classification?, categoryId? }`, só em conta manual. Soma no saldo dela                                               |
| `DELETE /api/movements/:id`           | Apaga um lançamento manual e desfaz no saldo. Lançamento do banco não se apaga (409): ignore-o                                                                                        |
| `GET` · `POST /api/accounts`          | Todas as contas (das conexões e manuais, com o banco de cada uma) · cria uma conta manual `{ name, subtype: CASH \| BENEFIT \| OTHER, openingBalanceCents }`                          |
| `GET` · `POST /api/categories`        | As categorias, semeadas na primeira leitura (16 de gasto e 4 de receita) · cria uma. Nome repetido, sem olhar acento nem caixa, é 409                                                 |
| `PATCH /api/categories/:id`           | Renomeia, recolore, arquiva ou desarquiva. Arquivada some do seletor, não do extrato                                                                                                  |
| `GET` · `DELETE /api/rules[/:id]`     | As regras, da mais nova para a mais antiga · apaga uma e devolve ao automático o que ela decidia                                                                                      |

**A anotação.** Os fatos do banco não mudam; a anotação mora ao lado e diz como o lançamento conta:

| Classificação       | Conta como                                 | Padrão de    |
| ------------------- | ------------------------------------------ | ------------ |
| `EXPENSE`           | gasto                                      | toda saída   |
| `UNCLASSIFIED`      | nada, até eu classificar (fila de revisão) | toda entrada |
| `INCOME`            | receita                                    |              |
| `PERSON_REPAYMENT`  | o que uma pessoa me devolveu (etapa 5)     |              |
| `CARD_BILL_PAYMENT` | nada: o gasto está nas compras do cartão   |              |
| `OWN_TRANSFER`      | nada: dinheiro meu mudando de conta        |              |
| `REFUND`            | estorno                                    |              |
| `IGNORED`           | nada                                       |              |

Cada campo (classificação e categoria) guarda de onde veio. A precedência, da mais forte para a mais fraca:

1. **a minha correção manual**, que nada sobrescreve;
2. **a detecção pelos fatos**, que nenhuma regra muda: `PAGAMENTO_FATURA` no cartão, resgate de aplicação e saldo reservado (`OWN_TRANSFER`), folha de pagamento e rendimento (`INCOME`), estorno;
3. **a regra mais nova que casa**;
4. **os pares**: o débito na conta de mesmo valor que o pagamento no cartão (`CARD_BILL_PAYMENT`), e a saída de uma conta minha com a entrada de mesmo valor em outra (`OWN_TRANSFER`), com até 3 dias de distância. Os dois lados ficam ligados (`linkedMovementId`);
5. **a pista fraca**: "fatura" ou "aplicação" na descrição, ou outra entrada no cartão (provável estorno);
6. **o padrão**: saída é gasto, entrada espera classificação.

Vai para "a revisar" (`needsReview`) a entrada sem classificação e a detecção de baixa confiança: par em dias diferentes, ou pista fraca. Ela sai da fila quando eu confirmo ou corrijo.

**Por que reclassificar tudo.** Depois de cada sync, correção, regra nova e lançamento manual, o `ReclassifyService` recalcula a anotação de todos os lançamentos e grava só a que mudou. Os pares cruzam contas e datas, e recalcular só uma janela quebraria um par na borda. Um ano de uso pessoal são poucos milhares de lançamentos: com os dados reais da etapa 2, o sync inteiro continua abaixo de 1 segundo por conexão. As reclassificações rodam uma de cada vez no processo, então uma regra criada no meio de um sync não se perde.

**A regra.** "Sempre que a descrição (ou a contraparte) contiver X, numa saída (ou entrada) → classificação e/ou categoria." Ela nasce de uma correção. O trecho é comparado sem acento e sem caixa, precisa ter pelo menos 3 letras e precisa aparecer no lançamento corrigido. A direção sai do sinal dele. A regra vale na hora para o que já existe e, depois, a cada sync.

**Conta manual.** Carteira, cartão de benefício, o que não está no Open Finance. O saldo começa no valor de abertura e anda com os lançamentos digitados. Ela entra nos pares: um saque na conta do banco com a entrada de mesmo valor na carteira vira transferência minha.

**Nos dados reais** (um ano de várias contas e cartões):

- quase todo pagamento no cartão achou o débito na conta, no mesmo dia;
- a grande maioria das transferências entre contas minhas cai no mesmo dia, e o resto em até 3 dias (a revisar);
- débitos que dizem "fatura" sem o cartão no Dindin vão para a revisão: pode ser um cartão de fora, e aí é gasto.

As entradas sem classificação são a maior parte da fila. As regras e a classificação em lote são o que a esvazia.

### O que a etapa 2 entregou

| Rota                             | O que faz                                                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/connections`          | `{ itemId }` de um item que já existe na Pluggy → conexão + primeiro sync. 404 se a Pluggy não o conhece, 409 se já está conectado                          |
| `GET /api/connections`           | As conexões com as contas: saldo, limite, fechamento e vencimento do cartão, validade do consentimento                                                      |
| `POST /api/connections/:id/sync` | Sincroniza e devolve a conexão e um resumo (`created`, `updated`, `restored`, `deleted`, `notice`). 409 se já há um sync rodando                            |
| `GET /api/movements`             | Extrato de todas as contas. Filtros: `accountId` (um ou vários), `from`/`to` (datas civis, inclusivas), `status`. Paginação por `page`/`pageSize` (até 200) |

Todas exigem login.

**Como conectar um banco.** Uso pessoal, pelo Meu Pluggy (grátis, até 5 conexões):

1. no **Meu Pluggy** (meu.pluggy.ai), autorize cada banco pelo Open Finance;
2. no **Dashboard da Pluggy** (dashboard.pluggy.ai), entre com a mesma conta e abra Applications → sua aplicação → Demo. Conecte uma conta pelo conector **MeuPluggy**, não pelo banco nem pelo Sandbox, e escolha o banco. Cada banco vira um item: repita para cada um;
3. ainda no Demo, clique no item em Connected Items e copie o id;
4. cole o id na tela de Conexões do dindin-web.

O `GET /v2/items` não funciona no Meu Pluggy, por isso o id é colado à mão. O item é atualizado pela Pluggy a cada 24 h e não aceita atualização manual: "sincronizar" só lê o que a Pluggy já coletou.

**A Pluggy atrás de uma porta.** O domínio conhece `IOpenFinanceProvider` (`domain/open-finance/`), não a Pluggy. Há dois adaptadores em `infrastructure/open-finance/`:

- `PluggyProvider`, com `fetch` nativo. A apiKey (2 h) fica só em memória, é renovada 10 minutos antes de vencer e mais uma vez se a Pluggy recusar com 401/403. Chamadas simultâneas esperam a mesma autenticação. O Zod lê só o recorte usado: documento de pagador e recebedor, linha digitável e número de cartão são descartados na leitura e nunca chegam ao banco nem ao log.
- `FakeOpenFinanceProvider`, sobre as fixtures do spike, lidas pelo mesmo parser. Serve aos testes e ao desenvolvimento sem credenciais.

**O sync, por conta:**

| Leitura                                          | Para quê                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Primeira vez: o histórico inteiro                | Carga inicial                                                                             |
| `createdAtFrom` = último `createdAt` visto − 1 h | O que a Pluggy registrou desde o último sync, inclusive lançamento tardio com data antiga |
| `dateFrom` = hoje − 60 dias                      | Conferência: `PENDING → POSTED`, valor corrigido e deleção                                |

- Tudo é gravado pelo id da Pluggy (`upsert`), então sincronizar duas vezes não duplica nada. `PENDING → POSTED` atualiza o mesmo registro, e a anotação vai junto.
- O que some da janela de conferência vira _soft delete_ e sai do extrato. Se a Pluggy o devolver depois, ele volta com o mesmo id.
- Uma conferência que volta vazia não apaga nada: é o que a Pluggy devolve quando perde o acesso ao banco.
- O lock por conexão é um `findOneAndUpdate` em `syncStartedAt`. Um lock com mais de 10 minutos é de um processo que morreu e é tomado.
- O estado do item decide o que ler. Em `LOGIN_ERROR`, `OUTDATED`, `WAITING_USER_INPUT` e `UPDATING`, a Pluggy manda não ler nada: o sync só grava o estado e um aviso (`lastSyncError`). Em `PARTIAL_SUCCESS`, lê só os produtos que o `statusDetail` não marca como `isUpdated: false`.
- Uma falha no sync grava a mensagem na conexão e solta o lock. Se o primeiro sync falha, a conexão fica criada com o erro à vista.

**Os fatos de um lançamento** (`Movement`): data civil em São Paulo, valor em centavos com o sinal de quem tem a conta (negativo sai), status, método, `operationType` cru, nome da contraparte (nunca o documento), parcela e `billId`. O usuário não edita nada disso.

- **Data civil.** Uma compra às 23h30 de Brasília chega da Pluggy já no dia seguinte em UTC. A data é convertida pelo fuso, nunca cortando o ISO.
- **Sinal do cartão.** A documentação diz que, no cartão, a compra é positiva e o pagamento é negativo. O Pluggy Bank faz o contrário e marca tudo como `CREDIT`. A convenção é escolhida pelo conector (`cardAmountConventionOf`): sandbox direto = compra negativa, o resto = a documentada. O `type` do cartão é ignorado.
- **Conta.** Nunca guarda o número: só os últimos 4 dígitos e um hash de conector + tipo + número, que sobrevive a uma reconexão (a Pluggy troca todos os ids).

**pluggy-doctor.** A integração passou pela skill `pluggy-doctor`, validada contra a documentação pública por falta do MCP. Ela apontou um problema, já corrigido: o sync lia o item mesmo em `LOGIN_ERROR`. Com o consentimento vencido, a leitura volta vazia, e a conferência apagaria o extrato recente. Ficaram duas ressalvas, assumidas:

- sem webhook, as deleções são descobertas relendo a janela de 60 dias, e não pelo evento `transactions/deleted`. A documentação recomenda o webhook, mas ele exige URL pública, e o refresh de 24 h do Meu Pluggy não traz nada que o sync não pegue;
- o status HTTP de uma apiKey vencida não está documentado. O adaptador trata 401 e 403 do mesmo jeito.

### O spike da Pluggy

`npm run pluggy:spike` autentica, cria ou lê um item e despeja contas, `/v2/transactions` e `/bills`. No terminal aparecem só contagens e enums.

```bash
npm run pluggy:spike                      # cria um item no Pluggy Bank (user-ok / password-ok)
npm run pluggy:spike -- --open-finance    # cria um item no sandbox Open Finance
npm run pluggy:spike -- --item <itemId>   # lê um item que já existe (ex.: o do Meu Pluggy)
```

O item de sandbox vira fixture em `test/fixtures/pluggy/sandbox/`, que é commitada e anonimizada. Um banco real vai para `.spike/<itemId>/`, que o git ignora.

**Respostas.** Rodado em 07/12/2026 no Pluggy Bank (sandbox direto) e em bancos reais pelo Meu Pluggy: contas de pagamento, um banco tradicional e uma carteira digital, com vários cartões e um ano de histórico. O que vale para o desenho é a coluna do banco real. Os dados ficaram em `.spike/`, fora do git.

| Pergunta                                        | Banco real (Meu Pluggy)                                                                                                                                                                                                                                         | Pluggy Bank (sandbox)                                 |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `purchaseDate` vem?                             | **Sim, em toda parcela**, e nunca em compra à vista                                                                                                                                                                                                             | Não                                                   |
| As parcelas futuras aparecem?                   | **Depende do banco.** Em parte dos cartões, o banco já lança as parcelas dos próximos meses, como `PENDING` e com data futura. Nos outros, elas aparecem uma por mês                                                                                            | Não                                                   |
| A data da parcela é a da compra ou a da fatura? | **A 1ª tem a data da compra; as seguintes, em geral, a data da fatura em que caem.** Em cerca de 3 de cada 4 parcelas, `date` ≠ `purchaseDate`                                                                                                                  | Não dá para saber                                     |
| Como aparece o pagamento de fatura?             | **No cartão:** entrada com `operationType` `PAGAMENTO_FATURA`, em todos os bancos. **Na conta:** não há tipo próprio. Vem como `OUTROS` com "fatura" na descrição (contas de pagamento), `OPERACAO_CREDITO` (carteira digital) ou sem pista (banco tradicional) | Na conta: débito sem `operationType`. No cartão: nada |
| `paymentData` vem preenchido?                   | **Na conta, em todo lançamento** (nome e documento da contraparte, meio: PIX, TEF, BOLETO, OTHER). No cartão, quase nunca                                                                                                                                       | Em 1 de 61                                            |
| `creditData` traz fechamento e vencimento?      | **Só o vencimento.** `balanceCloseDate` não veio em nenhum dos 5 cartões. O fechamento está nas faturas (`/bills`, `billClosingDate`), que vêm com `payments`                                                                                                   | Os dois                                               |
| Sinal do cartão                                 | **Compra positiva (`DEBIT`), pagamento e estorno negativos (`CREDIT`)**, como diz a documentação. Aqui o `type` bate com o sinal                                                                                                                                | Compra negativa e tudo `CREDIT`                       |
| `operationType` da compra no cartão             | **`PAGAMENTO`** (a compra paga ao lojista), além de `TARIFA`, `ESTORNO` e `OPERACOES_CREDITO_CONTRATADAS_CARTAO`                                                                                                                                                | Ausente                                               |
| `billId`                                        | Em todo lançamento efetivado; os pendentes ainda não têm fatura                                                                                                                                                                                                 | Em 1                                                  |
| `totalAmount` da compra parcelada               | Nunca (não vem por Open Finance)                                                                                                                                                                                                                                | Veio                                                  |

Mais três achados do banco real:

- **O conector é sempre "MeuPluggy"** (id 200), com `isOpenFinance: false` e `isSandbox: false`, embora os dados venham do Open Finance. O nome do banco está no `name` da conta corrente (a razão social da instituição), e é ele que nomeia a conexão no Dindin.
- **Cada banco é um item.** Conectar o MeuPluggy no Demo deixa escolher um banco por vez, então cada banco é um item e uma conexão, dentro do limite de 5.
- **O item não traz `statusDetail`** quando a coleta dá `SUCCESS`.

O que isso mudou no código e no plano:

- `PAGAMENTO` no cartão passou a ser compra (`CARD`), não pagamento de fatura. Mapeado errado, ele marcaria quase todo gasto do cartão como pagamento de fatura;
- a convenção de sinal do cartão (compra positiva fora do sandbox direto) está confirmada;
- o extrato marca como "futuro" o lançamento com data depois de hoje: são as parcelas que o banco já lançou;
- **etapa 3:** o pagamento de fatura é fácil de achar no cartão (`PAGAMENTO_FATURA`). Na conta, a detecção precisa parear valor e data com o crédito no cartão, porque a descrição e o tipo variam de banco para banco;
- **etapa 4:** agrupar parcelas por `purchaseDate` + `totalInstallments` + descrição, nunca pela data da parcela. Projetar parcelas só nos cartões em que o banco não as lança. O fechamento da fatura sai de `/bills`, não de `creditData`.

Para rodar de novo: `npm run pluggy:spike -- --item <itemId>`. O relatório fica em `.spike/<itemId>/report.json`.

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

### Empréstimos

A regra é a do Contaí, num usuário só e com datas civis (`src/domain/loan/`).

- **O contrato é a parcela.** A taxa ao mês é a TIR do fluxo (bisseção, meses de 30 dias), e serve para comparar semanal com mensal.
- **O único estado gravado é a baixa** (`ACTIVE` ou `WRITTEN_OFF`). Em dia, em atraso e quitado saem do cronograma contra os recebimentos, que cobrem as parcelas em ordem.
- **O recebimento vem do extrato.** Duas classificações novas: `LOAN_DISBURSEMENT` (o dinheiro que saiu, que não é gasto) e `LOAN_REPAYMENT` (a parcela que voltou). A anotação ganha `loanId` e `loanSource`.
- **Reconhecimento**, logo abaixo da correção manual e da detecção pelos fatos: uma entrada cuja descrição ou contraparte contém o trecho do empréstimo (ou o nome da pessoa), entre a data do empréstimo e 90 dias depois do último vencimento, com valor até 15% (no mínimo R$ 2) da parcela.
  - valor exato, de um empréstimo só: parcela sem revisão;
  - o resto: parcela de baixa confiança, em "a revisar".
  - Uma parcela marcada à mão sem empréstimo acha o empréstimo pelo texto; sem nenhum, fica em "a revisar".
- **Recebimentos anteriores** (`priorPayments`, data e valor): o que foi recebido antes do Dindin, copiado de onde era anotado. Contam como parcelas recebidas, mas não têm lançamento. O reconhecimento só começa no dia seguinte ao último deles, para o Pix daquela época não ser contado duas vezes.
- **Lucro realizado proporcional**: cada real recebido carrega a fração de lucro do contrato; o que passar do total é lucro puro.
- **Pix dividido** (`COLLECTION`): quem paga quase nunca é o devedor, e um Pix pode pagar parcelas de mais de um empréstimo e a dívida de uma pessoa. A correção manual guarda as partes em `manual.allocations` (empréstimo ou pessoa, cada uma com o seu valor), e o movimento vira `COLLECTION`.
  - `allocationsOf` é o único jeito de ler as partes: no `COLLECTION`, as guardadas; na parcela e no recebimento de pessoa, uma parte com o valor inteiro.
  - Cada empréstimo e cada pessoa contam só a sua parte. O que sobra das partes conta como receita do mês.
  - A soma das partes nunca passa do valor recebido. Só vale em entrada, e não vira regra.
  - Escolher outra classificação ou outra pessoa desfaz a divisão.

| Rota                                       | O que faz                                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `GET /api/loans`                           | Os empréstimos, com o retorno e o andamento (`?personId=` filtra por pessoa)                  |
| `POST /api/loans`                          | Cadastra (`personId`, valores em centavos, `frequency`, `lentOn`, `firstDueDate`, `contains`) |
| `POST /api/loans/preview`                  | O retorno de um contrato sem cadastrar: a taxa enquanto se digita                             |
| `GET /api/loans/portfolio`                 | Os totais, o mês, a semana, 12 meses passados e 6 futuros, e o resumo por pessoa              |
| `GET /api/loans/:id`                       | O empréstimo, o cronograma parcela a parcela e os lançamentos ligados                         |
| `PATCH /api/loans/:id`                     | Corrige o contrato; os recebimentos se redistribuem                                           |
| `DELETE /api/loans/:id`                    | Apaga, só sem lançamento ligado (senão, 409)                                                  |
| `POST` e `DELETE /api/loans/:id/write-off` | Dá baixa como perda, e desfaz                                                                 |
| `PATCH /api/movements/:id/annotation`      | Ganha `loanId` (ou `AUTO`): liga a parcela ou a saída do dinheiro a um empréstimo             |

### O início

`GET /api/dashboard?month=AAAA-MM` devolve o resumo do mês e, junto, os blocos do início. Cada bloco diz o seu eixo de tempo:

| Bloco      | Eixo            | O que traz                                                                                                                                                                |
| ---------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `previous` | o mês anterior  | A sobra realizada, o meu gasto e o gasto por categoria, para comparar                                                                                                     |
| `trend`    | 6 meses         | Por mês: o que entrou, o meu gasto e a sobra realizada                                                                                                                    |
| `pace`     | `MOVEMENT_DATE` | O meu gasto acumulado dia a dia, contra a média dos 3 meses anteriores no mesmo dia. Só entram na média meses inteiros, depois da data de início e do primeiro lançamento |
| `wealth`   | `NOW`           | As contas (o saldo do banco, ou a soma da conta manual), o que se deve nos cartões, os empréstimos e as pessoas a receber, e o patrimônio                                 |
| `upcoming` | `NOW`           | De hoje a 6 dias: faturas, recorrentes, parcelas de empréstimo e o que as pessoas pagam (com o saldo delas como teto)                                                     |
| `insights` | o mês de hoje   | Até 4 frases com tom: o ritmo (a partir do dia 5, se fugir 10% da média), faturas perto de vencer ou vencidas, a sobra projetada e as parcelas atrasadas                  |

- **O que se deve no cartão** é a última fatura fechada, se não foi quitada, mais a aberta. Fechadas mais antigas não contam: o que não foi pago passa para a seguinte.
- **O patrimônio não tem histórico.** Refazer o saldo de meses atrás desfazendo os lançamentos não fecha com o saldo que os bancos mandam. Dinheiro que vai e volta sozinho de aplicação automática não aparece inteiro no extrato.

### Investimentos

`npm run pluggy:spike -- --investments --item <id> [--item <id>…]` lê, só com GET, o item, `/investments` e as transações de cada investimento, e grava em `.spike/<itemId>/investments.json`.

Em 08/12/2026, nos 4 itens do Meu Pluggy:

- vieram 6 CDBs indexados ao CDI, de 2 bancos, todos resgatados e com saldo zero;
- `amountProfit`, `lastMonthRate` e `lastTwelveMonthsRate` não vieram;
- 11 das 12 aplicações e resgates já batiam com o extrato no mesmo dia e com o mesmo valor, como transferência entre contas próprias.

O sync grava, por investimento, o saldo de agora, a taxa (`rate` com `rateType`: 120 e `CDI` é 120% do CDI), o valor aplicado (o banco manda 0 quando não sabe, e o Dindin grava nulo) e as aplicações e resgates de `/investments/{id}/transactions`. Imposto de renda, IOF e taxas do resgate viram um número só.

- **Evolução**: a Pluggy só dá o saldo de agora. Cada sync grava uma foto por investimento por dia (`investment_snapshots`; outra no mesmo dia substitui). O resgatado entra com zero. No dia em que uma conexão não sincronizou, vale a última foto dela.
- **Rendimento**:
  - do investimento ativo: o que o banco informa, ou o saldo menos o aplicado;
  - do período das fotos: a variação do saldo menos as aplicações e mais os resgates;
  - do resgatado: o que voltou para a conta, já sem imposto, menos as aplicações. Sem a aplicação no histórico do banco, fica sem lucro.
- **Extrato**: aplicação e resgate (pela categoria do banco ou pela descrição) só saem de "a revisar" quando o investimento confirma: mesmo valor (o resgate bruto ou o líquido) e até 1 dia de diferença.
- **Caixinhas**: alguns bancos não mandam a caixinha como investimento, e sim na conta, em `bankData.reservedBalances` (o "saldo reservado" do Open Finance), fora de `balance`. O sync guarda cada uma na conta (`reserves`: nome, saldo e rendimento; `postFixedIndexerPercentage` 1,2 vira `rate` 120) e tira a foto do dia com a chave `reserve:<id>`; a que some entra com zero. Elas somam no patrimônio, junto dos investimentos, e aparecem em `reserves` na aba de investimentos (tipo `RESERVE`).
  - No extrato, guardar dinheiro na caixinha pode vir em dois lançamentos: o da reserva (`TRANSFERENCIA_SALDO_RESERVADO`) e um espelho de sinal oposto, na mesma conta e no mesmo dia. A classificação pareia os dois entre si (transferência minha, que se anula) antes de parear transferências entre contas.

`GET /api/investments` devolve tudo isso de uma vez, com o eixo `NOW`.

### O MCP

`POST /mcp` é um servidor MCP sem sessão (Streamable HTTP, SDK oficial v2: `@modelcontextprotocol/server` e `@modelcontextprotocol/node`). Cada requisição monta um `McpServer` com as tools que a chave pode usar (`src/application/mcp/`). As tools chamam os mesmos services das rotas, expostos pela factory em `services`.

- **Leitura** (`read`): `get_month_summary`, `search_movements`, `get_review_queue`, `list_accounts`, `list_cards`, `get_bill`, `list_people`, `get_person`, `list_recurrences`, `get_loans_portfolio`, `get_loan`, `get_investments`, `get_avoidable_costs`, `list_categories`, `list_rules`, e o prompt `revisar_o_mes`.
- **Anotação** (`annotate`): `classify_movement`, `set_category`, `link_loan_repayment`, `create_rule` e `split_movement`. Cada uma grava `MCP_ANNOTATION` na auditoria.
- **Avisos do início** (`annotate`): `publish_insight`, `list_insights`, `dismiss_insight` e o prompt `analisar_o_dia`. O assistente publica um aviso quando acha que vale, sem esperar análise agendada, e ele entra no topo da fila. A fila sai em `assistantInsights` do `/api/dashboard`, separada das frases que o Dindin calcula (`insights`): até 5 avisos que valem hoje, do mais recente ao mais antigo, com o autor (o nome da chave ou do app). Cada aviso vale até `expiresOn`, inclusive: 7 dias por padrão, no máximo 30. `dismiss_insight` tira da fila fazendo o aviso vencer na véspera, e os vencidos são apagados quando chega um novo (`assistant_insights`, um documento por aviso). Há um limite de 10 avisos em 24 horas, contra um assistente em laço. Cada publicação e cada retirada grava `MCP_ANNOTATION` na auditoria.
- **Resposta**: uma frase e o JSON no texto, e o mesmo JSON em `structuredContent`. `redactForMcp` tira os campos sensíveis em qualquer nível.
- **Zod 4**: o SDK v2 lê os schemas pelo Standard Schema com JSON Schema, que só o Zod 4.2+ tem. O projeto inteiro subiu para o Zod 4.
- **Busca por texto**: `GET /api/movements?q=` (e `search_movements`) procura um trecho literal na descrição ou na contraparte, sem diferenciar maiúsculas.

| Rota                     | O que faz                                                       |
| ------------------------ | --------------------------------------------------------------- |
| `GET /api/tokens`        | As chaves, revogadas incluídas, sem o valor                     |
| `POST /api/tokens`       | Cria (`name`, `scopes`): o valor da chave vem só nesta resposta |
| `DELETE /api/tokens/:id` | Revoga                                                          |
| `POST /mcp`              | O MCP, com `Authorization: Bearer ddn_…`                        |
