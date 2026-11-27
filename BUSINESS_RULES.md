# Regras de negócio

## Competência, caixa e previsões

O resultado mensal usa a competência. Um lançamento bancário é realizado
quando pago ou recebido até a data de corte. Cartão conta como despesa na
competência da compra confirmada ou no ciclo da parcela. O pagamento da
fatura baixa caixa sem contabilizar novamente a despesa. Transferências
mudam os saldos das contas e ficam fora das receitas e despesas.

O previsto final soma o realizado aos lançamentos a efetivar no período.
O previsto bancário inclui pendências ligadas a uma conta. Uma cobrança de
cartão prevista entra na projeção da fatura antes da confirmação e fica fora
do limite utilizado e do saldo bancário realizado. O dashboard agrupa os
vencimentos do cartão por fatura e considera fixas as despesas de séries
cadastradas com valor fixo.

## Recorrências

Cada ocorrência tem identidade estável por série e posição. O dia mensal
vem da data original, de modo que uma série do dia 31 pode ocorrer no último
dia de fevereiro e voltar ao dia 31 em março. Semanal e quinzenal repetem
em 7 e 14 dias multiplicados pelo intervalo. Bimestral, trimestral,
semestral e anual repetem em 2, 3, 6 e 12 meses. A frequência personalizada
usa dias, semanas ou meses.

Somente ocorrências abertas entram em edições em lote. Ajustes individuais
são preservados em alterações da série, salvo quando a própria ocorrência é
selecionada como início da edição. Valores liquidados ficam preservados.
A data efetiva de um lançamento bancário liquidado pode ser corrigida
explicitamente. Cobranças confirmadas preservam a data e a fatura.

Pausar suspende as futuras previsões. Reativar recupera as ainda futuras
e marca como ignoradas as que venceram durante a pausa. Encerrar cancela
as ocorrências futuras e interrompe a geração. Cancelar a partir de uma
ocorrência usa a posição escolhida. Ignoradas e canceladas permanecem
registradas e ficam fora dos valores.

A edição da série atualiza descrição, valor, categoria e observações.
Mudanças de frequência, calendário ou fonte de pagamento que alterem
a identidade da série seguem o fluxo de encerrar a série e cadastrar outra.

## Parcelamentos

Os centavos excedentes são distribuídos às primeiras parcelas. A compra
original serve para gestão. Cada parte responde pelo valor contabilizado.
Compras retroativas já iniciadas registram as parcelas anteriores no
histórico, sem alterar o caixa. As regras de pagamento, estorno,
cancelamento e antecipação estão detalhadas no [README](README.md).
