# Instruções do Minhas Finanças

- Mantenha a aplicação Next.js, TypeScript, Tailwind e shadcn/ui. Use o Supabase da sessão do usuário para o acesso ao PostgreSQL.
- Adicione mudanças de banco em migrations versionadas. Preserve os arquivos já aplicados. Para tabelas financeiras, use RLS, GRANTs explícitos e vínculos compostos por usuário.
- Trabalhe com `numeric` no PostgreSQL e centavos inteiros no TypeScript quando calcular valores monetários. Proteja escritas financeiras contra duplicidade e falhas parciais.
- Use o botão global **Novo lançamento** para novos fluxos. **Recorrentes** e **Parceladas** são abas de **Transações** e ficam fora do menu principal. Abas reutilizam os lançamentos existentes.
- Valide com `npm.cmd run lint`, `npm.cmd exec tsc -- --noEmit`, `npm.cmd test` e `npm.cmd run build`. Os testes em PostgreSQL local usam PGlite.
- Atualize [REQUIREMENTS.md](REQUIREMENTS.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md) e [ROADMAP.md](ROADMAP.md) quando mudar os fluxos financeiros.
