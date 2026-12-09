# Segurança

O Dindin guarda extrato bancário. Este documento diz o que ele protege, como, e o que fica por conta de quem o opera.

## Reportar uma vulnerabilidade

Não abra issue pública. Use o **Report a vulnerability** da aba Security do repositório (aviso privado do GitHub). A resposta vem em até 7 dias.

## O modelo

- **Um usuário só.** Não há cadastro aberto nem `userId` nas coleções. A única conta nasce no primeiro acesso, e um índice único no Mongo impede uma segunda, mesmo com dois pedidos ao mesmo tempo. A conta protege o acesso, não separa dados. Isso elimina IDOR por construção.
- **Sem webhook e sem URL pública obrigatória.** A API só faz chamadas de saída para a Pluggy. Pode rodar só na rede local.
- **Só leitura no Open Finance.** O Dindin lê contas, lançamentos e faturas. Não inicia pagamento nem transferência.

## Autenticação

| Item                | Como                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Senha               | argon2id. Mínimo de 12 caracteres, criada na tela de primeiro acesso ou por `npm run user:create`                                          |
| Primeiro acesso     | `POST /api/auth/setup` só funciona sem conta; com ela, 409. Quem chega primeiro fica com a conta: ver [DEPLOY.md](DEPLOY.md#criar-a-conta) |
| Access token        | JWT HS256 de 15 min, só na memória do front                                                                                                |
| Refresh token       | Opaco, rotativo, em cookie `httpOnly`, `SameSite=Strict`, `Secure` em produção, `path=/api/auth`. No banco, só o hash                      |
| Reuso de refresh    | Um refresh já usado encerra todas as sessões                                                                                               |
| Força bruta         | 10 logins errados por IP a cada 15 min; 5 tentativas de exclusão com senha errada                                                          |
| E-mail desconhecido | Mesma mensagem e mesmo tempo de resposta da senha errada                                                                                   |
| Ação destrutiva     | Excluir a conta pede a senha de novo e a frase `EXCLUIR TUDO`                                                                              |

### Chaves de assistente (MCP)

| Item          | Como                                                                                                                                         |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Formato       | `ddn_` mais 32 bytes aleatórios em base64url. O prefixo deixa reconhecer uma chave vazada                                                    |
| No banco      | Só o SHA-256, como o refresh token. O valor aparece uma vez, na criação. A exportação não leva o hash                                        |
| Criar/revogar | Só com login (`/api/tokens`): uma chave nunca cria outra. A revogação vale na hora                                                           |
| Permissões    | `read` lê; `annotate` também anota (classificação, categoria, rateio, empréstimo e regra). As tools de anotar nem aparecem para chave `read` |
| Nada apaga    | Nenhuma tool apaga conta, conexão, lançamento ou regra, nem chama a Pluggy                                                                   |
| Respostas     | Sem documento, e-mail, número de conta (nem os 4 últimos dígitos) ou hash. Um filtro corta esses campos em qualquer nível da resposta        |
| Endpoint      | `POST /mcp`, Streamable HTTP sem sessão. 120 req/min por IP. `GET` e `DELETE` dão 405                                                        |
| Auditoria     | `TOKEN_CREATED`, `TOKEN_REVOKED` e cada `MCP_ANNOTATION`, com o nome da chave e a ação. A chave guarda o último uso                          |

## Dados

- **Nunca o payload cru da Pluggy.** O adaptador descarta documento de terceiros (CPF/CNPJ), linha digitável e o resto de `paymentData`. Da contraparte, fica só o nome.
- **Nunca número de cartão.** Só os quatro últimos dígitos.
- **Logs** (Pino com `redact`): nunca senha, tokens, cookies, `X-API-KEY`, `apiKey`, `clientSecret` nem `paymentData`. Da Pluggy, só método, rota e status, nunca o corpo da resposta.
- **Sentry** (opcional): só a exceção e as tags que o código põe. Sem integrações automáticas, sem requisição, cookies, headers, usuário ou breadcrumbs.
- **Exportação** (`GET /api/export`): tudo menos as sessões, o hash da senha e o hash das chaves. Sai com `Cache-Control: no-store` e fica registrada na auditoria.
- **Exclusão** (`DELETE /api/account`): apaga os itens na Pluggy e todas as coleções. Fica só um registro de que a exclusão aconteceu, sem IP nem navegador.
- **Auditoria**: login certo e errado, exportação, tentativa de exclusão e as chaves de assistente (criação, revogação e cada anotação feita por elas), com IP e navegador. Nunca o e-mail ou a senha tentados. Expira em 180 dias.

## HTTP

- `helmet`, CORS com allowlist estrita (`CORS_ORIGINS`, nunca `*`), corpo limitado a 100 kb, sanitização contra operadores do Mongo (`$`, `.`) no corpo, rate limit geral de 300 req/min por IP.
- Erros esperados devolvem a mensagem; qualquer outro vira 500 genérico com `correlationId`. Stack trace nunca sai na resposta.
- A imagem Docker roda como usuário `node`, não root.

## Segredos

Todos no `.env`, validado por Zod no boot (configuração errada derruba o processo). O `.env` não é versionado.

| Segredo                | Validade     | Rotação                                                                            |
| ---------------------- | ------------ | ---------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`    | Sem prazo    | Trocar encerra todos os access tokens; os refresh continuam                        |
| `PLUGGY_CLIENT_SECRET` | **180 dias** | Ver [DEPLOY.md](DEPLOY.md#rotacionar-o-clientsecret-da-pluggy)                     |
| Senha do usuário       | Sem prazo    | Para trocar, apague o usuário no Mongo e crie de novo pela tela de primeiro acesso |

## Fora do escopo

- Criptografia em repouso: fica com o disco ou o Mongo gerenciado de quem opera.
- HTTPS: fica com o proxy na frente da API (ver [DEPLOY.md](DEPLOY.md)).
- Proteção do próprio computador onde a API roda.
