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

## Etapa 06 — Investimentos e patrimônio

- **F06.01–02:** Contas de investimento reutilizam Contas, com instituição, data do saldo inicial, cor, ícone, notas, liquidez e participação nos indicadores. Posições por ativo são opcionais. Carteiras podem ser editadas e arquivadas.
- **F06.03–05:** Novo lançamento mantém Despesa, Receita e Transferência. Investimentos fornece atalhos para aporte e resgate. Transferências podem selecionar posições, ter estado previsto ou realizado e separar taxas e rendimentos incluídos no resgate.
- **F06.06–08:** Receitas identificam rendimentos creditados. Avaliações registram valorização, desvalorização e rendimentos incorporados. Metas por valor ou percentual usam receita elegível e podem selecionar categorias. Aportes recorrentes são previstos até a confirmação. Liquidez restrita exclui o saldo disponível.
- **F06.09–11:** Investimentos agrupa carteiras, meta, evolução e movimentações. Transações mantém Todas, Recorrentes e Parceladas, com filtros de natureza financeira. O dashboard distingue resultado, saldo livre, caixa disponível, patrimônio bruto e patrimônio líquido.

## Etapa 07 — Metas financeiras

- Cadastre e edite objetivos, prioridades, prazos, valores mensais, categorias visuais e conta preferida. O valor inicial usa saldo efetivo de uma conta elegível.
- Reserve saldo, destine transferências realizadas, divida aportes criados pelo formulário global, libere, realoque ou registre uso. Vincule despesas bancárias pagas ou compras confirmadas em cartão.
- Planeje um valor fixo ou percentual da renda elegível e associe aportes recorrentes por valor por ocorrência. Compare o planejado aos recursos disponíveis e Ã  meta geral de investimento.
- Acompanhe progresso, estimativas, excedente, meses de custo de vida cobertos e histórico. Gerencie os estados ativa, pausada, concluída, arquivada e cancelada. Arquivar e cancelar pedem o destino da reserva.
- A aba Metas financeiras agrupa gestão e histórico. Contas, Investimentos, Transações e dashboard reutilizam o cadastro, os vínculos e os indicadores de reserva.

## Etapa 08 — Orçamentos mensais

- Definir limites gerais, por categoria e por subcategoria, em reais ou percentual da receita elegível prevista, com seleção de fontes, percentual de alerta e observações.
- Consultar meses anteriores e futuros. Editar e excluir um mês ou o período a partir dele. Copiar o mês anterior ou replicar limites nos meses seguintes sem sobrescrever limites vigentes.
- Comparar o realizado, o total comprometido e o restante em ambos os cenários. Acompanhar distribuição e limites de subcategorias, despesas sem limite específico, alertas e margem após investimentos e reservas adicionais.
- Exibir um resumo no painel, abrir Transações com mês e categoria preservados e apresentar alertas após salvar despesas no formulário global. Os limites ficam fora dos saldos, do patrimônio e das movimentações.

## Etapa 10 — Visão geral e relatórios

- A Visão geral prioriza saldo disponível, receitas, despesas e aportes líquidos do mês, com comparação quando houver referência válida.
- Fluxo financeiro, despesas por categoria, evolução patrimonial e distribuição da renda compartilham formatos, detalhes interativos, estados de carregamento e links para Transações.
- Contas, cartões, próximos vencimentos, orçamento, metas e transações recentes aparecem em resumos compactos.
- Relatórios reúne Visão geral, Receitas e despesas, Patrimônio e investimentos e Cartões e compromissos. Os filtros aplicáveis incluem período, conta, cartão, categoria ou subcategoria, tipo, status e realização.
- O design system e os temas existentes são reutilizados. A série patrimonial usa datas observadas sem preencher lacunas.

## Etapa 12 — PWA e automação

- Cobranças recorrentes de cartão vencidas são registradas automaticamente na fatura na reconciliação autenticada; pagamentos e recebimentos em conta continuam manuais.
- O Prumo oferece manifest instalável, marca personalizada, navegação inferior mobile e informação offline sem cache de dados autenticados.

## Etapa 13 — configurações disponíveis

Configurações acessíveis pelo menu do perfil permitem atualizar nome e e-mail via Supabase Auth, abrir a solicitação de redefinição de senha e alternar a ocultação visual dos valores. A preferência de privacidade fica neste navegador. O seletor de tema e a instalação PWA reutilizam os controles existentes.

Favoritos, pesquisa global, seleção/edição em lote, conciliação de saldo e central de notificações ainda não estão implementados.

