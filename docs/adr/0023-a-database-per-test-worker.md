# 0023. Give each server test worker its own database

Accepted. Decided on 2026-12-31 in the third phase of the test overhaul
(`docs/specs/2026-12-31-test-speed-design.md`).

## Decision

The server suite runs test files in four workers, each in its own database, `_test_1` to
`_test_4` after the configured name.

## Why

The suite was 78 s of `npm test`, one file at a time, because the files shared a database
that several of them empty.

## Consequences

- The databases are migrated, not copied from a template: a copy drops a database's own
  settings, and the migrations set its time zone that way.
- A test may take its database to be its worker's alone, not the whole server. One that
  reads a server-wide view filters on `current_database()`.
- This replaces the single database of record 0019; its local-only guard stands.
