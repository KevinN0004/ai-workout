# Test overhaul, phase 3: speed, design

Status: **proposed** 2026-12-31. Its plan is `docs/plans/2026-12-31-test-speed.md`. Read on `main` at
`59dd31d`.

## Where this comes from

The owner asked for the test overhaul to be done in phases; reliability
(`docs/specs/2026-12-31-test-reliability-design.md`) and upkeep
(`docs/specs/2026-12-31-test-upkeep-design.md`) are applied. Phase 3 is speed. The owner chose both of
its items on 2026-12-31 and approved this design.

## What was measured

`npm test` takes about 170 s on the development machine (24 logical cores).

| Part            | Time | What dominates it                                                                                                                   |
| --------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `scripts` tests | 68 s | the plan quality gate, 66.6 s: the exercise swap sweep 30 s, the progression sweep 22 s, the second sweep 11 s and the main one 3 s |
| Client tests    | 24 s | already runs files side by side                                                                                                     |
| Server tests    | 78 s | 101 files, one at a time, because they share a database; the longest takes 6 s                                                      |

CI's jobs run side by side. On `main` the longest is the server-and-client test job, about 175 s,
then the browser tests at 160 s. The job that runs the gate takes 106 s, so moving the gate does not
shorten a CI run.

## What changes

### 1. The plan quality gate has its own command

`npm run test:plans` runs `scripts/**/*.gate.test.mjs` from `vitest.plans.config.js`. The root config,
which `npm test` uses, leaves those files out. CI runs the command as its own step in the job that
runs the script tests, on every pull request as now, and a repository check fails if CI stops running
it. The quick `scorePlan` tests stay in `npm test`.

A planner change can then pass `npm test` and fail in CI, so `CLAUDE.md` says to run the gate after
changing the planner or its answer lists.

### 2. A database per server test worker

The server suite runs in four workers, each in its own database: the configured name with `_test_1`
to `_test_4`, from Vitest's `VITEST_POOL_ID`. Four is a CI runner's cores and keeps the workers'
connection pools well under Postgres's limit of 100.

`vitest.database.js` creates and migrates one database per worker before any test runs. It migrates
each rather than copying a template, because a copy drops a database's own settings, and the
migrations set the time zone that way. The guard that refuses a server that is not local does not
change.

Decision record 0022 holds why for the first change, and 0023 for the second.

**Tried before writing the plan**, then reverted. With both changes, `test:scripts` took 2.5 s in
place of 68 s, and the server suite 24 s in place of 78 s (31 s in place of 84 s with coverage). It
passed on twenty seeds, each with `main`'s covered counts, with the seven new tests.

## How it ships

| PR  | Item                                        | Risk              |
| --- | ------------------------------------------- | ----------------- |
| 0   | This spec, its plan and their index entries | none              |
| 1   | The quality gate's own command              | test settings, CI |
| 2   | A database per server test worker           | test settings     |
| 3   | Close-out                                   | none              |

Each merges only on the owner's word.

**Proof.**

- PR 1: `test:plans` runs the gate's four sweeps, `test:scripts` no longer does, and the new
  repository check fails without the CI step.
- PR 2: the server suite passes on twenty seeds with coverage, with the same covered counts on each
  and the same as `main`'s.
- Both: the times before and after, reported as measured.

## Not checked when this was written

- The server suite on a CI runner with four workers. The gain there is likely smaller than here.
- A developer's Postgres with a low `max_connections`.
- Whether any server file is safe side by side only by luck of timing. Twenty seeds passing is
  evidence, not proof.
