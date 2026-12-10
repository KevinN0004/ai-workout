# Stale-load tests and CSS no-ops, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: planned, 2026-12-09.**

Spec: `docs/specs/2026-12-09-stale-load-tests-and-css-no-ops-design.md`. Every file, line and
figure in the tasks below was read on `4ade3a9`, where CI and Deploy were green.

**Goal:** Close the four actionable items the height copies plan left for the owner: two tests that
pin TipsView's stale-load checks, two CSS lines that change nothing, and two comments.

**Architecture:** Two PRs and a close-out, one concern each, run one at a time with tests first.

- **Task 1** adds two tests and proves each by mutation, with exact coverage before and after.
- **Task 2** deletes declarations that change nothing a visitor sees and adds two comments. It is
  proved by a screenshot and computed-style compare against an expectation file that names every
  difference allowed, and by a diff of the built CSS.

**Tech Stack:** React 19 + Vite, Vitest with v8 coverage, Testing Library, Playwright (the
capture tool), Lightning CSS (the build), Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `4ade3a9`, re-read each cited line before editing it.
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

- **Commit, then mutate** (Task 1). Each new test is shown to fail on what it guards. Make the
  mutation with the Edit tool on the committed tree, confirm it applied with `git diff -U0`, run
  the one test file, see it fail, then `git checkout -- <file>`. An unapplied mutation and an
  uncaught one both read as "passed" (decision record 0015).
- **The capture tool** (Task 2) is `capture.mjs` from the phase-4 plan's Tools section, as #511,
  #518 and #521 extended it. The controller hands the implementer its path. It captures with
  `node capture.mjs <repoRoot> <outDir>` (there is no `capture` subcommand), and
  `node capture.mjs compare <dirA> <dirB> [expect.json]` compares. Without an expectation file it
  prints `identical` and exits 0, or lists each difference. With one, it exits 0 only when every
  difference matches an entry and every entry matched a difference, and prints `UNEXPECTED` and
  unmet rows otherwise. An entry is
  `{ "captures": "<regex>", "kind": "png|style|rect|meta", "target": "<regex>", "prop": "<regex>", "from": "<exact>", "to": "<exact>" }`,
  and an absent field matches anything. Give it an absolute repo root, `D:/ai-workout`, run it
  from the repository root, and build first: it serves `client/dist`. `CAPTURE_ONLY=<a,b>`
  captures a subset; `CAPTURE_DIFF_OUT=<file>` writes every difference found. A NOISE row (a few
  pixels, with no style, box or page-state difference) is not a difference; report it.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/stale-load-plan`.

- [ ] Commit `docs/specs/2026-12-09-stale-load-tests-and-css-no-ops-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The stale-load tests

Spec section 1. **Branch:** `test/tips-stale-loads`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx`, inside the "when the
  exercise library itself fails" describe (`:351-477`), after "unmounting mid-flight aborts the
  exercises request" (`:458-476`)

- [ ] **Step 1: Measure coverage before**, as the conventions say, into
      `$S/t1-cov-before.txt`. Record the four counts and slacks. On `4ade3a9` they are expected
      to be statements 6393/6439 (slack 5.51) and branches 4160/4344 (slack 2.79); report them as
      measured.
- [ ] **Step 2: Add the two tests.** Insert after the unmount test, before the describe's
      closing `});` (`:477`):

  ```jsx
  // A refresh reruns both effects while the first run's requests are still in
  // flight. The first run's cleanup sets its `cancelled`, so an answer that
  // lands afterwards is dropped, and only the newer one reaches the page.
  test("drops a superseded filter-options load", async () => {
    /** @type {((value: unknown) => void)[]} */
    const metaResolvers = [];
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes("/api/wger/meta")) {
        return new Promise((resolve) => metaResolvers.push(resolve));
      }
      return ok({ exercises: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderView();
    fireEvent.click(screen.getByLabelText("Refresh exercise ideas"));
    await waitFor(() => expect(metaResolvers).toHaveLength(2));

    metaResolvers[0](ok(META));
    // An act-wrapped tick lets a stale answer's update render, if it made one.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(screen.queryByRole("option", { name: "Arms" })).toBeNull();
    // The stale run leaves the loading flag to the newer one.
    expect(document.querySelector(".tips-skeleton-grid")).not.toBeNull();

    metaResolvers[1](ok({ ...META, categories: [{ id: 4, name: "Legs" }] }));

    expect(await screen.findByRole("option", { name: "Legs" })).toBeInTheDocument();
  });

  // The mock ignores the abort signal, standing in for a response whose body
  // was already read when the refresh came, so only `cancelled` drops it.
  test("drops a superseded exercises load", async () => {
    /** @type {((value: unknown) => void)[]} */
    const exerciseResolvers = [];
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes("/api/wger/meta")) return ok(META);
      return new Promise((resolve) => exerciseResolvers.push(resolve));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderView();
    fireEvent.click(screen.getByLabelText("Refresh exercise ideas"));
    await waitFor(() => expect(exerciseResolvers).toHaveLength(2));

    exerciseResolvers[0](ok({ exercises: [exercise(1, "Row")] }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(screen.queryByText("Row")).toBeNull();

    exerciseResolvers[1](ok({ exercises: [exercise(2, "Squat")] }));

    expect(await screen.findByText("Squat")).toBeInTheDocument();
  });
  ```

  `exercise` is the describe-level helper at `:190`, and `ok` and `META` are at the top of the
  file. If lint or typecheck objects to the typing, keep the behaviour, adapt the JSDoc, and
  report it. If a test finds more than two requests pending (spec, "Not checked"), keep resolving
  the first and the last, and report it. If "Squat" appears in more than one place, use
  `findAllByText` and report it.

  Run the file:
  `npx vitest run src/pages/dashboard/views/__tests__/TipsView.test.jsx --root client > "$S/t1-tips.txt" 2>&1; echo "exit=$?"`.
  Expected: exit 0.

- [ ] **Step 3: Format, then commit** the test file:
      `test: pin the Tips view's drop of a superseded filter-options and exercises load`.
- [ ] **Step 4: Mutate.** Run each on the committed tree, three runs of the file each, and revert
      before the next:
  1. Delete `if (cancelled) return;` at `client/src/pages/dashboard/views/TipsView.jsx:126`.
     Expected: "drops a superseded filter-options load" fails on its "Arms" check.
  2. Delete `if (cancelled) return;` at `TipsView.jsx:188`. Expected: "drops a superseded
     exercises load" fails on its "Row" check.
  3. Change `if (!cancelled) setMetaLoading(false);` at `TipsView.jsx:146` to
     `setMetaLoading(false);`. Expected: "drops a superseded filter-options load" fails on its
     skeleton check.

  Report each failure message and the count of runs it failed in.

- [ ] **Step 5: Measure coverage after**, into `$S/t1-cov-after.txt`. Expected: statements
      6395/6439 and branches 4163/4344, the counts before #531. Report any other change and
      where it is. Every slack must stay at 0 or above.
- [ ] **Step 6: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 2: Two CSS no-ops and two comments

Spec section 2. **Branch:** `chore/css-no-ops`.

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.css:42`, `:287-293`
- Modify: `client/src/pages/dashboard/views/TipsView.css:196`, `:199-205`

- [ ] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
      report it:
  - every element with `plan-empty-state-card` in `PlansView.jsx` (`:317`, `:416`, `:438`)
    also carries `card-shell`;
  - every child of each `.plan-row-grid` in `PlansView.jsx` and of the `.training-guide-grid` in
    `TipsView.jsx` carries `card-shell`;
  - `.dashboard-page .card-shell` (`theme.css:176-181`) sets `height: 100%`, `display: grid` and
    `grid-template-rows: auto minmax(0, 1fr) auto`;
  - no other rule sets `align-content` on the empty-state cards, or `align-items` on the two
    grids. Check `responsive.css`, the `@media` blocks in both sheets (`PlansView.css:319`,
    `TipsView.css:313`, `:327`, `:376`) and `theme.css`.

  A check that fails stops the task: report it.

- [ ] **Step 2: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t2/dist-main/`, and capture the full set into
      `$S/t2/shots-main`.
- [ ] **Step 3: Edit the sheets.**
  - In `PlansView.css`:
    - delete `align-items: stretch;` (`:42`) from `.plans-view .plan-row-grid`;
    - delete the rule `.plans-view .plan-empty-state-card { align-content: start; }`
      (`:291-293`) and the blank line after it;
    - make `.plans-view .saved-exercise-card` (`:287-289`):

      ```css
      .plans-view .saved-exercise-card {
        /* Spaces the sections because theme's .card-shell makes the card a grid. */
        gap: 8px;
      }
      ```

  - In `TipsView.css`:
    - delete `align-items: stretch;` (`:196`) from `.tips-view .training-guide-grid`;
    - in `.tips-view .training-card` (`:199-205`), put the same comment on the line above
      `gap: 8px;`.

- [ ] **Step 4: Write the expectation file**, `$S/t2/expect.json`:

  ```json
  [
    {
      "kind": "style",
      "target": "plan-empty-state-card",
      "prop": "^(align-content|place-content)$",
      "from": "start",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": "plan-row-grid",
      "prop": "^(align-items|place-items)$",
      "from": "stretch",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": "training-guide-grid",
      "prop": "^(align-items|place-items)$",
      "from": "stretch",
      "to": "normal"
    }
  ]
  ```

  First read how a dump spells a row's `target` and a shorthand's value (spec, "Not checked"),
  from one `main` dump. If `place-content` or `place-items` appear with a two-value form, add an
  entry for each with its exact `from` and `to`, and report it.

- [ ] **Step 5: Capture the branch.**
  1. Build.
  2. Keep `client/dist/assets/*.css` under `$S/t2/dist-branch/`.
  3. Capture the full set into `$S/t2/shots-branch`.
  4. Compare with `$S/t2/shots-main` and the expectation file, with
     `CAPTURE_DIFF_OUT="$S/t2/diff.txt"`.

  Expected: exit 0, no `UNEXPECTED` row and no unmet entry, so the only differences are the
  deleted values, and no box, picture or page state changes. Report the count of rows per entry
  and per capture, and any NOISE rows.

- [ ] **Step 6: Diff the built CSS.** Match each file in `$S/t2/dist-main/` to its branch
      counterpart by the name before the hash, and diff each pair.

  Expected:
  - `PlansView-*.css` loses `align-items:stretch` from the `.plan-row-grid` rule and the whole
    `.plan-empty-state-card{align-content:start}` rule;
  - `TipsView-*.css` loses `align-items:stretch` from the `.training-guide-grid` rule;
  - every other built file is byte-identical, and the comments do not appear in the build.

  Report the full diff. Lightning CSS reorders a rule's declarations, so search for the
  declaration, never for the rule as written.

- [ ] **Step 7: Format, gates, commit:**
      `chore: drop CSS that changes nothing, and say what the cards' gap relies on`.

---

## Task 3: Close-out

**Branch:** `docs/stale-load-close-out`. Branch it from `origin/main` if Task 0's PR has merged,
otherwise from Task 0's branch.

- [ ] **Step 1:** In this plan, set the status to done. Give each PR's number and merge commit,
      tick every step, and list the departures and results, as the height copies plan does.
- [ ] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [ ] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format,
      run `format:check` and `test:scripts`, push and open the PR. After the merges, add the
      merge commits and delete the local branches.
