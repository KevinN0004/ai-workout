# Organising the client's files: the app shell, shared modules, page helpers and the docs index, design

Status: **approved** 2026-12-14 with the owner. The plan is
`docs/plans/2026-12-14-client-file-organisation.md`. Every file, count and line below was read
on `e0c2f73`, where CI and Deploy were green.

## Where this comes from

The owner asked to organise all the files in the project. A survey on `e0c2f73` found the tree
already meets nearly every rule in `CLAUDE.md`'s File Organization section: every test sits in a
`__tests__/` folder beside its code, the root holds only what a tool requires there, the server
is split by domain, and each module in `client/src/components/` and `client/src/hooks/` is used
by more than one area. Four things did not fit:

1. **`client/src/app/` holds two kinds of code, and `CLAUDE.md` does not describe it.** Some is
   the app shell, imported only by `App.jsx`, `main.jsx` and other shell modules; the rest is
   logic that pages share. It also has `components/` and `hooks/` folders of its own beside the
   shared top-level ones.
2. **`pages/workout/` holds `SessionPage.jsx`.** The folder matches its route, `/workout`, which
   is the rule; the component's name does not.
3. **Pages keep helpers at their top level:** the dashboard's `planUtils.js`, `planWeek.js`,
   `progress.js` and `wordMatch.js`, and the workout page's `clockText.js` and `restAlert.js`.
4. **`docs/README.md`'s index has drifted.** It lists 40 plans and 28 specs; the seven plans
   and seven specs dated 2026-12-07 to 2026-12-13 are missing.

## Owner's decisions

1. **Scope:** all four.
2. **`app/` splits by who imports a module.** `app/` keeps the shell; shared plain modules move
   to a new `client/src/lib/`; shared hooks join `client/src/hooks/`. `CLAUDE.md` states the
   rule, and a test in `scripts/__tests__/repo-invariants.test.mjs` enforces it.
3. **`SessionPage` becomes `WorkoutPage`**, in its file names and the component's name. The
   `.session-page` CSS classes stay, because renaming them is a style change.
4. **A page's own helpers go in a `lib/` folder inside the page**, so a page's top level holds
   only `<Name>Page.jsx` and its stylesheet, beside its subfolders.
5. **The plans and specs stay flat.** 176 tracked files name a path under `docs/plans/` or
   `docs/specs/`, and the folders already sort by date. The index gains the 14 missing entries,
   and a test fails when a plan or spec is missing from it.

## What changes

### 1. `client/src/app/` and the new `client/src/lib/` (code moves only)

**The rule.** A module is shared if non-test source in `pages/`, `components/` or `hooks/`
imports it, or if another shared module does, repeated until nothing changes. Everything else
in `app/` is the shell. Applied to the import graph on `e0c2f73`:

| Goes to                        | Modules                                                                                                                                                                                                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client/src/lib/` (20 modules) | `activeSession`, `cache`, `classifySendFailure`, `connection`, `constants`, `dashboard`, `describeAge`, `events`, `exerciseSets`, `linePath`, `network`, `outbox`, `planSwaps`, `plans`, `profileMapping`, `requestBodies`, `sendLog`, `strava`, `units`, `workoutSession`                                                        |
| `client/src/hooks/`            | `useDashboardData`, `useOptimisticLogs`                                                                                                                                                                                                                                                                                           |
| stays in `client/src/app/`     | `components/` (`AppErrorBoundary`, `AppNotice`, `PlannerSetupModal`, `SignOutConfirm`, `StartSessionConfirm`), `hooks/` (`useApiClient`, `useOutboxReplay`, `useStravaSync`, `useWorkerUpdate`), `errorTracking`, `errorTrackingSdk`, `routing`, `styles/` (`notice.css`, `planner/*`) and `assets/planner-thumbs/` (15 pictures) |

- Three modules are shared only through another: `outbox`, `sendLog` and `classifySendFailure`
  are imported by `events`, which the pages import.
- No shell module is imported by a shared one, so the moves leave no import pointing from
  `lib/`, `components/`, `hooks/` or `pages/` into `app/`.
- **Each test moves with the module it tests.** `app/__tests__/` has 27 test files and
  `app/hooks/__tests__/` six. The 25 in `app/__tests__/` that test a moving module go to
  `lib/__tests__/`, and the two hooks' tests to `hooks/__tests__/`. `errorTracking.test.js` and
  `routing.test.js` stay, as do the four shell hooks' tests and the five in
  `app/components/__tests__/`. The three contract tests among those that move (`constants`,
  `profileContract`, `planPayload.contract`) keep their names.

**What follows the moved paths.** Besides the 49 files that move, 83 tracked files name a moving
module in an import or a mock. They change only in the path:

- import specifiers in source and tests, including `import()` calls and the paths given to
  `vi.mock`, `vi.doMock` and `vi.importActual`;
- JSDoc `import()` types;
- outside the client: `scripts/evals/scorePlan.mjs:7` and
  `scripts/evals/__tests__/generatePlan.gate.test.mjs:12`, which import `plans.js` and
  `constants.js`; `server/src/services/planning/__tests__/generatePlan.test.js:4`; the comments
  that name the client files at `server/src/services/dashboard/planPayloadService.js:5`,
  `server/src/services/dashboard/__tests__/planPayloadService.test.js:13` and
  `server/src/services/planning/progression.js:67`; and `NETWORK` in
  `scripts/__tests__/repo-invariants.test.mjs:1099`;
- the docs kept current: `CLAUDE.md` (`:144`, `:216-217`, and the File Organization section),
  `client/README.md`, `server/README.md:267-268`, decision records 0001, 0005, 0014 and 0017, and
  `docs/code-readability-sop.md:167`. The dated plans and specs keep their old paths, as
  `docs/README.md` says they do.

**The rule in `CLAUDE.md`.** The File Organization section gains a paragraph: `app/` is the
shell, which only `App.jsx`, `main.jsx` and other shell modules import; `lib/` holds shared
plain modules; nothing outside `app/` (and the two root files) imports from `app/`.

**The test.** A new block in `repo-invariants.test.mjs` resolves every relative import in
`client/src` and fails when non-test source outside `client/src/app/`, other than `App.jsx` and
`main.jsx`, imports a file in `app/`. It also fails when `client/src/lib/` holds a `.jsx` file,
since `lib/` holds plain modules. A detector test runs the check on a made-up file list, as the
file's other guards do, so a broken matcher cannot pass unseen.

### 2. The page helpers and `WorkoutPage` (code moves only)

- `pages/dashboard/lib/` gets `planUtils.js`, `planWeek.js`, `progress.js` and `wordMatch.js`;
  `pages/workout/lib/` gets `clockText.js` and `restAlert.js`. The test of each moves with it,
  to the `lib/__tests__/` beside it. `pages/dashboard/__tests__/progression.contract.test.js`
  tests `planUtils.js` against the server's progression, and moves with it.
- `pages/workout/SessionPage.jsx`, `SessionPage.css` and `__tests__/SessionPage.test.jsx` become
  `WorkoutPage.*`, and the component becomes `WorkoutPage`. `App.jsx` imports it lazily, so the
  built chunk takes the new name.
- `CLAUDE.md`'s File Organization section, which names `dashboard/planUtils.js` as a page-level
  helper, and `client/README.md`'s mentions of `planWeek.js` and `wordMatch.js` follow.

### 3. The docs index (docs and one test)

- `docs/README.md` gains the 14 missing entries, and this effort's own plan and spec, in date
  order, worded as the entries around them.
- A test in `repo-invariants.test.mjs` fails when a file in `docs/plans/` or `docs/specs/` has
  no link in `docs/README.md`. That every link there names a tracked file is already checked,
  by "relative links in the living docs".

## How a move is proved to change nothing

A move changes paths, not code, so each move PR must show the app and its tests are what they
were:

- **The gates:** `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`,
  with the same test counts as `main`: scripts 256, client 3753, server 3146, plus the new
  invariant tests in scripts.
- **Coverage, compared.** `npm run test:coverage` on `main` and on the branch, each with the
  json-summary reporter: each side's total covered and total counts for statements, branches,
  functions and lines must be identical. A test whose mock stopped applying would change them.
- **Mock paths, checked.** Every path given to `vi.mock`, `vi.doMock` or `vi.importActual` in
  the client must resolve to a file that exists. A stale one does not fail: it stops mocking.
- **The build, compared.** The built JS and CSS of `main` and the branch, with content hashes
  normalised and the one renamed chunk (`SessionPage` to `WorkoutPage`) mapped, are expected to
  match byte for byte. Any other difference is investigated before the PR opens.

No CSS changes, so no screenshot compare is needed. No coverage floor changes: the code is the
same.

## How it ships

One PR per row, through the house process: one implementer at a time, who commits but never
pushes; a spec review, then a quality review; the controller pushes, opens the PR and reports;
each PR merges only on the owner's word.

| PR  | Item                                                        | Risk                                |
| --- | ----------------------------------------------------------- | ----------------------------------- |
| 0   | This spec and its plan                                      | none                                |
| 1   | `lib/`, the two hooks, the rule in `CLAUDE.md` and its test | none, by coverage and build compare |
| 2   | The page helpers' `lib/` folders and `WorkoutPage`          | none, by coverage and build compare |
| 3   | The docs index and its test                                 | none                                |
| 4   | Close-out                                                   | none                                |

PR 1 is the large one. Its first commit holds only the moves (`git mv`) and the path changes
they force, so a reviewer can check it with `git diff -M --stat` and a scan of changed lines;
the rule and the test come in a second commit.

## Not checked when this was written

- Whether the build is byte-identical once hashes are normalised. Rollup orders modules in a
  chunk by the import graph, not by path, so it should be; the compare decides.
- Whether any file names a moving module by a path the count above missed, such as a string
  built at run time. The gates and the coverage compare would show it.
