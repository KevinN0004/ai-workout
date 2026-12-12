# Stale-load tests and CSS no-ops, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-09.**

- **Tasks:** 0 is #534 (`0bb1918`), 1 #535 (`9de1bc2`) and 2 #536 (`9c368bf`), all live;
  `main` is `9c368bf`. Task 3 is this close-out.
- **Order:** the tasks ran in order. Task 1 was done, with its spec and quality reviews and its
  follow-up commit, before Task 2 started.
- **Branching:** Tasks 1 and 2 branched from `4ade3a9` and touch disjoint files. This close-out
  branched from Task 0's branch, because the plan and spec existed only there until #534 merged.
- **Merging:** in task order, on the owner's word. Each PR was brought up to `main` with
  `gh pr update-branch` and given fresh CI first, with `main`'s CI and Deploy green after each
  merge.

Spec: `docs/specs/2026-12-09-stale-load-tests-and-css-no-ops-design.md`. Every file, line and
figure in the tasks below was read on `4ade3a9`, where CI and Deploy were green.

Departures and results (lines as on each PR's branch):

- **Conventions:** each implementer committed, and the controller pushed and opened each PR.
  This close-out was written by an implementer, and a reviewer fact-checked it before its PR.
  - **Paths:** Task 1's Steps 1, 2 and 5 name `$S/t1-...`, and the work used `$S/s1/...`.
    Task 2's Steps 2, 4, 5 and 6 name `$S/t2/...`, and the work used `$S/s2/...`. This is
    cosmetic.
- **Task 1 (#535):**
  - **Step 1:** statements 6393/6439 (slack 5.51) and branches 4160/4344 (slack 2.79), as
    expected. Functions are 1465/1471 (slack 2.83) and lines 5728/5746 (slack 4.98).
  - **Step 2:** the code went in verbatim, after "unmounting mid-flight aborts the exercises
    request" and before the describe's closing `});`. Prettier, lint and typecheck accepted it
    as given.
  - **Exactly two requests are pending in each test.** The implementer checked the exercises
    test with a temporary assertion. The spec review checked both tests 600 ms after the
    refresh, past the 320 ms search debounce (`TipsView.jsx:41`), and found no third request.
    This answers the spec's first "Not checked" item.
  - **A second commit, `62399cf`, came from the quality review. It goes beyond the plan's three
    checks.** Steps 2 to 4 show the code of the first commit, `b6cdd4e`. On the branch:
    - the exercises test also checks that the skeleton is still up after the stale answer
      (`TipsView.test.jsx:528-529`). That pins `:201`, the exercises effect's `finally` guard,
      `if (!cancelled) setLibraryLoading(false);`. Before this, making `:201` unconditional
      passed all 70 tests in the file;
    - the comment above that test (`:509-510`) says the mock stands in for a response whose body
      had already _arrived_ when the refresh came, not one already _read_.
    - Coverage did not change.
  - **Step 4, mutations.** Each was caught, on the check the plan named or, for the fourth
    (`:201`), on the new skeleton check. In every implementer run the file's other 69 tests
    passed:
    - `:126` deleted: 5 of 5 runs, 3 by the implementer and 2 in the spec review. The
      filter-options test fails on its "Arms" check (`:500`), with
      `expected <option value="1"></option> to be null`.
    - `:188` deleted: 6 of 6 runs, 3 by the implementer, 2 in the spec review and 1 more by the
      implementer on `62399cf`. The exercises test fails on its "Row" check (`:527`), with
      `expected <h3></h3> to be null`. On `62399cf` it still fails there, not on the new line.
    - `:146` made an unconditional `setMetaLoading(false);`: 5 of 5 runs, 3 by the implementer
      and 2 in the spec review. The filter-options test fails on its skeleton check (`:502`),
      with `expected null not to be null`.
    - a fourth, which the plan did not ask for: `:201` made an unconditional
      `setLibraryLoading(false);`, 4 of 4 runs, 3 by the implementer on `62399cf` and 1 in the
      quality review. The exercises test fails on its new skeleton check (`:529`), with
      `expected null not to be null`.
  - **Robustness.** The quality review removed the guards at `:126` and `:188` and delayed the
    stale update instead:

    | Delay before the stale setState | Filter-options test (`:500`) | Exercises test (`:527`)    |
    | ------------------------------- | ---------------------------- | -------------------------- |
    | 3 extra microtasks              | fails                        | fails                      |
    | `setTimeout(0)`                 | fails                        | fails                      |
    | two chained `setTimeout(0)`     | fails                        | fails                      |
    | `setTimeout(5)`                 | slips through, 1 of 4 runs   | slips through, 2 of 4 runs |

    The `setTimeout(5)` counts come from the review's raw runs. Its report swaps the
    filter-options figure: it gives 3 of 4, which is the count of runs that caught the update.

    The stale path as written crosses only microtasks: the stubbed fetch, then `readJson`
    (`client/src/app/network.js:86`). So the act-wrapped 0 ms tick has room to spare. The two
    tests passed 10 of 10 runs, the whole file passed 70 of 70 four times, and no "not wrapped
    in act" warning appeared.

  - **Step 5:** client coverage rose as expected, all in `TipsView.jsx`:
    - statements 6393 to 6395 of 6439, slack 5.51 to 7.51;
    - branches 4160 to 4163 of 4344, slack 2.79 to 5.79;
    - functions and lines did not change.
    - `TipsView.jsx` went from 161 to 163 of 167 statements and from 99 to 102 of 107 branches.
      The spec review compared the two summaries file by file and found no other change.
    - Measured on `b6cdd4e`, and again on `62399cf`, with the same counts. No floor line
      changed.
  - **Gates:** all six exit 0 on `b6cdd4e`. `npm test`: scripts 256, client 3753 and server
    3146 tests, all passed. The main chunk is 481.33 kB, with no warning. On `62399cf`,
    `format:check`, `lint`, `typecheck` and `npm test` exit 0 again, with the same counts, and
    the controller ran `knip`, exit 0.
- **Task 2 (#536):**
  - **Step 1:** every check held.
    - All three empty-state cards (`PlansView.jsx:317`, `:416`, `:438`) also carry `card-shell`.
    - Every child of the four `.plan-row-grid` elements (`:315`, `:381`, `:468`, `:523`) and of
      the `.training-guide-grid` (`TipsView.jsx:508`) carries `card-shell`.
    - `.dashboard-page .card-shell` (`theme.css:176-181`) sets the three values, and
      `gap: 10px`.
    - No other rule sets `align-content` on the empty-state cards or `align-items` on the two
      grids.
  - **The implementer edited the sheets while the `main` capture was still running.** The spec
    review confirmed that `main`'s capture came from `main`'s build:
    - it rebuilt `4ade3a9` in a worktree, and all 9 built CSS files are byte-identical to the
      copy kept in Step 2;
    - every `main` page links only `main`'s CSS hashes;
    - the capture finished 26 s before `client/dist` was replaced. The capture tool serves
      `client/dist`, so the edits could not reach it.
  - **Step 3:** the headers stay, because both are still true.
  - **Step 4, the expectation file, departs from the plan in two ways, both in the safe
    direction:**
    - the targets are anchored on the element's own class label, `\.plan-row-grid(\.|$)` and the
      like, where the plan has a bare substring. A target's path part holds no class, so an
      ancestor's or a descendant's label cannot match;
    - there are no `place-*` arms. The dump lists 581 longhands and no `place-*` shorthands. This
      answers the spec's second "Not checked" item.

    The file:

    ```text
    [
      { "kind": "style", "target": "\\.plan-empty-state-card(\\.|$)", "prop": "^align-content$", "from": "start", "to": "normal" },
      { "kind": "style", "target": "\\.plan-row-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "kind": "style", "target": "\\.training-guide-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" }
    ]
    ```

  - **Step 5:** the compare exits 0, with 30 differences, 0 unexpected and 0 expected but absent.
    Both captures hold 80 style dumps and 82 PNGs.
    - Per entry: 3 `align-content` rows, all on the "No saved exercises yet" card; 24
      `.plan-row-grid` rows, four grids in each of 6 captures; and 3 `.training-guide-grid` rows.
      That is 3 + 24 + 3 = 30.
    - Per capture: 5 in each of `desktop-`, `tablet-` and `phone-dash-plans` (four grids and one
      empty-state card); 4 in each of the three `dash-plans-hub` captures; and 1 in each of the
      three `dash-tips-guide` captures. That is 15 + 12 + 3 = 30.
    - All 30 are style rows. There is no `png`, `rect` or `meta` row.
    - One NOISE row: `phone-preview-dashboard.png`, 13 px, with no style, box or page-state
      difference. It is the home page's preview walkthrough, which these sheets cannot reach.
    - "No weekly workout plan yet" (`PlansView.jsx:317`) and "More saved exercises" (`:416`)
      appear in no capture. The spec review judged them unchanged from the cascade: they have the
      same classes and children as the drawn card (`:438`). That is a judgement, not a rendered
      check.
  - **The spec review's checks on the compare:**
    - re-run, it gave the same result;
    - a negative control injected `height` 153px to 999px on the empty-state card and
      `align-items` stretch to center on a `.plan-row-grid` into a copy of a branch dump. The
      compare flagged both as UNEXPECTED, on the very elements the entries name;
    - its own full re-capture of the branch exited 1, with one UNEXPECTED row:
      `desktop-visualizer-motion`, a PNG row of 14832 px with no style, box or meta row beside
      it. That page loads only `index-*.css`, which is byte-identical on both sides, and two
      re-captures of that state on the same build were byte-identical to `main`'s. So it was a
      one-off capture flake.
  - **Step 6:** only `PlansView-*.css` and `TipsView-*.css` differ, by the three declarations.
    - `PlansView-*.css` loses `align-items:stretch` from the `.plan-row-grid` rule, and the whole
      `.plans-view .plan-empty-state-card{align-content:start}` rule.
    - `TipsView-*.css` loses `align-items:stretch` from the `.training-guide-grid` rule.
    - The other 7 built files are byte-identical, and the comments are stripped.
    - The implementer paired the files by the name before the first hyphen, because `main`'s
      PlansView hash, `CA4rncP-`, holds a hyphen.
  - **A second commit, `13e26cf`, came from the quality review.** The comment Step 3 gave,
    "Spaces the sections because theme's .card-shell makes the card a grid.", was wrong:
    - theme's `.card-shell` already sets `gap: 10px` (`theme.css:180`), so these rules narrow
      the gap to 8px. In a static probe without the rule, the gap is 10px, not 0;
    - each view rule ties with `.dashboard-page .card-shell` at (0,2,0), so the 8px wins only
      because the view's lazy sheet loads after theme.css;
    - the house puts comments above rules, and names the file "theme.css".

    The comments on the branch, `PlansView.css:286-287` and `TipsView.css:198-199`:

    ```css
    /* Narrows the gap theme.css's .card-shell puts between the card's sections: this sheet loads
       later, so it wins their tie, and the gap needs .card-shell to keep the card a grid. */
    ```

    ```css
    /* Its gap narrows the one theme.css's .card-shell puts between the card's sections: this sheet
       loads later, so it wins their tie, and the gap needs .card-shell to keep the card a grid. */
    ```

    `13e26cf`'s built CSS is byte-identical to `084091d`'s, in all 9 files.

  - **Gates:** all six exit 0 on `084091d`. `npm test`: scripts 256, client 3751 and server
    3146 tests, all passed. The main chunk is 481.33 kB, with no warning. On `13e26cf`,
    `format:check`, `lint`, `build` and `npm test` exit 0 again, with the same counts and chunk
    size, and the controller ran `typecheck` and `knip`, each exit 0.

Found while it ran, and left for the owner (lines as on each PR's branch):

- **The empty-state `.ghost` and foot rules may change nothing** (`PlansView.css:292-294` and
  `:296-299`).
  - The `.ghost` is a flex item there, and flex layout ignores its `justify-self: start`. The
    foot's `justify-content: flex-start` is the flex default.
  - In #536's quality review, a static probe loaded the real `base.css`, `theme.css` and
    `PlansView.css`, with a fallback font. Removing `justify-self`, `justify-content` or the
    whole foot rule changed no box.
  - That contradicts the height copies plan and spec, which said these rules "do have an effect"
    and "do adjust the card".
  - Safe to leave: at worst they change nothing. The probe was not run in the app, so a capture
    compare should decide it. If they go, the banner (`:285`) and the header's "and empty
    states" need rewording.
- **More `align-items: stretch` that probably repeats the default.** This is reasoned, not
  measured. The lines are as on `main`:
  - `theme.css:200`, in `.dashboard-page .equal-card-grid`. Its children are `.card-shell`, and
    `.equal-card-grid > *` (`:203-205`) and `.card-shell` already set `height: 100%`.
    `SummaryView.test.jsx:955-965` asserts the class name, not the declaration.
  - `MealView.css:214` (`.meal-grid`) and `TipsView.css:120` (`.exercise-grid`). Their children
    are not `.card-shell`, but each grid has a `> * { height: 100%; }` rule.
  - `MealView.css:284` (`.meal-modal-grid`). Its children are two `<section>` elements.
  - Safe to leave: if the reasoning holds, each changes nothing. A capture compare with an
    expectation file, as in Task 2, would prove it.
- **Keep `TipsView.css:232` on #536's branch** (`:231` on `main`), in
  `.exercise-modal-content`.
  - Its first child is an `<img>` with `aspect-ratio: 4 / 3`, so `normal` acts as `start` there,
    and `stretch` sets the image's height. In a static probe with a 600px body, the image is
    600px tall with `stretch` and 255px without it.
  - Safe to leave: it does work. Do not sweep it up with the others.
  - **Corrected (2026-12-12):** the line does nothing. `.exercise-modal-image` sets
    `align-self: center`, which overrides the grid's `align-items`, so the image keeps its
    4 / 3 height either way. The probe behind "600px … 255px" left that `align-self` out. See
    `docs/plans/2026-12-12-empty-state-rules-and-stretch-lines.md`.
- **The describe "when the exercise library itself fails"** (`TipsView.test.jsx:351-535`) now
  also holds abort, unmount and superseded-load tests.
  - The quality review weighed moving the new tests, and recommended leaving them.
  - Safe to leave: only the name has drifted. A rename would be a separate tidy-up.
- **The neighbouring abort test** ("an aborted request is not reported as an error", `:412`)
  waits 30 ms (`:448`), where these tests wait 0 ms.
  - Safe to leave: both paths cross only microtasks, so both waits are enough. It is only an
    inconsistency.
- **Every view rule at (0,2,0) ties with `.dashboard-page .card-shell`**, and beats it only by
  load order. #536's comments record the tie for the two gap rules.
  - Safe to leave: each view sheet loads after theme.css, in its lazy chunk. A change to one of
    theme's `.card-shell` values does not reach a view rule that sets the same property.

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

- [x] Commit `docs/specs/2026-12-09-stale-load-tests-and-css-no-ops-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The stale-load tests

Spec section 1. **Branch:** `test/tips-stale-loads`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx`, inside the "when the
  exercise library itself fails" describe (`:351-477`), after "unmounting mid-flight aborts the
  exercises request" (`:458-476`)

- [x] **Step 1: Measure coverage before**, as the conventions say, into
      `$S/t1-cov-before.txt`. Record the four counts and slacks. On `4ade3a9` they are expected
      to be statements 6393/6439 (slack 5.51) and branches 4160/4344 (slack 2.79); report them as
      measured.
- [x] **Step 2: Add the two tests.** Insert after the unmount test, before the describe's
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

- [x] **Step 3: Format, then commit** the test file:
      `test: pin the Tips view's drop of a superseded filter-options and exercises load`.
- [x] **Step 4: Mutate.** Run each on the committed tree, three runs of the file each, and revert
      before the next:
  1. Delete `if (cancelled) return;` at `client/src/pages/dashboard/views/TipsView.jsx:126`.
     Expected: "drops a superseded filter-options load" fails on its "Arms" check.
  2. Delete `if (cancelled) return;` at `TipsView.jsx:188`. Expected: "drops a superseded
     exercises load" fails on its "Row" check.
  3. Change `if (!cancelled) setMetaLoading(false);` at `TipsView.jsx:146` to
     `setMetaLoading(false);`. Expected: "drops a superseded filter-options load" fails on its
     skeleton check.

  Report each failure message and the count of runs it failed in.

- [x] **Step 5: Measure coverage after**, into `$S/t1-cov-after.txt`. Expected: statements
      6395/6439 and branches 4163/4344, the counts before #531. Report any other change and
      where it is. Every slack must stay at 0 or above.
- [x] **Step 6: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 2: Two CSS no-ops and two comments

Spec section 2. **Branch:** `chore/css-no-ops`.

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.css:42`, `:287-293`
- Modify: `client/src/pages/dashboard/views/TipsView.css:196`, `:199-205`

- [x] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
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

- [x] **Step 2: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t2/dist-main/`, and capture the full set into
      `$S/t2/shots-main`.
- [x] **Step 3: Edit the sheets.**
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

- [x] **Step 4: Write the expectation file**, `$S/t2/expect.json`:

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

- [x] **Step 5: Capture the branch.**
  1. Build.
  2. Keep `client/dist/assets/*.css` under `$S/t2/dist-branch/`.
  3. Capture the full set into `$S/t2/shots-branch`.
  4. Compare with `$S/t2/shots-main` and the expectation file, with
     `CAPTURE_DIFF_OUT="$S/t2/diff.txt"`.

  Expected: exit 0, no `UNEXPECTED` row and no unmet entry, so the only differences are the
  deleted values, and no box, picture or page state changes. Report the count of rows per entry
  and per capture, and any NOISE rows.

- [x] **Step 6: Diff the built CSS.** Match each file in `$S/t2/dist-main/` to its branch
      counterpart by the name before the hash, and diff each pair.

  Expected:
  - `PlansView-*.css` loses `align-items:stretch` from the `.plan-row-grid` rule and the whole
    `.plan-empty-state-card{align-content:start}` rule;
  - `TipsView-*.css` loses `align-items:stretch` from the `.training-guide-grid` rule;
  - every other built file is byte-identical, and the comments do not appear in the build.

  Report the full diff. Lightning CSS reorders a rule's declarations, so search for the
  declaration, never for the rule as written.

- [x] **Step 7: Format, gates, commit:**
      `chore: drop CSS that changes nothing, and say what the cards' gap relies on`.

---

## Task 3: Close-out

**Branch:** `docs/stale-load-close-out`. Branch it from `origin/main` if Task 0's PR has merged,
otherwise from Task 0's branch.

- [x] **Step 1:** In this plan, set the status to done. Give each PR's number and merge commit,
      tick every step, and list the departures and results, as the height copies plan does.
- [x] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [x] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format,
      run `format:check` and `test:scripts`, push and open the PR. After the merges, add the
      merge commits and delete the local branches.
