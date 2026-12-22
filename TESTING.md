# Testing

## Local validation

Use `npm.cmd run lint`, `npm.cmd exec tsc -- --noEmit`, `npm.cmd test` and `npm.cmd run build`. PGlite integration suites can exhaust memory when Node starts every file concurrently on constrained Windows runners; use `npm.cmd test -- --test-concurrency=1` to run the same suite serially.

The repository does not currently configure Playwright or an E2E browser suite. Visual device checks must be reported separately from these automated checks.
