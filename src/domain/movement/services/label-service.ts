import { NotFoundError } from '@shared/errors';
import { type CardService } from '@domain/card/services/card-service';
import { type ILabelView } from '../entity/purchase-label';
import { type IMovementRepository } from '../repository/i-movement-repository';
import { type IPurchaseLabelRepository } from '../repository/i-purchase-label-repository';

/**
 * O apelido de um lançamento: um nome que eu entendo no lugar do que o banco
 * escreve ("MP*MERCADOLIV OSASCO BR" → "caixa de som"). Aparece no extrato, na
 * fatura e na cobrança das pessoas. Numa parcela de cartão, vai para a compra
 * inteira, como o rateio.
 */
export class LabelService {
  constructor(
    private readonly deps: {
      readonly movementRepository: IMovementRepository;
      readonly purchaseLabelRepository: IPurchaseLabelRepository;
      readonly cardService: CardService;
    },
  ) {}

  /** Grava o apelido; `null` o tira. */
  async set(movementId: string, label: string | null, now: Date = new Date()): Promise<ILabelView> {
    const movement = await this.deps.movementRepository.findById(movementId);
    if (!movement) throw new NotFoundError('Movimento não encontrado');

    if (movement.installment) {
      const schedule = await this.deps.cardService.scheduleOf(movement.accountId);
      const purchaseKey = schedule?.purchaseKeyOf.get(movement.id);
      if (schedule && purchaseKey) {
        if (label === null) await this.deps.purchaseLabelRepository.delete(purchaseKey);
        else {
          await this.deps.purchaseLabelRepository.save(
            { purchaseKey, accountId: schedule.accountId, label },
            now,
          );
        }
        return { scope: 'PURCHASE', label };
      }
    }
    await this.deps.movementRepository.setLabel(movement.id, label);
    return { scope: 'MOVEMENT', label };
  }
}
