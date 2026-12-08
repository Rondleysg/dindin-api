# Backup

Quase tudo no Dindin pode ser lido de novo da Pluggy: contas, lançamentos e faturas são fatos do banco. O que **não volta** é o que só existe aqui:

- as anotações (classificação, categoria, rateio, pessoa);
- pessoas, saldos iniciais e a data de início;
- regras, categorias próprias e recorrências;
- contas e lançamentos manuais;
- lançamentos com mais de 12 meses, que a Pluggy não devolve mais.

Por isso o backup importa, mesmo com o banco sendo a fonte dos fatos.

## Dois tipos de cópia

|                         | `mongodump`                    | Exportação (`GET /api/export`)                       |
| ----------------------- | ------------------------------ | ---------------------------------------------------- |
| O que é                 | Cópia binária do banco inteiro | JSON legível, pela tela de Configurações             |
| Restaura?               | Sim, com `mongorestore`        | Não há importação: serve para ler, auditar ou migrar |
| Sessões e hash da senha | Inclui                         | Não inclui                                           |
| Para                    | Recuperar de um desastre       | Ter os dados fora do Dindin                          |

Use o `mongodump` como backup de verdade. A exportação é complemento.

## Fazer o backup

Com o Mongo do `docker-compose`:

```bash
mkdir -p ~/backups/dindin
docker exec dindin-mongo mongodump --db dindin --archive --gzip \
  > ~/backups/dindin/dindin-$(date +%F).archive.gz
```

Agendado todo dia às 3h, com o `crontab -e`, guardando os últimos 30:

```cron
0 3 * * * docker exec dindin-mongo mongodump --db dindin --archive --gzip > "$HOME/backups/dindin/dindin-$(date +\%F).archive.gz" && find "$HOME/backups/dindin" -name 'dindin-*.archive.gz' -mtime +30 -delete
```

## Guardar

- **Fora da máquina**: um disco externo ou um armazenamento na nuvem. Backup no mesmo disco não protege de disco que morre.
- **Criptografado**: o arquivo tem o extrato inteiro. Por exemplo, com `age` ou `gpg`:

  ```bash
  gpg --symmetric --cipher-algo AES256 dindin-2026-12-08.archive.gz
  ```

- A senha da criptografia fica no gerenciador de senhas, nunca junto do arquivo.

## Restaurar

```bash
# Pare a API, para o job de sync não escrever no meio.
docker compose --profile full stop api

gunzip -c ~/backups/dindin/dindin-2026-12-08.archive.gz \
  | docker exec -i dindin-mongo mongorestore --archive --drop --nsInclude 'dindin.*'

docker compose --profile full start api
```

`--drop` substitui as coleções pelo conteúdo do backup. Depois de subir, clique em **Sincronizar** em cada conexão: o sync traz o que aconteceu no banco desde a data do backup, e as anotações do backup continuam.

## Testar o backup

Um backup que nunca foi restaurado é uma esperança. Uma vez por mês, restaure num banco separado e confira as contagens:

```bash
gunzip -c ~/backups/dindin/dindin-2026-12-08.archive.gz \
  | docker exec -i dindin-mongo mongorestore --archive --nsFrom 'dindin.*' --nsTo 'dindin_restore.*'
docker exec dindin-mongo mongosh dindin_restore --quiet --eval 'db.movements.countDocuments()'
docker exec dindin-mongo mongosh dindin_restore --quiet --eval 'db.dropDatabase()'
```
