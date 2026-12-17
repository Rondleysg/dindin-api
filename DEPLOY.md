# Deploy e operação

O Dindin foi feito para rodar num lugar só, para uma pessoa: o próprio computador, um mini PC em casa ou uma VM pequena. Sem webhook, a API não precisa de URL pública: só faz chamadas de saída para a Pluggy.

## Rodar

### Com Docker

```bash
cp .env.example .env    # preencha JWT_ACCESS_SECRET, PLUGGY_* e CORS_ORIGINS
docker compose --profile full up -d --build
```

O serviço `api` lê os segredos do `.env`. `MONGO_URI` e `NODE_ENV` vêm do `docker-compose.yml`, que aponta para o Mongo do próprio compose.

Depois, [crie a conta](#criar-a-conta).

### Sem Docker

```bash
npm ci && npm run build
NODE_ENV=production node dist/main.js
```

### Criar a conta

Enquanto o Dindin não tem conta, a tela de entrar vira a de criar conta, e **quem abrir primeiro fica com ela**. Depois disso, a tela não aparece mais, e o banco de dados garante que nunca haja uma segunda conta.

Num servidor acessível pela internet, crie a conta logo depois de ligá-lo. Se ele precisar ficar exposto antes, crie a conta pelo terminal, sem passar pela tela:

```bash
npm ci
npm run user:create -- --name "Seu Nome" --email voce@exemplo.com
```

O comando pede a senha sem mostrá-la. Com o Docker, ele usa o Mongo do compose (porta 27018), que é o `MONGO_URI` do `.env.example`.

### Checklist de produção

- [ ] Conta criada antes de o servidor ficar acessível por outras pessoas ([acima](#criar-a-conta)).
- [ ] `NODE_ENV=production`: cookies `Secure`, log em JSON.
- [ ] `JWT_ACCESS_SECRET` novo, com 48 bytes aleatórios (o comando está no `.env.example`).
- [ ] HTTPS na frente da API (Caddy, nginx, Cloudflare Tunnel). Sem HTTPS, o cookie `Secure` não volta e o login não se mantém.
- [ ] `CORS_ORIGINS` com a origem exata do front, sem barra no fim.
- [ ] Mongo sem porta exposta para fora da máquina.
- [ ] Backup agendado ([BACKUP.md](BACKUP.md)).
- [ ] Lembrete na agenda para a rotação do `clientSecret` (abaixo).
- [ ] Opcional: `SENTRY_DSN`.

## Variáveis

| Variável              | Padrão | O que faz                                                                                                   |
| --------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `SYNC_INTERVAL_HOURS` | `1`    | Intervalo do sync automático. `0` desliga (o botão "Sincronizar" continua)                                  |
| `TRUST_PROXY_HOPS`    | `1`    | Quantos proxies há na frente da API, para ler o IP certo. `2` com a tela na Vercel repassando para o Render |
| `PUBLIC_URL`          | vazio  | O endereço público, sem barra no fim. Liga o OAuth do MCP, para usar o Dindin nos conectores do Claude      |
| `SENTRY_DSN`          | vazio  | Liga o reporte de erros ao Sentry                                                                           |
| `LOG_LEVEL`           | `info` | `debug` mostra cada chamada à Pluggy (só método, rota e status)                                             |

As demais estão no `.env.example`.

## Sync automático

O job roda dentro do processo da API: 30 s depois do boot e a cada `SYNC_INTERVAL_HOURS`. Com mais de uma instância, cada conexão continua com um sync por vez (lock no Mongo), mas as instâncias repetem o trabalho. Rode uma só, ou desligue o job nas outras com `SYNC_INTERVAL_HOURS=0`.

O Meu Pluggy atualiza cada item a cada 24 h, sem atualização manual. Sincronizar mais vezes que isso só encurta o atraso entre a Pluggy ler o banco e o Dindin ler a Pluggy.

No log, cada rodada termina com `Sync automático concluído` e as contagens (`synced`, `fresh`, `busy`, `failed`).

## Rotacionar o `clientSecret` da Pluggy

O `clientSecret` vale **180 dias**. A validade aparece embaixo dele, na página da aplicação no [Dashboard da Pluggy](https://dashboard.pluggy.ai). Vencido, todo `POST /auth` volta `401 CLIENT_SECRET_EXPIRED`, e o log da API mostra `Pluggy recusou as credenciais da aplicação`.

Para trocar, uns dias antes de vencer:

1. No Dashboard, abra a aplicação e clique em **Generate new secret**. Só Owner e Admin conseguem.
2. Deixe marcada a opção de manter o secret anterior funcionando por 24 h. Assim, a API não para enquanto você troca.
3. Copie o secret novo: ele só aparece uma vez.
4. Troque `PLUGGY_CLIENT_SECRET` no `.env` e reinicie a API.
5. Clique em **Sincronizar** numa conexão para conferir.
6. Opcional: **Revoke now** no secret anterior, para encerrá-lo antes das 24 h.
7. Marque na agenda a próxima troca, daqui a 180 dias.

A `apiKey` que a API já tem em memória continua valendo até expirar (2 h); a troca não derruba nada no meio.

Referência: [Credenciais, na documentação da Pluggy](https://docs.pluggy.ai/docs/security/credentials).

## Renovar o consentimento

O consentimento do Open Finance vale 1 ano. O Dindin avisa 30 dias antes, na tela de Conexões e na inicial. Quando vence, o item cai em `LOGIN_ERROR` (`USER_AUTHORIZATION_EXPIRED` no Meu Pluggy), e nada novo é lido até renovar.

Para renovar uma conexão do Meu Pluggy, refaça a autorização pelo próprio Meu Pluggy (no Dashboard da Pluggy, **Connect Account** com o conector MeuPluggy). Se o `itemId` mudar, conecte o novo no Dindin: as contas são reidentificadas e as anotações continuam.

## Revogar o consentimento

A exclusão da conta no Dindin (`DELETE /api/account`, em Configurações) apaga cada item na Pluggy. Segundo a documentação da Pluggy, apagar o item descarta os dados dele e revoga o consentimento do Open Finance "quando aplicável". A documentação não diz se isso alcança a autorização do próprio Meu Pluggy.

Para ter certeza de que nada mais é lido, depois de excluir:

1. **No banco**: abra o app do banco, procure a área de Open Finance (costuma ficar em Segurança ou Privacidade, como "Consentimentos" ou "Compartilhamento de dados") e revogue o compartilhamento com a Pluggy.
2. **No Meu Pluggy**: remova a conexão, ou apague a conta do Meu Pluggy, o que encerra a autorização na hora.
3. **No Dashboard da Pluggy**: confira que a aplicação não tem mais itens.

Para revogar sem apagar o Dindin, faça só os passos 1 e 2: a conexão passa a mostrar o aviso de nova autorização.

## Monitoramento

- `GET /api/health`: o processo está de pé.
- `GET /api/health/ready`: o Mongo responde (503 se não).
- Com `SENTRY_DSN`, os erros inesperados chegam ao Sentry, sem dado pessoal (ver [SECURITY.md](SECURITY.md)).
- A tela de Conexões mostra `STALE` quando uma conexão fica mais de 48 h sem sincronizar: é o sinal de que o job parou.
