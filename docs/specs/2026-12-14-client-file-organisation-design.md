# Organising the client's files: the app shell, shared modules, page helpers and the docs index, design

Status: **applied** 2026-12-14, in #547 (`1f785a0`), #548 (`47d6439`) and #549 (`fbdd2e5`),
all live; `main` is `fbdd2e5`. Approved 2026-12-14 with the owner. The plan is
`docs/plans/2026-12-14-client-file-organisation.md`, which lists every departure. Every file,
count and line below was read on `e0c2f73`, where CI and Deploy were green. Where the work found
otherwise, the text below is corrected: the rule `CLAUDE.md` states, what the test checks and
the docs the moves touched (section 1), the page `lib/` rule and the README (section 2), how
coverage was compared, and how the PRs were made. Both items under "Not checked when this was
written" are now answered.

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
- **Corrected:** the review fixes also touched the root `README.md`'s tree, two comments in
  `client/src/__tests__/numericCoercion.contract.test.js`, one in
  `client/src/lib/__tests__/events.test.js` and decision record 0017 at `:90`.

**The rule in `CLAUDE.md`.** The File Organization section gains a paragraph: `app/` is the
shell, the modules nothing outside the shell names; a plain module named from more than one
place (two pages, a page and the shell, or a shared module), by an import or a JSDoc `import()`
type, is in `client/src/lib/`, and one only a single page names is in that page's `lib/`;
outside `app/`, only `App.jsx`, `main.jsx` and tests import from `app/`, JavaScript only, since
`styles/app.css` imports the planner's CSS. (**Corrected:** this said the shell is what only
`App.jsx`, `main.jsx` and other shell modules import, and `lib/` holds shared plain modules. The
reviews of #547 and #548 reworded it; the plan quotes the text as shipped.)

**The test.** A new block in `repo-invariants.test.mjs` resolves every relative import in
`client/src`, including a JSDoc `import()` type, and fails when non-test JavaScript outside
`client/src/app/`, other than `App.jsx` and `main.jsx`, names a file in `app/`. It also fails
when `client/src/lib/` holds a `.jsx` file that is not a test, since `lib/` holds plain modules.
Its sweep reads `git ls-files -z` and checks that the detector finds the shell files `App.jsx`
imports. A detector test runs the check on a made-up file list, as the file's other guards do,
with a test file holding a real import of the shell that must not be flagged, so a broken
matcher or test exemption cannot pass unseen. (**Corrected:** the sweep's check on `App.jsx`,
the test exemption in the `lib/` check and the fixture's test file came from #547's quality
review.)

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
- **Corrected:** `CLAUDE.md` now lists `lib/` among a page's usual folders and drops the
  `planUtils.js` example, and its rule says a module only a single page names is in that page's
  `lib/`. `client/README.md:242` gives `planUtils.js` its full path, and the headers of
  `wordMatch.js` and `planWeek.js` name every importer. `App.test.jsx`'s stub test id is
  `workout-page`. The `.session-page` classes, `SessionSignIn` and the test's `SessionProps`
  typedef keep their names.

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
  (**Corrected:** the compare was made file by file as well as on the totals, pairing each moved
  file with its old path: 196 client files and 86 server files, 0 differences, for each move
  commit.)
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

(**Corrected:** PR 2 was stacked on PR 1's last commit, because PR 1 had not merged, and was
measured against it. PR 3 was done by the controller, with one combined review in place of
two, as the controller reported.)

## Not checked when this was written

- Whether the build is byte-identical once hashes are normalised. Rollup orders modules in a
  chunk by the import graph, not by path, so it should be; the compare decides.
  - **Answered: it is,** for every move commit. #547's moves and #548's two commits each build
    28 JS and CSS files, identical to the base build's once hashes are normalised and, for the
    rename, `WorkoutPage` is read as `SessionPage`: 0 problems each time. Without that mapping
    the rename's compare finds 3 problems, as it should: the main chunk differs, and the page's
    chunk is on one side only under each name.
- Whether any file names a moving module by a path the count above missed, such as a string
  built at run time. The gates and the coverage compare would show it.
  - **Answered: none does.** The coverage compares show 0 differences, file by file, for every
    move commit. A reviewer's resolver for each PR, separate from the codemod, found every
    specifier naming the same module after the moves as before: for #547's moves, 762
    specifiers in 139 changed files, 0 problems; for #548, 1718 specifiers at each commit, 0
    files resolving differently.
