import { BusinessError, NotFoundError, ValidationError } from '@shared/errors';
import { defaultAnnotation } from '@domain/classification/entity/annotation';
import { type IAccountRepository } from '@domain/connection/repository/i-account-repository';
import { type IMovementRepository } from '@domain/movement/repository/i-movement-repository';
import { type CardService } from '@domain/card/services/card-service';
import { type IShare, type ISplitView, shareProblem } from '../entity/share';
import { type IPersonRepository } from '../repository/i-person-repository';
import { type IPurchaseSplitRepository } from '../repository/i-purchase-split-repository';

export interface ISplitDeps {
  readonly movementRepository: IMovementRepository;
  readonly accountRepository: IAccountRepository;
  readonly personRepository: IPersonRepository;
  readonly purchaseSplitRepository: IPurchaseSplitRepository;
  readonly cardService: CardService;
}

function invalid(field: string, message: string): ValidationError {
  return new ValidationError('Dados inválidos', [{ field, message }]);
}

/** Onde mora o rateio de um movimento: nele mesmo, ou na compra de que ele é parcela. */
type ITarget =
  | { readonly scope: 'MOVEMENT'; readonly movementId: string; readonly totalCents: number }
  | {
      readonly scope: 'PURCHASE';
      readonly purchaseKey: string;
      readonly accountId: string;
      readonly totalCents: number;
    };

/**
 * O rateio de um gasto com pessoas. Editável a qualquer hora: a fatura vem do
 * banco, e o rateio só mexe no saldo das pessoas, que é derivado.
 *
 * Numa parcela de cartão, o rateio vai para a compra inteira e vale para
 * todas as parcelas, inclusive as projetadas.
 */
export class SplitService {
  constructor(private readonly deps: ISplitDeps) {}

  /** Grava o rateio; `null` o tira. */
  async set(
    movementId: string,
    shares: readonly IShare[] | null,
    now: Date = new Date(),
  ): Promise<ISplitView | null> {
    const target = await this.targetOf(movementId, shares !== null);
    if (shares === null) {
      if (target.scope === 'PURCHASE') {
        await this.deps.purchaseSplitRepository.delete(target.purchaseKey);
      } else {
        await this.deps.movementRepository.setSplit(target.movementId, null);
      }
      return null;
    }

    const problem = shareProblem(shares, target.totalCents);
    if (problem) throw invalid('shares', problem);
    await this.assertPeople(shares);
    if (target.scope === 'PURCHASE') {
      await this.deps.purchaseSplitRepository.save(
        {
          purchaseKey: target.purchaseKey,
          accountId: target.accountId,
          shares,
          totalCents: target.totalCents,
        },
        now,
      );
      return { scope: 'PURCHASE', purchaseKey: target.purchaseKey, shares };
    }
    await this.deps.movementRepository.setSplit(target.movementId, shares);
    return { scope: 'MOVEMENT', purchaseKey: null, shares };
  }

  private async targetOf(movementId: string, setting: boolean): Promise<ITarget> {
    const movement = await this.deps.movementRepository.findById(movementId);
    if (!movement) throw new NotFoundError('Movimento não encontrado');
    const { classification } = movement.annotation ?? defaultAnnotation(movement.amountCents);
    if (setting && classification !== 'EXPENSE' && classification !== 'REFUND') {
      throw new BusinessError('Só gasto ou estorno se rateia');
    }

    if (movement.installment) {
      const schedule = await this.deps.cardService.scheduleOf(movement.accountId);
      const key = schedule?.purchaseKeyOf.get(movement.id);
      const purchase = schedule?.purchases.find((p) => p.key === key);
      if (schedule && purchase) {
        return {
          scope: 'PURCHASE',
          purchaseKey: purchase.key,
          accountId: schedule.accountId,
          totalCents: Math.abs(purchase.estimatedTotalCents),
        };
      }
    }
    return {
      scope: 'MOVEMENT',
      movementId: movement.id,
      totalCents: Math.abs(movement.amountCents),
    };
  }

  private async assertPeople(shares: readonly IShare[]): Promise<void> {
    for (const share of shares) {
      if (share.personId === null) continue;
      const person = await this.deps.personRepository.findById(share.personId);
      if (!person) throw invalid('shares', 'Pessoa não encontrada');
      if (person.archivedAt) throw invalid('shares', `${person.name} está arquivada`);
    }
  }
}
