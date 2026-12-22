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

## Investimentos, meta e patrimônio

- **Saldo da carteira consolidada.** Saldo inicial vigente + movimentação realizada + deltas das avaliações. Na carteira detalhada, o saldo inicial da conta representa o caixa livre da carteira. Cada posição soma valor inicial, pernas vinculadas e deltas das próprias avaliações. O total da carteira é caixa + posições.
- **Aporte.** O valor sai da conta de origem e entra na carteira ou posição. Transferências entre investimentos mudam a alocação. O saldo inicial e as transferências internas ficam fora da meta. Previsões afetam a projeção até a realização.
- **Resgate.** A carteira ou posição baixa o valor bruto. A conta de destino aumenta pelo bruto menos taxas e impostos. O valor do rendimento informado dentro do bruto gera uma linha de receita derivada, sem outra entrada de caixa. Use esse campo apenas para rendimento realizado ainda sem reconhecimento. Custos aparecem como despesa separada. O principal é transferência.
- **Rendimento e avaliação.** Proventos creditados são receitas. Uma atualização patrimonial grava o novo valor e o saldo anterior calculado para a data. A diferença é o ajuste incorporado ao patrimônio, sem uma movimentação bancária. Correções retroativas de transferências revertem as duas pernas, inclusive quando uma delas antecede uma avaliação. O histórico apresenta a última data observada em cada mês com fatos registrados, a partir das referências conhecidas de cada carteira.
- **Meta.** A configuração vale a partir do mês escolhido até outra alteração. Meta percentual = receita reconhecida elegível × percentual, arredondada ao centavo. A base padrão inclui receitas lançadas sem conta e contas disponíveis, exclui benefícios restritos, transferências e principal resgatado, e pode ser limitada por categoria. Aporte líquido = aportes brutos − resgates brutos. Restante = máximo de zero e meta planejada menos aporte líquido. Cumprimento = aporte líquido positivo ÷ meta. Renda aportada = aportes brutos ÷ receita elegível. Uma base zero deixa a proporção indisponível.
- **Resultado mensal.** Receitas reconhecidas − despesas reconhecidas na competência, com taxas e rendimentos reconhecidos incluídos.
- **Saldo livre mensal.** Resultado mensal − resultado atribuído a contas indisponíveis − aportes saídos de contas disponíveis + parte sem rendimento reconhecido dos resgates destinados a contas disponíveis. Os custos e rendimentos de resgates já registrados no resultado entram uma única vez. O previsto final aplica a mesma fórmula com as operações ainda previstas.
- **Saldo bancário disponível.** Soma realizada das contas marcadas como disponíveis, excluídas as contas restritas e os benefícios. Indica posição de caixa, independentemente do resultado do mês.
- **Patrimônio bruto.** Saldos das contas incluídas no patrimônio + créditos de cartão reconhecidos. **Patrimônio líquido** = patrimônio bruto − dívida líquida por cartão − parcelas bancárias contratadas a pagar − despesas bancárias avulsas pendentes com competência já incorrida. Compras parceladas no cartão já compõem a dívida de cartão. Recorrências previstas ficam fora das obrigações patrimoniais.

## Metas financeiras

- **Reserva e disponibilidade.** Reserva atual por meta e conta = soma algébrica dos lançamentos virtuais. Disponível para nova alocação = máximo de zero e saldo efetivo menos todas as reservas na conta. Benefícios e contas arquivadas ficam fora de novas alocações. Carteiras detalhadas são consideradas pelo total único de caixa e posições. A associação de uma conta à meta é uma preferência de interface, e a meta pode receber de várias contas.
- **Transferência destinada.** Uma reserva vinculada usa o saldo livre da conta de destino e o valor ainda não destinado da transferência. O limite do lançamento é o líquido menos a soma das reservas ativas vinculadas a ele. Liberações tornam o valor reutilizável se existir saldo; realocações preservam a origem. Cancelar ou reduzir uma transferência abaixo do valor ainda destinado exige liberar as reservas vinculadas primeiro.
- **Liberação, realocação e utilização.** A liberação retira uma reserva. A realocação grava uma saída e uma entrada virtuais de mesmo valor, na mesma conta. Utilização reduz o reservado e registra o montante usado. Pode referenciar uma despesa bancária paga da conta reservada ou uma compra de cartão confirmada, limitada pelo valor líquido de estornos já registrados. A reserva e a compra em cartão continuam com suas origens próprias. Uma queda posterior do saldo gera insuficiência visível e preserva todo o histórico.
- **Planejamento mensal.** Valor fixo ou receita elegível reconhecida × percentual, com arredondamento ao centavo. Usa a mesma base de receitas da meta geral de investimento. Contribuições do mês são novas alocações, incluindo aportes destinados, na data da reserva. Liberações, utilizações e realocações têm seus indicadores próprios. O total planejado compara, para cada meta, o maior valor entre o plano individual e a destinação recorrente prevista. A previsão permanece virtual até confirmar o aporte. Ao confirmar, a transferência e todas as destinações precisam caber nos recursos e ser gravadas juntas.
- **Progresso e prazo.** Progresso = reservado ÷ objetivo. Restante e excedente são as diferenças positivas em cada sentido. Meses restantes incluem o mês corrente quando o prazo está vigente e a meta já começou. Contribuição necessária = restante ÷ meses úteis restantes, arredondada para cima ao centavo. A estimativa de conclusão usa o valor mensal configurado e começa no mês corrente ou no mês de início, sem presumir rendimentos. Reserva de emergência = custo de vida mensal × meses desejados. Cobertura = saldo reservado ÷ custo mensal.
- **Status e indicadores.** Concluir mantém a alocação. Arquivar ou cancelar exige manter, liberar ou realocar. O saldo livre mensal continua sendo um fluxo de competência da Etapa 06. Caixa livre para consumo hoje = saldo efetivo das contas disponíveis menos as reservas mantidas nessas próprias contas. Caixa de investimento fora de disponibilidade fica fora dessa subtração. As reservas continuam representadas nos saldos de origem e entram no patrimônio apenas por esses saldos.

## Orçamento mensal

- **Competência.** O mês vem da data da leitura unificada `financial_entries`. Uma despesa bancária é realizada quando liquidada até a data de corte. Compras em cartão são realizadas na competência da compra, ou no ciclo de cada parcela. Estornos reduzem a despesa pela competência já usada no núcleo financeiro. Pagamentos de fatura, transferências, aportes, principal de resgates e alocações virtuais ficam fora. Taxas que constam como despesas seguem a categoria registrada e entram no geral mesmo sem categoria.
- **Realizado e comprometido.** O realizado soma as despesas reconhecidas líquidas de estornos. Compromissos a realizar são as demais despesas conhecidas do período, incluindo ocorrências previstas e parcelas futuras. Comprometido = realizado + compromissos a realizar. O restante é o limite menos o realizado ou menos o comprometido, conforme o indicador. O limite atingido corresponde a 100%; o excesso é a diferença positiva acima do limite.
- **Receita elegível.** O previsto soma receitas elegíveis realizadas e a receber na competência. Por padrão entram contas disponíveis elegíveis e receitas sem conta. Benefícios, contas restritas ou indisponíveis, transferências e rendimentos derivados de resgate ficam fora da base. Pode-se restringir por categorias de receita, incluindo descendentes selecionados pela categoria principal. Limite percentual = receita elegível prevista × percentual, arredondado ao centavo. Com base zero, o limite percentual é zero.
- **Hierarquia e distribuição.** Um gasto agrega uma vez no geral, uma vez na própria categoria e, quando houver, uma vez na categoria principal. Distribuído = limites das categorias principais mais limites de subcategorias sem limite principal. A soma das subdivisões acima do limite principal gera um alerta. Despesas sem limite próprio nem principal continuam no geral.
- **Repetição.** Uma alteração isolada prevalece naquele mês. Uma alteração para o mês e os próximos substitui as configurações posteriores do mesmo escopo. A exclusão isolada oculta o limite no mês; a exclusão futura encerra a configuração a partir da referência. Meses anteriores preservam a configuração vigente. Cópia e réplica preenchem escopos disponíveis, preservam limites vigentes e respeitam exclusões explícitas de um mês.
- **Margem.** Receita elegível prevista − orçamento geral − maior entre meta geral de investimento e aportes brutos realizados ou previstos do mês − reservas adicionais. As reservas adicionais consideram, por objetivo, o maior entre a reserva virtual líquida em conta bancária disponível e a parcela do plano dessa conta ainda sem cobertura por aportes destinados ou recorrentes vinculados. Aportes destinados e realocações entre metas ficam fora das reservas virtuais adicionais. A margem oferece uma leitura de planejamento e fica separada do saldo livre de caixa.

## Indicadores da home e dos relatórios

- **Fluxo financeiro.** Receita e despesa líquida vêm de `financial_entries` pela competência existente. Bancários são realizados quando liquidados até o corte. Cartão e estorno seguem data de competência, com parcelas no ciclo. Valores a realizar são fatos conhecidos ainda não reconhecidos no corte. Pagamentos de fatura e transferências ficam fora dos totais de receitas e despesas.
- **Comparativos.** Diferença = valor atual − anterior. Percentual = diferença ÷ anterior quando a base é positiva. Com base zero ou negativa, exibe-se a diferença monetária. Sem observação anterior, o comparativo é omitido. A comparação da home usa o mês anterior completo. Relatórios com meses inteiros usam os mesmos meses em quantidade, e intervalos parciais comparam o mesmo número de dias.
- **Resultado e taxa de economia.** Resultado = receitas − despesas. Taxa de economia = resultado ÷ receitas, quando positivas. Aportes líquidos = aportes − resgates brutos. A taxa de investimento do relatório = aportes líquidos ÷ receitas reconhecidas no recorte. A meta mensal continua usando a sua renda elegível configurada. Rendimentos incorporados por avaliação são exibidos separadamente das receitas.
- **Distribuição.** Usa receitas e despesas reconhecidas de contas disponíveis, incluindo itens financeiros sem conta conforme a regra de saldo livre, e o fluxo líquido de investimento dessas contas. Saldo livre = receita disponível − despesas − aportes líquidos ajustados. A barra empilhada existe quando a base é positiva e os três componentes são não negativos. Déficit, estorno líquido e resgates líquidos mantêm a leitura dos valores com sinal.
- **Categorias.** O donut agrupa gastos líquidos por categoria principal. O centro apresenta o total líquido. As fatias e suas proporções usam a soma dos grupos de saldo positivo. Grupos com saldo negativo ficam acessíveis como estornos líquidos. Rankings por subcategoria usam a categoria direta. Fixas e variáveis dependem da classificação da série recorrente.
- **Patrimônio.** Bruto = saldos patrimoniais + crédito reconhecido em cartão. Líquido = bruto − obrigações de cartão − parcelas bancárias contratadas em aberto − despesas bancárias avulsas incorridas e em aberto. Pontos históricos usam a última data observada por mês e as regras de corte, com lacunas quando faltam referências ou alterações posteriores de parcelas impedem reconstrução confiável. A posição atual usa os saldos e obrigações atuais.
- **Compromissos.** Próximos 30 dias e projeção de 12 meses usam vencimentos registrados a partir de hoje. Fatura prevista = saldo em aberto + cobranças de cartão previstas. Parcelas bancárias, receitas e aportes previstos têm valores próprios. Compras do cartão fazem parte da fatura.
- **Orçamento e metas.** O comparativo de orçamento usa os meses completos e a configuração geral vigente. A evolução de metas soma alocações líquidas registradas, separadas do saldo bancário e do patrimônio.

## PWA e recorrências automáticas (Etapa 12)

A cobrança recorrente de cartão vencida é registrada como compra na fatura pela RPC `recurring_reconcile_cards`, chamada durante o carregamento autenticado de recorrências. A compra representa o registro do usuário no Prumo, não confirmação do emissor. Despesas ligadas a contas, receitas, aportes, transferências e pagamentos de fatura seguem pendentes até confirmação manual. A reconciliação é sob demanda, sem cron; vencimentos ocorridos sem acesso são tratados no próximo acesso. O service worker armazena somente arquivos públicos estáticos e a tela offline, sem cache de dados ou sessão.

## Etapa 13

Ajuste = saldo real menos saldo calculado na data. A diferença entra no saldo e no patrimônio sem mudar o saldo inicial, o resultado ou o consumo. A reversão registra a diferença oposta na mesma data. Carteiras continuam usando avaliações.

Favoritos e duplicações abrem uma revisão. A duplicação usa a data atual e não herda liquidação, série ou parcela. A seleção considera até 200 lançamentos simples visíveis. Na interface, conta, observações, pagamento, recebimento e exclusão em lote exigem pendências. A categoria também admite lançamentos simples liquidados.

A sugestão prioriza descrição exata, texto normalizado, regra ativa por prioridade e frequência. Dispensar vale para o texto no formulário atual. Vencimentos usam três dias por padrão. Resolver uma pendência retira o alerta ativo. Silenciar um grupo mantém a consulta às pendências.
