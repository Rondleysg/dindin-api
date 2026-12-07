/**
 * Cria a única conta do Dindin.
 *
 *   npm run user:create -- --name "Seu Nome" --email voce@exemplo.com
 *
 * A senha é pedida sem eco no terminal, nunca por argumento (que ficaria no
 * histórico do shell). Fora de um terminal, é lida da primeira linha da
 * entrada padrão: `printf '%s\n' "$SENHA" | npm run user:create -- ...`.
 */
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { connectDatabase, disconnectDatabase } from '@infrastructure/database/mongo-connection';
import { UserRepository } from '@infrastructure/database/repositories/user-repository';
import { ArgonPasswordHasher } from '@infrastructure/security/argon-password-hasher';
import { CreateOwnerService } from '@domain/auth/services/create-owner-service';
import { AppError } from '@shared/errors';

function readHiddenLine(prompt: string): Promise<string> {
  const { stdin, stdout } = process;

  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      const reader = createInterface({ input: stdin });
      reader.once('line', (line) => {
        // Resolve antes de fechar: o `close` dispara na hora e resolveria vazio.
        resolve(line);
        reader.close();
      });
      reader.once('close', () => resolve(''));
    });
  }

  return new Promise((resolve, reject) => {
    let value = '';
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stdout.write('\n');
    };

    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          finish();
          resolve(value);
          return;
        }
        if (char === '\u0003') {
          finish();
          reject(new Error('Cancelado'));
          return;
        }
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
        } else {
          value += char;
        }
      }
    };

    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { name: { type: 'string' }, email: { type: 'string' } },
  });
  if (!values.name || !values.email) {
    throw new Error('Uso: npm run user:create -- --name "Seu Nome" --email voce@exemplo.com');
  }

  const password = await readHiddenLine('Senha (mínimo de 12 caracteres): ');
  if (process.stdin.isTTY) {
    const confirmation = await readHiddenLine('Repita a senha: ');
    if (confirmation !== password) throw new Error('As senhas não conferem');
  }

  await connectDatabase();
  try {
    const service = new CreateOwnerService({
      userRepository: new UserRepository(),
      passwordHasher: new ArgonPasswordHasher(),
    });
    const user = await service.execute({ name: values.name, email: values.email, password });
    process.stdout.write(`Conta criada: ${user.name} <${user.email}>\n`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error: unknown) => {
  const message =
    error instanceof AppError || error instanceof Error ? error.message : String(error);
  process.stderr.write(`Não foi possível criar a conta: ${message}\n`);
  process.exitCode = 1;
});
