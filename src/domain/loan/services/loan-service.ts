import { NotFoundError, BusinessError, ValidationError } from '@shared/errors';
import { toCivilDate } from '@shared/time/civil-date';
import { matchableText } from '@domain/classification/entity/text';
import { type ReclassifyService } from '@domain/classification/services/reclassify-service';
import { type IMovement } from '@domain/movement/entity/movement';
import { allocationsOf } from '@domain/classification/entity/allocation';
import { type IMonthLoan } from '@domain/person/services/person-month';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type IPersonRepository } from '@domain/person/repository/i-person-repository';
import {
  assertLoanTerms,
  type ILoan,
  type ILoanFrequency,
  type ILoanPayment,
  type ILoanPriorPayment,
  type ILoanTerms,
} from '../entity/loan';
import { type ILoanRepository } from '../repository/i-loan-repository';
import {
  analyzeLoan,
  type ILoanAnalysis,
  type ILoanProgress,
  type ILoanReturns,
  loanReturns,
} from './analyze-loan';
import { buildLoanPortfolio, type ILoanPortfolio } from './build-loan-portfolio';
import { type ILoanWithPayments } from './loan-inflow';
import { type ILoanInstallmentProgress } from './loan-schedule';

const NOT_FOUND_MESSAGE = 'Empréstimo não encontrado';
/** O mínimo de letras do trecho que reconhece a pessoa no extrato. */
export const MIN_LOAN_CONTAINS = 3;

export interface ILoanInput {
  readonly personId: string;
  readonly principalCents: number;
  readonly installmentCents: number;
  readonly installmentsCount: number;
  readonly frequency: ILoanFrequency;
  readonly lentOn: string;
  readonly firstDueDate: string;
  /** Como a pessoa aparece no extrato; vazio = o nome dela. */
  readonly contains?: string | null;
  readonly note?: string | null;
  /** Recebimentos de antes do Dindin, sem lançamento no extrato. */
  readonly priorPayments?: readonly ILoanPriorPayment[];
}

export type ILoanPreviewInput = Omit<
  ILoanInput,
  'personId' | 'contains' | 'note' | 'priorPayments'
>;

export interface ILoanView {
  readonly id: string;
  readonly personId: string;
  readonly personName: string;
  readonly principalCents: number;
  readonly installmentCents: number;
  readonly installmentsCount: number;
  readonly frequency: ILoanFrequency;
  readonly lentOn: string;
  readonly firstDueDate: string;
  readonly lastDueDate: string;
  readonly contains: string | null;
  readonly note: string | null;
  /** Recebimentos de antes do Dindin, do mais antigo para o mais novo. */
  readonly priorPayments: readonly ILoanPriorPayment[];
  readonly status: ILoan['status'];
  readonly writtenOffOn: string | null;
  readonly returns: ILoanReturns;
  readonly progress: ILoanProgress;
}

/** Um movimento do extrato ligado ao empréstimo. */
export interface ILoanMovementView {
  readonly movementId: string;
  readonly date: string;
  readonly amountCents: number;
  readonly description: string;
  /** Reconhecido pelo Dindin e ainda não confirmado. */
  readonly toReview: boolean;
  /** Num Pix dividido, o valor inteiro recebido; `amountCents` é só a parte deste empréstimo. */
  readonly receivedCents: number | null;
}

export interface ILoanDetailView {
  readonly loan: ILoanView;
  readonly installments: readonly ILoanInstallmentProgress[];
  /** As parcelas recebidas, da mais nova para a mais antiga. */
  readonly payments: readonly ILoanMovementView[];
  /** O dinheiro que saiu, se estiver ligado. */
  readonly disbursements: readonly ILoanMovementView[];
}

export interface ILoanDeps {
  readonly loanRepository: ILoanRepository;
  readonly personRepository: IPersonRepository;
  readonly movementRepository: IMovementRepository;
  readonly reclassifyService: ReclassifyService;
  readonly today?: () => string;
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

function normalizeContains(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === '') return null;
  const contains = matchableText(value);
  if (contains.length < MIN_LOAN_CONTAINS) {
    throw invalid('contains', `Use pelo menos ${MIN_LOAN_CONTAINS} letras`);
  }
  return contains;
}

function normalizeNote(value: string | null | undefined): string | null {
  const note = value?.trim() ?? '';
  return note === '' ? null : note;
}

function movementView(movement: IMovement, part: number | null = null): ILoanMovementView {
  return {
    movementId: movement.id,
    date: movement.date,
    amountCents: part ?? movement.amountCents,
    description: movement.description,
    toReview: movement.annotation?.lowConfidence === true,
    receivedCents: part === null ? null : movement.amountCents,
  };
}

/** Quanto deste movimento é do empréstimo: a parte no Pix dividido, ou o valor inteiro. */
function loanPartOf(movement: IMovement, loanId: string): number {
  return allocationsOf(movement)
    .filter((a) => a.kind === 'LOAN' && a.loanId === loanId)
    .reduce((sum, a) => sum + a.amountCents, 0);
}

function view(analysis: ILoanAnalysis, personName: string): ILoanView {
  const { loan } = analysis;
  return {
    id: loan.id,
    personId: loan.personId,
    personName,
    principalCents: loan.principalCents,
    installmentCents: loan.installmentCents,
    installmentsCount: loan.installmentsCount,
    frequency: loan.frequency,
    lentOn: loan.lentOn,
    firstDueDate: loan.firstDueDate,
    lastDueDate: analysis.lastDueDate,
    contains: loan.contains,
    note: loan.note,
    priorPayments: loan.priorPayments,
    status: loan.status,
    writtenOffOn: loan.writtenOffOn,
    returns: analysis.returns,
    progress: analysis.progress,
  };
}

/**
 * Os empréstimos. Os recebimentos não se digitam: são os movimentos do
 * extrato classificados como parcela e ligados ao empréstimo. Por isso tudo o
 * que muda o contrato pede uma reclassificação, que reconhece as parcelas de
 * novo.
 */
export class LoanService {
  constructor(private readonly deps: ILoanDeps) {}

  private today(): string {
    return this.deps.today?.() ?? toCivilDate(new Date());
  }

  /** Cada empréstimo com os seus recebimentos e os movimentos ligados. */
  async withPayments(): Promise<
    readonly (ILoanWithPayments & { readonly movements: readonly IMovement[] })[]
  > {
    const [loans, movements] = await Promise.all([
      this.deps.loanRepository.list(),
      this.deps.movementRepository.listLoanMovements(),
    ]);
    const byLoan = new Map<string, IMovement[]>();
    for (const movement of movements) {
      // Um Pix dividido pode pagar mais de um empréstimo: entra em cada um.
      const loanIds = new Set(
        movement.annotation?.classification === 'COLLECTION'
          ? allocationsOf(movement).flatMap((a) => (a.kind === 'LOAN' ? [a.loanId] : []))
          : movement.annotation?.loanId
            ? [movement.annotation.loanId]
            : [],
      );
      for (const loanId of loanIds) byLoan.set(loanId, [...(byLoan.get(loanId) ?? []), movement]);
    }
    return loans.map((loan) => {
      const linked = byLoan.get(loan.id) ?? [];
      const payments: ILoanPayment[] = [
        ...loan.priorPayments.map((p) => ({ movementId: null, ...p })),
        ...linked
          .map((m) => ({ movementId: m.id, date: m.date, amountCents: loanPartOf(m, loan.id) }))
          .filter((payment) => payment.amountCents > 0),
      ];
      return { loan, payments, movements: linked };
    });
  }

  private async analyzed(): Promise<
    {
      readonly analysis: ILoanAnalysis;
      readonly personName: string;
      readonly payments: readonly ILoanPayment[];
      readonly movements: readonly IMovement[];
    }[]
  > {
    const today = this.today();
    const [entries, people] = await Promise.all([
      this.withPayments(),
      this.deps.personRepository.list(),
    ]);
    const names = new Map(people.map((p) => [p.id, p.name]));
    return entries.map(({ loan, payments, movements }) => ({
      analysis: analyzeLoan({ loan, payments, today }),
      personName: names.get(loan.personId) ?? '',
      payments,
      movements,
    }));
  }

  async list(filter: { readonly personId?: string } = {}): Promise<readonly ILoanView[]> {
    return (await this.analyzed())
      .filter((e) => !filter.personId || e.analysis.loan.personId === filter.personId)
      .map((e) => view(e.analysis, e.personName));
  }

  async detail(id: string): Promise<ILoanDetailView> {
    const entry = (await this.analyzed()).find((e) => e.analysis.loan.id === id);
    if (!entry) throw new NotFoundError(NOT_FOUND_MESSAGE);
    const byDateDesc = (a: IMovement, b: IMovement): number =>
      b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
    const linked = [...entry.movements].sort(byDateDesc);
    return {
      loan: view(entry.analysis, entry.personName),
      installments: entry.analysis.installments,
      payments: linked
        .filter(
          (m) =>
            m.annotation?.classification === 'LOAN_REPAYMENT' ||
            m.annotation?.classification === 'COLLECTION',
        )
        .map((m) =>
          m.annotation?.classification === 'COLLECTION'
            ? movementView(m, loanPartOf(m, id))
            : movementView(m),
        ),
      disbursements: linked
        .filter((m) => m.annotation?.classification === 'LOAN_DISBURSEMENT')
        .map((m) => movementView(m)),
    };
  }

  /**
   * Os empréstimos de pé de cada pessoa, com o que foi pago em cada parcela:
   * o que a tela de pessoas cobra no mês. O dado como perdido fica de fora.
   */
  async byPerson(): Promise<ReadonlyMap<string, readonly IMonthLoan[]>> {
    const result = new Map<string, IMonthLoan[]>();
    for (const { analysis } of await this.analyzed()) {
      const { loan } = analysis;
      if (loan.status !== 'ACTIVE') continue;
      result.set(loan.personId, [
        ...(result.get(loan.personId) ?? []),
        {
          id: loan.id,
          principalCents: loan.principalCents,
          installmentsCount: loan.installmentsCount,
          installments: analysis.installments,
        },
      ]);
    }
    return result;
  }

  async portfolio(): Promise<ILoanPortfolio> {
    return buildLoanPortfolio({ entries: await this.analyzed(), today: this.today() });
  }

  /** O retorno de um contrato antes de cadastrar: a taxa enquanto se digita. */
  preview(input: ILoanPreviewInput): ILoanReturns {
    const terms = { ...input, personId: '', contains: null, note: null, priorPayments: [] };
    assertLoanTerms(terms);
    return loanReturns(terms);
  }

  async create(input: ILoanInput, now: Date = new Date()): Promise<ILoanView> {
    const terms = await this.terms(input);
    const loan = await this.deps.loanRepository.create(terms, now);
    await this.deps.reclassifyService.execute();
    return (await this.detail(loan.id)).loan;
  }

  /** Corrige o contrato inteiro: nada derivado é gravado, então os recebimentos só se redistribuem. */
  async update(id: string, input: Partial<ILoanInput>): Promise<ILoanView> {
    const current = await this.deps.loanRepository.findById(id);
    if (!current) throw new NotFoundError(NOT_FOUND_MESSAGE);
    const terms = await this.terms(
      {
        personId: input.personId ?? current.personId,
        principalCents: input.principalCents ?? current.principalCents,
        installmentCents: input.installmentCents ?? current.installmentCents,
        installmentsCount: input.installmentsCount ?? current.installmentsCount,
        frequency: input.frequency ?? current.frequency,
        lentOn: input.lentOn ?? current.lentOn,
        firstDueDate: input.firstDueDate ?? current.firstDueDate,
        contains: input.contains !== undefined ? input.contains : current.contains,
        note: input.note !== undefined ? input.note : current.note,
        priorPayments: input.priorPayments ?? current.priorPayments,
      },
      current.personId,
    );
    await this.deps.loanRepository.update(id, terms);
    await this.deps.reclassifyService.execute();
    return (await this.detail(id)).loan;
  }

  /** Só sem movimento ligado: com recebimento, o caminho é a baixa. */
  async delete(id: string): Promise<void> {
    const loan = await this.deps.loanRepository.findById(id);
    if (!loan) throw new NotFoundError(NOT_FOUND_MESSAGE);
    if ((await this.deps.movementRepository.countByLoan(id)) > 0) {
      throw new BusinessError(
        'Este empréstimo tem lançamentos do extrato ligados. Desligue-os antes, ou dê baixa',
      );
    }
    await this.deps.movementRepository.clearManualLoan(id);
    await this.deps.loanRepository.delete(id);
    await this.deps.reclassifyService.execute();
  }

  /** Dar o dinheiro como perdido. Baixar de novo mantém a data original. */
  async writeOff(id: string, on?: string): Promise<ILoanView> {
    const loan = await this.deps.loanRepository.findById(id);
    if (!loan) throw new NotFoundError(NOT_FOUND_MESSAGE);
    if (loan.status !== 'WRITTEN_OFF') {
      await this.deps.loanRepository.update(id, {
        status: 'WRITTEN_OFF',
        writtenOffOn: on ?? this.today(),
      });
    }
    return (await this.detail(id)).loan;
  }

  /** Desfaz a baixa: a pessoa voltou a pagar, ou foi engano. */
  async reactivate(id: string): Promise<ILoanView> {
    const loan = await this.deps.loanRepository.findById(id);
    if (!loan) throw new NotFoundError(NOT_FOUND_MESSAGE);
    if (loan.status !== 'ACTIVE') {
      await this.deps.loanRepository.update(id, { status: 'ACTIVE', writtenOffOn: null });
    }
    return (await this.detail(id)).loan;
  }

  private async terms(input: ILoanInput, currentPersonId?: string): Promise<ILoanTerms> {
    const person = await this.deps.personRepository.findById(input.personId);
    if (!person) throw invalid('personId', 'Pessoa não encontrada');
    // Pessoa arquivada só fica se já era a do empréstimo.
    if (person.archivedAt && person.id !== currentPersonId) {
      throw invalid('personId', `${person.name} está arquivada`);
    }
    const terms: ILoanTerms = {
      personId: input.personId,
      principalCents: input.principalCents,
      installmentCents: input.installmentCents,
      installmentsCount: input.installmentsCount,
      frequency: input.frequency,
      lentOn: input.lentOn,
      firstDueDate: input.firstDueDate,
      contains: normalizeContains(input.contains),
      note: normalizeNote(input.note),
      priorPayments: [...(input.priorPayments ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    };
    assertLoanTerms(terms);
    return terms;
  }
}
