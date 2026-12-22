# Instruções do Prumo

- Mantenha a aplicação Next.js, TypeScript, Tailwind e shadcn/ui. Use o Supabase da sessão do usuário para o acesso ao PostgreSQL.
- Adicione mudanças de banco em migrations versionadas. Preserve os arquivos já aplicados. Para tabelas financeiras, use RLS, GRANTs explícitos e vínculos compostos por usuário.
- Trabalhe com `numeric` no PostgreSQL e centavos inteiros no TypeScript quando calcular valores monetários. Proteja escritas financeiras contra duplicidade e falhas parciais.
- Use o botão global **Novo lançamento** para novos fluxos. **Recorrentes** e **Parceladas** são abas de **Transações** e ficam fora do menu principal. Abas reutilizam os lançamentos existentes.
- Valide com `npm.cmd run lint`, `npm.cmd exec tsc -- --noEmit`, `npm.cmd test` e `npm.cmd run build`. Os testes em PostgreSQL local usam PGlite.
- Atualize [REQUIREMENTS.md](REQUIREMENTS.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md) e [ROADMAP.md](ROADMAP.md) quando mudar os fluxos financeiros.

- Classifique aportes e resgates em `transfers`. Mantenha as duas pernas, as taxas e os rendimentos incluídos no resgate sob a mesma operação. Use as RPCs para gravações de investimento.
- Em carteiras detalhadas, some somente o caixa não alocado e as posições. Registre avaliações no histórico patrimonial e documente as fórmulas quando alterar os indicadores.

- Trate metas financeiras como reservas virtuais por conta ou carteira. Use o histórico de alocação e as RPCs atômicas para reservar, liberar, realocar ou destinar aportes. Preserve o saldo contábil e o patrimônio.

- Trate orçamentos como limites mensais. Agregue os gastos em `financial_entries` pela competência e preserve o histórico de limites ao editar uma série. Alertas de orçamento são informativos.

- Use `financial_entries`, as funções de saldo e os módulos existentes como fontes de gráficos e relatórios. Controle a data de corte, formate valores em centavos e preserve lacunas patrimoniais sem base histórica.

## Etapa 12 — PWA e recorrências automáticas

- Cobranças recorrentes no cartão são registradas como compras na primeira reconciliação autenticada após o vencimento; isso não confirma uma transação com a instituição. Contas, receitas, aportes, transferências e pagamentos de fatura continuam sujeitos à confirmação real.
- A geração cria ocorrências previstas. A RPC `recurring_reconcile_cards` chama `recurring_post` com valor e data programados, sob bloqueio transacional e com idempotência. Não processa datas futuras. Ocorrências ignoradas/canceladas e séries pausadas/encerradas não são efetivadas.
- A reconciliação é sob demanda no acesso autenticado, não um agendamento em segundo plano. Se ninguém acessar, a cobrança aparece na próxima reconciliação.
- A PWA armazena apenas arquivos estáticos públicos e a página offline. Rotas autenticadas, sessões, Supabase e dados financeiros não entram no cache.
- No mobile, use a navegação inferior global; Recorrentes e Parceladas continuam dentro de Transações.

## Etapa 13

Use prumo_preferences, prumo_templates, prumo_rules e prumo_reads com a sessão autenticada. Preserve a separação entre ajustes patrimoniais e lançamentos de consumo. Revise apenas linhas visíveis e use finance_review para pendências simples.
