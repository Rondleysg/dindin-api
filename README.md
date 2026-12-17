# Dindin

**Suas contas, cartões e faturas de vários bancos num lugar só, lidos direto do banco pelo Open Finance. Roda na sua máquina, e os dados ficam com você.**

O Dindin é um app de finanças pessoais de código aberto. Você não digita lançamento nenhum: ele lê o que o banco já sabe. Você só acrescenta o que o banco não sabe, como de quem é cada gasto, o que é transferência entre as suas contas e o que ainda vem pela frente.

O Dindin tem duas partes, e você precisa das duas:

- **dindin-api** (este repositório): o servidor, que conversa com os bancos e guarda os dados;
- **[dindin-web](https://github.com/Rondleysg/dindin-web)**: a tela que você usa no navegador.

## Que problemas ele resolve

- **Dinheiro espalhado.** A conta fica num banco, o cartão em outro e a carteira digital num terceiro. Para saber quanto sobrou no mês, você abre vários apps e soma de cabeça.
- **Planilha que dá trabalho.** Digitar cada gasto cansa. E uma planilha uma semana atrasada já não ajuda a decidir nada.
- **Fatura que surpreende.** As compras parceladas aparecem aos poucos, e fica difícil saber quanto das próximas faturas já está comprometido.
- **Conta dividida que ninguém lembra.** Você paga o jantar, a viagem ou a assinatura da família, divide com outras pessoas e, um mês depois, ninguém sabe mais quem deve quanto.
- **Assinaturas esquecidas.** Uma cobrança mensal passa despercebida no meio de centenas de lançamentos.
- **Extrato na mão de terceiros.** Apps de finanças costumam guardar o seu histórico bancário nos servidores deles.

## Como ele resolve

**Lê direto do banco.** A conexão usa o Open Finance, o sistema oficial de compartilhamento de dados bancários no Brasil, por meio da [Pluggy](https://pluggy.ai). Você autoriza cada banco uma vez. A partir daí, saldos, lançamentos, cartões e faturas chegam sozinhos e se atualizam todos os dias.

**O banco é a fonte dos fatos.** O Dindin nunca muda o valor, a data ou a descrição de um lançamento do banco. O que você acrescenta (classificação, categoria, divisão com outras pessoas) fica por cima, e você pode mudar a qualquer momento.

**Faz sozinho o que dá para fazer sozinho.** Pagamento de fatura e transferência entre as suas contas são reconhecidos e não contam como gasto. O que fica em dúvida vai para uma fila "a revisar". Quando você corrige um lançamento, pode transformar a correção numa regra, como "sempre que a descrição tiver UBER, é Transporte".

**Mostra o mês inteiro, inclusive o que ainda vem.** O resumo do mês junta o que entrou, o que saiu, as faturas que vencem e o que as pessoas te devem. Ele mostra a sobra de agora e a sobra prevista, contando o salário que ainda não caiu e as assinaturas que ainda vão ser cobradas.

**Fica com você.** O Dindin roda no seu computador ou num servidor seu, com uma conta só: a sua. Ele só lê os dados, e nunca faz pagamento nem transferência. Em Configurações, você baixa tudo o que ele guarda ou apaga tudo de uma vez.

### O que tem em cada tela

| Tela              | O que você faz ali                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **início**        | O resumo do mês: sobra, receitas, gastos, faturas, o que as pessoas devem e para onde foi o dinheiro. Avisa quando um banco precisa de você  |
| **extrato**       | Todas as contas numa lista só, com filtros. Classifique, categorize e divida gastos, um a um ou vários de uma vez                            |
| **cartões**       | Limite usado e disponível, a fatura aberta e a fechada. Cada fatura mostra os lançamentos e as parcelas que ainda vão cair                   |
| **empréstimos**   | Dinheiro que você emprestou a juros: a taxa ao mês, o cronograma, o que já voltou, o lucro e o que está atrasado. As parcelas vêm do extrato |
| **pessoas**       | Quanto cada pessoa te deve, o que já venceu e o que vai vencer, e uma mensagem de cobrança pronta para copiar                                |
| **recorrentes**   | Assinaturas e receitas fixas, como o salário. O Dindin reconhece cada cobrança no extrato e avisa a que atrasou ou não veio                  |
| **categorias**    | As suas categorias de gasto e de receita, e as regras que classificam sozinhas                                                               |
| **conexões**      | Os bancos conectados, com contas e saldos. Também dá para criar contas manuais, como dinheiro em espécie ou vale-refeição                    |
| **configurações** | Criar chaves para um assistente, baixar todos os seus dados, ver os acessos recentes à sua conta e apagar tudo                               |

## Antes de começar

Você vai precisar de:

- um computador com **[Node.js](https://nodejs.org) 22** ou mais novo, **[Docker](https://docs.docker.com/get-docker/)** e **[git](https://git-scm.com)**. Pode ser o seu próprio computador, um mini PC em casa ou um servidor pequeno;
- uma conta no **[Meu Pluggy](https://meu.pluggy.ai)**, onde você autoriza os seus bancos. Para uso pessoal, é gratuito e aceita até 5 bancos;
- uma conta no **[painel da Pluggy](https://dashboard.pluggy.ai)**, com o mesmo e-mail. É por ele que o Dindin lê o que o Meu Pluggy coletou.

A instalação leva cerca de meia hora. Os comandos abaixo vão no terminal.

## Instalação, passo a passo

### 1. Baixe os dois projetos

Na pasta onde quer guardar o Dindin:

```bash
git clone https://github.com/Rondleysg/dindin-api.git
git clone https://github.com/Rondleysg/dindin-web.git
```

### 2. Pegue as credenciais da Pluggy

1. Entre no [painel da Pluggy](https://dashboard.pluggy.ai) e abra **Applications**. Se a lista estiver vazia, crie uma aplicação.
2. Na página da aplicação, copie o **Client ID** e o **Client Secret**.

O Client Secret só aparece quando é gerado, então guarde-o num lugar seguro. Ele vale 180 dias, e o tópico [No dia a dia](#no-dia-a-dia) explica como trocá-lo.

### 3. Configure o servidor

```bash
cd dindin-api
cp .env.example .env
npm install
```

Abra o arquivo `.env` num editor de texto e preencha três campos:

| Campo                  | O que colocar                                                      |
| ---------------------- | ------------------------------------------------------------------ |
| `JWT_ACCESS_SECRET`    | Um segredo aleatório. Gere com o comando abaixo e cole o resultado |
| `PLUGGY_CLIENT_ID`     | O Client ID do passo 2                                             |
| `PLUGGY_CLIENT_SECRET` | O Client Secret do passo 2                                         |

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

O resto do `.env` já vem pronto para rodar no seu computador.

### 4. Ligue o banco de dados e o servidor

```bash
docker compose up -d mongo
npm run dev
```

O servidor está pronto quando aparece `Dindin API no ar`. Deixe esse terminal aberto.

### 5. Ligue a tela

Em outro terminal, a partir da pasta onde estão os dois projetos:

```bash
cd dindin-web
cp .env.example .env
npm install
npm run dev
```

### 6. Crie a sua conta

Abra [http://localhost:5174](http://localhost:5174) no navegador. No primeiro acesso, a tela pede o seu nome, o seu e-mail e uma senha com pelo menos 12 caracteres. Depois de criar, você já entra.

O Dindin tem uma conta só, e ela é sua: depois que a conta existe, a tela de criar conta não aparece mais.

### 7. Conecte os seus bancos

Repita para cada banco:

1. No **[Meu Pluggy](https://meu.pluggy.ai)**, autorize o banco. Você é levado ao app do banco para confirmar o compartilhamento.
2. No **[painel da Pluggy](https://dashboard.pluggy.ai)**, abra a sua aplicação e entre em **Demo**. Conecte uma conta pelo conector **MeuPluggy**, e não pelo banco direto nem pelo Sandbox. Depois, escolha o banco.
3. Ainda em Demo, na lista **Connected Items**, clique no banco e copie o código que aparece.
4. No Dindin, abra **conexões**, cole o código e clique em **conectar**.

A primeira leitura traz o histórico disponível, em geral os últimos 12 meses, e leva alguns segundos. O Meu Pluggy não deixa o Dindin listar os bancos que você autorizou, e por isso o código é colado à mão, uma vez por banco.

### 8. Deixe do seu jeito

- **extrato → a revisar:** confirme o que o Dindin não soube classificar sozinho. Marque "sempre que…" para não ter que corrigir de novo.
- **pessoas:** cadastre quem divide gastos com você. Depois, use **ratear** no extrato ou na fatura.
- **recorrentes:** cadastre as assinaturas e o salário, para o resumo do mês prever o que ainda vem.
- **conexões → contas manuais:** cadastre o dinheiro em espécie e os cartões de benefício. Os lançamentos delas você digita no extrato.

## Só quer experimentar?

Deixe `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` vazios no passo 3 e pule o passo 2. O servidor liga com um banco de teste, com dados de mentira. No passo 7, cole só este código em **conexões**:

```
da275690-cb5e-454f-ac6d-42f51616121e
```

## No dia a dia

- **Atualização automática.** A Pluggy lê os seus bancos uma vez por dia, e o Dindin busca o que ela leu a cada hora. Para buscar na hora, use o botão **sincronizar**, em conexões. O Dindin só atualiza enquanto o servidor está ligado.
- **Avisos.** Quando um banco precisa de você, aparece um aviso no início e em conexões.
- **Autorização do banco: vale 1 ano.** O Dindin avisa 30 dias antes de vencer. Para renovar, autorize o banco de novo no Meu Pluggy. Se o código da conexão mudar, conecte o novo: as suas anotações continuam. [Mais detalhes](DEPLOY.md#renovar-o-consentimento).
- **Client Secret da Pluggy: vale 180 dias.** Anote na agenda e troque uns dias antes. [Como trocar](DEPLOY.md#rotacionar-o-clientsecret-da-pluggy).
- **Empréstimos.** Cadastre o empréstimo com a pessoa, o valor e a parcela. Quando o Pix dela cai no extrato com o valor da parcela, o Dindin liga sozinho; com um valor diferente, a parcela vai para "a revisar". Se o nome no Pix não for o nome que você deu à pessoa, preencha "como aparece no extrato" no empréstimo.
- **Backup.** Quase tudo pode ser lido de novo do banco, mas as suas anotações, pessoas e regras só existem no Dindin. [Como fazer backup](BACKUP.md).
- **Sempre ligado.** Para o Dindin atualizar mesmo com o seu computador desligado, rode-o num mini PC ou num servidor. [Como instalar num servidor](DEPLOY.md).

## Usar com um assistente

O Dindin tem um servidor MCP, que deixa um assistente como o Claude consultar os seus dados. Com permissão para anotar, ele também classifica, põe categoria, divide gastos e cria regras. Nada que ele faz apaga dado, e ele não fala com a Pluggy.

1. Em **configurações → assistentes (MCP)**, crie uma chave com um nome e escolha **só ler** ou **ler e anotar**. A chave aparece uma vez só.
2. No Claude Code, rode o comando que a tela mostra:

   ```bash
   claude mcp add --transport http dindin http://localhost:3334/mcp --header "Authorization: Bearer ddn_…"
   ```

3. No Claude Desktop, use o [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) no `claude_desktop_config.json`:

   ```json
   {
     "mcpServers": {
       "dindin": {
         "command": "npx",
         "args": [
           "mcp-remote",
           "http://localhost:3334/mcp",
           "--header",
           "Authorization: Bearer ddn_…"
         ]
       }
     }
   }
   ```

4. No Claude na web, no celular e no Claude Duet, o Dindin entra como **conector**, sem chave. Com `PUBLIC_URL` preenchida ([DEPLOY.md](DEPLOY.md#variáveis)), vá em **Configurações → Conectores → Adicionar conector personalizado** e cole `https://<seu endereço>/mcp`. O Claude abre a tela do Dindin, você entra, escolhe **só ler** ou **ler e anotar** e autoriza. A chave criada aparece em configurações com o nome do app, e revogar desconecta.

Peça, por exemplo, "revise o meu mês no Dindin" (há um prompt pronto, `revisar_o_mes`) ou "quanto eu gastei com mercado em novembro?".

> **Privacidade.** O que o assistente lê vai para a empresa que o oferece. Crie uma chave por assistente e revogue em configurações a que não usar mais. Cada anotação feita por um assistente aparece nos acessos, com o nome da chave.

## Privacidade e segurança

- O Dindin **só lê**: não faz pagamento nem transferência.
- A conta é criada na primeira vez que alguém abre a tela. Num servidor acessível pela internet, crie a sua assim que ele ligar ([detalhes](DEPLOY.md#criar-a-conta)).
- Os dados ficam no banco de dados da sua máquina. A Pluggy acessa os bancos que você autorizou, e só eles.
- O Dindin nunca guarda o número completo da conta nem o documento das pessoas com quem você trocou dinheiro.
- Em **configurações**, você vê cada acesso à sua conta, baixa tudo o que o Dindin guarda e apaga tudo, inclusive as conexões na Pluggy.
- Os detalhes estão em [SECURITY.md](SECURITY.md). Achou uma falha de segurança? Não abra issue pública: use **Report a vulnerability**, na aba Security deste repositório.

## Problemas comuns

| O que aparece                                     | O que fazer                                                                                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| "Não foi possível conectar ao Dindin"             | O servidor do passo 4 não está ligado. Confira se o terminal dele continua aberto e sem erro                        |
| O servidor não liga e reclama do `.env`           | Falta algum campo do passo 3, ou o `JWT_ACCESS_SECRET` tem menos de 32 caracteres                                   |
| "A Pluggy recusou as credenciais da aplicação"    | O Client ID ou o Client Secret está errado, ou o secret venceu. Gere outro no painel da Pluggy e troque no `.env`   |
| "A Pluggy não encontrou esse código"              | O código foi copiado do lugar errado. Use o de **Connected Items**, num banco conectado pelo conector **MeuPluggy** |
| "O banco pediu uma nova autorização"              | A autorização venceu ou foi cancelada no banco. Autorize de novo no Meu Pluggy                                      |
| Num servidor, o login some ao recarregar a página | O endereço precisa de HTTPS. Veja o [checklist de produção](DEPLOY.md#checklist-de-produção)                        |
| Esqueci a senha                                   | Não há recuperação por e-mail. Veja [como trocar a senha](#esqueci-a-senha), logo abaixo                            |

### Esqueci a senha

Apague o usuário com o comando abaixo e abra o Dindin: a tela de criar conta volta a aparecer, como no passo 6. As conexões e todos os dados continuam, porque não pertencem ao usuário: o Dindin é de uma pessoa só.

```bash
docker exec dindin-mongo mongosh dindin --quiet --eval 'db.users.deleteMany({}); db.sessions.deleteMany({})'
```

## Para quem quer desenvolver

Arquitetura, convenções, testes e as decisões de cada etapa estão em [docs/DESENVOLVIMENTO.md](docs/DESENVOLVIMENTO.md).

## Licença

[MIT](LICENSE)
