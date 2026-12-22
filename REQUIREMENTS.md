# Requisitos do nÃºcleo financeiro

| ID | Comportamento |
| --- | --- |
| F05.01 | Novo lanÃ§amento global com receita, despesa e transferÃªncia. MÃ©todo, conta, cartÃ£o, categoria, status e observaÃ§Ãµes aparecem conforme o tipo. |
| F05.02 | Despesas parceladas reutilizam o formulÃ¡rio e o serviÃ§o dos parcelamentos, com estimativa dos valores e primeiros vencimentos. |
| F05.03 | Receitas e despesas recorrentes aceitam valor fixo ou estimado, frequÃªncia, intervalo, inÃ­cio e tÃ©rmino opcional por data ou quantidade. |
| F05.04 | GeraÃ§Ã£o sob demanda, idempotente, com horizonte inicial de 12 meses e extensÃ£o manual. |
| F05.05 | GestÃ£o de sÃ©rie e ocorrÃªncia, alteraÃ§Ã£o de valor e data efetiva, escopo individual, futuro ou sÃ©rie em aberto, pausa, reativaÃ§Ã£o, encerramento e cancelamento futuro. |
| F05.06 | CobranÃ§a de cartÃ£o prevista na fatura atÃ© a confirmaÃ§Ã£o, com valor efetivo ajustÃ¡vel. |
| F05.07 | TransaÃ§Ãµes centraliza as visÃµes Todas, Recorrentes e Parceladas. |
| F05.08 | Faturas expansÃ­veis, com valor, vencimento, status, busca por compra e subtotal do filtro. |
| F05.09 | Detalhes de cartÃ£o com abas Faturas, Parcelamentos e ConfiguraÃ§Ãµes e compra pelo formulÃ¡rio global. |
| F05.10 | Menu principal com VisÃ£o geral, TransaÃ§Ãµes, Contas, CartÃµes e Categorias. Parcelamentos e recorrÃªncias ficam nas abas de TransaÃ§Ãµes. |
| F05.11 | Dashboard com realizado, previsto, despesas recorrentes fixas, parcelas, faturas e prÃ³ximos compromissos. |

Os fluxos de autenticaÃ§Ã£o, contas, categorias, transferÃªncias, faturas,
parcelamentos e seus eventos continuam disponÃ­veis. Os casos de integraÃ§Ã£o
SQL estÃ£o nas suÃ­tes em [tests](tests).

## Etapa 06 â€” Investimentos e patrimÃ´nio

- **F06.01â€“02:** Contas de investimento reutilizam Contas, com instituiÃ§Ã£o, data do saldo inicial, cor, Ã­cone, notas, liquidez e participaÃ§Ã£o nos indicadores. PosiÃ§Ãµes por ativo sÃ£o opcionais. Carteiras podem ser editadas e arquivadas.
- **F06.03â€“05:** Novo lanÃ§amento mantÃ©m Despesa, Receita e TransferÃªncia. Investimentos fornece atalhos para aporte e resgate. TransferÃªncias podem selecionar posiÃ§Ãµes, ter estado previsto ou realizado e separar taxas e rendimentos incluÃ­dos no resgate.
- **F06.06â€“08:** Receitas identificam rendimentos creditados. AvaliaÃ§Ãµes registram valorizaÃ§Ã£o, desvalorizaÃ§Ã£o e rendimentos incorporados. Metas por valor ou percentual usam receita elegÃ­vel e podem selecionar categorias. Aportes recorrentes sÃ£o previstos atÃ© a confirmaÃ§Ã£o. Liquidez restrita exclui o saldo disponÃ­vel.
- **F06.09â€“11:** Investimentos agrupa carteiras, meta, evoluÃ§Ã£o e movimentaÃ§Ãµes. TransaÃ§Ãµes mantÃ©m Todas, Recorrentes e Parceladas, com filtros de natureza financeira. O dashboard distingue resultado, saldo livre, caixa disponÃ­vel, patrimÃ´nio bruto e patrimÃ´nio lÃ­quido.

## Etapa 07 â€” Metas financeiras

- Cadastre e edite objetivos, prioridades, prazos, valores mensais, categorias visuais e conta preferida. O valor inicial usa saldo efetivo de uma conta elegÃ­vel.
- Reserve saldo, destine transferÃªncias realizadas, divida aportes criados pelo formulÃ¡rio global, libere, realoque ou registre uso. Vincule despesas bancÃ¡rias pagas ou compras confirmadas em cartÃ£o.
- Planeje um valor fixo ou percentual da renda elegÃ­vel e associe aportes recorrentes por valor por ocorrÃªncia. Compare o planejado aos recursos disponÃ­veis e Ã  meta geral de investimento.
- Acompanhe progresso, estimativas, excedente, meses de custo de vida cobertos e histÃ³rico. Gerencie os estados ativa, pausada, concluÃ­da, arquivada e cancelada. Arquivar e cancelar pedem o destino da reserva.
- A aba Metas financeiras agrupa gestÃ£o e histÃ³rico. Contas, Investimentos, TransaÃ§Ãµes e dashboard reutilizam o cadastro, os vÃ­nculos e os indicadores de reserva.

## Etapa 08 â€” OrÃ§amentos mensais

- Definir limites gerais, por categoria e por subcategoria, em reais ou percentual da receita elegÃ­vel prevista, com seleÃ§Ã£o de fontes, percentual de alerta e observaÃ§Ãµes.
- Consultar meses anteriores e futuros. Editar e excluir um mÃªs ou o perÃ­odo a partir dele. Copiar o mÃªs anterior ou replicar limites nos meses seguintes sem sobrescrever limites vigentes.
- Comparar o realizado, o total comprometido e o restante em ambos os cenÃ¡rios. Acompanhar distribuiÃ§Ã£o e limites de subcategorias, despesas sem limite especÃ­fico, alertas e margem apÃ³s investimentos e reservas adicionais.
- Exibir um resumo no painel, abrir TransaÃ§Ãµes com mÃªs e categoria preservados e apresentar alertas apÃ³s salvar despesas no formulÃ¡rio global. Os limites ficam fora dos saldos, do patrimÃ´nio e das movimentaÃ§Ãµes.

## Etapa 10 â€” VisÃ£o geral e relatÃ³rios

- A VisÃ£o geral prioriza saldo disponÃ­vel, receitas, despesas e aportes lÃ­quidos do mÃªs, com comparaÃ§Ã£o quando houver referÃªncia vÃ¡lida.
- Fluxo financeiro, despesas por categoria, evoluÃ§Ã£o patrimonial e distribuiÃ§Ã£o da renda compartilham formatos, detalhes interativos, estados de carregamento e links para TransaÃ§Ãµes.
- Contas, cartÃµes, prÃ³ximos vencimentos, orÃ§amento, metas e transaÃ§Ãµes recentes aparecem em resumos compactos.
- RelatÃ³rios reÃºne VisÃ£o geral, Receitas e despesas, PatrimÃ´nio e investimentos e CartÃµes e compromissos. Os filtros aplicÃ¡veis incluem perÃ­odo, conta, cartÃ£o, categoria ou subcategoria, tipo, status e realizaÃ§Ã£o.
- O design system e os temas existentes sÃ£o reutilizados. A sÃ©rie patrimonial usa datas observadas sem preencher lacunas.

## Etapa 12 â€” PWA e automaÃ§Ã£o

- CobranÃ§as recorrentes de cartÃ£o vencidas sÃ£o registradas automaticamente na fatura na reconciliaÃ§Ã£o autenticada; pagamentos e recebimentos em conta continuam manuais.
- O Prumo oferece manifest instalÃ¡vel, marca personalizada, navegaÃ§Ã£o inferior mobile e informaÃ§Ã£o offline sem cache de dados autenticados.

## Etapa 13 â€” configuraÃ§Ãµes disponÃ­veis

ConfiguraÃ§Ãµes acessÃ­veis pelo menu do perfil permitem atualizar nome e e-mail via Supabase Auth, abrir a solicitaÃ§Ã£o de redefiniÃ§Ã£o de senha e alternar a ocultaÃ§Ã£o visual dos valores. A preferÃªncia de privacidade fica neste navegador. O seletor de tema e a instalaÃ§Ã£o PWA reutilizam os controles existentes.

Favoritos, pesquisa global, seleÃ§Ã£o/ediÃ§Ã£o em lote, conciliaÃ§Ã£o de saldo e central de notificaÃ§Ãµes ainda nÃ£o estÃ£o implementados.

