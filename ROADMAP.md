# Roadmap do Prumo

| Etapa | Escopo | Situação |
| --- | --- | --- |
| 01 | Autenticação, painel, lançamentos básicos e interface responsiva | Implementada |
| 02 | Categorias, contas, transferências e saldos | Implementada |
| 03 | Cartões, faturas, pagamentos e estornos | Implementada |
| 04 | Parcelamentos bancários e de cartão, antecipações, cancelamentos e projeção | Implementada |
| 05 | Lançamento unificado, recorrências e abas de Transações e Cartões | Implementada no código. A migration 004 precisa ser aplicada em cada ambiente. |
| 06 | Investimentos, aportes e controle patrimonial | Implementada no código. Migration pendente por ambiente. |
| 07 | Metas financeiras e organização de objetivos | Implementada no código. Migration pendente por ambiente. |
| 08 | Orçamento mensal e controle de gastos | Implementada no código. Migration pendente por ambiente. |
| 09 | Planejamento independente e simuladores | Adiada |
| 10 | Dashboard, gráficos e relatórios financeiros | Implementada no código. Migration pendente por ambiente. |

Recorrentes e Parceladas ficam em Transações. Os próximos módulos entram
no menu à medida que forem implementados.

A Etapa 06 entrega carteiras e posições opcionais, aportes, resgates, rendimentos, avaliações históricas, metas mensais e indicadores patrimoniais. A migration `202611270001` deve ser aplicada a cada ambiente antes da publicação do frontend.

A Etapa 07 acrescenta metas financeiras como reservas virtuais, com destinações de aportes, planejamento, histórico e integração ao painel, às contas, aos investimentos e às transações. A versão `202611270002` segue a migration de investimentos.

A Etapa 08 entrega limites mensais, controle de gastos comprometidos, gestão de recorrência, distribuição por categoria e alertas no lançamento. A migration `202611270003` segue a migration de metas financeiras.

A Etapa 10 moderniza a Visão geral e introduz Relatórios em quatro abas. A migration `202611270004` adiciona consultas analíticas sem novas tabelas. O módulo independente de planejamento e simuladores foi adiado.
| 12 | PWA, navegação mobile e reconciliação de recorrências no cartão | Implementada no código. Aplicar migration `202612210001` por ambiente. |

## Etapa 13

Configurações básicas de perfil e recuperação de senha via Supabase Auth foram adicionadas, assim como ocultação visual local. Produtividade avançada, notificações internas e auditoria visual ampla continuam pendentes.
| 13 | Configurações básicas, favoritos, busca, alertas e categoria em lote | Parcialmente implementada; faltam conciliação de saldo, regras de categoria, demais ações em lote, preferências/histórico de alertas e auditoria visual. |
