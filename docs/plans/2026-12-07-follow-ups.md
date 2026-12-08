# The loose ends' follow-ups, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-08.**

- **Tasks:** 0 is #514, 1 #515, 2 #516, 3 #517 and 4 #518, all live; main is `0a9deee`.
  Task 5 is this close-out.
- **Order:** each PR merged alone, in task order, on the owner's word, with `main`'s CI and Deploy
  green before the next. The work ran ahead of the merges: Tasks 2 and 3 were done and reviewed
  before #515 merged, and Task 4 was done and reviewed while #515 to #517 merged. Each was
  brought up to `main` before its own merge.

Spec: `docs/specs/2026-12-07-follow-ups-design.md`. Every file, line and figure in the tasks below
was read on `56ca3df`, where CI and Deploy were green.

Departures from the text below (lines as on `0a9deee`):

- **Conventions:** the capture tool has no `capture` subcommand. It captures with
  `node capture.mjs <repoRoot> <outDir>`; `compare` is as written.
- **Task 1:**
  - Step 4's first grep is broader than the task. It still prints
    `stravaConnect.integration.test.js:233`, which is not a copy of the sign-up: it is the
    password that confirms an account delete, in a file that already calls `signUp`.
  - Step 2's `PROFILE` comment said the file's assertions are written against it. Neither file
    reads it back, so both say "The profile this file's account signs up with; nothing here
    reads it back" (quality review).
  - Two of Step 5's tests, the error with no issue and the 240-character cut, passed a `"query"`
    fallback that cannot change their answer. It is gone (quality review).
  - Step 10 held: the server suite has 3145 tests, one fewer than `main`'s 3146.
- **Task 2:**
  - Step 6 says the invariant "still finds 30 reads". It asserts at least 25 and prints no
    count; a copy of its sweep counts 30 before the change and 30 after.
  - Each refusal check gained a comment saying why it is thrown before `readJson`: every other
    `readJson` caller lets `readJson` raise the server's message.
  - Step 4's catch comments are not the text used. Three of the four reads abort: the
    exercises, the suggestions and the recipe search. In those, an abort that lands while
    `readJson` reads the body arrives as `readJson`'s plain `Error`, not an `AbortError`. Each of
    the three cleanups sets `cancelled` before it aborts, so the load is still dropped, and each
    of the three catch comments says so (quality review). The filter-options read
    (`TipsView.jsx:111-153`) has no `AbortController`, and its catch comment says nothing of
    aborts.
  - Step 2's tests changed at the quality review. The recipe search's "success it cannot read"
    test loads a result first, so its cleared-list assertion means something. The suggestions
    test's `toEqual([])` is deleted rather than left proving nothing, because the file's
    `render` helper cannot reload suggestions.
  - Step 8 ran one more mutation: `setMealDbMeals([])` deleted from the recipe search's catch
    fails the recipe search's "success it cannot read" test.
- **Task 3:**
  - Step 2's control found 1169 differences across 19 dashboard captures, among them the
    `background-color` of `.overview-card`, `.summary-list-row` and `.hub-card`, and the overview
    card's `border-top-color`. The
    spec described the control as moving SummaryView's sheet after theme; Step 2's appended
    declarations are equivalent for these elements, and the spec now says so.
  - The control does not reach the range button. The dump records its `border-top-color` in
    both its states, Week and Month, so the identical compare covers it.
- **Task 4:**
  - Step 1's scan went beyond taking a sheet and a theme prefix: it reports the files' true line
    numbers, marks a theme rule inside `@media`, and counts `border` and `background` as
    covering their longhands. It found exactly the spec's list.
  - Step 2 says the Calories view's second chart draws progress metrics. It draws workouts per
    day, so `dash-calories` stubs calorie entries and workouts.
  - A third state was added, `dash-calories-motion`, at desktop with motion on. Every
    reduced-motion capture computes `filter: none`, so only this one shows the chart shadow.
  - Step 5's compare reported `identical`, with 13 pixels of noise on the phone's
    `preview-dashboard`, the home page's walkthrough, which these sheets do not reach.
  - `.chart-line`'s `stroke: #ffffff` equals theme's `#fff`, so the compare cannot see that
    deletion; only Step 6's build search covers it.
  - Step 4 left CaloriesView's header as it was. A second commit makes both sheets' headers name
    `theme.css` as the source of their colours (quality review).

Found while it ran, and left for the owner (lines as on `0a9deee`):

- **The Meal and Tips view sheets** (owner decision 3, left out of this plan). Theme's
  `.dashboard-page .meal-view` and `.dashboard-page .tips-view` rules (`theme.css:284-312`, ten
  selectors) are the same shape as the ones Tasks 3 and 4 checked. The first of the ten,
  `.meal-course-pill`, shares its rule (`:282-288`) with the Plans pills Task 4 checked.
  `MealView.css` and `TipsView.css` have not been scanned against them. A fix takes Task 4's
  scan with those two sheets, and capture states that draw the Meal and Tips views, which Task 4
  did not add.
- **PlansView.css's two pill rules**, `.meal-track-pill` (`:87`) and `.tips-status-pill`
  (`:99`), now have identical bodies and could be one selector list. Merging them moves a rule,
  which was outside Task 4; Task 4's capture compare, with `dash-plans-hub`, would prove a
  merge.
- **SummaryView.css's layout declarations** repeat theme's values and lose to it on stylesheet
  order, so they do nothing: `display: grid; gap: 10px` on `.overview-card` (`:64-65`) and
  `.hub-card` (`:178-179`), against theme's `.dashboard-page .card-shell`; `align-items: stretch`
  on `.overview-grid` (`:54`) and `.hub-grid` (`:168`), and `height: 100%` on those grids'
  children (`:58`, `:172`), against theme's `.dashboard-page .equal-card-grid` and its `> *`
  rule. Deleting them takes Task 3's compare and negative control.
- **The message builder's empty-part filter**, `filter((part) => part !== "")` in
  `requestValidationService.js:31`: no test passes a path with an empty part, such as
  `issue(["", "x"])`.
- **A meal-search assertion that holds whatever happens:** "reports the error and clears the
  list" (`useMealDbSearch.test.jsx:255-263`) ends with
  `expect(result.current.mealDbMeals).toEqual([])`, but nothing has filled the list, which
  starts empty. Loading a result first, as the "success it cannot read" test now does, would
  make it mean something.
- **The suggestions list:** no test proves that the suggestions catch's
  `setMealDbRecommendations([])` (`useMealDbSearch.js:99`) clears it. "reports an error and
  shows nothing" (`useMealDbSearch.test.jsx:150-158`) checks a list that starts empty. The
  file's `render` helper cannot reload suggestions, which is why Task 2 deleted that test's
  `toEqual([])`, so a fix needs a helper that can.
- **Three second guards:** `err?.name === "AbortError"` in the suggestions and recipe catches
  (`useMealDbSearch.js:98`, `:160`) and the exercises catch (`TipsView.jsx:197`). Each cleanup
  sets `cancelled` before it aborts, and nothing else aborts those controllers, so `cancelled`
  already covers it. Only the recipe guard (`:160`) has a test that needs it: "says nothing when
  the request was aborted" (`useMealDbSearch.test.jsx:303-313`). It rejects `fetch` with an
  `AbortError` directly, which production cannot do without setting `cancelled` first, so
  removing the guard means rewriting the test. The Tips abort test
  (`TipsView.test.jsx:412-454`) aborts through the cleanup, so it passes on `cancelled` alone,
  as its comment says.

**Goal:** Close three groups of the loose-ends plan's follow-ups: the test and validator
tidy-ups, four JSON reads that can put the parser's text on screen, and the CSS that theme
always overrides in the summary, calories and plans views.

**Architecture:** Four PRs and a close-out, one concern each, run one at a time with the lowest
risk first. Tasks 1, 3 and 4 change nothing a visitor sees. Task 1 proves it with the same tests
passing; Tasks 3 and 4 prove it with a screenshot and computed-style compare. Task 2 changes one
failure path, test-first and mutation-checked.

**Tech Stack:** React 19 + Vite, Express 5 + zod, Vitest with v8 coverage, Playwright (the
capture tool), JSDoc type checking, Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `56ca3df`, re-read each cited line before editing it.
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
- **Exact coverage** (Tasks 1 and 2). On the new branch before any change, and again after it:

  ```bash
  npm -w client run build > "$S/build.txt" 2>&1; echo "build exit=$?"
  npm run test:coverage -w <client|server> -- --coverage.reporter=json-summary > "$S/<task>-cov-<before|after>.txt" 2>&1; echo "coverage exit=$?"
  ```

  Then print each metric's counts and slack, with that side's floors as `client/vite.config.js`
  and `server/vitest.config.js` set them on `56ca3df` (client 99.2 / 95.7 / 99.4 / 99.6, server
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

- **Commit, then mutate** (Task 2). Each new test is shown to fail on what it guards. Make the
  mutation with the Edit tool on the committed tree, confirm it applied with `git diff --stat`,
  run the one test file, see it fail, then `git checkout -- <file>`. An unapplied mutation and an
  uncaught one both read as "passed" (decision record 0015).
- **The capture tool** (Tasks 3 and 4) is `capture.mjs` from the phase-4 plan's Tools section,
  as #511 extended it: the summary states with the weather and air-quality answers stubbed
  (`dash-summary-full-week`, `dash-summary-full-month`) and `dash-plans`. The controller hands
  the implementer its path. `node capture.mjs capture <repoRoot> <outDir>` captures a build's
  states, and `node capture.mjs compare <dirA> <dirB>` prints `identical` and exits 0, or lists
  each difference. Give it an absolute repo root, `D:/ai-workout`.
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/follow-ups-plan`.

- [ ] **Step 1:** Commit the spec and this plan, run `format:check` and `test:scripts`, push and
      open the PR. It merges on the owner's word.

---

## Task 1: Test and validator tidy-ups

Spec section 1. **Branch:** `chore/server-tidy-ups`.

**Files:**

- Modify: `server/src/routes/integrations/__tests__/stravaSync.integration.test.js:5`, `:22`,
  `:105-124`
- Modify: `server/src/routes/integrations/__tests__/stravaWebhook.integration.test.js:5`, `:30`,
  `:107-126`
- Modify: `server/src/services/http/apiSchemaService.js:17`, `:308-318`
- Modify: `server/src/services/http/requestValidationService.js:20-37`
- Modify: `server/src/index.js:27`, `:993`
- Test: `server/src/services/http/__tests__/requestValidationService.test.js:9`, `:130-157`

- [ ] **Step 1: Measure server coverage before**, with a client build on disk.
- [ ] **Step 2: Move `stravaSync` onto the helper.** Replace the import at `:5` with:

  ```js
  import { signUp } from "../../../__tests__/signUp.js";
  ```

  After `const EMAIL = "strava-sync@example.com";` (`:22`), add:

  ```js
  // The profile this file's account signs up with; its assertions are written against it.
  const PROFILE = {
    firstName: "Jo",
    lastName: "Vance",
    age: 30,
    heightCm: 170,
    weightKg: 70,
    sex: "Female",
    activity: "Moderate"
  };
  ```

  In `beforeEach`, replace everything from `const signupToken = await getCsrf(agent);` to
  `csrfToken = await getCsrf(agent);` with:

  ```js
  csrfToken = await signUp(agent, EMAIL, PROFILE);
  ```

- [ ] **Step 3: Move `stravaWebhook` onto the helper.** Same import, the same `PROFILE` after
      `const EMAIL = "strava-webhook@example.com";` (`:30`), and in `connectedUser` replace
      everything from `const signupToken = await getCsrf(agent);` to
      `const csrfToken = await getCsrf(agent);` with:

  ```js
  const csrfToken = await signUp(agent, EMAIL, PROFILE);
  ```

- [ ] **Step 4: Check that no copy is left.**
      `git grep -n "StrongPass123" server/src/routes/integrations` prints nothing, and
      `git grep -n "getCsrf" server/src/routes/integrations/__tests__/stravaSync.integration.test.js server/src/routes/integrations/__tests__/stravaWebhook.integration.test.js`
      prints nothing. If either file still calls `getCsrf` elsewhere, keep its import beside
      `signUp`'s.
- [ ] **Step 5: Point the builder's tests at the builder.** In
      `requestValidationService.test.js`, delete the import at `:9`
      (`import { getValidationMessage } from "../apiSchemaService.js";`). Replace the five tests
      from `"a body issue keeps an array index in its path"` through
      `"cuts a message to 240 characters"` with:

  ```js
  test("an issue keeps an array index in its path", () => {
    expect(getSchemaValidationMessage(issue(["sets", 0, "reps"]))).toBe("sets.0.reps: Too big");
  });

  test("an issue with no path names the request", () => {
    expect(getSchemaValidationMessage(issue([]))).toBe("request: Too big");
  });

  test("an error with no issue says the request is invalid", () => {
    expect(getSchemaValidationMessage(undefined, "query")).toBe("Invalid request.");
    expect(getSchemaValidationMessage({ issues: [] })).toBe("Invalid request.");
  });

  test("cuts a message to 240 characters", () => {
    expect(getSchemaValidationMessage(issue(["name"], "x".repeat(400)), "query")).toHaveLength(240);
  });
  ```

  and rename the `describe` from `"one message builder for bodies and queries"` to
  `"the message builder"`.

- [ ] **Step 6: Run the file on the old code.**
      `npm -w server exec vitest run src/services/http/__tests__/requestValidationService.test.js > "$S/t1-old.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 0. The builder already answers each of these, so they pin the wording
      before the next step removes anything.
- [ ] **Step 7: Remove `getValidationMessage`.** In `apiSchemaService.js`, delete the comment and
      `const BODY_INVALID = "Invalid request body.";` (`:308-309`) and `getValidationMessage`
      with its JSDoc (`:311-318`). Make the import at `:17`:

  ```js
  import { validateSchemaInput } from "./requestValidationService.js";
  ```

  In `index.js`, delete `getValidationMessage,` from the import (`:27`) and from `__testables`
  (`:993`).

- [ ] **Step 8: Drop the builder's third parameter.** In `requestValidationService.js`, make
      `getSchemaValidationMessage`:

  ```js
  /**
   * The first issue in a zod error as `path: message`, cut to 240 characters. An
   * issue with no path is labelled with `fallbackPath`, and an error with no
   * issue reads "Invalid request.". An array index stays in the path, as `sets.0`.
   *
   * @param {IssueSource} error
   * @param {string} [fallbackPath]
   */
  export const getSchemaValidationMessage = (error, fallbackPath = "request") => {
    const issue = error?.issues?.[0];
    if (!issue) return "Invalid request.";
    const pathParts = Array.isArray(issue.path) ? issue.path.filter((part) => part !== "") : [];
    const path = pathParts.length ? pathParts.join(".") : fallbackPath;
    return toShortError(`${path}: ${issue.message}`);
  };
  ```

- [ ] **Step 9: Check that nothing names them.**
      `git grep -n -e getValidationMessage -e BODY_INVALID -e emptyMessage -- server client scripts`
      prints nothing.
- [ ] **Step 10: Run the server suite.** Same file as Step 6, then the whole suite. Expected:
      every test passes; the suite has one test fewer than `main`, because "a body error with no
      issue" and "a query error with no issue" are now one test.
- [ ] **Step 11: Measure coverage after.** `getValidationMessage` was covered, so functions lose
      one covered of one total; every slack must stay at 0 or above.
- [ ] **Step 12: Commit** "chore(server): the Strava tests sign up through signUp, and
      getValidationMessage goes", run the gates, push and open the PR.

---

## Task 2: The four reads

Spec section 2. **Branch:** `fix/four-json-reads`.

**Files:**

- Modify: `client/src/pages/dashboard/views/TipsView.jsx:6-23` (imports), `:116-135`,
  `:170-184`
- Modify: `client/src/pages/dashboard/meal/useMealDbSearch.js:5-7` (imports), `:62-69`,
  `:90-91`, `:133-140`, `:147-148`
- Test: `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx:26-27`, after `:119` and
  after `:334`
- Test: `client/src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx:21-22`, after `:149`
  and after `:232`

- [ ] **Step 1: Measure client coverage before.**
- [ ] **Step 2: Write the tests.** In `TipsView.test.jsx`, after `const failed = …` (`:27`), add:

  ```js
  // A success whose body is not JSON, as a proxy's HTML page would be.
  const unreadable = () => ({
    ok: true,
    json: async () => {
      throw new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON");
    }
  });
  /** @param {string} error */
  const refusedWith = (error) => ({ ok: false, json: async () => ({ error }) });
  ```

  After the test `"surfaces a filter-metadata failure to the visitor"`, add:

  ```js
  test("shows its own message, not the parser's, for a success it cannot read", async () => {
    stubFetch({ meta: unreadable() });
    renderView();

    expect(await screen.findByText("Couldn't load filter options.")).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected token/)).toBeNull();
  });

  test("shows its own message, not the server's, for a refusal", async () => {
    stubFetch({ meta: refusedWith("Exercise metadata unavailable.") });
    renderView();

    expect(await screen.findByText("Couldn't load filter options.")).toBeInTheDocument();
    expect(screen.queryByText("Exercise metadata unavailable.")).toBeNull();
  });
  ```

  After the test `"surfaces a non-ok response"` in `"when the exercise library itself fails"`,
  add:

  ```js
  test("shows its own message, not the parser's, for a success it cannot read", async () => {
    stubFetch({ meta: ok(META), exercises: unreadable() });
    renderView();

    expect(await screen.findByText("Couldn't load exercises right now.")).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected token/)).toBeNull();
  });

  test("shows its own message, not the server's, for a refusal", async () => {
    stubFetch({ meta: ok(META), exercises: refusedWith("Exercise search unavailable.") });
    renderView();

    expect(await screen.findByText("Couldn't load exercises right now.")).toBeInTheDocument();
    expect(screen.queryByText("Exercise search unavailable.")).toBeNull();
  });
  ```

  In `useMealDbSearch.test.jsx`, after `const mealsResponse = …` (`:22`), add the same
  `unreadable` and `refusedWith` helpers. In `"when the proxy fails"`, after
  `"reports a network failure too"`, add:

  ```js
  test("reports its own message, not the parser's, for a success it cannot read", async () => {
    fetchMock.mockResolvedValue(unreadable());
    const { result } = render();

    await waitFor(() =>
      expect(result.current.mealDbRecommendationsError).toBe(
        "Couldn't load meal suggestions right now."
      )
    );
    expect(result.current.mealDbRecommendations).toEqual([]);
  });

  test("reports its own message, not the server's, for a refusal", async () => {
    fetchMock.mockResolvedValue(refusedWith("Meal search unavailable."));
    const { result } = render();

    await waitFor(() =>
      expect(result.current.mealDbRecommendationsError).toBe(
        "Couldn't load meal suggestions right now."
      )
    );
  });
  ```

  In `"when the search fails"`, after `"reports the error and clears the list"`, add:

  ```js
  test("reports its own message, not the parser's, for a success it cannot read", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(unreadable());

    act(() => result.current.runMealDbSearch("penne"));

    await waitFor(() =>
      expect(result.current.mealDbError).toBe("Couldn't load recipes right now.")
    );
    expect(result.current.mealDbMeals).toEqual([]);
  });

  test("reports its own message, not the server's, for a refusal", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(refusedWith("Meal search unavailable."));

    act(() => result.current.runMealDbSearch("penne"));

    await waitFor(() =>
      expect(result.current.mealDbError).toBe("Couldn't load recipes right now.")
    );
  });
  ```

- [ ] **Step 3: Run them and see four fail.**
      `npx vitest run --root client src/pages/dashboard/views/__tests__/TipsView.test.jsx src/pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx > "$S/t2-red.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 1, four failures, the four "success it cannot read" tests, each showing the
      parser's text. The four refusal tests pass already: they pin today's refusals before the
      change.
- [ ] **Step 4: Read through `readJson`.** In `TipsView.jsx`, after the `savedExerciseBody`
      import, add `import { readJson } from "../../../app/network";`. Make the metadata read:

  ```js
  const data = /** @type {Wire<WgerMetaResponse>} */ (
    await readJson(res, "Couldn't load filter options.")
  );
  ```

  and its catch comment (`:135`):

  ```js
  // The fetch, the refusal thrown above, or readJson for an unreadable
  // answer, rejects with an Error.
  ```

  Make the exercises read:

  ```js
  const data = /** @type {Wire<WgerExercisesResponse>} */ (
    await readJson(res, "Couldn't load exercises right now.")
  );
  ```

  and its catch comment's second line (`:184`):

  ```js
  // the refusal thrown above, and readJson's, are Errors.
  ```

  In `useMealDbSearch.js`, after the `react` import, add
  `import { readJson } from "../../../app/network";`. Make the suggestions read and the search
  read:

  ```js
  const data = /** @type {Wire<MealDbSearchResponse>} */ (
    await readJson(res, "Couldn't load meal suggestions right now.")
  );
  ```

  ```js
  const data = /** @type {Wire<MealDbSearchResponse>} */ (
    await readJson(res, "Couldn't load recipes right now.")
  );
  ```

  and each catch comment (`:90-91`, `:147-148`):

  ```js
  // `err` is fetch's AbortError when the load is superseded, or the Error
  // thrown above or by readJson.
  ```

  Each `if (!res.ok) throw …` stays as it is.

- [ ] **Step 5: Run them again.** Same command as Step 3. Expected: exit 0, every test passing.
- [ ] **Step 6: Check the cast invariant.** `npm run test:scripts > "$S/t2-scripts.txt" 2>&1`.
      Expected: exit 0. "every JSON read in the client is cast" still finds 30 reads: four
      `.json()` reads are now `readJson(` reads, each cast to `Wire<…>`.
- [ ] **Step 7: Commit** "fix(client): the Tips and meal reads show their own message for a
      success they cannot read".
- [ ] **Step 8: Mutate**, one at a time, on the committed tree:
  - one site's `readJson(res, "…")` back to `res.json()`: that site's "success it cannot read"
    test fails. Do this for each of the four sites;
  - one site's `if (!res.ok) { throw … }` deleted: that site's refusal test fails, showing the
    server's message. Do this for the exercises read and the recipe search.

  Restore each with `git checkout -- <file>`.

- [ ] **Step 9: Measure coverage after**, run the gates, push and open the PR.

---

## Task 3: SummaryView's CSS

Spec section 3. **Branch:** `chore/summary-css-ties`.

**Files:**

- Modify: `client/src/pages/dashboard/views/SummaryView.css:64-65`, `:96`, `:181`,
  `:199-221`, `:266`

- [ ] **Step 1: Capture `main`.** Build `main` (`npm -w client run build`) and capture it into
      `$S/t3/shots-main`. Decode `desktop-dash-summary-full-month` and confirm that the dump
      records `border-top-color`, `border-top-width`, `border-top-style` and
      `background-color` for `.overview-card`, `.summary-list-row`, `.hub-card` and a range
      button. If the tool lacks one, add it to its property list and capture again.
- [ ] **Step 2: Run the negative control on `main`.** Append to the end of `theme.css`, in a
      scratch edit:

  ```css
  .summary-view .overview-card {
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(0, 0, 0, 0.6);
  }

  .summary-view .summary-list-row,
  .summary-view .hub-card {
    background: rgba(255, 255, 255, 0.05);
  }
  ```

  These are the tied declarations, now placed after theme's Cards rule. Build, capture into
  `$S/t3/shots-control`, compare with `shots-main`. Expected: differences on those three
  elements. Then `git checkout -- client/src/pages/dashboard/styles/theme.css` and confirm
  `git status` is clean. If the compare reports `identical`, stop: the tool cannot see these
  elements, and the later compare would prove nothing.

- [ ] **Step 3: Edit `SummaryView.css`.**
  - From `.summary-view .overview-card`, delete
    `border: 1px solid rgba(255, 255, 255, 0.12);` and `background: rgba(0, 0, 0, 0.6);`.
  - From `.summary-view .summary-list-row` and `.summary-view .hub-card`, delete
    `background: rgba(255, 255, 255, 0.05);`.
  - Make the two badge rules one:

    ```css
    .summary-view .weather-badge,
    .summary-view .air-quality-badge {
      display: inline-flex;
      align-items: center;
      width: fit-content;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 0.78rem;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
    }
    ```

  - In `.summary-view .summary-range-toggle button`, replace
    `border: 1px solid rgba(255, 255, 255, 0.2);` with:

    ```css
    border-width: 1px;
    border-style: solid;
    ```

  - The header stays: theme.css still sets most of the view's colours.

- [ ] **Step 4: Capture the branch and compare.** Build, capture into `$S/t3/shots-branch`,
      `node capture.mjs compare "$S/t3/shots-main" "$S/t3/shots-branch"`. Expected:
      `identical`, exit 0. Any difference means a declaration was live: restore it, report it,
      and compare again.
- [ ] **Step 5: Search the build.** For each deleted declaration, search
      `client/dist/assets/*.css` in both builds for it as Lightning CSS writes it (for example,
      `background:#0009`). On the branch it must appear only in rules other than SummaryView's.
      Lightning CSS already merged the two badge rules, so the built stylesheet's badge rule
      should be unchanged.
- [ ] **Step 6: Commit** "chore(client): SummaryView leaves the card colours to theme, and one
      badge rule", run the gates, push and open the PR. The PR body lists each change, the
      control's differences, and the compare's result.

---

## Task 4: CaloriesView and PlansView CSS

Spec section 4. **Branch:** `chore/calories-plans-css`.

**Files:**

- Modify: `client/src/pages/dashboard/views/CaloriesView.css:79`, `:81`, `:84-87`, `:93`
- Modify: `client/src/pages/dashboard/views/PlansView.css:82`, `:88-90`, `:101-103`, `:115`,
  `:126`, `:136-138`

- [ ] **Step 1: Confirm the candidates.** Run the controller's `css-overlap.mjs`, generalised to
      take a sheet and a theme prefix, for `CaloriesView.css` against `.dashboard-page .goal-view`
      and `PlansView.css` against `.dashboard-page .plans-view`, into `$S/t4/candidates.txt`.
      Then check each candidate by hand against four conditions, as #511 did:
  - **Top level:** the theme rule is not inside an `@media` block. The one exception is
    `theme.css:474-477`, which sets `filter: none` on narrow screens or reduced motion; the
    top-level rules at `:260-268` set the chart filter everywhere else.
  - **Same element and state:** no `:hover`, `:focus` or `.active` on one side only.
  - **More specific:** each theme selector has one class more, so it wins whatever the order.
  - **Applies wherever the view's rule does:** both views render only through
    `renderActiveDashboardView` (`DashboardPage.jsx:430`, `:458`), inside the signed-in
    `.dashboard-page`.

  The spec's list is the expected result: 5 declarations in Calories and 8 in Plans, plus the
  two pill borders. A candidate that fails a condition stays, and is reported. A declaration the
  scan finds that the spec does not list is checked the same way and reported either way.
  `.goal-view .chart-card`'s `border` and `background` stay whatever the scan says: they tie
  theme's Cards rule and win on order.

- [ ] **Step 2: Add the capture states.** Add to the capture tool, at desktop, tablet and phone:
  - `dash-calories`: `/dashboard/calories` with a dashboard whose calorie entries and progress
    metrics fall on at least three of the last seven days, so both charts draw. Its check
    fails unless `.goal-view .chart-line`, `.goal-view .chart-line-alt` and
    `.goal-view .chart-labels` are present and each line's path has more than one height.
  - `dash-plans-hub`: `/dashboard/plans` with `dash-plans`' dashboard and progression, plus
    saved exercises, without opening a day. Its check fails unless `.hub-card-hint`,
    `.meal-day-type`, `.hub-list`, `.meal-track-pill`, `.tips-status-pill` and
    `.tips-week-list li` are each present under `.plans-view`.

  If an element cannot be drawn from stubbed answers, say which and why in the report; the build
  search in Step 6 still covers its declaration.

- [ ] **Step 3: Capture `main`** into `$S/t4/shots-main`. Decode `desktop-dash-calories` and
      `desktop-dash-plans-hub`, and confirm that the dump records `stroke`, `filter`, `color`,
      `background-color` and the `border-top-*` properties for the elements above. If the tool
      lacks one, add it to its property list and capture again.
- [ ] **Step 4: Edit the sheets.**
  - `CaloriesView.css`: from `.goal-view .chart-line`, delete `stroke: #ffffff;` and
    `filter: drop-shadow(0 6px 12px rgba(255, 255, 255, 0.35));`. Delete the whole
    `.goal-view .chart-line-alt` rule. From `.goal-view .chart-labels`, delete
    `color: #b3b3b3;`.
  - `PlansView.css`:
    - delete `color: #f2f2f2;` from `.hub-card-hint` and from `.meal-day-type`;
    - delete `color: #cecece;` from `.hub-list`;
    - delete the whole `.plans-view .tips-week-list li` rule;
    - in `.meal-track-pill`, delete `color` and `background`, and replace
      `border: 1px solid rgba(255, 255, 255, 0.45);` with `border-width: 1px;` and
      `border-style: solid;`;
    - in `.tips-status-pill`, the same, for its `border: 1px solid rgba(255, 255, 255, 0.35);`.
  - Check each header still describes its file. CaloriesView's already says
    "theme.css recolours the charts".

- [ ] **Step 5: Capture the branch and compare.** Build, capture into `$S/t4/shots-branch`, and
      compare with `shots-main`. Expected: `identical`, exit 0. Any difference means a
      declaration was live: restore it, report it, and compare again.
- [ ] **Step 6: Search the build.** For each deleted declaration, search
      `client/dist/assets/*.css` in both builds for it as Lightning CSS writes it. The view
      sheets build into the lazy `CaloriesView-*.css` and `PlansView-*.css`. On the branch, a
      deleted declaration must appear only in other rules.
- [ ] **Step 7: Commit** "chore(client): the Calories and Plans sheets leave the colours theme
      sets", run the gates, push and open the PR. The PR body lists each deleted declaration
      with the theme rule that overrides it, and the compare's result.

---

## Task 5: Close-out

**Branch:** `docs/follow-ups-close-out`.

- [ ] **Step 1:** This plan's status line becomes `done`, with the date, every PR, `main`'s
      commit, and every departure from the text above. The spec's becomes `applied`, with a
      correction wherever the work found otherwise, and its "Not checked" items are marked
      as checked.
- [ ] **Step 2:** The plan lists what is left for the owner, with the Meal and Tips view sheets
      (owner decision 3) first.
- [ ] **Step 3:** The handoff memory and this effort's memory gain the outcome.
- [ ] **Step 4:** After the merge, delete this plan's local branches with `git branch -d`.
