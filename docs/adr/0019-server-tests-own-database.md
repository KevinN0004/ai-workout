# 0019. The server tests run in their own database

Accepted. Decided on 2026-12-31 in the first phase of the test overhaul
(`docs/specs/2026-12-31-test-reliability-design.md`).

## Decision

The server suite runs in the configured database's name plus `_test`.
`server/vitest.database.js` derives that URL and, as Vitest's `globalSetup`, creates the
database when it is missing, UTF8 from `template0`, and applies the SQL migrations.
`vitest.setup.js` sets `DATABASE_URL` to it in every worker before a test imports the Prisma
client. The local-only guard lives in the same file and runs before anything connects.

## Why

- **The suite shared the development database.** `server/.env` names one database, the one
  `npm run dev` uses. Sixteen test files call `prisma.appUser.deleteMany({})` with no `where`,
  and every relation cascades, so each `npm test` deleted every local account and its
  history. The local-only guard kept that on the developer's own machine and did not prevent
  it.
- **UTF8 is named** because a new database otherwise takes the cluster's encoding, which
  follows the machine: the local cluster this was written against is WIN1252, and CI's is
  UTF8.

## Consequences

- A developer's accounts survive a test run.
- Tests need no `migrate:postgres` first. The app and the E2E suite still do.
- The E2E suite still uses the development database, where it creates its accounts and deletes
  them.
- With no Postgres answering, the run warns and goes on, so the suites that need none still
  pass.
