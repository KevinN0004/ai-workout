# Test overhaul, phase 2: upkeep, design

Status: **applied** 2026-12-31: the console guard in #635 (`2e89a2d`), the shared helpers in #636
(`68295ac`), the split in #637 (`19eeb74`), the E2E account steps in #638 (`9161308`) and the chosen
button's state in #640 (`3203509`). This spec and its plan, `docs/plans/2026-12-31-test-upkeep.md`,
went in as #633 (`ee0764f`). The work was read on `0f18cc1`.

What differed from the plan: #630 merged first and added five tests, so the moves kept 3,896 test
names rather than 3,891, and PR 5 ended at 3,899 tests and 4,359 of 4,540 client branches, up from
4,352 of 4,534. PR 2 also puts back one blank line in `useOlderLogPages.test.jsx`. For PR 1, the
proof run took all the fixes away at once (45 tests failed), not one at a time.

## Where this comes from

The owner asked for the test overhaul to be done in phases; phase 1, reliability, is applied
(`docs/specs/2026-12-31-test-reliability-design.md`). Its table gives phase 2: shared client test
helpers, smaller test files, no `act()` warnings, fewer class and selector checks, shared E2E
fixtures. The owner approved this design on 2026-12-31, including the change to the app in section 5.

## What was measured

**The client suite prints warnings, and nothing fails on them.** Vitest hides a passing test's console
output when an agent runs it, so a plain run looks clean. With the output shown, over twelve shuffle
seeds:

| What is printed                                                 | Tests | Files | Why                                                                                                                               |
| --------------------------------------------------------------- | ----- | ----- | --------------------------------------------------------------------------------------------------------------------------------- |
| React: an update was not wrapped in `act(...)`                  | 20    | 5     | the session check or a dashboard load finishes after the test has ended, or a state setter is called outside `act`                |
| React: a suspended resource finished loading outside `act(...)` | 12    | 2     | a `React.lazy` part loads for the first time during a test that does not wait for it, so the test that warns depends on the order |
| anime.js: "No target found"                                     | 27    | 1     | the particle test's tables hold no text, so one animation step has nothing to move                                                |
| Vitest: the mock did not use `function` or `class`              | 1     | 1     | an arrow mock of `Intl.DateTimeFormat`, which the hook calls with `new`                                                           |

Two tests are in both React rows, so 30 tests in six files warn about `act`. The design the owner saw
counted 47 warnings from one seed; the files and tests differ from one order to the next.

**Helpers are written again in each file.** The fake fetch answer is defined 15 times (`respond` in 10
files, `jsonResponse` in 5), a hand-settled promise 5 times, a fake submit event 4 times, and a
`matchMedia` stub and a fake-clock step 3 times each.

**Four long test files cover more than one thing.**

- `events.test.js` (1,628 lines) and `events.handlers.test.js` (1,712) both test
  `createAppEventHandlers`, each with blocks for `submitWorkout`, `submitCalories`,
  `saveExerciseToPlan` and `removeSavedExercise`.
- `App.test.jsx` (1,510) covers 19 areas, from routing to Strava.
- `useDashboardData.test.jsx` (1,444): 912 of its lines are the weather and air-quality block.

The other six client test files over 1,000 lines each test one hook, view or page.

**E2E steps are copied.** Six specs fill in the same sign-up form, and five delete their account with
the same steps afterwards.

**Eight components mark the chosen button with the `active` class alone**, so a screen reader is not
told which one is chosen, and their tests can only check the class. They are the planner modal, the
sign-in page, the bottom bar, the drawer, the meal course pills, the summary's trend range, the home
page's personal form and the result page's layout buttons.

## Owner's decisions

1. Phase 2 as described here.
2. The chosen button says so to assistive technology (`aria-pressed`, or `aria-current` in
   navigation). Nothing looks different.

## What changes

### 1. The client suite prints nothing, and a test that prints fails

Each source is fixed where it starts:

- Each file that renders a lazy part loads it once in `beforeAll` (`App`'s planner, the dashboard
  page's views, the settings view), so no test is left holding the first load.
- An `App` test that renders without waiting for anything waits for the session check.
- A state setter, an event that starts work and a timer wait go inside `act`, and the settings test
  lets the loads land inside it.
- The meal view's date tests fake only `Date`, and wait for the recommendations as the rest of the
  file does.
- The `Intl.DateTimeFormat` mock becomes a `function`.
- The particle test drops anime.js's "No target found", which its empty tables cause by design, and
  nothing else.

Then `client/src/test/setup.js` records every `console.error` and `console.warn`, and fails the test,
or the file, that printed one. A test that expects output replaces the method with its own spy, as the
three that do so today already do. Decision record 0021 holds why, and `CLAUDE.md` states the rule.
`console.log` is left alone: the lint rule keeps it out of the source.

The server suite is not changed.

### 2. One copy of each helper

`client/src/test/helpers.js` holds `jsonResponse`, `deferred`, `stubMatchMedia`, `submitEvent` and
`tick`; every local copy goes, though one file keeps a two-line wrapper that adds the status its hook
reads. Coverage already skips `client/src/test/`.

The setup that the split files share goes beside it: `eventDeps.js` (the fake dependencies of the
event handlers), `appMocks.jsx` (`App`'s page mocks), `appHarness.jsx` (its render helpers) and
`dashboardData.js` (`useDashboardData`'s fixtures).

### 3. Files by concern

| Today                                       | After                                                                                                                                    |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `events.test.js`, `events.handlers.test.js` | `events.auth`, `events.account`, `events.logs`, `events.dashboard` and `events.plan` `.test.js`; the PDF tests join `events.pdf.test.js` |
| `App.test.jsx`                              | `App.test.jsx` (routing), `App.session`, `App.personal` and `App.dashboard` `.test.jsx`                                                  |
| `useDashboardData.test.jsx`                 | `useDashboardData.test.jsx` and `useDashboardData.ambient.test.jsx`                                                                      |

`events.bodies.test.js` stays: it pins the exact bytes each handler sends, which is a concern of its
own. Whole `describe` blocks move with their tests unchanged, so every test keeps its name. The one
block with both a sign-in and a plan case is split between those two files under the same title, and
two comments and one JSDoc type are rewritten. The PDF tests move onto `events.pdf.test.js`'s
stand-in for jsPDF, and one is renamed, because that file has a test of the same name. Some then
check the same thing as their neighbours; removing tests is not part of this phase.

### 4. One way to sign up and delete an account in E2E

A new `e2e/account.js` holds `signUp`, `submitSignUp` (for the accessibility spec, which scans the
form before filling it) and `deleteAccount`. The smoke spec keeps its own deletion, which is the
thing it tests.

### 5. The chosen button says so

| Component                                                                | Attribute                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| planner environment, equipment and focus buttons                         | `aria-pressed`                                              |
| sign-in mode and unit toggles                                            | `aria-pressed`                                              |
| summary trend range, home page mode, unit and day buttons, result layout | `aria-pressed`                                              |
| bottom bar and drawer                                                    | `aria-current="page"`                                       |
| meal course pills, already inside a `tablist`                            | `role="tab"` and `aria-selected`, as the settings tabs have |

Tests then check the state, not the class. No stylesheet rule reaches these buttons through an
`aria` attribute, so nothing looks different.

## How it ships

| PR  | Item                                        | Risk                 |
| --- | ------------------------------------------- | -------------------- |
| 0   | This spec, its plan and their index entries | none                 |
| 1   | No console output, and the guard            | tests and test setup |
| 2   | The shared helpers                          | tests only           |
| 3   | The files split by concern                  | tests only           |
| 4   | The E2E account steps                       | E2E specs only       |
| 5   | The chosen button says so                   | app: attributes only |
| 6   | Close-out                                   | none                 |

PR 1 goes first, so that later moves are checked by the guard. Each PR merges only on the owner's
word.

**Proof.**

- PR 1: the client suite passes on twenty seeds with the guard on; taking one fix away fails its test.
- PRs 2 and 3: the same 3,891 test names before and after (files aside, one renamed title) and the
  same covered counts.
- PR 4: `npm run test:e2e` passes.
- PR 5: the changed tests fail without the attributes, and the axe scans pass. The suite gains three
  tests.

## Not checked when this was written

- Warnings that the twelve seeds did not produce. The guard fails such a test, naming its seed, rather
  than letting it pass.
- The server suite's console output.
- #628 to #632 as they will merge. While this was written they were open and touched none of these
  files but `CLAUDE.md`.
