# Prumo

Aplicação Next.js para registrar receitas e despesas com autenticação e banco de dados no Supabase.

## Rodar localmente

Use Node.js 22 ou superior. Na raiz do projeto, execute no PowerShell:

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
```

1. Crie um projeto no Supabase. Em um banco novo, execute [supabase/schema.sql](supabase/schema.sql) e depois as migrations na ordem indicada no [guia do banco](DATABASE.md).
2. Preencha `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` no arquivo `.env.local` com a URL e a chave pública do projeto Supabase.
3. Execute `npm.cmd run dev` e abra [http://localhost:3000](http://localhost:3000). Crie uma conta pela tela de login e confirme o e-mail se o projeto Supabase exigir.

## Confirmação de cadastro

Em **Authentication → URL Configuration** do Supabase, adicione `http://localhost:3000/auth/callback` às URLs de redirecionamento permitidas. Em produção, adicione também a URL do seu domínio com o caminho `/auth/callback`. Abra o link de confirmação no mesmo navegador em que fez o cadastro.

Se o cadastro retornar **Database error saving new user**, consulte os logs de Auth e Postgres no Supabase. O gatilho de cadastro usa a função `public.handle_new_user`, que precisa das tabelas `public.accounts` e `public.categories` para criar os dados iniciais. Em um banco já configurado, use o erro dos logs para identificar o objeto que precisa de correção.

Para gerar e iniciar a versão de produção local, use `npm.cmd run build` e depois `npm.cmd start`. Para rodar o ESLint, use `npm.cmd run lint`.

## Núcleo financeiro e atualização do Supabase

### Banco existente

Antes de publicar a versão da aplicação que usa o núcleo financeiro, aplique
[202611260001_financial_core.sql](supabase/migrations/202611260001_financial_core.sql)
uma única vez pelo fluxo de migrations do projeto ou pelo SQL Editor. O
`schema.sql` é a base histórica e deve ser usado para preparar apenas um banco
novo, antes dessa migration. A atualização roda em uma transação e mantém IDs,
vínculos válidos, valores e datas existentes. Receitas e despesas antigas
recebem status **Recebido** e **Pago**, respectivamente, com a data original
como competência e data efetiva. O vencimento anterior fica em branco.

Se a verificação inicial bloquear a migration, execute as consultas abaixo
como administrador no SQL Editor e revise os IDs retornados antes de reaplicar.
A migration aborta sem alterar os dados quando encontra uma associação
incompatível ou um valor monetário legado inválido.

```sql
select c.id, c.parent_id
from public.categories c
join public.categories p on p.id = c.parent_id
where c.user_id <> p.user_id or c.kind <> p.kind or p.parent_id is not null;

select t.id, t.account_id, t.category_id
from public.transactions t
left join public.accounts a on a.id = t.account_id
left join public.categories c on c.id = t.category_id
where a.user_id <> t.user_id or c.user_id <> t.user_id
   or c.kind <> t.kind or t.amount = 'NaN'::numeric;

select id from public.accounts where initial_balance = 'NaN'::numeric;
```

### Como os saldos funcionam

- **Resultado mensal**: receitas menos despesas pela data de competência,
  incluindo pendentes. Os gráficos agrupam subcategorias na categoria principal.
- **Saldo bancário acumulado**: saldo inicial mais movimentos efetivos até a
  menor data entre hoje e o fim do mês selecionado. Lançamentos sem conta
  aparecem no resultado mensal e ficam fora dos saldos bancários.
- **Saldo previsto**: saldo inicial mais movimentos efetivos até o fim do mês e
  lançamentos pendentes com vencimento até esse mesmo dia, inclusive atrasados.
  Transferências com data futura entram na previsão quando estão dentro do horizonte.
- **Saldo disponível e patrimônio total**: somas das contas marcadas para cada
  finalidade. Arquivar impede novos vínculos e preserva o histórico e a
  participação que o usuário configurou. Arquivar uma categoria principal
  também retira suas subcategorias das opções para novos lançamentos.
- **Transferência**: um único registro com origem, destino, data e valor. Os
  dois efeitos são derivados pelo banco no cálculo, com o mesmo valor e sinais
  opostos. Criar, editar e excluir a transferência altera os dois lados juntos.

### Pontos de extensão do modelo

O núcleo mantém lançamentos de receita e despesa separados das transferências
entre contas, com valores em BRL e datas independentes de competência,
vencimento e efetivação. O PostgreSQL calcula saldos com `numeric` e a interface
agrega valores em centavos inteiros. Use tabelas específicas para os próximos
módulos e vínculos compostos com `user_id` para preservar o isolamento.

- **Cartões e faturas**: compras e faturas devem ter entidades próprias e o
  pagamento da fatura deve produzir um único efeito bancário. A classificação
  por competência pode vir das compras, evitando dupla contagem.
- **Parcelamentos e recorrências**: vincule os lançamentos a uma série e use
  chave única por parcela ou ocorrência para impedir materializações duplicadas.
- **Investimentos**: uma conta do tipo investimento pode organizar caixa hoje.
  Posições, operações, cotações e avaliação de patrimônio precisam de entidades
  específicas.
- **Metas**: modele alvo e aportes separadamente e vincule aportes a
  movimentações existentes quando aplicável.

### Verificações locais

```powershell
npm.cmd exec tsc -- --noEmit
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

Os testes usam PostgreSQL em memória (PGlite) com duas identidades e executam
o schema inicial seguido da migration. Não precisam de credenciais do Supabase.

## Cartões de crédito e faturas (etapa 03)

Use **Cartões** no menu para cadastrar ou editar cartão, configurar limite e
dias de fechamento e vencimento, registrar uma compra à vista e consultar as
faturas. Informe um nome e personalize a cor se desejar. O aplicativo guarda
somente os últimos quatro dígitos, quando informados. Arquivar bloqueia novas
compras e mantém a consulta, os pagamentos e os estornos. Em **Transações**,
as faturas aparecem em grupos expansíveis com seus lançamentos e ações.

### Aplicar no Supabase

Para um banco existente, aplique somente as migrations pendentes nesta ordem:

1. [202611260001_financial_core.sql](supabase/migrations/202611260001_financial_core.sql).
2. [202611260002_credit_cards.sql](supabase/migrations/202611260002_credit_cards.sql).

Para um banco novo, execute [schema.sql](supabase/schema.sql) primeiro e então
as duas migrations. Use o fluxo de migrations versionado já adotado pelo
projeto ou execute cada arquivo pendente uma única vez pelo SQL Editor.
Publique a aplicação após a migration de cartões. A etapa 03 roda em uma
transação, adiciona as tabelas e estende a view e a função de saldos existentes.
Os lançamentos anteriores permanecem com os mesmos IDs, datas e valores.

### Entidades e integridade

| Entidade | Responsabilidade e vínculos |
| --- | --- |
| `credit_cards` | Titular, identidade visual, limite em BRL e regras de ciclo |
| `credit_invoices` | Fatura única por usuário, cartão e mês de fechamento, com datas de fechamento e vencimento persistidas |
| `credit_purchases` | Compra à vista com data de competência, categoria de despesa opcional e fatura do mesmo cartão |
| `credit_invoice_payments` | Pagamento efetivo, vinculado à fatura e à conta pagadora do mesmo usuário |
| `credit_purchase_refunds` | Estorno total ou parcial vinculado à compra, aplicado à fatura original e, se houver excedente, a um ciclo de crédito |

Todas as tabelas têm RLS. As chaves estrangeiras compostas conservam o
proprietário e o cartão em cada vínculo. A role `authenticated` consulta seus
registros e gerencia a configuração dos cartões. As operações financeiras usam
RPCs com permissões explícitas, verificação de `auth.uid()`, caminho de busca
fixo e bloqueio por cartão. IDs de requisição permitem repetir compras,
pagamentos e estornos com os mesmos dados sem gravá-los duas vezes. As views
respeitam a RLS e a aplicação usa as credenciais públicas e a sessão do usuário.

### Regras adotadas

- A compra feita no dia do fechamento ainda pertence àquele ciclo. Um dia
  superior ao último dia do mês é limitado ao último dia disponível. O
  vencimento é a primeira ocorrência configurada estritamente após o
  fechamento. Alterar os dias do cartão afeta a criação de novos ciclos.
- A competência da compra segue a data da compra, inclusive quando o usuário
  troca a fatura. A associação manual respeita o histórico de pagamentos,
  estornos e faturas liquidadas. Quando o ciclo automático já foi liquidado,
  a compra é atribuída ao próximo ciclo elegível.
- O limite utilizado é o valor das compras menos pagamentos e estornos,
  com piso zero. O limite disponível tem piso zero e um cartão pode registrar
  gastos acima do limite configurado. A previsão bancária incorpora os
  pagamentos efetivamente associados a uma conta, sem presumir qual conta
  pagará as faturas ainda em aberto.
- O pagamento reduz a fatura e o saldo da conta pagadora na data efetiva. O
  resultado mensal reconhece só a compra como despesa. Estornos reduzem a
  despesa pela data do estorno e abatem primeiro o saldo em aberto da fatura
  original. O excedente vira crédito em outro ciclo, utilizável naquele mês e
  nos seguintes. Os pagamentos já registrados ficam preservados.
- Faturas com saldo após o vencimento exibem **Atrasada**, mesmo quando já
  receberam parte do pagamento. O detalhamento mostra os pagamentos e o
  saldo restante.

Os testes de cartões aplicam as duas migrations em PostgreSQL local (PGlite).
Use `npm.cmd test` para rodar as suítes de cartões e do núcleo financeiro. O
[ROADMAP.md](ROADMAP.md) registra os pontos de extensão para as próximas etapas.

## Parcelamentos (etapa 04)

Em **Transações → Parceladas**, selecione **Nova compra parcelada**. O mesmo
formulário está disponível em **Novo lançamento → Parcelado** e em
**Cartões → Nova compra → Parcelado**. Informe o valor total ou o valor por parcela.
O total é dividido em centavos inteiros. Se sobrar um centavo, ele é
distribuído às primeiras parcelas (por exemplo, R$ 1.000,00 em três parcelas
gera R$ 333,34, R$ 333,33 e R$ 333,33).

### Migration e modelo

Aplique [202611260003_installments.sql](supabase/migrations/202611260003_installments.sql)
uma única vez depois das migrations 001 (núcleo) e 002 (cartões). Em um banco
novo, comece por [schema.sql](supabase/schema.sql) e execute as três migrations
em ordem. Em um banco existente, execute apenas as pendentes, pelo mecanismo
de migrations do projeto ou no SQL Editor. Publique esta versão depois da
migration. A migration é transacional e mantém os lançamentos existentes.

| Entidade | Responsabilidade |
| --- | --- |
| `installment_plans` | Compra original, valor e quantidade original, cartão ou conta, categoria ou subcategoria, próximo índice inicial e histórico informado |
| `installment_parts` | Número e valor originais. Cada parcela gerada vincula exatamente uma transação bancária ou uma compra existente do cartão. Parcelas históricas ficam sem lançamento. |
| `installment_events` | Edições, cancelamentos, pagamentos e antecipações, com os valores e vínculos antes/depois da operação |
| `installment_schedule` | Consulta do cronograma, do saldo e do status de cada parcela a partir dos lançamentos e faturas |

As três tabelas novas usam RLS. Chaves estrangeiras compostas validam a
propriedade das relações. A role `authenticated` consulta os dados e chama
RPCs explícitas para criar e alterar parcelamentos. Os IDs de requisição,
o número único por compra e o bloqueio por compra ou cartão protegem contra
reenvios duplicados e gravações concorrentes. As alterações em parcelas
bancárias vinculadas passam pelo módulo de parcelamentos.

### Datas, saldos e alterações

- Fora do cartão, a competência usa o mês do vencimento. O vencimento segue o
  dia informado, limitado ao último dia de cada mês, e cada parcela é paga
  individualmente. A data efetiva reduz o saldo bancário.
- No cartão, a competência segue o mês de fechamento da fatura. A primeira
  fatura pode ser calculada pela data da compra ou selecionada manualmente.
  As demais seguem ciclos mensais. O cartão compromete o limite de todos os
  valores em aberto. Pagamentos parciais e créditos são atribuídos às compras
  da fatura em ordem de registro e afetam o saldo restante de cada parcela.
- Para uma compra já iniciada, informe o número da próxima parcela e seu
  vencimento ou fatura. Parcelas anteriores ficam no histórico sem gerar
  despesa ou caixa retroativos. Um valor histórico informado serve como
  registro. Na ausência dele, usa-se a soma nominal das parcelas anteriores.
- O cancelamento extingue o saldo em aberto. Pagamentos anteriores ficam
  registrados. Na edição, o valor original da compra continua disponível
  mesmo quando o valor de uma parcela futura é ajustado.
- Antecipações exigem confirmação. Fora do cartão, liquidam as parcelas
  selecionadas na data informada. No cartão, movem parcelas em aberto para
  uma fatura anterior elegível. A baixa da conta continua vinculada ao
  pagamento da fatura. O desconto é distribuído em centavos entre as parcelas
  selecionadas e registrado no histórico.
- A projeção de 12 meses agrupa o saldo em aberto por vencimento, começando
  pelo mês atual. Em Contas, o previsto consolidado deduz parcelas de cartão
  até o horizonte escolhido, sem presumir a conta pagadora. Pendências
  bancárias já estão no previsto da conta e entram uma única vez. O patrimônio
  líquido estimado de hoje deduz o saldo devedor dos cartões e os parcelamentos
  bancários em aberto dos ativos selecionados.
- Estornos reduzem a obrigação pela regra da fatura. Para parcelas futuras,
  a dedução no resultado mensal acompanha o mês programado; para parcelas
  já contabilizadas, ela segue a data do estorno.

A suíte [installments.test.mjs](tests/installments.test.mjs) cobre a criação
e a reversão atômicas, os cenários de datas e arredondamento, o limite,
os saldos, as alterações e as políticas de acesso em PostgreSQL local.

## Lançamento unificado e recorrências (etapa 05)

**Novo lançamento** centraliza receita, despesa e transferência.
Despesas podem ser únicas, parceladas ou recorrentes. Receitas podem ser
únicas ou recorrentes. No cartão, **Nova compra** abre o mesmo formulário
com o cartão selecionado. Na página de **Transações**, use **Todas**,
**Recorrentes** ou **Parceladas** para consultar e gerenciar seus movimentos.
As instruções antigas que mencionam Parcelamentos como área independente
passam a apontar para a aba **Parceladas**.

Aplique [202611260004_unified_recurring.sql](supabase/migrations/202611260004_unified_recurring.sql)
depois da 003. Consulte o [guia de banco e implantação](DATABASE.md),
as [regras de negócio](BUSINESS_RULES.md), a [arquitetura](ARCHITECTURE.md)
e os [requisitos](REQUIREMENTS.md).

## Design System

Consulte [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) para tokens, componentes,
temas e orientações de interface.

## Validação da Etapa 13

`npm.cmd run lint`, `npm.cmd exec tsc -- --noEmit`, `npm.cmd test -- --test-concurrency=1` e `npm.cmd run build` passaram nesta etapa. O modo serial evita esgotamento de memória do PGlite no executor Windows. Ainda não há testes E2E ou capturas visuais automatizadas configurados no repositório.

A migration `202612220001_bulk_transaction_category.sql` acrescenta a RPC de categoria em lote. Aplicar ambas as migrations pendentes da etapa 12/13 por ambiente com `supabase db push`.
