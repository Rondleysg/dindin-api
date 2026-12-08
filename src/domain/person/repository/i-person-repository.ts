import { type INewPerson, type IPerson, type IPersonPatch } from '../entity/person';

export interface IPersonRepository {
  /** Em ordem de nome. */
  list(): Promise<readonly IPerson[]>;
  findById(id: string): Promise<IPerson | null>;
  /** `null` se já existe uma pessoa com o mesmo nome comparável. */
  create(person: INewPerson, now: Date): Promise<IPerson | null>;
  /** `null` se não existe; `'DUPLICATE'` se o nome novo colide com outra. */
  update(id: string, patch: IPersonPatch): Promise<IPerson | null | 'DUPLICATE'>;
}
