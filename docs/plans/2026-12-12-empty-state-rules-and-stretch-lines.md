# Empty-state rules, stretch lines and the Tips describe, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-12.**

- **Tasks:** 0 is #538 (`4caa76f`), 1 #539 (`61cee7b`) and 2 #540 (`cd36d58`), all live;
  `main` is `cd36d58`. Task 3 is this close-out.
- **Order:** the tasks ran in order. Task 1 was done, with its spec and quality reviews and its
  follow-up commit, before Task 2 started.
- **Branching:** Tasks 1 and 2 branched from `04abf67` and touch disjoint files. This close-out
  branched from Task 0's branch, because the plan and spec existed only there until #538 merged.
- **Merging:** in task order, on the owner's word. Each PR was brought up to `main` with
  `gh pr update-branch` and given fresh CI first, with `main`'s CI and Deploy green after each
  merge.

Spec: `docs/specs/2026-12-12-empty-state-rules-and-stretch-lines-design.md`. Every file, line
and figure in the tasks below was read on `04abf67`, where CI and Deploy were green.

Departures and results (lines as on each PR's branch, unless they say `main`):

- **Conventions:** each implementer committed, and the controller pushed and opened each PR.
  This close-out was written by an implementer, and a reviewer fact-checks it before its PR.
  - **Paths:** the capture tool is `$S/le7/tools/capture.mjs`, with the copy from before Step 2
    at `$S/t1/capture.orig.mjs`. `$S/t1/` held files from earlier efforts, which were moved to
    `$S/t1/old-earlier-efforts/` first.
- **Task 1 (#539):** commits `acae1eb` (the change) and `490cda5` (the fix).
  - **Step 1:** every check held.
    - Each empty-state card's foot holds one `button.ghost` (`PlansView.jsx:326-330`,
      `:426-434`, `:447-451`).
    - Only the four target lines set `align-items` on those grids.
    - No item of the four target grids has an aspect ratio. The aspect ratios sit on images, at
      these lines on `main`: `MealView.css:302` (the meal modal's image) and `TipsView.css:156`
      (the exercise tile's image) are inside grid items, and `:238` is the exercise modal's
      image, an item of `.exercise-modal-content`, which this task leaves alone.
  - **Step 2:** three states were added to the capture tool, each on desktop, tablet and phone
    with `motion: "reduce"`:
    - `dash-plans-empty` uses the default dashboard, and its check needs both titles among the
      empty-state cards' `h4`. The default dashboard has no weekly plan, so no empty plan was
      built;
    - `dash-plans-more` uses 25 saved exercises built with `savedExercise`;
    - `dash-meal-modal` is reached as `dash-meal` is, clicks the first `.meal-card`, and waits
      for `.meal-modal .meal-modal-grid`. Its check needs both sections.
  - **Step 3:** 89 states were captured as 358 files, exit 0, the three new ones on every
    viewport. `shots-main` is a second, fresh capture of `main`; the first is kept as
    `shots-main-first`, and the picture evidence below compares the two.
  - **Step 4:** the edits went in as planned. **Corrected:** the TipsView comment the step gives
    is false. `.exercise-modal-image` sets `align-self: center` (`TipsView.css:242` on `main`),
    which overrides the grid's `align-items`, so the `align-items: stretch` in
    `.exercise-modal-content` changes nothing. `acae1eb` added the comment, and `490cda5` removed
    it, so that rule reads as on `main`.
  - **Step 5, the expectation file, departs from the plan.** **Corrected:** the plan's file had a
    wrong `from` and lacked three entries.
    - The foot's `justify-content` `from` is `flow-start`: this Chromium (159) reads a computed
      `flex-start` back as `flow-start` (probe at `$S/t1/jc-probe.txt`).
    - A dump spells the targets `…/article[1]/div[3] div.card-section-foot` and
      `…/div[3]/button[1] button.ghost`, which the plan's targets match.
    - Three entries were added in Step 6.
      - Two follow the plan's first fallback, for derived style rows: the foot's `::before` and
        `::after` `display`, and the `.ghost`'s `min-width`, `min-height`, `min-inline-size` and
        `min-block-size`.
      - The third, one bounded `png` entry, departs from the second fallback, which says to find
        the deletion behind a picture row and restore it. The bisect was done: restoring the
        exercise-grid line, the equal-card-grid rule, or both, still left 10 px on tips. The flip
        happens with identical CSS (see the picture noise below), so nothing was restored, and the
        entry was added instead.

    The file:

    ```text
    [
      { "kind": "style", "target": "\\.equal-card-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "kind": "style", "target": "\\.meal-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "kind": "style", "target": "\\.meal-modal-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "kind": "style", "target": "\\.exercise-grid(\\.|$)", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "kind": "style", "target": " button\\.ghost$", "prop": "^justify-self$", "from": "start", "to": "auto" },
      { "kind": "style", "target": " button\\.ghost$", "prop": "^display$", "from": "block", "to": "inline-block" },
      { "kind": "style", "target": " div\\.card-section-foot$", "prop": "^display$", "from": "flex", "to": "block" },
      { "kind": "style", "target": " div\\.card-section-foot$", "prop": "^justify-content$", "from": "flow-start", "to": "normal" },
      { "kind": "style", "target": "/div\\[3\\]::(before|after) div\\.card-section-foot$", "prop": "^display$", "from": "block", "to": "inline" },
      { "kind": "style", "target": " button\\.ghost$", "prop": "^min-(width|height|inline-size|block-size)$", "from": "auto", "to": "0px" },
      { "captures": "^desktop-dash-(tips|calories-motion)$", "kind": "png", "prop": "^10 px$" }
    ]
    ```

  - **Step 6:** the compare exits 0, with "281 difference(s); 0 unexpected; 0 expected but
    absent". There are 280 style rows and 1 `png` row, and no `rect` or `meta` row. The `rect`
    rows prove nothing here: the tool records boxes only for eight unrelated selectors
    (`RECT_SELECTORS`, `$S/le7/tools/capture.mjs:197-206`). But no style row is a `width` or
    `height`, and the pictures match apart from the noise below, so no box changed size or
    moved.

    | Entry                                                          | Rows                                      |
    | -------------------------------------------------------------- | ----------------------------------------- |
    | `.equal-card-grid`                                             | 100 (at-a-glance 62, overview 19, hub 19) |
    | `.meal-grid`                                                   | 18                                        |
    | `.meal-modal-grid`                                             | 3                                         |
    | `.exercise-grid`                                               | 9                                         |
    | `.ghost` `justify-self` `start` to `auto`                      | 15                                        |
    | `.ghost` `display` `block` to `inline-block`                   | 15                                        |
    | foot `display` `flex` to `block`                               | 15                                        |
    | foot `justify-content` `flow-start` to `normal`                | 15                                        |
    | added: foot `::before`/`::after` `display` `block` to `inline` | 30                                        |
    | added: `.ghost` min-\* `auto` to `0px`                         | 60                                        |
    | added: the `png` entry                                         | 1 (`desktop-dash-calories-motion`)        |
    - Every `.ghost` and foot row sits inside an
      `article.hub-card.plan-empty-state-card.card-shell`.
    - All rows per capture, of every entry: 21 in each `dash-plans-empty` and `dash-plans-more`
      capture, 11 in each `dash-plans`, 5 in each `dash-meal-modal` and 4 in each `dash-meal`.
    - The foot's pseudo-elements have `content: none`, so they draw no box.

  - **The picture noise, and why the `png` entry is safe.** `desktop-dash-tips` and
    `desktop-dash-calories-motion` flip between two renderings with identical CSS. The tool calls
    a picture difference NOISE only when its capture has no other row, so with an expected style
    row in the same capture it reports a `png` row.
    - `main` against `main` (`shots-main-first` against `shots-main`) shows NOISE on exactly
      these two, 10 px each, with a colour delta of 1.
    - The branch's pictures are byte-identical to one of `main`'s own: calories-motion to
      `shots-main-first`'s (`5058745e…`), and tips to `shots-main`'s (`c4e83b3b…`).
    - The spec review re-captured both, three times each with `main`'s CSS and three with the
      branch's, alternately. calories-motion was the same in all six; tips flipped on both sides.
    - The calories-motion pixels sit at x 1414-1415, y 63-75, on an anti-aliased curved edge.
    - The implementer's bisect, restoring the exercise-grid line, the equal-card-grid rule, or
      both, still left 10 px on tips.
  - **Step 7:** 5 of the 9 built files are byte-identical. The other four lose only the deleted
    declarations:
    - `index-*`: −53 bytes, `.dashboard-page .equal-card-grid{align-items:stretch}`;
    - `PlansView-*`: −155, the two empty-state rules;
    - `MealView-*`: −40;
    - `TipsView-*`: −20, from `.exercise-grid`. `.exercise-modal-content` keeps its stretch.
    - No comment appears in the build. The files were paired by the name before the hash,
      because `TipsView-DXIuTmv-.css` has a hyphen in its hash.
  - **Step 8:** `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test` all
    exit 0. `npm test`: scripts 256, client 3753 and server 3146 tests. The main chunk,
    `index-Bawvtn2a.js`, is 481.33 kB, unchanged. No rule was restored.
  - **The spec review passed.** The gate files were written after the four sheets and before
    the commit, so the gates ran on the committed tree.
  - **The quality review failed the first commit, then passed `490cda5`.**
    - The new TipsView comment was false (Step 4).
    - `acae1eb`'s message is false too: its subject, "…and say why one stretch stays", and the
      last sentence of its body, "The stretch in .exercise-modal-content does work, and a
      comment now says why." The house never amends, so `490cda5` corrects them, and #539's
      body says so.
    - `490cda5` is "fix: drop the exercise modal comment, whose stretch changes nothing". Its
      built CSS is byte-identical to `acae1eb`'s. `format:check`, `lint`, `typecheck` and
      `test:scripts` exit 0.
    - The review also checked that no test, decision record or `CLAUDE.md` names the deleted
      declarations (`SummaryView.test.jsx` asserts only the class), that the three button labels
      are short, and that no ancestor sets `text-align`. A probe with right-to-left text and a
      wrapping label gave the same boxes with the foot as a block and as a flex. Only a
      `text-align: center` ancestor would now centre the button, and none exists.
- **Task 2 (#540):** commits `6cc5565` (the move and the wait) and `acf8d76` (the comment).
  - **Steps 1 and 4:** the file holds 70 tests before and after.
  - **Step 2:** the move is an insertion. The four tests already sat at the end of the old
    describe, in the plan's order, so closing it early and opening the new one was enough. On the
    branch, "when the exercise library itself fails" runs `:351-411` and "when a load is cut
    short" `:413-539`. Its tests equal `main`'s `:412-534`, apart from the wait.
  - **Step 3:** the wait is 0 ms, at `:452`.
  - **Step 5, the mutation.** Deleting `if (cancelled) return;` at `TipsView.jsx:197` failed the
    abort test on its `p.error` check (`:454`) in 3 of 3 runs by the implementer and 2 of 2 in
    the spec review. So the 0 ms stays, and the fallback was not needed.
    - Unmutated, the file passed 5 of 5 runs in the spec review.
    - Deleting `:126` fails the superseded filter-options test (`:504`), and deleting `:188`
      fails the superseded exercises test (`:531`).
  - **Step 6:** every gate exits 0, with the same counts. The main chunk is 481.33 kB.
  - **The quality review** traced the 0 ms path, and asked for one change.
    - The category change is not debounced: only `query` is (`TipsView.jsx:96-101`). `abort()`
      fires the listener synchronously, and only microtasks follow. No timer is involved.
    - With both the guard and the act tick removed, the test still fails, 3 of 3. React Testing
      Library 16.3.3 ends each `waitFor` with a 0 ms drain
      (`node_modules/@testing-library/react/dist/pure.js:84-104`), so the tick at `:452` is a
      second margin, not what catches the mutation.
    - It asked for the describe's comment to cover all four tests, not only the error.
      **Corrected:** `acf8d76` rewrote the line the Step 2 code block gives as "started. None of
      that is a failure to show the visitor." The comment, at `:414-415`, now reads:

      ```jsx
      // A filter change, a refresh or an unmount ends a load the view has already
      // started, and whatever it brings back afterwards, an answer or an error, is dropped.
      ```

    - `acf8d76`'s message overstates the unmount test. It says each test "checks that what the
      load brings back afterwards … never reaches the page", but the unmount test checks only
      that the request is aborted, and its request never settles. The house never amends, and
      #540's body says so.

Found while it ran, and left for the owner (lines as on each PR's branch, unless they say `main`):

- **The `align-items: stretch` in `.exercise-modal-content` changes nothing** (`TipsView.css:232`
  on `main`). The image's `align-self: center` (`:242` on `main`) overrides it.
  - Safe to leave: it does nothing. Deleting it needs a capture state that opens the Tips
    exercise details modal, which no state does today.
- **The `> * { height: 100% }` rules** on `.equal-card-grid`, `.meal-grid` and `.exercise-grid`
  (on `main`, `theme.css:203-205`, `MealView.css:217-219` and `TipsView.css:123-125`) may repeat
  what the default stretch already gives grid items. This is not checked; it needs its own
  compare.
  - Safe to leave: at worst they repeat the default.
- **The empty-state foot is now a block,** so a `text-align: center` ancestor would centre its
  button.
  - Safe to leave: none exists today, and the quality review checked every ancestor.
- **The capture tool reports picture noise as a difference** when its capture has another row.
  `desktop-dash-tips` and `desktop-dash-calories-motion` flip between two renderings with
  identical CSS. If the tool called a picture difference NOISE whenever every other row in its
  capture is expected, the `png` entry would not be needed.
  - Safe to leave: the tool is in the scratchpad, not the repository.
- **`TipsView.test.jsx:352`** says "The existing failure tests", a history word.
  - Safe to leave: the comment is still true.
- **The abort test's own comment** ("That is the app working, not something to tell the visitor
  about", `:417-418`) overlaps the describe's comment, which since `acf8d76` says that what a
  cut-short load brings back is dropped.
  - Safe to leave: the two agree, and the test's comment goes on to say why only the aborted
    request can write the error.
- **The abort test's act tick is not load-bearing.** `waitFor`'s own drain already renders the
  error.
  - Safe to leave: its comment, "An act-wrapped tick lets a stray catch's update render", is not
    false.
- **The abort test's first mock leaves a 10 s `setTimeout` running** after the test.
  - Safe to leave: it resolves a promise that has already rejected, which does nothing.
- **Two commit messages are false, and stay so,** because the house never amends: `acae1eb`'s
  subject and the last sentence of its body, and `acf8d76`'s body.
  - Safe to leave: each PR's body corrects them.
- **Still open from the stale-load list:** every view rule at (0,2,0) ties with theme's
  `.card-shell` and wins only by load order.
  - Safe to leave: each view sheet loads after theme.css, in its lazy chunk.

**Goal:** Close three of the stale-load plan's owner items: delete the empty-state rules and four
`align-items: stretch` lines if they change nothing, comment the one stretch line that does work,
and give the Tips view's cut-short tests a describe of their own. (**Corrected:** that stretch
line changes nothing, so it has no comment; see Task 1's Step 4 in the results.)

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

- [x] Commit `docs/specs/2026-12-12-empty-state-rules-and-stretch-lines-design.md` and this plan,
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

- [x] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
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

- [x] **Step 2: Extend the capture tool.** Add three states to its `VIEW_STATES`, each on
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

- [x] **Step 3: Capture `main`.** On the branch with no change yet, build, keep a copy of
      `client/dist/assets/*.css` under `$S/t1/dist-main/`, and capture the full set into
      `$S/t1/shots-main`. Confirm the three new states captured on every viewport.
- [x] **Step 4: Edit the sheets.**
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

- [x] **Step 5: Write the expectation file**, `$S/t1/expect.json`:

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

- [x] **Step 6: Capture the branch.**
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

- [x] **Step 7: Diff the built CSS.** Match each file in `$S/t1/dist-main/` to its branch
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

- [x] **Step 8: Format, gates, commit:**
      `chore: drop the empty-state and align-items rules that change nothing, and say why one stretch stays`.
      If Step 6 restored a rule, say so in the commit body.

---

## Task 2: The Tips describe and the abort test's wait

Spec section 2. **Branch:** `test/tips-cut-short-describe`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:351-535`

- [x] **Step 1: Count the tests.** Run the file and record its count:
      `npx vitest run src/pages/dashboard/views/__tests__/TipsView.test.jsx --root client > "$S/t2-before.txt" 2>&1; echo "exit=$?"`.
- [x] **Step 2: Move the four tests.** Cut, with their comments and unchanged:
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

- [x] **Step 3: Shorten the wait.** In the abort test, change
      `setTimeout(resolve, 30)` (`:448`) to `setTimeout(resolve, 0)`. Leave its comment.
- [x] **Step 4: Run, format, commit.** Run the file into `$S/t2-after.txt`: exit 0, with the count
      from Step 1. Then format and commit:
      `test: give the Tips view's cut-short loads a describe of their own`.
- [x] **Step 5: Mutate.** On the committed tree, delete `if (cancelled) return;` in the exercises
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

- [x] **Step 6: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 3: Close-out

**Branch:** `docs/empty-state-stretch-close-out`. Branch it from `origin/main` if Task 0's PR has
merged, otherwise from Task 0's branch.

- [x] **Step 1:** In this plan, set the status to done. Give each PR's number, tick every step,
      and list the departures and results, as the stale-load plan does.
- [x] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [x] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format, run
      `format:check` and `test:scripts`, push and open the PR. Before it merges, add the merge
      commits of the earlier PRs; after, delete the local branches.
