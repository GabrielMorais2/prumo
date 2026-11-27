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
