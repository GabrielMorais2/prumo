# Requisitos do núcleo financeiro

| ID | Comportamento |
| --- | --- |
| F05.01 | Novo lançamento global com receita, despesa e transferência. Método, conta, cartão, categoria, status e observações aparecem conforme o tipo. |
| F05.02 | Despesas parceladas reutilizam o formulário e o serviço dos parcelamentos, com estimativa dos valores e primeiros vencimentos. |
| F05.03 | Receitas e despesas recorrentes aceitam valor fixo ou estimado, frequência, intervalo, início e término opcional por data ou quantidade. |
| F05.04 | Geração sob demanda, idempotente, com horizonte inicial de 12 meses e extensão manual. |
| F05.05 | Gestão de série e ocorrência, alteração de valor e data efetiva, escopo individual, futuro ou série em aberto, pausa, reativação, encerramento e cancelamento futuro. |
| F05.06 | Cobrança de cartão prevista na fatura até a confirmação, com valor efetivo ajustável. |
| F05.07 | Transações centraliza as visões Todas, Recorrentes e Parceladas. |
| F05.08 | Faturas expansíveis, com valor, vencimento, status, busca por compra e subtotal do filtro. |
| F05.09 | Detalhes de cartão com abas Faturas, Parcelamentos e Configurações e compra pelo formulário global. |
| F05.10 | Menu principal com Visão geral, Transações, Contas, Cartões e Categorias. Parcelamentos e recorrências ficam nas abas de Transações. |
| F05.11 | Dashboard com realizado, previsto, despesas recorrentes fixas, parcelas, faturas e próximos compromissos. |

Os fluxos de autenticação, contas, categorias, transferências, faturas,
parcelamentos e seus eventos continuam disponíveis. Os casos de integração
SQL estão nas suítes em [tests](tests).
