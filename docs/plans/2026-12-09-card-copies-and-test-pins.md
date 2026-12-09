# Card copies and test pins, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-09.**

- **Tasks:** 0 is #526 (`9d7fc94`), 1 #527 (`af17c21`) and 2 #528 (`86db681`), all live;
  `main` is `86db681`. Task 3 is this close-out.
- **Order:** the tasks ran in order. Each was done, and passed its spec and quality reviews,
  before the next started.
- **Branching:** Tasks 1 and 2 branched from `5ff09af` and touch disjoint files. This close-out
  branched from Task 0's branch, because the plan and spec existed only there until #526 merged.
- **Merging:** in task order, on the owner's word. Each PR was brought up to `main` with
  `gh pr update-branch` and given fresh CI first, with `main`'s CI and Deploy green after each
  merge.

Spec: `docs/specs/2026-12-09-card-copies-and-test-pins-design.md`. Every file, line and figure in
the tasks below was read on `5ff09af`, where CI and Deploy were green.

Departures and results (lines as on each PR's branch):

- **Conventions:** each implementer committed, and the controller pushed and opened each PR.
  This close-out was written by the controller.
- **Task 1 (#527):**
  - **Step 7 was wrong.** Client coverage rose by 1 statement and 2 branches, all in
    `useMealDbSearch.js`, where the plan expected no change.
    - The new meal test is the first to reach the suggestions catch with `cancelled` true. It
      covers the `return` at `:98`, that guard's true arm, and the false arm of the `finally`'s
      `if (!cancelled)`.
    - Coverage rerun with the old test files gave the old counts, so the gain is not noise.
    - Slack after, on `3709f96` (`e5ba096` changes only tests): statements 7.51, branches
      5.79, functions 2.83, lines 4.98. No floor line changed.
  - **Mutations.** Each mutation in Step 6 was caught:
    - the meal guard in 8 of 8 runs: 1 by the implementer, 1 in the spec review and 6 in the
      quality review;
    - the Tips guard in 5 of 5 runs, and 3 of 3 in the spec review;
    - `card-shell` removed from the first overview card.
  - **The act-wrapped tick looks load-bearing.** With the meal guard deleted and the tick also
    removed, the new test caught the mutant in only 1 of 3 runs. Those three ran the one test
    (`-t`), while the six with the tick ran the whole file, so the conditions differ.
  - **A second commit, `e5ba096`, came from the quality review:**
    - The Summary test walks each grid's children (four cards each) instead of counting eight
      cards, so a new card without `card-shell` cannot slip past. A fourth mutation, on the
      last hub card (`SummaryView.jsx:380`), is caught too.
    - Its comment no longer says `.equal-card-grid` stretches the cards. A grid item without a
      set height stretches by default, and `.card-shell` already sets the height.
    - The meal comment now names the mock's `AbortError` as what copies the browser.
- **Task 2 (#528):**
  - Step 1's checks all held.
  - **Step 5:** the compare printed `identical` over 80 states, with no NOISE rows.
  - **Steps 3 and 6** captured a subset: `dash-summary` (it has desktop and phone only) and
    `dash-plans-hub` at three viewports. Each was compared with the same subset of the full
    capture.
    - On `main`, the 11px gap moved the four at-a-glance cards in every state and the summary
      cards, and no Plans hub card.
    - On the branch, it also moved 16 Plans hub cards per viewport: 7 workout-day buttons,
      7 meal-day buttons and 2 tips cards.
    - The two saved-exercise cards stayed at 8px on both sides. Their gap comes from
      `.plans-view .saved-exercise-card` (`PlansView.css:291-293`), not from either copy.
    - No state in the controls draws an empty-state hub card. By reading, it follows theme like
      the others, and the full compare, which draws one in `dash-plans`, was identical.
  - **Step 7:** only `PlansView-*.css` and `index-*.css` differ, each by its three deleted
    declarations.
    - `TipsView-*.css` is byte-identical: Lightning CSS already wrote the two filter rules as
      one in `main`'s build.
    - The spec review rebuilt both sides and matched every built file byte for byte.
  - There was no second commit: both reviews approved `f12f22f` as it stood.

Found while it ran, and left for the owner (lines as on each PR's branch):

- **The Plans cards' height is still set locally.**
  - `.plans-view .plan-row-grid > * { height: 100%; }` (`PlansView.css:45-47`) is (0,2,0) and
    loads after theme. Every child of `.plan-row-grid` is a `card-shell` hub card.
  - So a change to `.card-shell`'s `height` alone still would not reach the Plans cards.
  - Safe to leave while the values match.
  - A fix deletes the rule and takes Task 2's compare. The same `> * { height: 100% }` shape is
    in MealView.css (`:217-219`) and TipsView.css (`:123-125`, `:199`); whether their children
    carry `card-shell` was not checked.
- **"unmounting mid-flight does not write to a gone component"** (`TipsView.test.jsx:453-464`)
  asserts `expect(true).toBe(true)`.
  - It fails only if something throws, so it pins nothing about what the component does after
    unmounting. Its fetch mock ignores the signal, and React 19 does not warn about an update
    after unmount, so deleting either `cancelled` guard changes nothing it sees. It has been
    like this on `main`.
  - Safe to leave: a regression there writes nothing a visitor sees.
  - A fix asserts that the exercises request's signal was aborted, as the meal hook's unmount
    test does. That pins the cleanup's abort, not the `cancelled` guards. The meta request has
    no AbortController (`TipsView.jsx:111-153`), so nothing would pin its guard.
- **The Tips file's other bare waits.** `:462` (the test above) and `:887` are not
  act-wrapped.
  - Safe to leave: each test passes. In `:887`'s test the catch, if reached, runs synchronously
    inside the click's act, so the wait carries nothing; `:462`'s test asserts nothing after its
    wait.
- **"as in the browser" in the search abort test** (`useMealDbSearch.test.jsx:373`).
  - It attaches to the cleanup aborting the request. What copies the browser is the mock's
    `AbortError`, as #527 now says in the suggestions test.
  - Safe to leave: it is a comment.
- **PlansView.css's header** says `.card-shell` lays out the hub cards. The saved-exercise and
  empty-state cards adjust that in the same file (an 8px gap, `align-content`).
  - The quality review judged the wording true enough, and it matches `SummaryView.css`'s.
  - Safe to leave.

**Goal:** Close the five actionable items the theme ties plan left for the owner: three test
gaps and three CSS copies of rules that theme already sets.

**Architecture:** Two PRs and a close-out, one concern each, run one at a time, tests first.
Task 1 adds and rewraps tests and proves each by mutation. Task 2 deletes CSS that changes
nothing a visitor sees and proves it with a screenshot and computed-style compare, a negative
control on each side, and a diff of the built CSS.

**Tech Stack:** React 19 + Vite, Vitest with v8 coverage, Testing Library, Playwright (the
capture tool), Lightning CSS (the build), Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `5ff09af`, re-read each cited line before editing it.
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

- **Commit, then mutate** (Task 1). Each new or rewrapped test is shown to fail on what it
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

**Branch:** `docs/card-copies-plan`.

- [x] Commit `docs/specs/2026-12-09-card-copies-and-test-pins-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The test gaps

Spec section 1. **Branch:** `test/card-and-abort-pins`.

**Files:**

- Modify: `client/src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx` (a new test
  after "aborts the in-flight requests when unmounted", `:228-236`)
- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:447`
- Modify: `client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx` (a new describe at
  the end of `describe("SummaryView")`)

- [x] **Step 1: Measure coverage before**, as the conventions say, into `$S/t1-cov-before.txt`.
      Record the four counts and slacks.
- [x] **Step 2: Add the suggestions abort test.** In `useMealDbSearch.test.jsx`, inside
      `describe("goal recommendations")`, directly after the test "aborts the in-flight requests
      when unmounted", add:

  ```jsx
  // Changing the track aborts the previous track's requests, as in the
  // browser. The new track's requests never settle, so only the aborted ones
  // can write the error.
  test("says nothing when a track change aborts the previous track's load", async () => {
    fetchMock.mockImplementation(
      /**
       * @param {string} _url
       * @param {RequestInit} init
       */
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The user aborted a request.", "AbortError"))
          );
        })
    );
    const { result, rerender } = renderHook(
      /** @param {{ track: string }} props */
      ({ track }) => useMealDbSearch(/** @type {Track} */ (track)),
      { initialProps: { track: "lean_strength" } }
    );
    const firstCount = sectionsFor("lean_strength").length;
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(firstCount));

    rerender({ track: "endurance" });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledTimes(firstCount + sectionsFor("endurance").length)
    );
    // An act-wrapped tick lets a stray catch's update render.
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    for (const [, init] of fetchMock.mock.calls.slice(0, firstCount)) {
      expect(init.signal.aborted).toBe(true);
    }
    expect(result.current.mealDbRecommendationsError).toBe("");
  });
  ```

  The search effect makes no request until a query is set ("does nothing until a query is set"),
  so every call here is a suggestions request. Run the file:
  `npx vitest run src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx --root client > "$S/t1-meal.txt" 2>&1; echo "exit=$?"`.
  Expected: exit 0.

- [x] **Step 3: Rewrap the Tips wait.** In `TipsView.test.jsx`, in "an aborted request is not
      reported as an error" (`:412-450`), replace line 447:

  ```jsx
  await new Promise((resolve) => setTimeout(resolve, 30));
  ```

  with:

  ```jsx
  // An act-wrapped tick lets a stray catch's update render.
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  ```

  `act` is already imported. Leave the waits at `:461` and `:886` alone (spec section 1). Run the
  file; expected: exit 0.

- [x] **Step 4: Add the card-class test.** In `SummaryView.test.jsx`, as the last block inside
      `describe("SummaryView")`, add:

  ```jsx
  describe("card layout", () => {
    // The cards take their grid, gap and height from theme.css's .card-shell,
    // and their grids stretch them through .equal-card-grid; SummaryView.css
    // sets none of it, so a card without its class would lose its layout.
    test("every overview and hub card is a card-shell in an equal-card-grid", () => {
      const { container } = renderView();
      const cards = Array.from(container.querySelectorAll(".overview-card, .hub-card"));
      const grids = Array.from(container.querySelectorAll(".overview-grid, .hub-grid"));

      expect(cards).toHaveLength(8);
      for (const card of cards) expect(card).toHaveClass("card-shell");
      expect(grids).toHaveLength(2);
      for (const grid of grids) expect(grid).toHaveClass("equal-card-grid");
    });
  });
  ```

  Run the file; expected: exit 0.

- [x] **Step 5: Format, then commit** the three test files:
      `test: pin the suggestions abort guard, the Summary card classes, and wrap the Tips wait in act`.
- [x] **Step 6: Mutate.** On the committed tree, one at a time, each reverted before the next:
  1. Delete `if (cancelled) return;` at `useMealDbSearch.js:98` (the suggestions catch, under
     the three-line comment). Run `useMealDbSearch.test.jsx`. Expected: the new test fails,
     with `mealDbRecommendationsError` holding the abort's message.
  2. Delete `if (cancelled) return;` at `TipsView.jsx:197` (the exercises catch). Run
     `TipsView.test.jsx` five times. Expected: "an aborted request is not reported as an error"
     fails in all five. Report the count if not.
  3. Remove `card-shell` from the first overview card's `className` (`SummaryView.jsx:185`).
     Run `SummaryView.test.jsx`. Expected: the new test fails.
- [x] **Step 7: Measure coverage after**, into `$S/t1-cov-after.txt`. Expected: the counts do
      not change (tests only), and every slack is at 0 or above.
- [x] **Step 8: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 2: The CSS copies

Spec section 2. **Branch:** `chore/card-layout-copies`.

**Files:**

- Modify: `client/src/pages/dashboard/views/TipsView.css:59-81`
- Modify: `client/src/pages/dashboard/views/PlansView.css:1-4`, `:55-62`
- Modify: `client/src/pages/dashboard/styles/glance-loading.css:23-31`

- [x] **Step 1: Check the cascade.** Confirm on the branch, before editing, and report each:
  - every element with `hub-card` in `PlansView.jsx` also has `card-shell` (`:317`, `:337`,
    `:383`, `:416`, `:438`, `:473`, `:524`, `:538`), and nothing else in `client/src` renders
    `hub-card` inside `.plans-view`;
  - every `dashboard-glance-card` in `DashboardAtAGlance.jsx` (`:80`, `:105`, `:123`, `:163`)
    also has `card-shell`, and no other file renders the class;
  - `.dashboard-page .card-shell` (`theme.css:176-181`) is at the top level, and no rule in
    `responsive.css` or any `@media` block sets `display`, `gap` or `height` on `.hub-card`,
    `.dashboard-glance-card` or `.card-shell`;
  - the Tips `input` and `select` rules (`TipsView.css:59-69`, `:71-81`) have identical bodies
    and nothing sits between them.

  A check that fails stops the task: report it.

- [x] **Step 2: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t2/dist-main/`, and capture into `$S/t2/shots-main`.
- [x] **Step 3: The control on `main`.** Change `gap: 10px;` to `gap: 11px;` in
      `.dashboard-page .card-shell` (`theme.css:180`), build, capture into
      `$S/t2/shots-main-control`, compare with `$S/t2/shots-main`, and revert with
      `git checkout -- client/src/pages/dashboard/styles/theme.css`. Expected: the at-a-glance
      cards' and the summary cards' `row-gap` and `column-gap` change; the Plans hub cards'
      (`dash-plans-hub`) do not, because `PlansView.css`'s copy wins. Report the capture and
      difference counts and which states changed.
- [x] **Step 4: Edit the sheets.**
  - `TipsView.css`: replace the two rules at `:59-81` with one:

    ```css
    .tips-view .tips-filters input,
    .tips-view .tips-filters select {
      width: fit-content;
      min-width: max-content;
      max-width: 100%;
      justify-self: start;
      border-width: 1px;
      border-style: solid;
      border-radius: 10px;
      padding: 10px 12px;
      font: inherit;
    }
    ```

  - `PlansView.css`: `.plans-view .hub-card` (`:55-62`) becomes:

    ```css
    .plans-view .hub-card {
      padding: 16px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.05);
    }
    ```

    and the header (`:1-4`) becomes:

    ```css
    /* PlansView, the dashboard's Weekly plan view: a row of hub cards for each of the workout
       week, the saved exercises, the meals week and the week's tips, and the day-detail modal.
       Imported by the view, so it loads in the view's lazy chunk; theme.css colours the hints,
       pills and lists, and its .card-shell lays out the hub cards. */
    ```

  - `glance-loading.css`: `.dashboard-glance-card` (`:23-31`) becomes:

    ```css
    .dashboard-glance-card {
      border: 1px solid var(--dash-card-border);
      border-radius: 14px;
      padding: 12px;
      background: var(--dash-card-bg);
    }
    ```

    The file starts with a byte-order mark; keep it, and check with `git diff` that line 1 is
    unchanged.

- [x] **Step 5: Capture the branch.** Build, keep `client/dist/assets/*.css` under
      `$S/t2/dist-branch/`, capture into `$S/t2/shots-branch`, and compare with
      `$S/t2/shots-main`. Expected: `identical`, or NOISE rows only.
- [x] **Step 6: The control on the branch.** The same scratch edit as Step 3, built and
      captured into `$S/t2/shots-branch-control`, compared with `$S/t2/shots-branch`, then
      reverted. Expected: as Step 3, and now the `dash-plans-hub` hub cards' `row-gap` and
      `column-gap` change too. Report the counts.
- [x] **Step 7: Diff the built CSS.** Match each file in `$S/t2/dist-main/` to its branch
      counterpart by the name before the hash, and diff each pair (a formatter such as
      `npx prettier --parser css` on both sides first makes the diff readable). Expected: the
      Tips filter rules are one rule or already were (spec, "Not checked"; report which), the
      Plans hub card rule lost `display`, `gap` and `height`, the glance card rule lost the same
      three, and nothing else changed.
- [x] **Step 8: Format, gates, commit:**
      `chore: drop the card layout copies theme already sets, and merge the Tips filter rules`.

---

## Task 3: Close-out

**Branch:** `docs/card-copies-close-out`.

- [x] **Step 1:** In this plan, set the status to done with each PR's number and merge commit,
      tick every step, and list the departures and results, as the theme ties plan does.
- [x] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [x] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Format, run `format:check` and `test:scripts`, push and open the PR. After the
      merges, delete the local branches.
