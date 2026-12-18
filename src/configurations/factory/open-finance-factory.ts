import { type RequestHandler } from 'express';
import { env } from '@configurations/env/env';
import { type IOpenFinanceProvider } from '@domain/open-finance/i-open-finance-provider';
import { CreateConnectionService } from '@domain/connection/services/create-connection-service';
import { ListConnectionsService } from '@domain/connection/services/list-connections-service';
import { SyncConnectionService } from '@domain/connection/services/sync-connection-service';
import { SyncAllConnectionsService } from '@domain/connection/services/sync-all-connections-service';
import { ListMovementsService } from '@domain/movement/services/list-movements-service';
import { SummarizeMovementsService } from '@domain/movement/services/summarize-movements-service';
import { ManualMovementService } from '@domain/movement/services/manual-movement-service';
import { AccountService } from '@domain/connection/services/account-service';
import { ReclassifyService } from '@domain/classification/services/reclassify-service';
import { AnnotateMovementService } from '@domain/classification/services/annotate-movement-service';
import { CategoryService } from '@domain/classification/services/category-service';
import { RuleService } from '@domain/classification/services/rule-service';
import { CardService } from '@domain/card/services/card-service';
import { type IController } from '@application/controllers/i-controller';
import { ConnectionController } from '@application/controllers/connection-controller';
import { MovementController } from '@application/controllers/movement-controller';
import { AccountController } from '@application/controllers/account-controller';
import { CategoryController } from '@application/controllers/category-controller';
import { RuleController } from '@application/controllers/rule-controller';
import { CardController } from '@application/controllers/card-controller';
import { PersonController } from '@application/controllers/person-controller';
import { RecurrenceController } from '@application/controllers/recurrence-controller';
import { DashboardController } from '@application/controllers/dashboard-controller';
import { InvestmentController } from '@application/controllers/investment-controller';
import { InvestmentService } from '@domain/investment/services/investment-service';
import { LoanController } from '@application/controllers/loan-controller';
import { LoanService } from '@domain/loan/services/loan-service';
import { LoanRepository } from '@infrastructure/database/repositories/loan-repository';
import { RecurrenceService } from '@domain/recurrence/services/recurrence-service';
import { MonthSummaryService } from '@domain/dashboard/services/month-summary-service';
import { RecurrenceRepository } from '@infrastructure/database/repositories/recurrence-repository';
import { PersonService } from '@domain/person/services/person-service';
import { SplitService } from '@domain/person/services/split-service';
import { LabelService } from '@domain/movement/services/label-service';
import { SettingsService } from '@domain/person/services/settings-service';
import { PersonRepository } from '@infrastructure/database/repositories/person-repository';
import { SettingsRepository } from '@infrastructure/database/repositories/settings-repository';
import { PurchaseSplitRepository } from '@infrastructure/database/repositories/purchase-split-repository';
import { PurchaseLabelRepository } from '@infrastructure/database/repositories/purchase-label-repository';
import { ConnectionRepository } from '@infrastructure/database/repositories/connection-repository';
import { AccountRepository } from '@infrastructure/database/repositories/account-repository';
import { MovementRepository } from '@infrastructure/database/repositories/movement-repository';
import { CategoryRepository } from '@infrastructure/database/repositories/category-repository';
import { RuleRepository } from '@infrastructure/database/repositories/rule-repository';
import { AssistantInsightRepository } from '@infrastructure/database/repositories/assistant-insight-repository';
import { AssistantInsightService } from '@domain/assistant-insight/services/assistant-insight-service';
import { InvestmentRepository } from '@infrastructure/database/repositories/investment-repository';
import { BillRepository } from '@infrastructure/database/repositories/bill-repository';
import { PluggyProvider } from '@infrastructure/open-finance/pluggy-provider';
import { FakeOpenFinanceProvider } from '@infrastructure/open-finance/fake-open-finance-provider';
import { loadSandboxFixture } from '@infrastructure/open-finance/sandbox-fixture';
import { logger } from '@infrastructure/logger/logger';

/**
 * Com as credenciais da Pluggy, o adaptador real. Sem elas, o provedor falso
 * com o item de sandbox do spike: dá para desenvolver o resto sem conta na
 * Pluggy.
 */
export function createDefaultOpenFinanceProvider(): IOpenFinanceProvider {
  if (env.PLUGGY_CLIENT_ID && env.PLUGGY_CLIENT_SECRET) {
    return new PluggyProvider({
      clientId: env.PLUGGY_CLIENT_ID,
      clientSecret: env.PLUGGY_CLIENT_SECRET,
      baseUrl: env.PLUGGY_BASE_URL,
    });
  }
  const fixture = loadSandboxFixture();
  logger.warn(
    { sandboxItemId: fixture?.item.id ?? null },
    'Pluggy sem credenciais: usando o provedor falso com o item de sandbox',
  );
  return new FakeOpenFinanceProvider(fixture ? [fixture] : []);
}

export interface IDindinServices {
  readonly monthSummaryService: MonthSummaryService;
  readonly listMovementsService: ListMovementsService;
  readonly annotateMovementService: AnnotateMovementService;
  readonly splitService: SplitService;
  readonly accountService: AccountService;
  readonly cardService: CardService;
  readonly personService: PersonService;
  readonly recurrenceService: RecurrenceService;
  readonly loanService: LoanService;
  readonly categoryService: CategoryService;
  readonly ruleService: RuleService;
  readonly investmentService: InvestmentService;
  readonly assistantInsightService: AssistantInsightService;
}

/**
 * Conexões, contas, extrato, classificação, cartões, faturas, pessoas,
 * recorrências e o resumo do mês: os módulos que dividem os mesmos
 * repositórios e o mesmo reclassificador.
 */
export interface IOpenFinanceModule {
  readonly controllers: readonly IController[];
  /** Os mesmos services das rotas, para o MCP chamar sem duplicar regra. */
  readonly services: IDindinServices;
  /** Uma rodada do job de sync: o `main` a agenda. */
  readonly syncAllConnectionsService: SyncAllConnectionsService;
}

export function createOpenFinanceModule(deps: {
  readonly provider: IOpenFinanceProvider;
  readonly authMiddleware: RequestHandler;
}): IOpenFinanceModule {
  const { authMiddleware } = deps;
  const connectionRepository = new ConnectionRepository();
  const accountRepository = new AccountRepository();
  const movementRepository = new MovementRepository();
  const categoryRepository = new CategoryRepository();
  const ruleRepository = new RuleRepository();
  const billRepository = new BillRepository();
  const investmentRepository = new InvestmentRepository();
  const personRepository = new PersonRepository();
  const settingsRepository = new SettingsRepository();
  const purchaseSplitRepository = new PurchaseSplitRepository();
  const purchaseLabelRepository = new PurchaseLabelRepository();
  const recurrenceRepository = new RecurrenceRepository();
  const loanRepository = new LoanRepository();

  // Um só: é ele que põe as reclassificações em fila.
  const reclassifyService = new ReclassifyService({
    movementRepository,
    accountRepository,
    ruleRepository,
    recurrenceRepository,
    loanRepository,
    personRepository,
    categoryRepository,
    investmentRepository,
  });
  const loanService = new LoanService({
    loanRepository,
    personRepository,
    movementRepository,
    reclassifyService,
  });
  const listConnectionsService = new ListConnectionsService({
    connectionRepository,
    accountRepository,
  });
  const syncConnectionService = new SyncConnectionService({
    provider: deps.provider,
    connectionRepository,
    accountRepository,
    movementRepository,
    billRepository,
    investmentRepository,
    reclassifyService,
  });

  const accountService = new AccountService({ accountRepository, connectionRepository });
  const recurrenceService = new RecurrenceService({
    recurrenceRepository,
    movementRepository,
    accountRepository,
    categoryRepository,
    personRepository,
    reclassifyService,
  });
  const cardService = new CardService({
    accountService,
    billRepository,
    movementRepository,
    purchaseSplitRepository,
    purchaseLabelRepository,
    expectedChargesOf: (accountId) => recurrenceService.expectedChargesOf(accountId),
  });
  const personService = new PersonService({
    personRepository,
    settingsRepository,
    movementRepository,
    accountRepository,
    purchaseSplitRepository,
    cardService,
    loansByPerson: () => loanService.byPerson(),
  });

  const listMovementsService = new ListMovementsService({ movementRepository, cardService });
  const annotateMovementService = new AnnotateMovementService({
    movementRepository,
    categoryRepository,
    ruleRepository,
    personRepository,
    loanRepository,
    reclassifyService,
  });
  const splitService = new SplitService({
    movementRepository,
    accountRepository,
    personRepository,
    purchaseSplitRepository,
    cardService,
  });
  const categoryService = new CategoryService({ categoryRepository });
  const ruleService = new RuleService({ ruleRepository, reclassifyService });
  const investmentService = new InvestmentService({
    investmentRepository,
    connectionRepository,
    accountRepository,
  });
  const assistantInsightService = new AssistantInsightService({
    assistantInsightRepository: new AssistantInsightRepository(),
  });
  const monthSummaryService = new MonthSummaryService({
    movementRepository,
    accountRepository,
    categoryRepository,
    cardService,
    personService,
    recurrenceService,
    loanService,
    investmentRepository,
    assistantInsightService,
  });

  const controllers: readonly IController[] = [
    new ConnectionController({
      createConnectionService: new CreateConnectionService({
        provider: deps.provider,
        connectionRepository,
        syncConnectionService,
        listConnectionsService,
      }),
      listConnectionsService,
      syncConnectionService,
      authMiddleware,
    }),
    new AccountController({
      accountService,
      authMiddleware,
    }),
    new MovementController({
      listMovementsService,
      summarizeMovementsService: new SummarizeMovementsService({ movementRepository }),
      annotateMovementService,
      manualMovementService: new ManualMovementService({
        movementRepository,
        accountRepository,
        categoryRepository,
        personRepository,
        loanRepository,
        reclassifyService,
      }),
      labelService: new LabelService({ movementRepository, purchaseLabelRepository, cardService }),
      authMiddleware,
    }),
    new CategoryController({
      categoryService,
      authMiddleware,
    }),
    new RuleController({
      ruleService,
      authMiddleware,
    }),
    new CardController({ cardService, authMiddleware }),
    new PersonController({
      personService,
      splitService,
      settingsService: new SettingsService({ settingsRepository }),
      authMiddleware,
    }),
    new RecurrenceController({ recurrenceService, authMiddleware }),
    new DashboardController({
      monthSummaryService,
      authMiddleware,
    }),
    new LoanController({ loanService, authMiddleware }),
    new InvestmentController({ investmentService, authMiddleware }),
  ];

  return {
    controllers,
    services: {
      monthSummaryService,
      listMovementsService,
      annotateMovementService,
      splitService,
      accountService,
      cardService,
      personService,
      recurrenceService,
      loanService,
      categoryService,
      ruleService,
      investmentService,
      assistantInsightService,
    },
    syncAllConnectionsService: new SyncAllConnectionsService({
      connectionRepository,
      syncConnectionService,
    }),
  };
}
