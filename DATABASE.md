# Banco de dados e implantação

Em banco novo, aplique [schema.sql](supabase/schema.sql) e depois as
migrations abaixo. Em banco existente, execute somente as pendentes e
publique a aplicação após aplicá-las.

1. [001 — Núcleo financeiro](supabase/migrations/202611260001_financial_core.sql).
2. [002 — Cartões e faturas](supabase/migrations/202611260002_credit_cards.sql).
3. [003 — Parcelamentos](supabase/migrations/202611260003_installments.sql).
4. [004 — Lançamento unificado e recorrências](supabase/migrations/202611260004_unified_recurring.sql).

Use a ferramenta de migrations do projeto ou execute cada arquivo
pendente uma única vez no SQL Editor. A migration 004 acrescenta campos
opcionais de observação, meio de pagamento, instituição e conta padrão
do cartão. Ela preserva IDs, valores e datas dos registros existentes.

| Entidade | Função |
| --- | --- |
| `recurring_rules` | Proprietário, tipo, fonte, calendário e estado da série |
| `recurring_terms` | Valores, descrição, categoria e notas com uma posição de início na série |
| `recurring_occurrences` | Vencimento, valor e estados da posição única. Pode vincular uma transação bancária ou uma compra e fatura do cartão. |
| `recurring_series`, `recurring_occurrence_feed` | Views de gestão, com acesso limitado pela RLS |
| `credit_invoice_activity` | Contagem e total previsto adicional por fatura |

As tabelas novas usam RLS e vínculos compostos do mesmo usuário. A role
`authenticated` consulta as próprias regras e ocorrências e grava pelas
RPCs autorizadas. As RPCs validam `auth.uid()` e bloqueiam a série e,
quando aplicável, o cartão. Usuários anônimos ficam sem acesso às
operações financeiras. A aplicação usa a sessão comum do Supabase.

As ocorrências previstas do cartão ficam na tabela de ocorrências.
A confirmação registra a compra pelo serviço de cartão. As bancárias
reutilizam a tabela de transações, com edição pelo fluxo de recorrência.
Ignorar e cancelar preservam a posição da ocorrência e retiram o lançamento
dos cálculos. Valores monetários usam `numeric(12,2)` no banco.

## Etapa 06 — Investimentos

Depois das migrations 001–004, aplique [005 — Investimentos](supabase/migrations/202611270001_investments.sql), identificada pela versão `202611270001`. Em um projeto remoto já vinculado, use `supabase db push`. Se usar o SQL Editor, execute o arquivo completo uma vez no ambiente desejado, antes de publicar o frontend. Em instalações novas com o esquema legado, siga primeiro a sequência anterior. Use o ambiente de homologação para conferir carteiras e operações migradas.

| Entidade | Função |
| --- | --- |
| `accounts`, `investment_positions` | Carteira no cadastro de contas, caixa e posições opcionais vinculadas ao proprietário |
| `transfers` | Fonte das pernas, classificação, taxa, rendimento incluído, status, cancelamento lógico e dados de idempotência |
| `investment_valuations` | Valores observados, saldo anterior e diferença patrimonial por escopo |
| `investment_goals` | Configurações mensais efetivas, tipo de meta e categorias elegíveis |
| `recurring_rules`, `recurring_occurrences` | Destino da série e transferência associada à confirmação |
| `finance_cash_effects`, `finance_scope_balances`, `finance_balances` | Efeitos de caixa, posição e total da conta |
| `financial_entries`, `investment_monthly`, `investment_history`, `finance_recognized_obligations` | Leitura unificada, metas e fluxos mensais, histórico observado e obrigações atuais |

As novas tabelas aplicam RLS e GRANTs explícitos. FKs de posições, carteiras e transferências incluem o proprietário. A seleção de categorias da meta é validada contra as categorias de receita do usuário. As RPCs de escrita verificam a sessão, usam chaves de requisição e serializam gravações de investimento por proprietário. Editar ou cancelar uma transferência afeta ambas as pernas dentro da mesma transação. A versão lida pela interface protege contra alterações concorrentes. Taxas e rendimentos incluídos são linhas derivadas da transferência, sem registros de caixa extras.

Para carteiras antigas sem data de saldo inicial, o gráfico passa a incluir a carteira a partir de uma referência explícita ou da primeira avaliação. A migration mantém as contas, transferências e datas já registradas.

## Etapa 07 — Metas financeiras

Aplique [006 — Metas financeiras](supabase/migrations/202611270002_financial_goals.sql), versão `202611270002`, após `202611270001` e antes de publicar o frontend. Execute `supabase db push` em um projeto já vinculado ou execute a migration completa uma vez no SQL Editor. A migration acrescenta tabelas e gatilhos e preserva o histórico existente.

| Entidade | Função |
| --- | --- |
| `financial_goals` | Cadastro, parâmetros de planejamento, conta preferida, status e reserva de emergência |
| `financial_goal_events` | Histórico imutável de reservas, liberações, usos e realocações, com vínculos por proprietário |
| `financial_goal_series` | Destinação fixa por ocorrência de um aporte recorrente |
| `financial_goal_requests` | Identidade idempotente da operação e dados originais da requisição |
| `financial_goal_sources` | Reservas ativas agregadas por meta, conta e transferência de origem |
| `financial_goal_availability`, `financial_goal_funding`, `financial_goal_expenses` | Leituras autenticadas de disponibilidade, transferências e despesas vinculáveis |

As tabelas têm RLS, GRANTs explícitos e chaves estrangeiras compostas. As gravações passam por `financial_goal_mutate` e `financial_goal_transfer`, que verificam `auth.uid()`, serializam pelo bloqueio de investimento do proprietário e gravam as operações em uma única transação. A confirmação de uma ocorrência usa `recurring_post`; o gatilho vincula as metas quando a transferência é efetivada. Operações virtuais ficam fora de `financial_entries` e dos efeitos de caixa. A finalidade aparece nas transações por meio das referências às transferências, despesas e compras existentes.

## Etapa 08 — Orçamento mensal

Aplique [007 — Orçamento mensal](supabase/migrations/202611270003_monthly_budgets.sql), versão `202611270003`, após `202611270002` e antes de publicar o frontend. Use `supabase db push` no projeto já vinculado ou execute a migration completa uma vez no SQL Editor.

- `monthly_budget_limits` armazena os limites por proprietário, competência e categoria opcional. Uma linha recorrente inicia uma vigência. Uma linha avulsa altera o mês. Uma linha com valor e modo nulos representa uma exclusão. Uma chave com nulos equivalentes também protege o escopo geral.
- A tabela usa RLS, privilégios de leitura explícitos e vínculo composto com categorias de despesa. A RPC `budget_manage` valida o usuário e as categorias de receita e serializa a edição, cópia e réplica por proprietário.
- `budget_limits` resolve a configuração vigente. `budget_month` retorna receitas elegíveis e gastos por categoria com valores decimais em texto. `budget_entry_alerts` consulta os excessos nas competências e categorias afetadas por um lançamento. Todas as leituras financeiras reutilizam `financial_entries`.

## Etapa 10 — Leituras financeiras

Aplique [008 — Relatórios financeiros](supabase/migrations/202611270004_financial_reports.sql), versão `202611270004`, após `202611270003` e antes de publicar o frontend. Use `supabase db push` no projeto vinculado ou execute a migration completa no SQL Editor.

A migration cria `finance_report`, `finance_wealth_history`, `finance_report_budgets` e `finance_report_commitments`. São consultas com segurança de invocador e permissões explícitas para `authenticated`. Elas reutilizam views e RPCs financeiras já protegidas por RLS. As agregações de movimentações aceitam até 366 dias. As previsões consultam os vencimentos dos próximos 12 meses. As consultas transportam dinheiro como texto decimal e não persistem resultados de gráficos.

## Migration 202612210001

`recurring_reconcile_cards(date)` é uma RPC autenticada que seleciona ocorrências ativas de cartão vencidas, bloqueia cada linha e chama `recurring_post` com valor e data programados. O identificador único da ocorrência e o estado transacional evitam duplicação em chamadas concorrentes. Não muda despesas de conta para pagas nem receitas para recebidas. A RPC não usa cron; a aplicação a chama durante o carregamento financeiro.

## Configurações e perfil


## Migration 202612220001

`finance_bulk_category(uuid[],uuid)` permite alterar categoria em até 200 transações do usuário, sob bloqueio e validação total antes do update. Rejeita IDs duplicados, itens ausentes, parcelas, ocorrências recorrentes e categorias arquivadas ou incompatíveis. A operação é atômica.

## Etapa 13

202612220002_preferences.sql cria prumo_preferences, prumo_templates, prumo_rules e prumo_reads, com RLS por auth.uid(), chaves compostas e permissões explícitas. prumo_suggest retorna uma categoria elegível. Arquivar conta ou cartão limpa o padrão.

202612220003_adjustments.sql cria balance_adjustments, finance_adjust e finance_review. O ajuste bloqueia a conta e verifica o saldo esperado. A revisão bloqueia em ordem de ID e falha por inteiro se houver incompatibilidade. finance_scope_balances e finance_wealth_history incorporam ajustes. client_request é único por usuário quando informado.
