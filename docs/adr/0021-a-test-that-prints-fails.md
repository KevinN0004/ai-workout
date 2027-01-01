# 0021. A test that prints fails

Accepted. Decided on 2026-12-31 in the second phase of the test overhaul
(`docs/specs/2026-12-31-test-upkeep-design.md`).

## Decision

`client/src/test/setup.js` records every `console.error` and `console.warn`, and fails the test,
or the file, that printed one. A test that expects output replaces the method with its own spy.

## Why

Vitest hides a passing test's console output when an agent runs it, so a plain run looked
clean while React warned about updates outside `act()`, a lazy part loading late, and a mock
the hook calls with `new`. Over twelve shuffle seeds, 30 tests in six files warned about
`act()`, and which ones changed from one order to the next.

## Consequences

- A warning fails the run that prints it, and the seed in the log replays it. As with
  shuffling, it can fail a pull request that did not cause it; the fix is at the source, not a
  rerun.
- A file that renders a lazy part loads it once in `beforeAll`.
- `console.log` is left alone: the lint rule keeps it out of the source.
- The server suite is not covered.
