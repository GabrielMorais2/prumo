# Arquitetura

## Diagnóstico e plano da Etapa 05

O monólito já compartilhava um shell autenticado. Novo lançamento,
Nova compra no cartão e Novo parcelamento tinham entradas próprias.
Os serviços e a modelagem das etapas anteriores já cuidavam de transações,
faturas e parcelamentos, por isso a etapa seguiu este plano:

1. Reutilizar os formulários financeiros dentro de um diálogo global.
2. Adicionar regras, termos e ocorrências de recorrência no PostgreSQL.
3. Materializar pendências bancárias e prever cobranças de cartão, integrando
   a confirmação aos serviços existentes.
4. Transformar Recorrentes e Parceladas em abas de Transações e reaproveitar
   o gerenciamento de parcelamentos nos detalhes do cartão.
5. Integrar os indicadores e validar as regressões de banco e interface.

## Componentes e serviços

- `GlobalEntryDialog` escolhe modalidade, tipo e fonte e monta um formulário
  reutilizado. `EntryDialogFrame` permite embutir um formulário ou exibi-lo
  como diálogo de edição.
- `NewTransactionDialog`, `CreditActionDialog` e `InstallmentDialog`
  reaproveitam as gravações e validações do núcleo, do cartão e do parcelamento.
- `RecurrenceDialog` e `RecurrenceWorkspace` cuidam do cadastro e gestão.
  As regras de geração e a proteção dos estados ficam no PostgreSQL.
- `financial_entries` é a leitura unificada do dashboard e de Transações.
  `finance_balances` continua sendo a fonte dos saldos bancários.
  `credit_invoice_activity` fornece quantidade de lançamentos e previsão
  adicional por fatura.

A geração ocorre na leitura autenticada, antes de consultar transações e
faturas, com horizonte inicial de 12 meses e extensão de até cinco anos.
A posição única e os bloqueios impedem que duas requisições materializem a
mesma ocorrência. Essa estratégia dispensa agendamento externo.

**Navegação:** Recorrentes e Parceladas são abas de Transações e ficam fora
do menu principal. Links legados levam às respectivas abas. A área de
Cartões também apresenta faturas, parcelamentos do cartão e configurações.

## Etapa 06 — Diagnóstico e plano executado

O núcleo já tinha o tipo de conta `investment`, transferências de duas pernas, saldos calculados no PostgreSQL, leitura unificada de transações e planejamento recorrente por ocorrência. Faltavam a natureza das operações, as posições opcionais e o histórico patrimonial.

1. Acrescentar metadados a contas e transferências, com migração da natureza das transferências existentes.
2. Modelar caixa e posições como escopos da mesma carteira e calcular saldos a partir das mesmas operações. Gravar avaliações como diferenças de valor em histórico próprio.
3. Adicionar transferências de aporte ao gerador, à edição e à confirmação de recorrências já existentes. Materializar uma transferência quando a ocorrência for confirmada.
4. Reutilizar `GlobalEntryDialog`, `NewTransactionDialog`, `NewAccountDialog`, `RecurrenceDialog`, `EntryDialogFrame` e componentes de apresentação e feedback. `InvestmentWorkspace` reúne as ferramentas de gestão na aba Investimentos.
5. Consumir `financial_entries`, `finance_balances`, as leituras de investimentos e as obrigações reconhecidas no dashboard. Verificar a migration com PGlite e as suítes das etapas anteriores.

O banco agrega em `numeric` e projeta os indicadores financeiros para a sessão autenticada. A apresentação de metas, proporções e saldo livre trabalha com centavos inteiros em `src/lib/investments.ts`.

## Etapa 07 — Diagnóstico e implementação

O núcleo já calcula saldos por conta e posição, registra aportes em transferências e confirma aportes recorrentes pelo mecanismo existente. A meta mensal de investimento representa o total que o usuário quer investir; os objetivos representam a destinação de saldos e aportes.

1. Criar metas, um histórico assinado de eventos virtuais por conta e vínculos opcionais a lançamentos e séries. Calcular a capacidade a partir de `finance_balances`.
2. Serializar as reservas no mesmo bloqueio transacional de investimentos. Gravar os pares de realocação e o novo aporte com suas destinações em uma operação atômica. Na confirmação de recorrência, um gatilho aplica as destinações da série dentro da transação existente.
3. Reutilizar Novo lançamento, o formulário de transferências, o diálogo de entrada, os seletores e a apresentação de valores. `FinancialGoalsWorkspace` concentra a gestão e `GoalAllocationFields` distribui o novo aporte pelo formulário global.
4. Exibir reservas e insuficiência em Contas e Investimentos, identificar vínculos nas transações e faturas, e apresentar caixa livre e progresso no dashboard. Validar a migração e regressões em PGlite.

## Etapa 08 — Diagnóstico e plano executado

O núcleo já reúne despesas bancárias, compras e estornos de cartão, parcelas e ocorrências recorrentes em `financial_entries`. Investimentos e metas fornecem planos e destinações de recursos. A Etapa 08 reutiliza essas leituras e acrescenta somente configurações de limites.

1. Persistir limites mensais e alterações recorrentes por escopo. Resolver exceções mensais e exclusões sem materializar meses futuros.
2. Agregar receita elegível e despesas por competência no PostgreSQL. Reutilizar o cálculo hierárquico em centavos na página e no dashboard.
3. Integrar Orçamentos ao menu, ao seletor de mês, aos modais existentes e à navegação filtrada de Transações.
4. Consultar excessos a partir do lançamento já salvo. O formulário global envia o identificador da despesa, do parcelamento ou da recorrência; a consulta considera as competências afetadas e mantém o salvamento independente do aviso.
5. Validar a migration, os cálculos e os fluxos financeiros anteriores com PGlite, lint, TypeScript e build.

## Etapa 10 — Dashboard e relatórios

O shell existente reunia resumo, gráficos SVG por categoria e tabela detalhada. As leituras já centralizavam competência, recorrências, faturas e parcelas em `financial_entries`, mas as visualizações dependiam da lista do mês.

1. Separar `FinanceOverview`, `ReportsWorkspace` e `ReportCharts` do shell. Preservar formulários, sidebar e rotas existentes.
2. Usar RPCs autenticadas para agregar períodos, dimensões, patrimônio observado, orçamento e compromissos. Carregar listagem completa de lançamentos apenas nas áreas que a utilizam. A home consulta seis registros recentes.
3. Carregar gráficos, comparações e painéis auxiliares de forma independente, com cancelamento de respostas obsoletas e recuperação por bloco.
4. Reusar componentes e SVGs existentes com tokens semânticos de séries. A navegação por ponto e por categoria abre a mesma página de Transações e preserva o recorte e os filtros.

## Etapa 12: PWA e mobile

O manifest e os ícones ficam em `public`; `ServiceWorkerRegistration` registra o worker, que versiona cache apenas de arquivos públicos e recursos estáticos do Next. Navegação autenticada usa rede e falha para `offline.html`; não existe cache de API, Supabase ou dados pessoais. A navegação inferior reutiliza `setTab` e o diálogo global de lançamento. `loadRecurrences` chama `recurring_generate` e depois `recurring_reconcile_cards`, sem cron.

## Configurações atuais

Nome e e-mail usam `auth.updateUser`; mudança de e-mail segue a confirmação configurada no Supabase. Recuperação envia link para `/auth/callback?next=/reset-password`, com destino local validado. A preferência de privacidade é de apresentação e fica no `localStorage` do navegador.

## Etapa 13 — produtividade e alertas disponíveis

Favoritos locais por usuário podem ser criados em Configurações, usados pelo formulário global e salvos a partir de transações simples. A busca global consulta entidades em paralelo com limites por tipo e respeita RLS. A seleção da página de Transações limita-se aos registros carregados; a RPC `finance_bulk_category` atualiza categorias atomicamente e recusa recorrências e parcelas. Alertas de despesas/receitas pendentes até três dias e faturas próximas são derivados dos dados atuais; o estado lido é local. Não há envio de e-mail/push.
