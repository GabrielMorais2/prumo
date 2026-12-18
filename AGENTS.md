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
