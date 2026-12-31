# Test overhaul, phase 1: reliability, design

Status: **applied** 2026-12-31: the server suite's own database in #624 (`f3b2027`), then the
order-dependent tests and the shuffle in #625 (`8bd657b`). This spec and the plan,
`docs/plans/2026-12-31-test-reliability.md`, went in as #623, and nothing went differently from the
plan. Every file and figure below was read on `9843915`, where CI was green.

## Where this comes from

On 2026-12-31 the owner asked for an evaluation of the tests ahead of an overhaul, and then to do
all of it in phases, starting with reliability.

What the evaluation measured on `9843915`:

| Suite        | Tests              | Covered: statements / branches / functions / lines |
| ------------ | ------------------ | -------------------------------------------------- |
| client       | 3,891 in 124 files | 99.33 / 95.98 / 99.61 / 99.70                      |
| server       | 3,376 in 97 files  | 97.51 / 93.90 / 98.16 / 97.98                      |
| repo scripts | 277 in 7 files     | not measured                                       |
| E2E          | 53                 | not measured                                       |

Of the last 100 CI runs 88 were green, and no unit test job failed in the other 12. The suite is
broad and green as written. Two things make it unreliable.

**Some tests pass only in the order they are written.** With `--sequence.shuffle`, 12 of 15 client
seeds and 4 of 9 server seeds failed. Every failure had one of two causes.

- **A lazy part of the screen read without waiting** (client, five tests). `PlannerSetupModal` and
  `DashboardWorkoutModal` are `React.lazy`. A test that runs after another has loaded the chunk
  finds the modal at once; one that runs first does not. All five fail when run alone:
  - `client/src/__tests__/App.test.jsx`: "shows the planner" and "clears whatever the last plan
    left behind".
  - `client/src/pages/dashboard/__tests__/DashboardPage.integration.test.jsx`: "closes workout
    modal with cancel", "submits workout modal and shows success toast" and "dismisses toast from
    close button".
- **A rate-limit counter shared by a whole file** (server, two places). Each test file imports one
  app, and express-rate-limit keeps its counts in that app.
  - `server/src/__tests__/index.test.js`: "generate endpoint is rate-limited after repeated
    requests" spends the anonymous quota that "POST /api/generate serves anonymous callers until
    the free quota runs out" expects to find unspent.
  - `server/src/routes/integrations/__tests__/stravaWebhook.integration.test.js`: "a flood is cut
    off at 120 requests a minute" spends the webhook's window, so every test that runs after it
    gets a 429.

**The server suite runs against the development database.** `server/.env` names one database and
`npm test` uses it. Sixteen test files call `prisma.appUser.deleteMany({})` with no `where`, which
cascades, so a run deletes every local account and its history. `vitest.setup.js` refuses a
non-local URL; it does not keep test data apart from development data.

## Owner's decisions

1. Everything the evaluation raised gets done, in phases.
2. Reliability is first.

## The phases

The order after the first is a proposal. Each later phase gets its own plan when it starts.

| Phase          | What it does                                                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Reliability | this spec                                                                                                                                                                                |
| 2. Upkeep      | shared client test helpers, smaller test files, no `act()` warnings, fewer class and selector checks, shared E2E fixtures                                                                |
| 3. Speed       | the plan generator's sweeps move out of `npm test` into their own script and CI step; a database per worker, so server files can run side by side                                        |
| 4. Gaps        | three behaviours no test covers: today's meal day when it is not the week's first; which goal wins when the plan, the saved goals and the form differ; restoring the cache off-dashboard |

## What changes in phase 1

### 1. The server suite gets its own database

- A new `server/vitest.database.js`, outside `src` so that coverage does not count it:
  - gives the suite's URL: the configured one with `_test` on its database name, unchanged when the
    name already ends so;
  - holds the local-only guard, which moves here from `vitest.setup.js`;
  - runs once as Vitest's `globalSetup`: it creates that database if the server lacks it, UTF8 from
    `template0`, and applies the SQL migrations.
- `server/vitest.setup.js` sets `DATABASE_URL` to that URL before any test imports the Prisma
  client. `dotenv` leaves a key that is already set, so the whole run follows.
- With no Postgres answering, the setup prints one warning and the run goes on: the tests that need
  the database fail as they do today, and the rest pass.
- CI needs no change: its URL already names `ai_workout_test`.
- The E2E suite keeps the development database, where it creates its accounts and deletes them.

UTF8 is named because the local development cluster here is WIN1252, and CI's is UTF8. A
throwaway database built this way passed all 3,376 tests, and a row planted in the development
database was still there afterwards.

### 2. Every test stands on its own

- The five client tests wait for the lazy part before reading it: `findByRole` with the file's own
  3 s `LAZY_VIEW`, and `findByTestId("planner")`. A sixth test, which reads `planner.props` to
  submit the plan, waits too. `App.test.jsx` empties `planner.props` between tests, as it does
  `home.props` and `dash.props`.
- The two server tests that spend a shared counter each import their own app, as
  `index.rateLimit.test.js` does.

### 3. Both suites run in a shuffled order

`sequence: { shuffle: true }` goes into `client/vite.config.js` and `server/vitest.config.js`, so
the files, and the tests in each, run in a new order every time. Every run prints its seed, and
`--sequence.seed=N` replays it. The repo-script tests stay in file order.

The cost: an order dependency that slips in can fail an unrelated pull request, naming the seed
that shows it. A fixed seed would never do that, and would never find a new dependency either.

## How it ships

| PR  | Item                                        | Risk                       |
| --- | ------------------------------------------- | -------------------------- |
| 0   | This spec, its plan and their index entries | none                       |
| 1   | The server suite's own database             | test setup only            |
| 2   | The order-dependent tests, then the shuffle | tests and two config lines |
| 3   | Close-out                                   | none                       |

PR 1 goes first, so no later run empties the development database. Each PR merges only on the
owner's word. PRs 1 and 2 each add a decision record (`docs/adr/0019`, `0020`) and its rule in
`CLAUDE.md`.

**Proof.**

- PR 1: a row planted in the development database survives `npm run test:coverage -w server`,
  and the covered counts are `main`'s.
- PR 2: the five client tests pass alone, the two server files pass on the seeds that failed
  them, and both suites pass on 20 seeds with the covered counts they have in file order. No
  coverage floor line changes.

## Not checked when this was written

- Order dependencies that those 24 seeds did not produce.
- Creating the database on Linux or macOS. It was tried on Windows only, and in CI the database
  already exists.
- Whether the E2E suite depends on its own order. Phase 1 does not change it.
