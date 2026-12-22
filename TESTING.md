# Testing

## Local validation

Use `npm.cmd run lint`, `npm.cmd exec tsc -- --noEmit`, `npm.cmd test` and `npm.cmd run build`. PGlite integration suites can exhaust memory when Node starts every file concurrently on constrained Windows runners; use `npm.cmd test -- --test-concurrency=1` to run the same suite serially.

The repository does not currently configure Playwright or an E2E browser suite. Visual device checks must be reported separately from these automated checks.

## Etapa 13

Use npm.cmd run lint, npm.cmd exec tsc -- --noEmit, npm.cmd test e npm.cmd run build. tests/productivity.test.mjs usa PGlite para saldos, reversões, liquidações e isolamento. tests/alerts.test.mjs cobre prazos, resolução, grupos e duplicatas. Após o build, node scripts/visual.mjs usa playwright-core disponível no NODE_PATH e Edge na porta local 3187. Simula Auth e dados, bloqueia service workers e grava capturas em artifacts. Verifica navegação e largura em sete resoluções e dois temas. A instalação standalone e o envio real de e-mails exigem validação separada.
