# 0020. Tests run in a shuffled order

Accepted. Decided on 2026-12-31 in the first phase of the test overhaul
(`docs/specs/2026-12-31-test-reliability-design.md`).

## Decision

`sequence: { shuffle: true }` in `client/vite.config.js` and `server/vitest.config.js`, so
files, and the tests in each, run in a new order every time. Every run prints its seed, and
`--sequence.seed=N` replays it. The tests under `scripts/` run in file order.

## Why

Both suites passed as written and failed when shuffled: 12 of 15 client seeds and 4 of 9
server seeds. Seven tests depended on what ran before them. Five read a `React.lazy` modal
without waiting, which worked only once another test had loaded its chunk. Two spent, or
expected to find unspent, a rate-limit counter that a whole file shares.

A fixed seed would never fail a pull request that did not cause the problem, and would
never find a new one either.

## Consequences

- A test that leans on another fails soon after it lands, and the seed in the log replays it.
- It can fail a pull request that did not cause it. The fix is to make the test stand alone,
  not to run it again until it passes.
- A test waits for anything lazy with `findBy`, and a test that spends a shared counter
  imports its own app (`vi.resetModules()`, then `await import`).
