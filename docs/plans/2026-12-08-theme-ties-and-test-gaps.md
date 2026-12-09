# Theme ties and test gaps, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-08, awaiting merge.**

- **Tasks:** 0 is #520, 1 #521, 2 #522, 3 #523 and 4 #524, all open and CLEAN. None is merged, and
  `main` is still `4472e2d`; the merge commits and `main`'s commit are added here when the owner
  merges them. Task 5 is this close-out.
- **Order:** in task order, each task was done and passed its spec and quality reviews before the
  next started.
- **Merging:** all five branch from `4472e2d`. By the house process they merge in task order,
  #520 first and then #521 to #524, each brought up to `main` with `gh pr update-branch` and given
  fresh CI before its merge. #523 and #524 both edit `useMealDbSearch.test.jsx`, and git merges
  them cleanly (`git merge-tree --write-tree` exits 0). This close-out's branch sits on #520's, so
  it merges after #520.

Spec: `docs/specs/2026-12-08-theme-ties-and-test-gaps-design.md`. Every file, line and figure in
the tasks below was read on `4472e2d`, where CI and Deploy were green.

Departures and results (lines as on each PR's branch):

- **Conventions:** each implementer committed; the controller pushed and opened each PR.
- **Task 1 (#521):**
  - Step 2 added a fourth state, `dash-tips-saved`, at desktop, tablet and phone. It saves an
    exercise against a mocked POST. The plan allowed that `.save-feedback` might not draw; with
    this state it does. For it, the tool's `routeApi` gained a `savedExercise` answer beside the
    `mealdb`, `wgerMeta` and `wgerExercises` ones.
  - As Step 4 allows, the emptied `.tips-view .save-feedback` rule is deleted; its section
    comment, "Blocks and save feedback", is now "Blocks".
  - A second commit, `39778ef`, rewords both headers (quality review). The Meal header says theme
    colours the pills "all but their hover and active borders"; the Tips header names
    `.exercise-group` as "the tiles' category lines".
  - Step 5's compare printed `identical` over 80 captures a side, after two NOISE rows: 10 px on
    `desktop-dash-meal-loading-motion`, each off by 1 in luminance, and 14 px on
    `phone-dash-workout-modal`. Neither had a style, box or page-state difference.
- **Task 2 (#522):**
  - Step 2's control changed 53 captures, with 4577 differences: every summary card's `row-gap`
    and `column-gap` went from `10px` to `11px`, and its height followed. The at-a-glance cards,
    which also carry `card-shell`, changed too.
  - The control proves only that the compare sees the gaps (spec section 2).
  - Step 6: the built `PlansView-*.css` is byte-identical to `main`'s.
  - A second commit, `c2c4891`, rewrites SummaryView.css's header to name `.card-shell` and
    `.equal-card-grid` as what lays out and sizes the overview and hub cards (quality review).
- **Task 3 (#523):**
  - The code is the plan's. A second commit, `e42d06d`, renames the server test to "an empty
    part is left out of the path, and a path of only empty parts names the request" and the
    client test to "clears the previous track's sections when the new track's load fails". The
    opening comment's new line is now two lines, saying why: `render` fixes the track at mount
    (quality review).
  - Step 7's second mutation was also caught by "…a success it cannot read", as the plan
    expected. Step 8: the covered and total counts did not change on either side.
- **Task 4 (#524):**
  - Two of the plan's reasons in Steps 2 to 4 are wrong. The quality review found both with
    experiments, and a second commit, `dd71620`, corrects the comments that carried them; spec
    section 4 gives each.
  - Step 3: the Tips catch comment keeps its own first and last sentences; only the middle one
    takes the plan's text, as `dd71620` corrects it.
  - A comment explains the recipe test's act-wrapped 30 ms wait. Without the wait, a missing
    guard was caught in only four of six runs.
  - Step 6's second mutation survives, as it would on `main`; see below.

Found while it ran, and left for the owner (lines as on each PR's branch):

- **The suggestions catch's `cancelled` check** (`useMealDbSearch.js:98`, #524) has no test that
  fails without it; with it deleted, the whole client suite passes. The code is correct today, so
  this is safe to leave: only a regression would go unnoticed. A fix takes a test that changes the
  track while the suggestions load is in flight and checks that no error shows, and is proved by
  that test failing with the check deleted.
- **The Tips abort test's 30 ms wait** (`TipsView.test.jsx:447`, #524; `:451` on `main`) is a bare
  `setTimeout`, not wrapped in `act` and with no comment, unlike the recipe test's. It is
  unchanged from `main`, so #524 did not introduce it, and Step 6's Tips mutation was caught
  through it, so it is safe to leave. A fix wraps it in `act` with a one-line comment, as the
  recipe test does.
- **TipsView.css's filter rules**, `.tips-view .tips-filters input` (`:59-69`) and
  `.tips-view .tips-filters select` (`:71-81`, #521), have identical bodies and could be one
  selector list. They were identical on `main` too. Safe to leave; a merge takes #521's `dash-tips`
  states and the capture compare.
- **The summary cards' layout** now comes only from `card-shell` and `equal-card-grid`
  (`SummaryView.jsx:184-380`). No unit or E2E test pins those classes on the cards; only
  SummaryView.css's header names them. Safe to leave: a dropped class would show in the capture
  compare. A fix takes a test asserting that each `.overview-card` and `.hub-card` carries
  `card-shell`.
- **Two more copies of theme's card layout** restate `display: grid; gap: 10px; height: 100%`:
  - `.plans-view .hub-card` (`PlansView.css:55-62`) ties theme's `.dashboard-page .card-shell`
    and loads later, so it wins, with the same values. Every Plans hub card carries `card-shell`
    (`PlansView.jsx:317-538`), so a change to theme's `display`, `gap` or `height` for cards would
    not reach the Plans cards. Safe to leave while its values match theme's. Deleting the three
    declarations takes Task 2's compare, with `dash-plans-hub`.
  - `.dashboard-glance-card` (`glance-loading.css:23-31`) is one class less specific than
    `.dashboard-page .card-shell`, and every at-a-glance card carries `card-shell`
    (`DashboardAtAGlance.jsx:80-163`), so its `display`, `gap` and `height` lose at any load
    order. Safe to leave; deleting them is a tidy-up only. The proof is that specificity check
    plus Task 2's compare: #522's control shows the compare sees these cards' gaps; it did not
    exercise their `height` or `display`.
- **The message builder's empty-part filter** (`requestValidationService.js:31`) guards a case no
  current schema reaches. A future `z.record` would reach it: given an empty-string key, it
  reports its issue at the path `[""]`. Keep it: #523's test pins it.

**Goal:** Close the seven items the follow-ups plan left for the owner: the CSS that theme
always overrides in the Meal, Tips, Plans and Summary views, three test gaps, and three second
abort guards.

**Architecture:** Four PRs and a close-out, one concern each, run one at a time with the lowest
risk first. Tasks 1 and 2 change nothing a visitor sees and prove it with a screenshot and
computed-style compare. Task 3 adds tests only. Task 4 removes code that cannot change
behaviour and proves it with a rewritten test and a mutation.

**Tech Stack:** React 19 + Vite, Express 5 + zod, Vitest with v8 coverage, Playwright (the
capture tool), JSDoc type checking, Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `4472e2d`, re-read each cited line before editing it.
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
- **Exact coverage** (Tasks 3 and 4). On the new branch before any change, and again after it:

  ```bash
  npm -w client run build > "$S/build.txt" 2>&1; echo "build exit=$?"
  npm run test:coverage -w <client|server> -- --coverage.reporter=json-summary > "$S/<task>-cov-<before|after>.txt" 2>&1; echo "coverage exit=$?"
  ```

  Then print each metric's counts and slack, with that side's floors as `client/vite.config.js`
  and `server/vitest.config.js` set them on `4472e2d` (client 99.2 / 95.7 / 99.4 / 99.6, server
  97.3 / 93.4 / 98.0 / 97.9):

  ```bash
  node -e "
  const side = process.argv[1];
  const floors = side === 'client'
    ? { statements: 99.2, branches: 95.7, functions: 99.4, lines: 99.6 }
    : { statements: 97.3, branches: 93.4, functions: 98.0, lines: 97.9 };
  const t = require('./' + side + '/coverage/coverage-summary.json').total;
  for (const [k, f] of Object.entries(floors))
    console.log(k, t[k].covered + '/' + t[k].total, 'slack', (t[k].covered - (f / 100) * t[k].total).toFixed(2));
  " <client|server>
  ```

  Every slack stays at 0 or above. Floors are never touched: these are fix PRs.

- **Commit, then mutate** (Tasks 3 and 4). Each new or rewritten test is shown to fail on what
  it guards. Make the mutation with the Edit tool on the committed tree, confirm it applied with
  `git diff --stat`, run the one test file, see it fail, then `git checkout -- <file>`. An
  unapplied mutation and an uncaught one both read as "passed" (decision record 0015).
- **The capture tool** (Tasks 1 and 2) is `capture.mjs` from the phase-4 plan's Tools section,
  as #511 and #518 extended it. The controller hands the implementer its path. It captures with
  `node capture.mjs <repoRoot> <outDir>` (there is no `capture` subcommand), and
  `node capture.mjs compare <dirA> <dirB>` prints `identical` and exits 0, or lists each
  difference. Give it an absolute repo root, `D:/ai-workout`, run it from the repository root,
  and build first: it serves `client/dist`. `CAPTURE_ONLY=<a,b>` captures a subset.
- **The overlap scan** (Task 1) is the controller's `css-overlap.mjs`, as #518 generalised it:
  `node css-overlap.mjs <repoRoot> <sheet> <themePrefix>` lists each view declaration whose
  selector and property a theme rule under the prefix also sets, with true line numbers and
  `@media` marked.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/theme-ties-plan`.

- [x] Commit `docs/specs/2026-12-08-theme-ties-and-test-gaps-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: The Meal and Tips view sheets

Spec section 1. **Branch:** `chore/meal-tips-css`.

**Files:**

- Modify: `client/src/pages/dashboard/views/MealView.css:32`, `:72-74`, `:92`, `:265`
- Modify: `client/src/pages/dashboard/views/TipsView.css:54`, `:64`, `:66-67`, `:77`,
  `:79-80`, `:92`, `:195`, `:237`

- [x] **Step 1: Confirm the candidates.** Run the overlap scan for `MealView.css` against
      `.dashboard-page .meal-view` and `TipsView.css` against `.dashboard-page .tips-view`, into
      `$S/t1/candidates.txt`. Expected: 6 in Meal and 10 in Tips, exactly the spec's table plus
      the three borders. Check each by hand on four points:
  - **Top level:** the theme rule is not inside an `@media` block.
  - **Same element and state:** no `:hover`, `:focus` or `.active` on one side only. The scan
    pairs `.meal-course-pill.active` (`:90`) with theme's `.active` rule (`theme.css:290-292`),
    not with the base pill rule.
  - **More specific:** each theme selector has one class more, so it wins whatever the order.
  - **Applies wherever the view's rule does:** both views render only through
    `renderActiveDashboardView` (`DashboardPage.jsx:482`, `:497`), inside the signed-in
    `.dashboard-page` (`:539`). Grep each class for other users: the course pill is in
    `meal/MealCoursePanel.jsx`, the card meta in `meal/MealSections.jsx` and the exercise group in
    `tips/ExerciseTile.jsx`, all rendered inside their view.

  A candidate that fails a point stays, and is reported. The pill's `:hover` and `.active`
  `border-color` (`MealView.css:87`, `:91`) are not candidates: they tie theme's base pill rule
  and win on order, so they stay.

- [x] **Step 2: Add the capture states.** Extend the tool's API router (`routeApi`) so a state
      can give `/api/mealdb/search`, `/api/wger/meta` and `/api/wger/exercises` an answer of its
      own (today each answers an empty list). Then add, at desktop, tablet and phone:
  - `dash-meal`: `/dashboard/meal` with suggestion sections that each hold meals, so the
    course pills, one `.active`, the meal cards' `.meal-card-meta` and `.meal-context p` all
    draw. Its check fails unless `.meal-view .meal-course-pill`,
    `.meal-view .meal-course-pill.active`, `.meal-view .meal-card-meta` and
    `.meal-view .meal-context p` are each present.
  - `dash-tips`: `/dashboard/tips` with filter options and exercises, so the filters and the
    exercise tiles draw. Its check fails unless `.tips-view .tips-filters label`,
    `.tips-view .tips-filters input`, `.tips-view .tips-filters select` and
    `.tips-view .exercise-group` are each present.
  - `dash-tips-guide`: the same, with the section selector switched to the training guide.
    Its check fails unless `.tips-view .training-card p` is present.

  Read the views to learn which answers and which clicks draw each element; the states follow
  `dash-plans-hub`'s pattern. `.save-feedback` may draw only after a save: if a state cannot
  draw it, say so in the report, and Step 6's build search covers its declaration. If another
  element cannot be drawn, say which and why.

- [x] **Step 3: Capture `main`** into `$S/t1/shots-main`. Decode `desktop-dash-meal`,
      `desktop-dash-tips` and `desktop-dash-tips-guide`, and confirm that the elements above
      compute theme's values (for example the pill's `background-color` is theme's
      `--dash-pill-bg`, not `rgba(255, 255, 255, 0.04)`). Keep a copy of `client/dist/assets/`'s
      CSS under `$S/t1/dist-main/`.
- [x] **Step 4: Edit the sheets.**
  - `MealView.css`:
    - delete `color: #d9d9d9;` from `.meal-view .meal-context p`;
    - in `.meal-view .meal-course-pill`, delete `background` and `color`, and replace
      `border: 1px solid rgba(255, 255, 255, 0.14);` with:

      ```css
      border-width: 1px;
      border-style: solid;
      ```

    - delete `background: rgba(255, 255, 255, 0.12);` from `.meal-view .meal-course-pill.active`,
      keeping its `border-color`;
    - delete `color: #cccccc;` from `.meal-view .meal-card-meta`.
  - `TipsView.css`:
    - delete `color` from `.tips-view .tips-filters label`, `.tips-view .save-feedback`,
      `.tips-view .exercise-group` and `.tips-view .training-card p`;
    - in `.tips-view .tips-filters input` and `.tips-view .tips-filters select`, delete
      `background` and `color`, and replace `border: 1px solid rgba(255, 255, 255, 0.16);` with
      `border-width: 1px;` and `border-style: solid;`.
  - A rule left with no declarations is deleted. Each header's third line ends
    "…so it loads in the view's lazy chunk; theme.css colours …", naming what theme colours in
    that view, as #518 did for Calories and Plans. Keep each header at four lines or fewer.

- [x] **Step 5: Capture the branch and compare.** Build, capture into `$S/t1/shots-branch`, and
      compare with `shots-main`. Expected: `identical`, exit 0. Any difference means a
      declaration was live: restore it, report it, and compare again.
- [x] **Step 6: Search the build.** For each deleted declaration, search
      `client/dist/assets/*.css` in both builds for it as Lightning CSS writes it (for example
      `color:#d9d9d9`, `background:#ffffff0a`, `border:1px solid #ffffff29`). The sheets build
      into the lazy `MealView-*.css` and `TipsView-*.css`. On the branch, a deleted declaration
      must appear only in other rules.
- [x] **Step 7: Commit** "chore(client): the Meal and Tips sheets leave the colours theme sets",
      run the gates, push and open the PR. The PR body lists each deleted declaration with the
      theme rule that overrides it, the states added, and the compare's result.

---

## Task 2: PlansView's pills and SummaryView's layout

Spec section 2. **Branch:** `chore/pills-and-summary-layout`.

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.css:87-109`
- Modify: `client/src/pages/dashboard/views/SummaryView.css:54`, `:57-59`, `:64-65`, `:168`,
  `:171-173`, `:178-179`

- [x] **Step 1: Capture `main`** into `$S/t2/shots-main`, with the tool's existing states
      (`dash-plans-hub` and `dash-summary-full-week`/`-month` cover these elements).
- [x] **Step 2: Run the negative control on `main`.** In a scratch edit, change theme's
      `.dashboard-page .card-shell` `gap: 10px;` (`theme.css:180`) to `gap: 11px;`. Build,
      capture into `$S/t2/shots-control`, compare with `shots-main`. Expected: differences in
      the summary captures on `article.overview-card` and `article.hub-card` (`row-gap` and
      `column-gap`, and their boxes). Then
      `git checkout -- client/src/pages/dashboard/styles/theme.css` and confirm `git status` is
      clean. If the compare reports `identical`, stop: the tool cannot see these properties,
      and the later compare would prove nothing.
- [x] **Step 3: Merge the pill rules.** In `PlansView.css`, replace the two rules at `:87-109`
      with:

  ```css
  .plans-view .meal-track-pill,
  .plans-view .tips-status-pill {
    border-width: 1px;
    border-style: solid;
    border-radius: 999px;
    padding: 8px 12px;
    font-size: 0.82rem;
    line-height: 1.2;
    text-align: center;
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  ```

- [x] **Step 4: Delete SummaryView's layout ties.**
  - From `.summary-view .overview-grid` and `.summary-view .hub-grid`, delete
    `align-items: stretch;`.
  - Delete the rules `.summary-view .overview-grid > * { height: 100%; }` and
    `.summary-view .hub-grid > * { height: 100%; }`, which are then empty.
  - From `.summary-view .overview-card` and `.summary-view .hub-card`, delete `display: grid;`
    and `gap: 10px;`.
  - Check that every element these selectors match still carries the theme class: grep
    `SummaryView.jsx` for `overview-card`, `hub-card`, `overview-grid` and `hub-grid`, and
    confirm each card has `card-shell` and each grid `equal-card-grid`.
- [x] **Step 5: Capture the branch and compare.** Build, capture into `$S/t2/shots-branch`, and
      compare with `shots-main`. Expected: `identical`, exit 0.
- [x] **Step 6: Search the build.** `index-*.css` carries SummaryView's rules (eager) and
      `PlansView-*.css` the pills. On the branch, the pills build as one rule (Lightning CSS
      already merged them, so that built rule should be unchanged), and `.summary-view` rules
      no longer carry `align-items:stretch`, `height:100%`, `display:grid` or `gap:10px` for
      these selectors.
- [x] **Step 7: Commit** "chore(client): one pill rule in PlansView, and SummaryView leaves its
      card layout to theme", run the gates, push and open the PR. The PR body gives the
      control's differences and the compare's result.

---

## Task 3: The test gaps

Spec section 3. **Branch:** `test/three-gaps`.

**Files:**

- Test: `server/src/services/http/__tests__/requestValidationService.test.js:130-165`
- Test: `client/src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx:150-158`,
  `:255-263`

- [x] **Step 1: Measure coverage before**, client and server, as the conventions say.
- [x] **Step 2: The empty-part filter.** In the "the message builder" describe, after
      "an issue with no path names the request", add:

  ```js
  test("an empty part is left out of the path", () => {
    expect(getSchemaValidationMessage(issue(["", "x"]))).toBe("x: Too big");
    expect(getSchemaValidationMessage(issue([""]))).toBe("request: Too big");
  });
  ```

- [x] **Step 3: The meal-search assertion.** Replace "reports the error and clears the list"
      (`useMealDbSearch.test.jsx:255-263`) with:

  ```js
  test("reports the error and clears the list", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));
    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    act(() => result.current.runMealDbSearch("risotto"));

    await waitFor(() => expect(result.current.mealDbError).toMatch(/recipes/i));
    expect(result.current.mealDbMeals).toEqual([]);
  });
  ```

- [x] **Step 4: The suggestions list.** In "goal recommendations" › "when the proxy fails",
      after "reports an error and shows nothing", add a test that renders the hook with the
      track as a prop. `lean_strength` asks for chicken, salmon and beef, and `endurance` for
      pasta among others (`meal/data/recommendations.js`), so failing every `pasta` request
      fails only the second load:

  ```js
  test("clears the sections a new track's failed load replaces", async () => {
    fetchMock.mockImplementation(
      /** @param {string} url */
      async (url) =>
        url.includes("query=pasta")
          ? { ok: false, json: async () => ({}) }
          : mealsResponse([meal("1")])
    );
    const { result, rerender } = renderHook(
      /** @param {{ track: string }} props */
      ({ track }) => useMealDbSearch(/** @type {Track} */ (track)),
      { initialProps: { track: "lean_strength" } }
    );
    await waitFor(() =>
      expect(result.current.mealDbRecommendations).toHaveLength(sectionsFor("lean_strength").length)
    );

    rerender({ track: "endurance" });

    await waitFor(() =>
      expect(result.current.mealDbRecommendationsError).toMatch(/meal suggestions/i)
    );
    expect(result.current.mealDbRecommendations).toEqual([]);
  });
  ```

  Add one line to the file's opening comment saying the hook is rendered with its track as a
  prop where a test changes the track.

- [x] **Step 5: Run the two files** and see every test pass:
      `npm run test -w server -- src/services/http/__tests__/requestValidationService.test.js`
      and
      `npx vitest run src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx --root client`.
- [x] **Step 6: Commit** "test: the builder's empty part, and two meal lists shown to clear".
- [x] **Step 7: Mutate, one at a time,** on the committed tree:
  - `requestValidationService.js:31`: `.filter((part) => part !== "")` becomes
    `.filter(() => true)`. Expected: "an empty part is left out of the path" fails.
  - `useMealDbSearch.js:161`: delete `setMealDbMeals([]);`. Expected: "reports the error and
    clears the list" fails (and "…a success it cannot read", as before).
  - `useMealDbSearch.js:99`: delete `setMealDbRecommendations([]);`. Expected: "clears the
    sections a new track's failed load replaces" fails.
- [x] **Step 8: Measure coverage after.** Every slack stays at 0 or above. Run the gates, push
      and open the PR, with each mutation's result in the body.

---

## Task 4: The second abort guards

Spec section 4. **Branch:** `refactor/one-abort-guard`.

**Files:**

- Modify: `client/src/pages/dashboard/meal/useMealDbSearch.js:95-98`, `:157-160`
- Modify: `client/src/pages/dashboard/views/TipsView.jsx:194-198`
- Test: `client/src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx:301-313`

- [x] **Step 1: Measure client coverage before.**
- [x] **Step 2: Rewrite the abort test first.** Replace "says nothing when the request was
      aborted" (`useMealDbSearch.test.jsx:301-313`, with its comment) with a test that aborts
      the way production does. Each search's request waits on its signal and rejects as
      `fetch` does when that signal aborts. The second search's request never settles, as in
      the Tips abort test: a success would clear the error a missing guard had just set.

  ```js
  // A request cancelled because the user typed something else is not a
  // failure, and showing it as one would flash an error on every keystroke.
  // A second search's cleanup aborts the first request, as in the browser.
  // The second request never settles: a success would clear the error a
  // missing guard had just set, and the test would pass either way.
  test("says nothing when a newer search aborts the request", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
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

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(searchCalls("penne")).toHaveLength(1));
    act(() => result.current.runMealDbSearch("risotto"));
    await waitFor(() => expect(searchCalls("risotto")).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    expect(searchCalls("penne")[0][1].signal.aborted).toBe(true);
    expect(result.current.mealDbError).toBe("");
  });
  ```

  Run the file: it passes on the code as it stands.

- [x] **Step 3: Remove the guards.**
  - `useMealDbSearch.js`, both catches: `if (cancelled || err?.name === "AbortError") return;`
    becomes `if (cancelled) return;`.
  - `TipsView.jsx`, the exercises catch: delete `if (err?.name === "AbortError") return;`,
    leaving `if (cancelled) return;`.
  - Each of the three catch comments now reads, in substance: "Cleanup sets `cancelled` before
    it aborts, so a superseded load is dropped however it rejects, as fetch's AbortError or as
    readJson's Error for an aborted body read; any other `err` is an Error from fetch, readJson
    or above." Keep each at its current length or shorter.
- [x] **Step 4: Run the client suite** and see every test pass, the Tips abort test
      (`TipsView.test.jsx:412-454`) among them. Its comment names the check that is now gone:
      "a missing AbortError guard" becomes "a missing `cancelled` guard", and the paragraph
      calling the `AbortError` check belt-and-braces becomes one sentence: the effect's cleanup
      sets `cancelled` before it aborts, so the `cancelled` guard drops the abort.
- [x] **Step 5: Commit** "refactor(client): one abort guard per load, the cancelled flag".
- [x] **Step 6: Mutate, one at a time,** on the committed tree:
  - `useMealDbSearch.js`, the recipe catch: delete `if (cancelled) return;`. Expected: "says
    nothing when a newer search aborts the request" fails, with `mealDbError` reading "The user
    aborted a request.".
  - `useMealDbSearch.js`, the suggestions catch: the same deletion. Report which test fails;
    if none does, report that the suggestions catch's `cancelled` check is unguarded by any
    test, and leave it (it is listed for the owner, not fixed here).
  - `TipsView.jsx`, the exercises catch: the same deletion. Expected: the Tips abort test fails.
- [x] **Step 7: Measure client coverage after.** Every slack stays at 0 or above. Run the gates,
      push and open the PR, with each mutation's result in the body.

---

## Task 5: Close-out

**Branch:** `docs/theme-ties-close-out`.

- [ ] **Step 1:** This plan's status line becomes `done`, with the date, every PR, `main`'s
      commit, and every departure from the text above. The spec's becomes `applied`, with a
      correction wherever the work found otherwise, and its "Not checked" items are marked as
      checked.
- [x] **Step 2:** The plan lists what is left for the owner.
- [ ] **Step 3:** The handoff memory and this effort's memory gain the outcome.
- [ ] **Step 4:** After the merge, delete this plan's local branches with `git branch -d`.
