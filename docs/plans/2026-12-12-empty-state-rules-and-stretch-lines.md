# Empty-state rules, stretch lines and the Tips describe, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: not started.**

- **Tasks:** 0 is this spec and plan; 1 the CSS; 2 the tests; 3 the close-out.
- **Order:** the tasks run in order. Each is done, and passes its spec and quality reviews,
  before the next starts.
- **Branching:** Tasks 1 and 2 branch from `origin/main` and touch disjoint files. The close-out
  branches from `origin/main` if Task 0's PR has merged, otherwise from Task 0's branch.
- **Merging:** in task order, on the owner's word.

Spec: `docs/specs/2026-12-12-empty-state-rules-and-stretch-lines-design.md`. Every file, line
and figure in the tasks below was read on `04abf67`, where CI and Deploy were green.

**Goal:** Close three of the stale-load plan's owner items: delete the empty-state rules and four
`align-items: stretch` lines if they change nothing, comment the one stretch line that does work,
and give the Tips view's cut-short tests a describe of their own.

**Architecture:** Two PRs and a close-out, one concern each, run one at a time.

- **Task 1** deletes declarations that should change nothing a visitor sees, and adds a comment.
  It is proved by a screenshot and computed-style compare against an expectation file that names
  every difference allowed, with three new capture states so the compare reaches every element
  touched, and by a diff of the built CSS.
- **Task 2** moves four tests into a new describe and shortens one wait, proved by the file's
  test count and a mutation.

**Tech Stack:** React 19 + Vite, Vitest, Testing Library, Playwright (the capture tool),
Lightning CSS (the build), Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `04abf67` (beyond Task 0's merge), re-read each cited line before
  editing it.
- **`S`** is the session scratchpad, as an absolute path with forward slashes. Runners, captures
  and gate output go there, never into the repository. Redirect each command to a file and read
  its exit code: a pipe reports only its last stage's.
- **Never read `server/.env`.** The server suite needs Postgres on 55432:
  `npm run postgres:local:start -w server`, which does not return when piped, so check that the
  port is listening instead.
- **Format as you go:** `npx prettier --write <each changed file>` before the gates.
- **Gates before a PR is marked ready**, each as
  `npm run <gate> > "$S/<task>-<gate>.txt" 2>&1; echo "<gate> exit=$?"`: `format:check`, `lint`
  (0 warnings), `knip`, `typecheck`, `build` and `test`. Read the `Tests` line of each suite. On
  `04abf67` they are scripts 256, client 3753 and server 3146; neither task changes a count.
- **No coverage is measured.** Neither task changes what the client suite runs against the
  source, and floors are never touched in a fix PR.
- **Commit, then mutate** (Task 2). Make the mutation with the Edit tool on the committed tree,
  confirm it applied with `git diff -U0`, run the one test file, see it fail, then
  `git checkout -- <file>`. An unapplied mutation and an uncaught one both read as "passed"
  (decision record 0015).
- **The capture tool** (Task 1) is `capture.mjs` from the phase-4 plan's Tools section, as #511,
  #518 and #521 extended it. The controller hands the implementer its path. It captures with
  `node capture.mjs <repoRoot> <outDir>` (there is no `capture` subcommand), and
  `node capture.mjs compare <dirA> <dirB> [expect.json]` compares. Without an expectation file it
  prints `identical` and exits 0, or lists each difference. With one, it exits 0 only when every
  difference matches an entry and every entry matched a difference, and prints `UNEXPECTED` and
  unmet rows otherwise. An entry is
  `{ "captures": "<regex>", "kind": "png|style|rect|meta", "target": "<regex>", "prop": "<regex>", "from": "<exact>", "to": "<exact>" }`,
  and an absent field matches anything. A row's target is the element's path, a space, then its
  tag and classes, as in
  `html[1]/…/article[1] article.hub-card.plan-empty-state-card.card-shell`. Give it an absolute
  repo root, `D:/ai-workout`, run it from the repository root, and build first: it serves
  `client/dist`. `CAPTURE_ONLY=<a,b>` captures a subset; `CAPTURE_DIFF_OUT=<file>` writes every
  difference found. A NOISE row (a few pixels, with no style, box or page-state difference) is
  not a difference; report it.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/empty-state-stretch-plan`.

- [ ] Commit `docs/specs/2026-12-12-empty-state-rules-and-stretch-lines-design.md` and this plan,
      run `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: Empty-state rules and stretch lines

Spec section 1. **Branch:** `chore/empty-state-and-stretch`.

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.css:4`, `:285`, `:292-299`
- Modify: `client/src/pages/dashboard/styles/theme.css:199-201`
- Modify: `client/src/pages/dashboard/views/MealView.css:214`, `:284`
- Modify: `client/src/pages/dashboard/views/TipsView.css:120`, above `:228`
- Scratchpad only: the capture tool, `$S/t1/`

- [ ] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
      report it:
  - each `plan-empty-state-card` in `PlansView.jsx` (`:317`, `:416`, `:438`) has a
    `card-section-foot` holding exactly one `button.ghost`;
  - no other rule sets `justify-self` on those buttons, or `display` or `justify-content` on
    those feet, and nothing in `base.css` or `theme.css` gives `.ghost` a `display`;
  - no other rule sets `align-items` on `.equal-card-grid`, `.overview-grid`, `.hub-grid`,
    `.dashboard-at-a-glance-grid`, `.meal-grid`, `.meal-modal-grid` or `.exercise-grid`. Check
    `responsive.css`, `glance-loading.css`, `SummaryView.css`, and the `@media` blocks in
    `MealView.css` (`:366`, `:387`) and `TipsView.css` (`:320`, `:347`);
  - no child of those grids is replaced or has an `aspect-ratio`. The meal modal's image has
    one (`MealView.css:302`), and sits inside `.meal-modal-left`, not on the grid.

  A check that fails stops the task: report it.

- [ ] **Step 2: Extend the capture tool.** Add three states to its `VIEW_STATES`, each on
      `["desktop", "tablet", "phone"]` with `motion: "reduce"`, and each with a `check` that
      returns a message when its target is missing:
  - `dash-plans-empty`: `/dashboard/plans`, signed in, with the default dashboard (no plans, no
    saved exercises). Its check needs both "No weekly workout plan yet" and "No saved exercises
    yet" cards.
  - `dash-plans-more`: `/dashboard/plans`, signed in, with 25 saved exercises built with the
    tool's `savedExercise` helper. Its check needs the "More saved exercises" card.
  - `dash-meal-modal`: reached as `dash-meal` is, then a click on the first meal card, as a
    visitor would, waiting for `.meal-modal .meal-modal-grid`. Its check needs that grid and
    both of its sections.

  If the default dashboard does show a weekly plan, build an empty one for the state and report
  it. Save the tool, and report the states' code.

- [ ] **Step 3: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t1/dist-main/`, and capture the full set into
      `$S/t1/shots-main`. Confirm the three new states captured on every viewport.
- [ ] **Step 4: Edit the sheets.**
  - In `PlansView.css`:
    - delete the rule `.plans-view .plan-empty-state-card .ghost { justify-self: start; }`
      (`:292-294`) and the rule `.plans-view .plan-empty-state-card .card-section-foot`
      (`:296-299`), with the blank lines that separated them;
    - make the banner (`:285`) `/* ---- Saved exercises ---- */`, padded with dashes to the
      length of the banner it replaces;
    - in the header (`:4`), make "adjusted for saved exercises and empty states." read
      "adjusted for saved exercises.", and re-wrap the header if Prettier or the header check
      needs it.
  - In `theme.css`, delete the rule `.dashboard-page .equal-card-grid { align-items: stretch; }`
    (`:199-201`) and the blank line after it.
  - In `MealView.css`, delete `align-items: stretch;` at `:214` and `:284`.
  - In `TipsView.css`, delete `align-items: stretch;` at `:120`, and put this comment directly
    above `.exercise-modal-content` (`:228`):

    ```css
    /* align-items: stretch is not the default here: the image has an aspect-ratio, so under
       normal it keeps its 4 / 3 height, and stretch makes it fill the row beside the text. */
    ```

- [ ] **Step 5: Write the expectation file**, `$S/t1/expect.json`:

  ```json
  [
    {
      "kind": "style",
      "target": "\\.equal-card-grid(\\.|$)",
      "prop": "^align-items$",
      "from": "stretch",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": "\\.meal-grid(\\.|$)",
      "prop": "^align-items$",
      "from": "stretch",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": "\\.meal-modal-grid(\\.|$)",
      "prop": "^align-items$",
      "from": "stretch",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": "\\.exercise-grid(\\.|$)",
      "prop": "^align-items$",
      "from": "stretch",
      "to": "normal"
    },
    {
      "kind": "style",
      "target": " button\\.ghost$",
      "prop": "^justify-self$",
      "from": "start",
      "to": "auto"
    },
    {
      "kind": "style",
      "target": " button\\.ghost$",
      "prop": "^display$",
      "from": "block",
      "to": "inline-block"
    },
    {
      "kind": "style",
      "target": " div\\.card-section-foot$",
      "prop": "^display$",
      "from": "flex",
      "to": "block"
    },
    {
      "kind": "style",
      "target": " div\\.card-section-foot$",
      "prop": "^justify-content$",
      "from": "flex-start",
      "to": "normal"
    }
  ]
  ```

  First read one `main` dump for how it spells a `.ghost` inside an empty-state foot and the
  foot itself, and correct a target or a `from` value to match it. Report each correction.

- [ ] **Step 6: Capture the branch.**
  1. Build.
  2. Keep `client/dist/assets/*.css` under `$S/t1/dist-branch/`.
  3. Capture the full set into `$S/t1/shots-branch`.
  4. Compare with `$S/t1/shots-main` and the expectation file, with
     `CAPTURE_DIFF_OUT="$S/t1/diff.txt"`.

  Expected: exit 0, no `UNEXPECTED` row and no unmet entry. Report the count of rows per entry
  and per capture, and any NOISE rows.

  **If it does not exit 0:**
  - **An extra `style` row on an empty-state `.ghost` or foot, with no `rect`, `png` or `meta`
    row anywhere** (a derived longhand such as `min-width` that changes with the display): add
    an entry for it with its exact `from` and `to`, re-run, and report it as a departure.
  - **A `rect`, `png` or `meta` row:** a deletion changed what a visitor sees. Find which by
    restoring one deletion at a time (the `.ghost` rule, the foot rule, then each stretch line),
    rebuilding and re-comparing. Restore every deletion that changes a box or picture, put a
    one-line comment above it saying what it does, drop its entries, and re-run until the
    compare exits 0. If an empty-state rule stays, keep the banner and header wording it needs.
    Report each restored rule, the rows it caused, and the comment.
  - **An unmet entry:** report it. An unmet `align-items` entry means a grid did not render in
    any capture, which Step 3 should have caught.

- [ ] **Step 7: Diff the built CSS.** Match each file in `$S/t1/dist-main/` to its branch
      counterpart by the name before the hash (a hash can hold a hyphen), and diff each pair.

  Expected, for whatever Step 6 deleted:
  - the dashboard's theme file loses the `.equal-card-grid{align-items:stretch}` rule;
  - `PlansView-*.css` loses the empty-state `.ghost` and foot rules;
  - `MealView-*.css` loses `align-items:stretch` from the `.meal-grid` and `.meal-modal-grid`
    rules;
  - `TipsView-*.css` loses `align-items:stretch` from the `.exercise-grid` rule, and keeps it in
    `.exercise-modal-content`;
  - every other built file is byte-identical, and no comment appears in the build.

  Report the full diff. Lightning CSS reorders a rule's declarations, so search for the
  declaration, never for the rule as written.

- [ ] **Step 8: Format, gates, commit:**
      `chore: drop the empty-state and align-items rules that change nothing, and say why one stretch stays`.
      If Step 6 restored a rule, say so in the commit body.

---

## Task 2: The Tips describe and the abort test's wait

Spec section 2. **Branch:** `test/tips-cut-short-describe`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:351-535`

- [ ] **Step 1: Count the tests.** Run the file and record its count:
      `npx vitest run src/pages/dashboard/views/__tests__/TipsView.test.jsx --root client > "$S/t2-before.txt" 2>&1; echo "exit=$?"`.
- [ ] **Step 2: Move the four tests.** Cut, with their comments and unchanged:
  - "an aborted request is not reported as an error" (`:412-451`);
  - "unmounting mid-flight aborts the exercises request" and its comment (`:453-476`);
  - "drops a superseded filter-options load", "drops a superseded exercises load" and their
    comments (`:478-534`).

  Close "when the exercise library itself fails" after "empties the list rather than leaving the
  last results up" (`:391-410`). Directly after it, open a sibling describe holding the four in
  the same order:

  ```jsx
  describe("when a load is cut short", () => {
    // A filter change, a refresh or an unmount ends a load the view has already
    // started. None of that is a failure to show the visitor.
    …the four tests…
  });
  ```

  Keep one blank line between tests, as the file does.

- [ ] **Step 3: Shorten the wait.** In the abort test, change
      `setTimeout(resolve, 30)` (`:448`) to `setTimeout(resolve, 0)`. Leave its comment.
- [ ] **Step 4: Run, format, commit.** Run the file into `$S/t2-after.txt`: exit 0, with the count
      from Step 1. Then format and commit:
      `test: give the Tips view's cut-short loads a describe of their own`.
- [ ] **Step 5: Mutate.** On the committed tree, delete `if (cancelled) return;` in the exercises
      effect's `catch`, at `client/src/pages/dashboard/views/TipsView.jsx:197` (the one after the
      comment that ends "A real failure empties the list and shows its error."). Run the file
      three times. Expected: "an aborted request is not reported as an error" fails on its
      `p.error` check in all three. Revert.

  **If it passes in any run:** put the 30 ms back, and replace the line above it with:

  ```jsx
  // An act-wrapped tick lets a stray catch's update render. The aborted
  // request's rejection needs more than a 0 ms tick to reach the catch.
  ```

  Re-run the mutation at 30 ms, three times, and commit the change as a follow-up commit. Report
  each run.

- [ ] **Step 6: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 3: Close-out

**Branch:** `docs/empty-state-stretch-close-out`. Branch it from `origin/main` if Task 0's PR has
merged, otherwise from Task 0's branch.

- [ ] **Step 1:** In this plan, set the status to done. Give each PR's number, tick every step,
      and list the departures and results, as the stale-load plan does.
- [ ] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [ ] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format, run
      `format:check` and `test:scripts`, push and open the PR. Before it merges, add the merge
      commits of the earlier PRs; after, delete the local branches.
