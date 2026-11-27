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
