# Height copies and Tips tests, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: planned, 2026-12-09.**

Spec: `docs/specs/2026-12-09-height-copies-and-tips-tests-design.md`. Every file, line and figure
in the tasks below was read on `fe07726`, where CI and Deploy were green.

**Goal:** Close the five items the card copies plan left for the owner. They are three test
fixes, two CSS copies of theme's card height, and the PlansView.css header.

**Architecture:** Two PRs and a close-out, one concern each, run one at a time with tests first.

- **Task 1** rewrites one Tips test, removes a wait from another and rewords a meal test comment.
  Each test change is proved by mutation.
- **Task 2** deletes two rules that change nothing a visitor sees and rewrites a header. It is
  proved by a screenshot and computed-style compare, a negative control on each side, and a
  diff of the built CSS.

**Tech Stack:** React 19 + Vite, Vitest with v8 coverage, Testing Library, Playwright (the
capture tool), Lightning CSS (the build), Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `fe07726`, re-read each cited line before editing it.
- **`S`** is the session scratchpad, as an absolute path with forward slashes. Runners, captures
  and gate output go there, never into the repository. Redirect each command to a file and read
  its exit code: a pipe reports only its last stage's.
- **Never read `server/.env`.** The server suite needs Postgres on 55432:
  `npm run postgres:local:start -w server`, which does not return when piped, so check that the
  port is listening instead.
- **Format as you go:** `npx prettier --write <each changed file>` before the gates.
- **Gates before a PR is marked ready**, each as
  `npm run <gate> > "$S/<task>-<gate>.txt" 2>&1; echo "<gate> exit=$?"`: `format:check`, `lint`
  (0 warnings), `knip`, `typecheck`, `build` and `test`. Read the `Tests` line of each suite.
- **Exact coverage** (Task 1, client only). On the new branch before any change, and again
  after it:

  ```bash
  npm -w client run build > "$S/build.txt" 2>&1; echo "build exit=$?"
  npm run test:coverage -w client -- --coverage.reporter=json-summary > "$S/t1-cov-<before|after>.txt" 2>&1; echo "coverage exit=$?"
  node -e "
  const floors = { statements: 99.2, branches: 95.7, functions: 99.4, lines: 99.6 };
  const t = require('./client/coverage/coverage-summary.json').total;
  for (const [k, f] of Object.entries(floors))
    console.log(k, t[k].covered + '/' + t[k].total, 'slack', (t[k].covered - (f / 100) * t[k].total).toFixed(2));
  "
  ```

  Every slack stays at 0 or above. Floors are never touched: these are fix PRs.

- **Commit, then mutate** (Task 1). Each new or rewritten test is shown to fail on what it
  guards. Make the mutation with the Edit tool on the committed tree, confirm it applied with
  `git diff --stat`, run the one test file, see it fail, then `git checkout -- <file>`. An
  unapplied mutation and an uncaught one both read as "passed" (decision record 0015).
- **The capture tool** (Task 2) is `capture.mjs` from the phase-4 plan's Tools section, as #511,
  #518 and #521 extended it. The controller hands the implementer its path. It captures with
  `node capture.mjs <repoRoot> <outDir>` (there is no `capture` subcommand), and
  `node capture.mjs compare <dirA> <dirB>` prints `identical` and exits 0, or lists each
  difference. Give it an absolute repo root, `D:/ai-workout`, run it from the repository root,
  and build first: it serves `client/dist`. `CAPTURE_ONLY=<a,b>` captures a subset. A NOISE row
  (a few pixels off by 1 in luminance, with no style, box or page-state difference) is not a
  difference; report it.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/height-copies-plan`.

- [ ] Commit `docs/specs/2026-12-09-height-copies-and-tips-tests-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The Tips and meal tests

Spec section 1. **Branch:** `test/tips-unmount-abort`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:453-464`, `:887`
- Modify: `client/src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx:371-375`

- [ ] **Step 1: Measure coverage before**, as the conventions say, into
      `$S/t1-cov-before.txt`. Record the four counts and slacks.
- [ ] **Step 2: Rewrite the unmount test.** In `TipsView.test.jsx`, replace the whole test
      "unmounting mid-flight does not write to a gone component" (`:453-464`) with:

  ```jsx
  // The exercises effect asks for its first page before its first await,
  // so the request exists as soon as the view mounts, and the cleanup
  // aborts it.
  test("unmounting mid-flight aborts the exercises request", () => {
    const fetchMock = vi.fn(
      /**
       * @param {string} _url
       * @param {RequestInit} [_init]
       */
      (_url, _init) => new Promise(() => {})
    );
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderView();
    const exercisesCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/api/wger/exercises")
    );
    expect(exercisesCall?.[1]?.signal?.aborted).toBe(false);

    unmount();

    expect(exercisesCall?.[1]?.signal?.aborted).toBe(true);
  });
  ```

  The first expectation fails, rather than passing vacuously, if the call is not found: `undefined`
  is not `false`. If the call is not there synchronously after `renderView()` (spec, "Not
  checked"), make the test `async`, wait for it with
  `await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/wger/exercises"), expect.anything()))`
  before the `find`, and report the change. If lint or typecheck objects to the typing, keep the
  behaviour, adapt the JSDoc, and report it.

  Run the file:
  `npx vitest run src/pages/dashboard/views/__tests__/TipsView.test.jsx --root client > "$S/t1-tips.txt" 2>&1; echo "exit=$?"`.
  Expected: exit 0.

- [ ] **Step 3: Remove the save-handler test's wait.** In "a missing save handler leaves the
      button inert rather than throwing", delete the line (`:887` before Step 2's edit):

  ```jsx
  await new Promise((resolve) => setTimeout(resolve, 20));
  ```

  The test stays `async`, because it awaits `findByText`. Run the file. Expected: exit 0.

- [ ] **Step 4: Reword the meal comment.** In `useMealDbSearch.test.jsx`, the comment above "says
      nothing when a newer search aborts the request" (`:371-375`) becomes:

  ```jsx
  // A request cancelled because a newer search replaced it is not a failure,
  // and showing it as one would flash an error each time a search replaces
  // another. A second search's cleanup aborts the first request, and the mock
  // rejects an aborted fetch with an AbortError, as the browser does. The
  // second request never settles, so only the aborted first one can write the
  // error.
  ```

  Run the file. Expected: exit 0.

- [ ] **Step 5: Format, then commit** the two test files:
      `test: pin the Tips unmount abort, drop a redundant wait, and say what the search abort test mirrors`.
- [ ] **Step 6: Mutate.** Run these on the committed tree, one at a time, and revert each before
      the next:
  1. Delete `controller.abort();` at `client/src/pages/dashboard/views/TipsView.jsx:207`, in the
     exercises effect's cleanup. Run `TipsView.test.jsx`. Expected: "unmounting mid-flight aborts
     the exercises request" fails on its second expectation.
  2. Delete `if (!onSaveExerciseToPlan) return;` at `TipsView.jsx:314`. Run `TipsView.test.jsx`
     five times. Expected: "a missing save handler leaves the button inert rather than throwing"
     fails in all five, on the `p.error` expectation, without the deleted wait. Report the count
     if it is not five.
- [ ] **Step 7: Measure coverage after**, into `$S/t1-cov-after.txt`. Report any change in the
      counts and where it is. Every slack must stay at 0 or above.
- [ ] **Step 8: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 2: The height copies and the Plans header

Spec section 2. **Branch:** `chore/card-height-copies`.

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.css:1-4`, `:45-47`
- Modify: `client/src/pages/dashboard/views/TipsView.css:199-201`

- [ ] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
      report it:
  - every child of each `.plan-row-grid` in `PlansView.jsx` (`:315`, `:381`, `:468`, `:523`)
    carries `card-shell`;
  - the `.training-guide-grid` in `TipsView.jsx` (`:508-519`) holds only
    `training-card card-shell` articles;
  - `.dashboard-page .card-shell` (`theme.css:176-181`) is at the top level and sets
    `height: 100%`;
  - no other rule sets `height` on those children, apart from the two being deleted. Check
    `responsive.css`, every `@media` block in the two sheets, and the saved-exercise and
    empty-state rules (`PlansView.css:291-306`).

  A check that fails stops the task: report it.

- [ ] **Step 2: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t2/dist-main/`, and capture the full set into
      `$S/t2/shots-main`.
- [ ] **Step 3: The control on `main`.**
  1. Change `height: 100%;` to `height: 90%;` in `.dashboard-page .card-shell` (`theme.css:177`).
  2. Build, and capture `dash-plans`, `dash-plans-hub` and `dash-tips-guide` at desktop, tablet
     and phone into `$S/t2/shots-main-control`.
  3. Compare with the same subset of `$S/t2/shots-main`.
  4. Revert with `git checkout -- client/src/pages/dashboard/styles/theme.css`.

  Expected: no Plans grid card (`.plan-row-grid > *`) and no `.training-card` changes `height`,
  because the local copies win. Report the difference counts and the elements that changed. The
  spec's "Not checked" item asks whether any summary or at-a-glance card changes; say which.

- [ ] **Step 4: Edit the sheets.**
  - In `PlansView.css`, delete the rule `.plans-view .plan-row-grid > * { height: 100%; }`
    (`:45-47`) and the blank line after it. The header (`:1-4`) becomes:

    ```css
    /* PlansView, the dashboard's Weekly plan view: hub cards for the workout week, the saved
       exercises, the meals week and the week's tips, and the day-detail modal. Imported by the
       view, in its lazy chunk. theme.css colours the hints, pills and lists, and its .card-shell
       lays out the hub cards; the saved-exercise and empty-state cards adjust it below. */
    ```

  - In `TipsView.css`, delete the rule `.tips-view .training-guide-grid > * { height: 100%; }`
    (`:199-201`) and the blank line after it.

- [ ] **Step 5: Capture the branch.**
  1. Build.
  2. Keep `client/dist/assets/*.css` under `$S/t2/dist-branch/`.
  3. Capture the full set into `$S/t2/shots-branch`.
  4. Compare with `$S/t2/shots-main`.

  Expected: `identical`, or NOISE rows only.

- [ ] **Step 6: The control on the branch.** Make the same scratch edit as Step 3, then build,
      capture the same subset into `$S/t2/shots-branch-control`, compare it with the same subset
      of `$S/t2/shots-branch`, and revert. Then rebuild.

  Expected: the Plans grid cards' and the training cards' `height` now changes. Report the counts
  and the rows for those elements.

- [ ] **Step 7: Diff the built CSS.** Match each file in `$S/t2/dist-main/` to its branch
      counterpart by the name before the hash, and diff each pair.

  Expected:
  - `PlansView-*.css` loses the `.plan-row-grid>*` rule;
  - `TipsView-*.css` loses the `.training-guide-grid>*` rule;
  - nothing else changes (the header comment is stripped from the build).

  Report the full diff.

- [ ] **Step 8: Format, gates, commit:**
      `chore: drop the grids' copies of theme's card height, and name the Plans cards' adjustments`.

---

## Task 3: Close-out

**Branch:** `docs/height-copies-close-out`. Branch it from `origin/main` if Task 0's PR has merged,
otherwise from Task 0's branch.

- [ ] **Step 1:** In this plan, set the status to done. Give each PR's number and merge commit,
      tick every step, and list the departures and results, as the card copies plan does.
- [ ] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [ ] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format,
      run `format:check` and `test:scripts`, push and open the PR. After the merges, add the
      merge commits and delete the local branches.
