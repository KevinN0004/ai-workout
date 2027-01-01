# 0022. Run the plan quality gate outside npm test

Accepted. Decided on 2026-12-31 in the third phase of the test overhaul
(`docs/specs/2026-12-31-test-speed-design.md`).

## Decision

The plan quality gate runs as `npm run test:plans`, its own CI step, and not in `npm test`.

## Why

`npm test` took about 170 s on the development machine, and the gate's sweeps of every plan
were 66 s of it. What they check changes only when the planner or its answer lists do.

## Consequences

- A planner change can pass `npm test` and fail the gate. Run `npm run test:plans` after
  changing one. CI runs it on every pull request, and a repository check keeps that step.
- A new gate is named `*.gate.test.mjs` under `scripts/`, which is what both configs read.
