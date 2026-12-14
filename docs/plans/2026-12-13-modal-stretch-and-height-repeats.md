# The modal's stretch line, the repeated heights and the abort test, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-13.**

- **Tasks:** 0 is #542 (`bc18d85`), 1 #543 (`9b3d27d`) and 2 #544 (`ce09838`), all live;
  `main` is `ce09838`. Task 3 is this close-out.
- **Order:** the tasks ran in order. Task 1 was done, with its spec and quality reviews, before
  Task 2 started. Neither task needed a follow-up commit: both reviews passed each task's
  commits as made, as the controller reported.
- **Branching:** Tasks 1 and 2 branched from `75c99e2` and touch disjoint files. This close-out
  branched from Task 0's branch, because the plan and spec existed only there until #542 merged.
- **Merging:** in task order, on the owner's word. Each PR was brought up to `main` with
  `gh pr update-branch` and given fresh CI first, with `main`'s CI and Deploy green after each
  merge.

Spec: `docs/specs/2026-12-13-modal-stretch-and-height-repeats-design.md`. Every file, line and
figure in the tasks below was read on `75c99e2`, where CI and Deploy were green.

Departures and results (lines as on each PR's branch, unless they say `main`):

- **Conventions:** each implementer committed, and the controller pushed and opened each PR.
  This close-out was written by an implementer, and a reviewer fact-checks it before its PR.
  - **Paths:** the capture tool is `$S/le7/tools/capture.mjs`, with the copy from before Step 3
    at `$S/m1/capture.before.mjs`. `$S/m1/` was new. Task 2's files are in `$S/m2/`.
- **Task 1 (#543):** commits `d565725` (the four declarations) and `569ae01` (the class).
  - **Step 1:** every check held but one, as the implementer reported. **Blocked, then decided
    by the owner.**
    - Besides the `ExerciseTile`s, each `.exercise-grid` (`TipsView.jsx:474`, `:530`) can hold
      an empty-state `p.muted`: "No exercises available for current filters." (`:493`) and "No
      exercises match these filters." (`:547`). The `.tips-view .exercise-grid > *` rule sized
      that paragraph too.
    - `.muted` sets `margin-top: 8px` (`client/src/styles/base.css:289`). With the rule the
      paragraph is 29 px tall and runs 8 px past its 29 px grid; without it, it is 21 px.
    - The owner chose "Delete it, prove it": delete the rule anyway, and prove with new capture
      states that nothing visible moves.
    - The implementer's first report said no state rendered an empty exercise grid, and it
      corrected this itself: `dash-tips-loading` does, with the Smart picks paragraph.
  - **Steps 2-4, the noise rule** (C), done in the scratchpad before the compare.
    - Steps 2 and 3 went in as planned. **Departure:** the controller also rewrapped the lines
      of the tool's header comment around the new words. It is cosmetic, and scratchpad only.
    - Step 4, on `$S/t1/shots-main` against `$S/t1/shots-branch`, in `$S/m1/s4-1.txt` to
      `s4-4-*.txt`. The files do not record exit codes, so the four runs were repeated for this
      close-out into `$S/e3/recheck/`, with byte-identical output:
      1. the old tool, with the file without its `png` entry: exit 1, one `UNEXPECTED` row for
         `desktop-dash-calories-motion.png` (10 px), and "281 difference(s); 1 unexpected; 0
         expected but absent";
      2. the new tool, with the same file: exit 0, a `NOISE` line for
         `desktop-dash-calories-motion.png` (10 px), and "280 difference(s); 0 unexpected; 0
         expected but absent";
      3. the new tool, with the full `$S/t1/expect.json`: exit 0, no `NOISE` line, and "281
         difference(s); 0 unexpected; 0 expected but absent";
      4. both tools, with no file: identical output (each exits 1, listing the differences).
    - **Corrected:** the plan expected the noisy picture to be `desktop-dash-tips`. In these
      captures it is `desktop-dash-calories-motion`. The last effort's `png` entry names both,
      and the two flip between renderings with identical CSS.
  - **Step 5, departure:** three states were added, not one, each on desktop, tablet and phone
    with `motion: "reduce"`:
    - `dash-tips-exercise-modal`, as planned. It passes `has` to `advanceUntil`, as its
      neighbours do;
    - `dash-tips-empty`, Smart picks with no exercises. Its fixtures, `TIPS_EMPTY_API`, are the
      Tips ones with an empty exercise list. It waits (`tipsEmptyMessage`) until the filter
      options have loaded, no skeleton card is left, and a `.exercise-grid > p.muted` reads
      `TIPS_SMART_EMPTY` ("No exercises available for current filters."). Its check needs that
      paragraph;
    - `dash-tips-library-empty`, the exercise list with no exercises. It is reached as
      `dash-tips-empty` is, then picks `library` in the View select and waits for
      `TIPS_LIBRARY_EMPTY` ("No exercises match these filters."). Its check needs that paragraph.
  - **Step 6:** 98 states were captured into `$S/m1/shots-main` (`$S/m1/capture-main.txt`), the
    modal state on all three viewports. The desktop picture shows the modal with its image and
    body side by side; tablet and phone lay the grid out in one column (`grid-template-columns`
    `787px` and `317px` in their dumps).
  - **Step 7:** as planned. The `SummaryView.css` header now ends "so theme.css wins ties: it
    sets most colours, and .card-shell lays out and sizes the overview and hub cards."
  - **Step 8, departure:** the expectation file grew from one entry to five.
    - The first try, `$S/m1/expect-initial.json`, had two entries: the modal's and the
      paragraph's `height` and `block-size` in the two empty states. It left 24 unexpected rows
      (`$S/m1/compare.txt`): the paragraph's two origins in the six empty-state captures (12
      rows), and all four of its rows in three `dash-tips-loading` captures (12).
    - The modal entry's target needed no correction: a dump spells the grid
      `…/div[2] div.exercise-modal-content`.
    - The paragraph entries target the paragraph by its path, not every `p.muted`. Its
      `transform-origin` and `perspective-origin` follow the box's centre, so they move from
      `… 14.5px` to `… 10.5px`, with x 667 px on desktop, 397 px on tablet and 150 px on phone.

    The file, `$S/m1/expect.json`:

    ```text
    [
      { "captures": "dash-tips-exercise-modal$", "kind": "style", "target": " div\\.exercise-modal-content$", "prop": "^align-items$", "from": "stretch", "to": "normal" },
      { "captures": "dash-tips(-library)?-empty$|dash-tips-loading(-motion)?$", "kind": "style", "target": "/section\\[3\\]/div\\[2\\]/p\\[1\\] p\\.muted$", "prop": "^(height|block-size)$", "from": "29px", "to": "21px" },
      { "captures": "^desktop-dash-tips(-library)?-empty$|^desktop-dash-tips-loading(-motion)?$", "kind": "style", "target": "/section\\[3\\]/div\\[2\\]/p\\[1\\] p\\.muted$", "prop": "^(transform|perspective)-origin$", "from": "667px 14.5px", "to": "667px 10.5px" },
      { "captures": "^tablet-dash-tips(-library)?-empty$", "kind": "style", "target": "/section\\[3\\]/div\\[2\\]/p\\[1\\] p\\.muted$", "prop": "^(transform|perspective)-origin$", "from": "397px 14.5px", "to": "397px 10.5px" },
      { "captures": "^phone-dash-tips(-library)?-empty$|^phone-dash-tips-loading$", "kind": "style", "target": "/section\\[3\\]/div\\[2\\]/p\\[1\\] p\\.muted$", "prop": "^(transform|perspective)-origin$", "from": "150px 14.5px", "to": "150px 10.5px" }
    ]
    ```

  - **Step 9:** the final compare (`$S/m1/compare-final.txt`) exits 0:

    ```text
    NOISE desktop-dash-tips.png: 10 px, and no unexpected style, box or page-state difference
    NOISE phone-preview-dashboard.png: 13 px, and no unexpected style, box or page-state difference
    39 difference(s); 0 unexpected; 0 expected but absent
    ```

    | Entry                                                    | Rows                 |
    | -------------------------------------------------------- | -------------------- |
    | the modal's `align-items` `stretch` to `normal`          | 3 (one per viewport) |
    | the paragraph's `height` and `block-size`, 29px to 21px  | 18 (9 captures × 2)  |
    | the paragraph's `transform-origin`, `perspective-origin` | 18 (9 captures × 2)  |
    - The nine paragraph captures, 4 rows each (`$S/m1/diff.txt`): both empty states on all
      three viewports, `desktop-dash-tips-loading`, `desktop-dash-tips-loading-motion` and
      `phone-dash-tips-loading`. `dash-tips-loading` has no tablet capture.
    - The modal shows only its `align-items` row, with no derived row.
    - No `rect`, `meta` or `png` row besides the two NOISE pictures, and no `width` row. The 12
      pictures of the empty, loading and modal captures are byte-identical to `main`'s (SHA-256,
      checked for this close-out).
    - With the rule gone, the paragraph fits its row exactly. The dumps give the grid a
      `height` and `grid-template-rows` of `29px` on both sides, and the paragraph an 8 px top
      margin and no padding, so 8 + 21 = 29 px.
    - **The bisect:** restoring only the Tips `> *` rule (`$S/m1/shots-bisect-exercise-grid`, the
      nine paragraph captures) and comparing with the same nine from `main`
      (`$S/m1/shots-main-subset`) gave `identical` (`$S/m1/compare-bisect.txt`). So every
      paragraph row comes from that one deletion. No rule was restored.

  - **Step 10** (`$S/m1/css-diff.txt`): six of the nine built files are byte-identical, and the
    other three lose only the deleted pieces. No comment appears in the build. Abridged: the
    quote leaves out the byte-identical lines and the file count.

    ```text
    MealView: MealView-7E3Oc8HW.css (5283 B) -> MealView-6hMs1SxJ.css (5247 B)
      - .meal-view .meal-grid>*{height:100%}
    TipsView: TipsView-DXIuTmv-.css (4907 B) -> TipsView-CGuh7bKg.css (4847 B)
      - .tips-view .exercise-grid>*{height:100%}
      - .exercise-modal-content{grid-template-columns:minmax(0,340px) minmax(0,1fr);align-items:stretch;column-gap:24px;min-width:620px;display:grid}
      + .exercise-modal-content{grid-template-columns:minmax(0,340px) minmax(0,1fr);column-gap:24px;min-width:620px;display:grid}
    index: index-5PQeQUqU.css (135317 B) -> index-D_00Vs04.css (135270 B)
      - .dashboard-page .equal-card-grid>*{height:100%}
    ```

  - **Steps 11 and 14, the gates,** on `d565725` and on `569ae01` (`$S/m1-c1-*.txt`,
    `$S/m1-c2-*.txt`): `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and
    `test` all exit 0, as the controller reported; the files do not record exit codes.
    - `npm test`: scripts 256, client 3753 and server 3146 tests on both.
    - The main chunk is 481.33 kB at `d565725` (`index-DxvAg61n.js`) and 481.28 kB at
      `569ae01` (`index-BcgFstq0.js`), against 481.33 kB on `main`: the class string left the
      JSX.
  - **Step 12:** as planned. `grep -rn "equal-card-grid" client/src e2e` prints nothing. The
    dashboard's tests pass, 1455 in 37 files (`$S/m1/dash-tests.txt`).
  - **Step 13:** the class compare (`$S/m1/compare-class.txt`) prints
    `NOISE desktop-dash-tips.png: 10 px, …` and then `identical`.
    - **Departure:** it reused `$S/m1/shots-branch`, captured from the working tree before
      `d565725` was committed. The reuse is sound: a rebuild after the bisect
      (`$S/m1/dist-redo`) is byte-identical to `$S/m1/dist-branch`, and the gate builds of both
      commits emit all nine CSS files with the same names and content hashes as
      `dist-branch`'s.
    - **Departure:** the plan expected `0 differ` from the DOM diff, which printed
      `98 files; 71 carried " equal-card-grid"; 2 differ` (`$S/m1/dom-class.txt`).
      `desktop-dash-logs` and `tablet-dash-logs` differ only in React `useId` values: desktop
      has `_r_8_` to `_r_b_`, and tablet `_r_0_` to `_r_3_`, against `_r_4_` to `_r_7_` in both.
    - The control (`$S/m1/dom-control.txt`, `main` against `d565725`) also shows 2 differ,
      `desktop-dash-logs` and `phone-dash-logs`, of the same kind. The two runs flag different
      viewports, because the ids vary from run to run.
    - With `useId` values normalised as well, both diffs report `0 differ` over 98 files
      (`$S/e3/dom-diff-useid.mjs`, `$S/e3/dom-class-useid.txt`, `$S/e3/dom-control-useid.txt`).
  - **The spec review passed,** as the controller reported.
  - **The quality review passed,** as the controller reported, and recorded two gaps in
    `d565725`'s message, which the house never amends and #543's body records:
    - it names the paragraph's height and two origins, but not `block-size`, which is 9 of the
      39 rows;
    - its opening says each `> *` rule repeated the height the child's own class sets, which its
      next paragraph qualifies for the Tips rule.
    - It also noted that at `d565725` alone, the SummaryView test's comment "Their grids carry
      theme.css's .equal-card-grid." reads false; `569ae01` removes it.
- **Task 2 (#544):** one commit, `d4040be`.
  - **Steps 1 and 4:** the file holds 70 tests before and after (`$S/m2/before.txt`,
    `$S/m2/after.txt`).
  - **Step 2:** the claim holds. The five failure tests before "the exercise request it builds"
    (`:112-158`) break the metadata endpoint, and no other test does.
  - **Step 3:** as planned (`$S/m2/edit.diff`). The first comment now runs `:352-354`.
  - **Step 5, the mutation.** Deleting `if (cancelled) return;` at `TipsView.jsx:197`
    (`$S/m2/mutation.diff`) failed the abort test on its `p.error` check in 3 of 3 runs
    (`$S/m2/mutant-1.txt` to `-3.txt`), and once more in the spec review. It was reverted, and
    the tree is clean.
  - **Step 6:** every gate exits 0, as the controller reported (`$S/m2/task2-*.txt`), with the
    same counts. The main chunk is 481.33 kB.
  - **The spec review passed,** as the controller reported.
  - **The quality review passed,** as the controller reported, and mutated the code three ways
    (#544's body):
    - deleting the guard fails the test;
    - deleting the guard and the act tick still fails it, 5 of 5, so the tick is a backstop, as
      its comment says;
    - deleting the cleanup's `controller.abort()` is caught by "unmounting mid-flight aborts the
      exercises request".
    - `d4040be` has a subject only. It does not say that the mock no longer resolves the first
      request at 10 s, or name the `:352` rewording; #544's body records both.

Found while it ran, and left for the owner (lines as on each PR's branch, unless they say `main`):

- **Two comments in `TipsView.test.jsx` still use history words:** `:539-540`, "every existing
  test supplies a full profile so only the first link was ever taken", and `:727`, "Pinned
  before the body moved to requestBodies.js (roadmap D1 phase 2)".
  - `:539-540` is no longer accurate for the goal chain. `renderView`'s default props
    (`:52-75`) give empty `plans` and `goals`, so the goal falls through to `form.goal`, the
    third link (`TipsView.jsx:219-226`), not the first.
  - `:727`'s present fact holds: `savedExerciseBody` in `client/src/app/requestBodies.js`
    (`:259-268`) builds the body, and `TipsView.jsx:327` calls it. When the test was pinned was
    not re-checked.
  - Safe to leave: they are comments, and neither affects what a test checks.
- **Two commit messages from this effort have gaps,** and stay so, because the house never
  amends: `d565725` omits `block-size` and opens more broadly than its next paragraph allows,
  and `d4040be` has a subject only.
  - Safe to leave: #543's and #544's bodies record both.
- **Dated docs under `docs/` still name `equal-card-grid`,** as history: six plans and five
  specs dated 2026-12-07 to 2026-12-12, and this effort's own two. Nothing in `client/src`,
  `e2e` or `scripts` names it.
  - Safe to leave: they are dated records, and the spec says they are not edited.
- **The capture tool's DOM diff must normalise React `useId` values,** or a dashboard state can
  differ between two runs of the same code. The tool's compare does not read `.dom.html`.
  - Safe to leave: the DOM diff is in the scratchpad, not the repository.
- **The empty-state foot is a block,** so a `text-align: center` ancestor would centre its
  button.
  - Safe to leave: none exists today, and the last effort's quality review checked every
    ancestor. This effort did not touch the Plans view.
- **Two commit messages from the last effort are false, and stay so,** because the house never
  amends: `acae1eb`'s subject and the last sentence of its body, and `acf8d76`'s body.
  - Safe to leave: #539's and #540's bodies correct them.
- **Still open from the stale-load list:** every view rule at (0,2,0) ties with theme's
  `.card-shell` and wins only by load order. This effort did not change which rules tie: the
  two view rules it deleted sized the children of `.meal-grid` and `.exercise-grid`, none of
  them a `.card-shell`, and the third deleted rule, `.dashboard-page .equal-card-grid > *`,
  was in theme.css itself.
  - Safe to leave: each view sheet loads after theme.css, in its lazy chunk.

**Goal:** Close three groups of the empty-state plan's owner items: delete the exercise modal's
`align-items: stretch` and the three `> * { height: 100% }` rules, which change nothing, and the
`equal-card-grid` class that loses its last rule; let the capture tool set aside picture noise
in a capture whose other rows are all expected; and tidy the Tips view's abort test.
(**Corrected:** the Tips rule also sized the exercise grid's empty-state paragraph, so deleting
it changes that paragraph's computed height, though no picture; see Task 1's Step 1 and Step 9
in the results.)

**Architecture:** Two PRs and a close-out, one concern each, run one at a time.

- **Task 1** deletes four declarations and then one class name, in two commits. The first
  commit is proved by a screenshot and computed-style compare against an expectation file with
  one entry, using a new capture state that opens the exercise modal, and by a diff of the built
  CSS. The second is proved by a compare against the first that must print `identical`, and by
  comparing the saved DOM. The capture tool's noise rule changes first, in the scratchpad.
  (**Corrected:** the file has five entries, and two more states render the empty grid; see
  Steps 5 and 8 in the results.)
- **Task 2** edits one test's comments and mock, proved by the file's test count and a
  mutation.

**Tech Stack:** React 19 + Vite, Vitest, Testing Library, Playwright (the capture tool),
Lightning CSS (the build), Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `75c99e2` (beyond Task 0's merge), re-read each cited line before
  editing it.
- **`S`** is the session scratchpad, as an absolute path with forward slashes. Runners, captures
  and gate output go there, never into the repository. Task 1 works in `$S/m1/`, Task 2 in
  `$S/m2/`. Redirect each command to a file and read its exit code: a pipe reports only its
  last stage's.
- **Never read `server/.env`.** The server suite needs Postgres on 55432:
  `npm run postgres:local:start -w server`, which does not return when piped, so check that the
  port is listening instead.
- **Format as you go:** `npx prettier --write <each changed file>` before the gates.
- **Gates before a PR is marked ready**, each as
  `npm run <gate> > "$S/<task>-<gate>.txt" 2>&1; echo "<gate> exit=$?"`: `format:check`, `lint`
  (0 warnings), `knip`, `typecheck`, `build` and `test`. Read the `Tests` line of each suite.
  Last measured on `04abf67`, and unchanged by any PR since: scripts 256, client 3753, server 3146. Neither task changes a count; Task 1 renames one test and drops one of its assertions.
- **No coverage is measured.** Neither task changes what the client suite runs against the
  source beyond one deleted assertion, and floors are never touched in a fix PR.
- **Commit, then mutate** (Task 2). Make the mutation with the Edit tool on the committed tree,
  confirm it applied with `git diff -U0`, run the one test file, see it fail, then
  `git checkout -- <file>`. An unapplied mutation and an uncaught one both read as "passed"
  (decision record 0015).
- **The capture tool** (Task 1) is `$S/le7/tools/capture.mjs`, from the phase-4 plan's Tools
  section as later efforts extended it. The controller hands the implementer its path. It
  captures with `node capture.mjs <repoRoot> <outDir>` (there is no `capture` subcommand), and
  `node capture.mjs compare <dirA> <dirB> [expect.json]` compares. Without an expectation file
  it prints `identical` and exits 0, or lists each difference. With one, it exits 0 only when
  every difference matches an entry and every entry matched a difference, and prints
  `UNEXPECTED` and unmet rows otherwise. An entry is
  `{ "captures": "<regex>", "kind": "png|style|rect|meta", "target": "<regex>", "prop": "<regex>", "from": "<exact>", "to": "<exact>" }`,
  and an absent field matches anything. A row's target is the element's path, a space, then its
  tag and classes, as in `html[1]/…/div[3] div.card-section-foot`; the compare keys rows by the
  path alone. Give it an absolute repo root, `D:/ai-workout`, run it from the repository root,
  and build first: it serves `client/dist`. `CAPTURE_ONLY=<a,b>` captures a subset;
  `CAPTURE_DIFF_OUT=<file>` writes every difference found. Each state is saved as `.png`,
  `.styles.json.gz`, `.rects.json` and `.dom.html`; the compare reads all but the last.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/modal-stretch-plan`.

- [x] Commit `docs/specs/2026-12-13-modal-stretch-and-height-repeats-design.md` and this plan,
      run `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The modal's stretch line, the repeated heights and the class

Spec sections 1 and 2. **Branch:** `chore/modal-stretch-and-height-repeats`.

**Files:**

- Modify: `client/src/pages/dashboard/views/TipsView.css:122-124`, `:231`
- Modify: `client/src/pages/dashboard/views/MealView.css:216-218`
- Modify: `client/src/pages/dashboard/styles/theme.css:199-201`
- Modify: `client/src/pages/dashboard/views/SummaryView.css:1-4` (the header)
- Modify (second commit): `client/src/pages/dashboard/views/SummaryView.jsx:184`, `:242`;
  `client/src/pages/dashboard/components/DashboardAtAGlance.jsx:78`;
  `client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx:951-965`
- Scratchpad only: the capture tool, `$S/m1/`

- [x] **Step 1: Check the cascade.** Before editing, confirm each of these on the branch and
      report it:
  - every child of the three `equal-card-grid` grids (`SummaryView.jsx:184`, `:242`,
    `DashboardAtAGlance.jsx:78`) is an `article` with the class `card-shell`, including any
    rendered only under a condition;
  - every child of `.meal-grid` (`MealSections.jsx:25`) is a `button.meal-card`, and every
    child of `.exercise-grid` (`TipsView.jsx:474`, `:530`) is an `ExerciseTile`, whose root is
    `article.exercise-tile` (`ExerciseTile.jsx:35`);
  - `.dashboard-page .card-shell` (`theme.css:176-181`), `.meal-view .meal-card`
    (`MealView.css:220-235`) and `.tips-view .exercise-tile` (`TipsView.css:126-138`) each set
    `height: 100%`, and no other rule in `client/src` sets `height`, `min-height` or
    `max-height` on those classes or their grids' children, including inside `@media` blocks;
  - no other rule names `.equal-card-grid`, in CSS or in a `querySelector` outside
    `SummaryView.test.jsx`;
  - `.exercise-modal-content` has exactly two children (`ExerciseDetailsModal.jsx:65-71`),
    `img.exercise-modal-image` and `div.exercise-modal-body`; the image sets
    `align-self: center` (`TipsView.css:241`); no other rule sets `align-items` on
    `.exercise-modal-content` or `align-self` on `.exercise-modal-body`.

  A check that fails stops the task: report it.

- [x] **Step 2: Copy the capture tool** before any edit, to `$S/m1/capture.before.mjs`:

  ```bash
  cp "$S/le7/tools/capture.mjs" "$S/m1/capture.before.mjs"
  ```

  `$S/m1/` should be new; if it holds anything, move it to `$S/m1/old/` first and say so.

- [x] **Step 3: Change the noise rule** in `$S/le7/tools/capture.mjs`.
  - Replace `dropNoise` (it starts at `// Rasterisation noise:`) with:

    ```js
    // Rasterisation noise: a PNG that differs in at most NOISE_PIXELS pixels while
    // the same capture's styles, boxes and page state are identical, or, given an
    // expectation file, differ only in rows it expects. Nothing in a stylesheet can
    // change pixels without changing a computed style, so such a difference is the
    // GPU's anti-aliasing. A PNG the expectation file names is never noise.
    const NOISE_PIXELS = 64;
    const dropNoise = async (rows, dirA, dirB, expected = null) => {
      const pngs = rows.filter((r) => r.kind === "png" && !r.from && !r.to);
      if (!pngs.length) return { rows, noise: [] };
      const { chromium } = createRequire(path.join(process.cwd(), "package.json"))(
        "@playwright/test"
      );
      const browser = await chromium.launch();
      const noise = [];
      const isExpected = (r) => Boolean(expected?.some((e) => matches(e, r)));
      try {
        for (const r of pngs) {
          const n = await countPixels(
            browser,
            path.join(dirA, r.target),
            path.join(dirB, r.target)
          );
          r.prop = Number.isFinite(n) ? `${n} px` : "size changed";
          const base = r.capture.replace(/\.viewport$/, "");
          const unexplained = rows.some(
            (o) => o.kind !== "png" && o.capture === base && !isExpected(o)
          );
          if (n <= NOISE_PIXELS && !isExpected(r) && !unexplained) noise.push(r);
        }
      } finally {
        await browser.close();
      }
      return { rows: rows.filter((r) => !noise.includes(r)), noise };
    };
    ```

  - In the `compare` branch, read the expectation file before `dropNoise` and pass it in, and
    reuse it below, so the branch begins:

    ```js
    if (process.argv[2] === "compare") {
      const [dirA, dirB, expectFile] = process.argv.slice(3);
      const expected = expectFile ? JSON.parse(readFileSync(expectFile, "utf8")) : null;
      const all = diffRuns(dirA, dirB);
      const { rows, noise } = await dropNoise(all, dirA, dirB, expected);
      for (const r of noise)
        console.log(`NOISE ${r.target}: ${r.prop}, and no ${expected ? "unexpected " : ""}style, box or page-state difference`);
    ```

    and delete the later `const expected = JSON.parse(readFileSync(expectFile, "utf8"));` line.

  - In the header comment, make "sets aside as NOISE a PNG within NOISE_PIXELS whose capture has
    no other difference" read "sets aside as NOISE a PNG within NOISE_PIXELS whose capture has
    no other difference, or, given expect.json, none it does not expect".

- [x] **Step 4: Prove the noise rule** on the last effort's captures. Write
      `$S/m1/expect-t1-nopng.json`, the last effort's file without its `png` entry:

  ```bash
  cd "D:/ai-workout" && node -e "const fs=require('fs');const f=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));fs.writeFileSync(process.argv[2],JSON.stringify(f.filter(e=>e.kind!=='png'),null,2))" "$S/t1/expect.json" "$S/m1/expect-t1-nopng.json"
  ```

  Then run, each into its own file under `$S/m1/`, reading each exit code:
  1. `node "$S/m1/capture.before.mjs" compare "$S/t1/shots-main" "$S/t1/shots-branch" "$S/m1/expect-t1-nopng.json"`:
     expected exit 1, with one `UNEXPECTED` `png` row for `desktop-dash-tips`.
  2. The same with `$S/le7/tools/capture.mjs`: expected exit 0, and a `NOISE` line for
     `desktop-dash-tips.png`.
  3. `$S/le7/tools/capture.mjs` with the full `$S/t1/expect.json`: expected exit 0, no `NOISE`
     line for the tips picture (the file names it), every entry matched.
  4. Both tools with no expectation file: the two outputs are identical (`diff` them).

  Report each exit code and the lines that matter. If `$S/t1/shots-main` or
  `$S/t1/shots-branch` is gone, stop and report it.

- [x] **Step 5: Add the capture state.** In the tool's state list, directly after the
      `dash-tips-saved` state, add:

  ```js
  {
    // dash-tips, then the first tile opened, as a visitor would: the exercise
    // details modal and its image-and-text grid.
    name: "dash-tips-exercise-modal", motion: "reduce", path: "/dashboard/tips", api: TIPS_API, viewports: ["desktop", "tablet", "phone"],
    reach: async (page) => {
      await reachTips(page);
      await page.locator(".tips-view .exercise-tile-open").first().click();
      await advanceUntil(page, has, ".exercise-modal .exercise-modal-content", "the exercise details modal");
      await advance(page, 1000);
    },
    check: () => {
      const grid = document.querySelector(".exercise-modal .exercise-modal-content");
      if (!grid) return "no .exercise-modal .exercise-modal-content";
      if (!grid.querySelector(":scope > img.exercise-modal-image")) return "no .exercise-modal-image";
      if (!grid.querySelector(":scope > div.exercise-modal-body")) return "no .exercise-modal-body";
      return null;
    }
  },
  ```

  Check how the neighbouring states pass `has` to `advanceUntil` and match it. Report the code
  as saved.

- [x] **Step 6: Capture `main`.** On the branch with no change yet, build, copy
      `client/dist/assets/*.css` to `$S/m1/dist-main/`, and capture the full set into
      `$S/m1/shots-main`. Confirm `dash-tips-exercise-modal` captured on all three viewports,
      and open its desktop picture to see the modal.
- [x] **Step 7: Edit the sheets** (the first commit):
  - `TipsView.css`: delete `align-items: stretch;` (`:231`) from `.exercise-modal-content`, and
    the rule `.tips-view .exercise-grid > * { height: 100%; }` (`:122-124`) with the blank line
    after it.
  - `MealView.css`: delete the rule `.meal-view .meal-grid > * { height: 100%; }` (`:216-218`)
    with the blank line after it.
  - `theme.css`: delete the rule `.dashboard-page .equal-card-grid > * { height: 100%; }`
    (`:199-201`) with the blank line after it.
  - `SummaryView.css:1-4`: make "and .card-shell and .equal-card-grid lay out and size the
    overview and hub cards." read "and .card-shell lays out and sizes the overview and hub
    cards.", re-wrapped to the header's width (at most four lines of text).

- [x] **Step 8: Write the expectation file,** `$S/m1/expect.json`:

  ```json
  [
    {
      "captures": "dash-tips-exercise-modal$",
      "kind": "style",
      "target": " div\\.exercise-modal-content$",
      "prop": "^align-items$",
      "from": "stretch",
      "to": "normal"
    }
  ]
  ```

  First read one `main` dump for how it spells the modal's content grid, and correct the target
  to match it. Report any correction.

- [x] **Step 9: Capture the branch and compare.**
  1. Build.
  2. Copy `client/dist/assets/*.css` to `$S/m1/dist-branch/`.
  3. Capture the full set into `$S/m1/shots-branch`.
  4. Compare with `$S/m1/shots-main` and the expectation file, with
     `CAPTURE_DIFF_OUT="$S/m1/diff.txt"`.

  Expected: exit 0, no `UNEXPECTED` row and no unmet entry, the entry matched in the three
  `dash-tips-exercise-modal` captures. Report the rows per capture and every NOISE line.

  **If it does not exit 0:**
  - **An extra `style` row on `div.exercise-modal-content` or one of its two children that is
    not a `width`, `height` or size longhand, with no `rect`, `png` or `meta` row anywhere:** a
    derived longhand. Add an entry for it with its exact `from` and `to`, re-run, and report it
    as a departure.
  - **A `width` or `height` row, or a `rect`, `png` or `meta` row:** a deletion changed what a
    visitor sees. Find which by restoring one deletion at a time (the modal's line, then each
    `> *` rule), rebuilding and re-comparing. Restore each deletion that changes a box or a
    picture with a one-line comment above it saying what it does, and re-run until the compare
    exits 0. If the `equal-card-grid` rule is restored, restore the header wording too and skip
    Steps 12-14 (the class stays). Report each restored rule, the rows it caused, and the
    comment.
  - **An unmet entry:** the modal did not render on a viewport that Step 6 said it did. Report
    it.

- [x] **Step 10: Diff the built CSS:**
      `node "$S/t1/css-diff.mjs" "$S/m1/dist-main" "$S/m1/dist-branch" > "$S/m1/css-diff.txt" 2>&1`.

  Expected, for whatever Step 9 deleted:
  - `index-*.css` (where `theme.css` lands) loses `.dashboard-page .equal-card-grid>*{height:100%}`;
  - `MealView-*.css` loses `.meal-view .meal-grid>*{height:100%}`;
  - `TipsView-*.css` loses `.tips-view .exercise-grid>*{height:100%}`, and `align-items:stretch`
    from `.exercise-modal-content`;
  - every other built file is byte-identical, and no comment appears in the build.

  Report the full diff. Lightning CSS reorders a rule's declarations, so search for the
  declaration, never for the rule as written.

- [x] **Step 11: Format, gates, commit:**
      `chore: drop the exercise modal's stretch line and the grid-child heights each card sets`.
      If Step 9 restored a rule, say so in the commit body.

- [x] **Step 12: Remove the class** (the second commit).
  - `SummaryView.jsx:184`: `className="overview-grid equal-card-grid"` becomes
    `className="overview-grid"`; `:242`: `className="hub-grid equal-card-grid"` becomes
    `className="hub-grid"`.
  - `DashboardAtAGlance.jsx:78`: `className="dashboard-at-a-glance-grid equal-card-grid"`
    becomes `className="dashboard-at-a-glance-grid"`.
  - `SummaryView.test.jsx:951-965`, the "card layout" describe, becomes:

    ```jsx
    describe("card layout", () => {
      // The cards take their grid, gap and height from theme.css's .card-shell;
      // SummaryView.css sets none of it, so a card without the class would lose
      // its layout.
      test("every overview and hub card is a card-shell", () => {
        const { container } = renderView();
        const grids = Array.from(container.querySelectorAll(".overview-grid, .hub-grid"));

        expect(grids).toHaveLength(2);
        for (const grid of grids) {
          expect(grid.children).toHaveLength(4);
          for (const card of Array.from(grid.children)) expect(card).toHaveClass("card-shell");
        }
      });
    });
    ```

  - Then `grep -rn "equal-card-grid" client/src e2e` must print nothing.
  - Run the dashboard's tests:
    `npx vitest run src/pages/dashboard --root client > "$S/m1/dash-tests.txt" 2>&1; echo "exit=$?"`.
    Expected exit 0.

- [x] **Step 13: Prove the class commit.**
  1. Build, and capture the full set into `$S/m1/shots-class`.
  2. `node "$S/le7/tools/capture.mjs" compare "$S/m1/shots-branch" "$S/m1/shots-class"`, with no
     expectation file. Expected: `identical`, exit 0, NOISE lines aside.
  3. Write `$S/m1/dom-diff.mjs` with the Write tool:

     ```js
     // Usage: node dom-diff.mjs <dirA> <dirB> [strip]
     // Compares two capture sets' .dom.html files, with Vite's 8-character asset
     // hashes taken out of both and every `strip` (default " equal-card-grid")
     // taken out of the first. Pass "" as strip to compare without it.
     import { readdirSync, readFileSync } from "node:fs";
     import path from "node:path";

     const [dirA, dirB, strip = " equal-card-grid"] = process.argv.slice(2);
     const unhash = (s) => s.replace(/(\/assets\/[^"'\s]+?)-[A-Za-z0-9_-]{8}\.(js|css)/g, "$1.$2");
     let files = 0;
     let carried = 0;
     let differ = 0;
     for (const f of readdirSync(dirA).filter((x) => x.endsWith(".dom.html"))) {
       files += 1;
       const a = unhash(readFileSync(path.join(dirA, f), "utf8"));
       const b = unhash(readFileSync(path.join(dirB, f), "utf8"));
       const stripped = strip ? a.split(strip).join("") : a;
       if (stripped !== a) carried += 1;
       if (stripped !== b) {
         differ += 1;
         console.log(`DIFFERS ${f}`);
       }
     }
     console.log(`${files} files; ${carried} carried "${strip}"; ${differ} differ`);
     process.exit(differ ? 1 : 0);
     ```

  4. Control, which proves the hash rule: `node "$S/m1/dom-diff.mjs" "$S/m1/shots-main" "$S/m1/shots-branch" ""`.
     Expected exit 0, `0 differ` (Step 7 changed only CSS).
  5. `node "$S/m1/dom-diff.mjs" "$S/m1/shots-branch" "$S/m1/shots-class"`. Expected exit 0,
     `0 differ`, and a non-zero `carried` count: the dashboard states that render the summary
     or the at-a-glance grid.

  If the control differs, report the first differing line of one file before going on.

- [x] **Step 14: Format, gates, commit:**
      `chore: retire the equal-card-grid class, which no rule styles any more`.

---

## Task 2: The abort test

Spec section 3. **Branch:** `test/tips-abort-test-tidy`.

**Files:**

- Modify: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:352-353`, `:416-455`

- [x] **Step 1: Count the tests.** Run the file and record its count:
      `npx vitest run src/pages/dashboard/views/__tests__/TipsView.test.jsx --root client > "$S/m2/before.txt" 2>&1; echo "exit=$?"`.
      Expected 70.
- [x] **Step 2: Check the history comment's claim.** Confirm that every failure test before the
      describe "the exercise request it builds" (`:112-158`) breaks the metadata endpoint
      (`meta: failed()`, `unreadable()`, `refusedWith(…)` or a rejection), and that no other
      failure test in the file does. Report it. If it does not hold, word the comment from what
      you find and report the wording.
- [x] **Step 3: Edit the comments and the mock.**
  - `:352-353` becomes:

    ```jsx
    // The failure tests at the top of this file all break the metadata
    // endpoint. This is the other one, and it is the request that actually
    // fills the page.
    ```

  - The abort test (`:416-455`) becomes:

    ```jsx
    test("an aborted request is not reported as an error", async () => {
      // Changing a filter cancels the in-flight request. Every exercises request
      // hangs until it is aborted, so only an abort can write the error.
      //
      // Only the effect's cleanup aborts, and it also sets `cancelled`, so
      // that guard drops the rejection.
      let exerciseCalls = 0;
      const fetchMock = vi.fn(async (url, options) => {
        if (String(url).includes("/api/wger/meta")) return ok(META);
        exerciseCalls += 1;
        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      });
      vi.stubGlobal("fetch", fetchMock);

      renderView();
      await waitFor(() =>
        expect(
          /** @type {HTMLSelectElement} */ (screen.getByLabelText("Category")).options.length
        ).toBeGreaterThan(1)
      );

      fireEvent.change(screen.getByLabelText("Category"), { target: { value: "1" } });

      await waitFor(() => expect(exerciseCalls).toBeGreaterThan(1));
      // An act-wrapped tick lets a stray catch's update render, so the check
      // below does not rely on waitFor's own last tick.
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

      expect(document.querySelector("p.error")).toBeNull();
    });
    ```

- [x] **Step 4: Run, format, commit.** Run the file into `$S/m2/after.txt`: exit 0, 70 tests.
      Then format, run `npm run typecheck` (the mock's return type changes) and `npm run lint`,
      and commit: `test: say what the Tips abort test's mock and tick are for`.
- [x] **Step 5: Mutate.** On the committed tree, delete `if (cancelled) return;` in the exercises
      effect's `catch`, at `client/src/pages/dashboard/views/TipsView.jsx:197` (the one after
      the comment that ends "A real failure empties the list and shows its error."). Run the
      file three times. Expected: "an aborted request is not reported as an error" fails on its
      `p.error` check in all three. Revert, and confirm `git status` is clean.

  **If it passes in any run:** stop and report each run; the test no longer guards what it is
  for, and the timer's removal is the first suspect.

- [x] **Step 6: Gates.** Run every gate in the conventions. Report each exit code and each
      suite's `Tests` line.

---

## Task 3: Close-out

**Branch:** `docs/modal-stretch-close-out`. Branch it from `origin/main` if Task 0's PR has
merged, otherwise from Task 0's branch.

- [x] **Step 1:** In this plan, set the status to done. Give each PR's number, tick every step,
      and list the departures and results, as the empty-state plan does.
- [x] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [x] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave. Carry over the empty-state plan's items this effort did not take: the empty-state
      foot's block display, the two false commit messages, and the load-order ties.
- [x] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format, run
      `format:check` and `test:scripts`, push and open the PR. Before it merges, add the merge
      commits of the earlier PRs; after, delete the local branches.
