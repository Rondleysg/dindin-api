import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type IFakeItemData } from './fake-open-finance-provider';
import { parseAccount, parseBill, parseItem, parseTransaction } from './pluggy-schemas';

/** Onde o spike grava o item de sandbox (`npm run pluggy:spike`). */
export const SANDBOX_FIXTURE_DIR = join('test', 'fixtures', 'pluggy', 'sandbox');

interface IAccountFile {
  readonly account: unknown;
  readonly transactions: readonly unknown[];
  readonly bills?: readonly unknown[] | null;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

/**
 * Lê as fixtures do spike pelo mesmo parser do adaptador real: o que passa
 * aqui passaria vindo da Pluggy. `null` se a pasta não existe (imagem de
 * produção, que não leva `test/`).
 */
export function loadSandboxFixture(directory: string = SANDBOX_FIXTURE_DIR): IFakeItemData | null {
  if (!existsSync(join(directory, 'item.json'))) return null;
  const item = parseItem(readJson<unknown>(join(directory, 'item.json')));
  const files = readdirSync(directory)
    .filter((file) => file.startsWith('account-') && file.endsWith('.json'))
    .sort();
  const accountFiles = files.map((file) => readJson<IAccountFile>(join(directory, file)));
  const accounts = accountFiles.map((file) => parseAccount(file.account));
  return {
    item,
    accounts,
    transactions: accountFiles.flatMap((file) => file.transactions.map(parseTransaction)),
    bills: accountFiles.flatMap((file, index) =>
      (file.bills ?? []).map((bill) => parseBill(accounts[index]!.id, bill)),
    ),
  };
}
