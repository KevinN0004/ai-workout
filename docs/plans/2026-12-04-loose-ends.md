# The clean-up's loose ends, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-05.**

- **Tasks:** 0 is #504, 1 #505, 2 #506, 3 #507, 4 #508, 5 #509, 6 #510 and 7 #511, all live; main
  is `ee6d90a`. Task 8 is this close-out.
- **Order:** each PR merged alone, in task order, after the owner's word, with `main`'s CI and
  Deploy green before the next. The work ran ahead of the merges: Tasks 1, 2 and 3 were done
  and reviewed before #504 merged, and Task 7 before #510, each brought up to `main` before its
  merge.
- **The router on hand-backs:** confirmed after #505 merged. Neither a `<task-notification>` nor
  a subagent's report has drawn a router note since.

Spec: `docs/specs/2026-12-04-loose-ends-design.md`. Every file, line and figure below was read on
`589d458`, where CI and Deploy were green. The spec's security items are already done (owner
decision 1).

Departures from the text below:

- **Mutations:** Task 2's Step 8 mutates before Step 9 commits. It committed first, as the
  other tasks' steps say, and each mutation ran on the committed tree, confirmed applied with
  `git diff --stat`, then restored. Task 5 also ran a mutation its steps do not ask for: the
  helper's `toBe(200)` as `toBe(201)` fails all three tests in
  `workoutSessionSets.integration.test.js`.
- **Task 1:**
  - A subagent's report, the router's second hand-back form, was found while Task 1 ran. It was
    added to the spec and this plan in #504 (`b2f1ab4`) before that merged, so the text below
    already names both markers.
  - The router tests number 43, not 42. One more row, "a hand-back after a preamble", added at
    the quality review, covers a marker that does not open the prompt. The same review made the
    `<task-notification>` sample real-shaped, and renaming both markers at once then left that
    row green, because the sample held no keyword. It now says "failed" (`6ccbfe7`).
  - ADR 0008 names the helper the checklist checks, `hook-handler.cjs`, "one of the helpers
    that `run-claude-helper.cjs` wraps", and says it is checked directly rather than through
    the wrapper.
- **Task 2:** the `preferredUnits` snippet dropped its
  `@returns {{ heightUnit: string, weightUnit: string }}`. Without it the checker infers the
  literal types, and `App.jsx`'s `SetState<string>` setters fail typecheck. It is restored, with
  a sentence saying why it is wider than inferred.
- **Task 3:** Step 6 assumed a test pinned the input's `max` at 2204.6. None did: the contract
  test checked only that the pound `max` lay inside the server's range, so a mutation of the
  `max` to the kg figure, 1000 lb, survived. `serverBounds.contract.test.jsx` now also checks
  that a tenth of a pound past the `max` (2204.7 lb, 1000.04 kg) is refused.
- **Task 4:**
  - The spec's premise was wrong for wger's `queryMultiValueSchema`: zod 4 reports an empty
    entry at the entry, `["muscle", 0]`. The fold changed one query answer, `muscle: …` to
    `muscle.0: …` for an empty first entry. Step 2's stop condition did not fire, because the old
    `filter(Boolean)` hid the `0`; the implementer stopped at Step 5, and the owner accepted the
    change on 2026-12-04. The spec says so, and two tests pin the answers.
  - `validateSchemaInput` keeps three parameters. The snippet's fourth, `emptyMessage`, could
    never be reached: a failed `safeParse` always carries an issue. `getSchemaValidationMessage`
    keeps it.
  - The builder's `|| emptyMessage` and `toShortError`'s `typeof` guard are gone, since neither
    could fire. No answer changes.
  - The builder reads a new `IssueSource` typedef, which a `ZodError` satisfies, so Step 4's
    fallback cast was not needed. The headers of `requestValidationService.js` and
    `validationMessages.js` now say that bodies go through the pair too.
- **Task 5:** the snippet built the signup request, then fetched the token while it waited. The
  helper keeps the copies' order, token first. The copies' comment explaining that order was
  true of supertest 7.3.1 but not of 7.3.2, the version installed, so it is not carried over.
  In `planSwaps`, `progression` and `stravaConnect`, `PROFILE` sits in the file's constants
  rather than where the local `signUp` was, and each `PROFILE` comment adds that the file's
  assertions are written against it.
- **Task 6:**
  - `repo-invariants.test.mjs`'s check that each `.json()` read is cast found 12 reads after the
    move, under its floor of 35, and would have flagged `readJson`'s own read. It is now "every
    JSON read in the client is cast": a `.json()`, `readJson(` or `requestJson(` call, cast by
    the nearest `@type` in its statement, with only a `.json()` read allowed `ErrorBody`. Two
    reads are left out, `readJson`'s and `requestJson`'s, and the floor is 25 (30 today).
  - Weather and air quality change visibly. With no earlier reading, their card shows the
    error's message, so an unreadable 2xx now reads "Unable to load weather recommendation." or
    "Unable to load air quality." where it showed the parser's text. The spec's premise that
    only the kind mattered was corrected.
  - The Strava disconnect reads no success body, so it uses `throwIfRefused` too. On
    `requestJson` it would have reported a disconnect that happened as failed.
  - One catch comment, not two, said "a body that is not JSON".
  - The cited lines were off by one at most (`events.js:301`, not `:300`).
- **Task 7:**
  - Step 3 names no count. Three rules were left empty: the active range button's, which lost all
    three of its declarations, and the two chart-line rules.
  - Step 2's sessions on several days are a fixture inside the capture script, which answers
    `/api/dashboard` in the browser.
  - The overlap scan's line numbers are low, because it strips comments before counting. The PR
    cites the real lines.

Found while it ran, and left for the owner:

- **`getValidationMessage`** has no production caller. Only `index.js`'s `__testables`
  re-exports it, and no test reads that re-export.
- **Two inline sign-ups:** `stravaSync.integration.test.js` and
  `stravaWebhook.integration.test.js` write the `signUp` sequence inline, with the Jo Vance
  profile, and could call the helper.
- **Ten raw JSON reads** are outside Task 6: `App.jsx`, `useApiClient.js`, `sendLog.js` (two),
  `useOlderLogPages.js`, `useProgression.js`, `useMealDbSearch.js` (two) and `TipsView.jsx`
  (two). Each is cast. Four show `err.message`, so an unreadable 2xx can still put the parser's
  text on screen: both in `TipsView.jsx` and both in `useMealDbSearch.js`.
- **SummaryView.css:**
  - `.overview-card`'s border and background, and the `.summary-list-row` and `.hub-card`
    backgrounds, tie theme's Cards rule and lose only on stylesheet order. If the summary is
    ever loaded lazily they would show. Deleting them takes the same compare, plus a control
    that moves the sheet after theme.
  - The range button's `border` carries a colour theme always overrides. `border-width` and
    `border-style` would say only what is live.
  - The weather and air-quality badge rules are now identical and could be one selector list.
- **The same shape elsewhere:** `CaloriesView.css`'s chart strokes and label colour against
  theme's `.goal-view` rules, and `PlansView.css`'s `.hub-card-hint` colour. Not checked beyond
  specificity.

**Goal:** Close the follow-ups the 2026-12-01 clean-up left for the owner: docs and tooling
drift, copies of one rule, the load cap written as text, a 2xx body the client cannot read, and
the SummaryView colours the theme always overrides.

**Architecture:** Seven PRs and a close-out, one concern each, run one at a time with the
lowest risk first. Tasks 1, 2, 4, 5 and 7 change nothing a visitor sees, and prove it by the same
tests passing, pinned wording, or a screenshot compare. Tasks 3 and 6 change one message and
one failure path, each test-first and mutation-checked.

**Tech Stack:** React 19 + Vite, Express 5 + zod, Vitest with v8 coverage, Playwright, JSDoc type
checking, Prettier, knip.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `589d458`, re-read each cited line before editing it.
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
- **Exact coverage** (Tasks 2, 3, 4 and 6). On the new branch before any change, and again after
  it:

  ```bash
  npm -w client run build > "$S/build.txt" 2>&1; echo "build exit=$?"
  npm run test:coverage -w <client|server> -- --coverage.reporter=json-summary > "$S/<task>-cov-<before|after>.txt" 2>&1; echo "coverage exit=$?"
  ```

  Then print each metric's counts and slack, with that side's floors as `client/vite.config.js`
  and `server/vitest.config.js` set them on `589d458` (client 99.2 / 95.7 / 99.4 / 99.6, server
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

- **Mutations** (Tasks 1, 3, 4 and 6). Each new test is shown to fail on what it guards. Make the
  mutation with the Edit tool on the committed tree, confirm it applied with `git diff --stat`,
  run the one test file, see it fail, then `git checkout -- <file>`. An unapplied mutation and an
  uncaught one both read as "passed" (decision record 0015).
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next task starts. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/loose-ends-plan`, the PR that carries this file.

**Files:**

- Create: `docs/specs/2026-12-04-loose-ends-design.md`
- Create: `docs/plans/2026-12-04-loose-ends.md`
- Modify: `docs/README.md:53` and `:83`

- [ ] **Step 1: Index both.** In `docs/README.md`, after the line for
      `plans/2026-12-01-repo-cleanup.md`, add:

  ```markdown
  - [2026-12-04 — The clean-up's loose ends: docs and tooling, copies of one rule, the load cap, one JSON read, SummaryView's dead colours](plans/2026-12-04-loose-ends.md)
  ```

  and after the line for `specs/2026-12-01-repo-cleanup-design.md`, add:

  ```markdown
  - [2026-12-04 — The clean-up's loose ends](specs/2026-12-04-loose-ends-design.md)
  ```

- [ ] **Step 2: Check.** `npx prettier --check docs` and `npm run test:scripts`, each exit 0.
- [ ] **Step 3: Commit, push and open the PR.**

---

## Task 1: Docs and tooling

Spec section 1. **Branch:** `chore/router-hand-backs`.

**Files:**

- Modify: `scripts/skill-router.mjs:1-6` (header), `:65-68` (the code-review rule), `:205-218`
  (the close handler)
- Test: `scripts/__tests__/skill-router.test.mjs`
- Modify: `docs/adr/0008-knip-and-dead-code.md:21-22`

- [ ] **Step 1: Write the failing tests.** In `scripts/__tests__/skill-router.test.mjs`, add to
      the first `test.each` table, after `["check diff of the branch", "github:code-review"],`:

  ```js
      ["pre-merge review of the swaps branch", "github:code-review"],
  ```

  add to the "prints nothing" table, after the row `["a merge gate, not a review", …]`:

  ```js
      ["a red pre-merge check, not a review", "pre-merge checks are red"],
      [
        "a hand-back that reports a failure",
        "<task-notification>\n<status>completed</status>\nthe build failed with an error\n</task-notification>"
      ],
      [
        "a subagent's hand-back that reports a failure",
        "[Subagent hand-back] The text below is the final report of a subagent this session delegated to.\n  Status: DONE. Step 2 (red): exit 1, \"3 failed | 38 passed (41)\"."
      ],
  ```

  and before the test "prints nothing and exits 0 on input it cannot parse", add:

  ```js
  test("says to carry on when the named skill is not installed", () => {
    // The skills it names live outside the repository, so a fresh clone can lack them.
    const { stdout } = run(JSON.stringify({ prompt: "the page crashes on load" }));

    expect(stdout).toContain("If no skill by that name is available, continue without it.");
  });
  ```

- [ ] **Step 2: Run them and see three fail.**
      `npx vitest run scripts/__tests__/skill-router.test.mjs > "$S/t1-red.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 1, four failures. The red pre-merge row names `github:code-review`, the two
      hand-back rows name `superpowers:systematic-debugging`, and the new test finds no such
      line. The new "pre-merge review" row passes already, since "pre-merge" matches it.
- [ ] **Step 3: Narrow the keyword.** In `scripts/skill-router.mjs`, change the code-review rule
      to:

  ```js
  {
    skill: "github:code-review",
    keywords: ["check diff", "pre-merge review", "review branch"]
  },
  ```

- [ ] **Step 4: Skip hand-backs and add the line.** Replace the body of the `try` in the
      `close` handler with:

  ```js
  const data = JSON.parse(raw);
  const prompt = (data.prompt || "").toLowerCase();

  if (!HAND_BACK_MARKERS.some((marker) => prompt.includes(marker))) {
    for (const { skill, keywords } of RULES) {
      if (keywords.some((kw) => prompt.includes(kw))) {
        process.stdout.write(
          `[SKILL-ROUTER] Your task matches the skill: ${skill}.\n` +
            `You MUST invoke Skill('${skill}') before generating any other response.\n` +
            "If no skill by that name is available, continue without it.\n"
        );
        break;
      }
    }
  }
  ```

  with, after `RULES`:

  ```js
  // A hand-back reaches this hook as a prompt: a background task's carries the
  // <task-notification> tag, a subagent's opens with "[Subagent hand-back]". Its
  // text often says "fail" or "error", but it names no task to route.
  const HAND_BACK_MARKERS = ["<task-notification>", "[subagent hand-back]"];
  ```

  and make the header read:

  ```js
  /**
   * Claude Code's UserPromptSubmit hook, run from .claude/settings.json, which
   * knip cannot see: hence this file's entry in knip.jsonc. Prints a note naming
   * the skill of the first rule in RULES with a keyword in the prompt, unless the
   * prompt is a task's hand-back, and exits 0 even on input it cannot parse.
   */
  ```

- [ ] **Step 5: Run the router tests.** Same command as Step 2. Expected: exit 0, 42 tests: the
      37 on `main`, four new rows and one new test.
- [ ] **Step 6: Fix ADR 0008.** In `docs/adr/0008-knip-and-dead-code.md`, replace
      "They are live; see the Fresh Clone Setup checklist in `CLAUDE.md` that runs them." with:

  ```markdown
  They are live. The Fresh Clone Setup checklist in `CLAUDE.md` runs two of them,
  `scrub-junk-files.cjs` and `skill-router.mjs`, and checks the helper that
  `run-claude-helper.cjs` wraps directly, since the wrapper exits 0 whether the helper is
  there or not.
  ```

- [ ] **Step 7: Commit.** `git add scripts/skill-router.mjs scripts/__tests__/skill-router.test.mjs docs/adr/0008-knip-and-dead-code.md`
      and commit "chore(scripts): skip hand-backs in the skill router, and say how to carry on
      without a skill".
- [ ] **Step 8: Mutate.** On the committed tree, one at a time: change
      `"<task-notification>"` to `"<task-notificatio_>"`; change `"[subagent hand-back]"` to
      `"[subagent hand-bac_]"`; delete the
      `"If no skill…\n"` line (and the `+` before it); change `"pre-merge review"` back to
      `"pre-merge"`. Each must fail the router tests. Restore with
      `git checkout -- scripts/skill-router.mjs`.
- [ ] **Step 9: Gates**, then push and open the PR. After it merges, the controller confirms
      the next real hand-back carries no `[SKILL-ROUTER]` note.

---

## Task 2: The unit mapping and the load step

Spec section 2, first two bullets. **Branch:** `refactor/one-unit-mapping`.

**Files:**

- Modify: `client/src/app/units.js:73-81` (`preferredUnits`) and after `:195` (`weightUnit`)
- Test: `client/src/app/__tests__/units.test.js` (after the `preferredUnits` block, `:420-434`)
- Modify: `client/src/pages/dashboard/settings/SettingsEditForm.jsx:9-16`, `:24`, `:36`
- Modify: `client/src/pages/dashboard/views/SettingsView.jsx:7`, `:83-89`
- Modify: `client/src/app/workoutSession.js:76-77`
- Modify: `client/src/pages/workout/components/SetPanel.jsx:7`, `:11`, `:83`, `:96`

- [ ] **Step 1: Measure client coverage before** (Conventions).
- [ ] **Step 2: Write the failing test.** In `client/src/app/__tests__/units.test.js`, add
      `unitsForSystem` to the import from `../units` and, after the `preferredUnits` block:

  ```js
  describe("unitsForSystem", () => {
    test.each([
      ["imperial", { heightUnit: "ft", weightUnit: "lb" }],
      ["metric", { heightUnit: "cm", weightUnit: "kg" }],
      ["", { heightUnit: "cm", weightUnit: "kg" }]
    ])("%j reads %j", (system, units) => {
      expect(unitsForSystem(system)).toEqual(units);
    });
  });
  ```

- [ ] **Step 3: See it fail.** `npx vitest run --root client src/app/__tests__/units.test.js > "$S/t2-red.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 1, `unitsForSystem is not a function`.
- [ ] **Step 4: Write `unitsForSystem`.** In `client/src/app/units.js`, after `weightUnit`:

  ```js
  /**
   * The height and weight units of `measurementSystem`: ft and lb for the
   * imperial system, cm and kg otherwise. The sign-up, the home flow and
   * Settings all start from them.
   * @param {string} measurementSystem
   * @returns {{ heightUnit: "ft" | "cm", weightUnit: "lb" | "kg" }}
   */
  export const unitsForSystem = (measurementSystem) => ({
    heightUnit: measurementSystem === "imperial" ? "ft" : "cm",
    weightUnit: weightUnit(measurementSystem)
  });
  ```

  and make `preferredUnits` read:

  ```js
  /**
   * The height and weight units the region reads: cm and kg, or ft and lb for the
   * imperial system. The home flow and sign-up both start in them.
   */
  export const preferredUnits = () => unitsForSystem(getPreferredMeasurementSystem());
  ```

- [ ] **Step 5: Use it in Settings.** In `SettingsEditForm.jsx`, delete `unitsFor` and its JSDoc
      (`:9-16`), add `import { unitsForSystem } from "../../../app/units";` after the
      `useConnection` import, change `ReturnType<typeof unitsFor>` in the props JSDoc to
      `ReturnType<typeof unitsForSystem>`, and `const units = unitsFor(measurementSystem);` to
      `const units = unitsForSystem(measurementSystem);`. In `SettingsView.jsx`, add
      `unitsForSystem` to the import from `../../../app/units` and make the memo:

  ```js
  const units = useMemo(() => unitsForSystem(measurementSystem), [measurementSystem]);
  ```

- [ ] **Step 6: Derive the step label.** In `client/src/app/workoutSession.js`, replace the
      comment and constant at `:76-77` with:

  ```js
  /** A load step in the region's unit: 2.5 kg, or 5 lb. SetPanel's labels name it. */
  export const LOAD_STEP = { metric: 2.5, imperial: 5 };
  ```

  In `SetPanel.jsx`, delete `LOAD_STEP_TEXT` (`:11`), import `LOAD_STEP` with the other names
  from `../../../app/workoutSession`, add after `const stepLoadBy = …` (it ends near `:45`):

  ```js
  const stepText = `${LOAD_STEP[system]} ${weightUnit(system)}`;
  ```

  and change both labels to `` `${stepText} lighter` `` and `` `${stepText} heavier` ``.
  `SessionPage.test.jsx:78`, `:100` and `:107` and `e2e/session.spec.js:111` pin the labels
  ("2.5 kg heavier", "5 lb lighter", "5 lb heavier").

- [ ] **Step 7: Run the client suite.** `npm run test -w client > "$S/t2-client.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 0, the earlier count plus 3.
- [ ] **Step 8: Mutate.** On the committed tree: make `unitsForSystem`'s height read
      `"cm"` always (the units test fails); make `stepText` drop the unit (SessionPage fails).
      Restore each.
- [ ] **Step 9: Commit**, measure coverage after, run the gates and the E2E suite (the session
      spec reads the step label), push and open the PR.

---

## Task 3: The load cap from one number

Spec section 3. **Branch:** `fix/load-cap-text`.

**Files:**

- Modify: `client/src/app/exerciseSets.js` (after `fromLoadKg`, `:191-195`; the message, `:229-231`)
- Test: `client/src/app/__tests__/exerciseSets.test.js:223-229`
- Modify: `client/src/pages/dashboard/components/ExerciseCard.jsx:6-13`, `:20-22`, `:93`, `:125`, `:129`
- Modify: `client/src/pages/dashboard/components/DashboardWorkoutModal.jsx:8`, `:150`

- [ ] **Step 1: Measure client coverage before.**
- [ ] **Step 2: Write the failing tests.** In `exerciseSets.test.js`, make the test at `:223`
      read:

  ```js
  test("says the load's limit in pounds under an imperial region", () => {
    const cards = [card("Squat", [{ amount: "5", load: "2300" }])];

    expect(Object.values(toExerciseSets(cards, "imperial").errors)).toEqual([
      "Load is from 0 to 2204.6 lb"
    ]);
  });

  test("takes the limit itself in pounds, and refuses past it", () => {
    const at = [card("Squat", [{ amount: "5", load: "2204.6" }])];
    const past = [card("Squat", [{ amount: "5", load: "2204.7" }])];

    expect(toExerciseSets(at, "imperial").errors).toEqual({});
    expect(Object.values(toExerciseSets(past, "imperial").errors)).toEqual([
      "Load is from 0 to 2204.6 lb"
    ]);
  });

  test.each([
    ["metric", "1000"],
    ["imperial", "2204.6"]
  ])("maxLoadText(%s) is %s", (system, text) => {
    expect(maxLoadText(/** @type {"metric" | "imperial"} */ (system))).toBe(text);
  });
  ```

  and add `maxLoadText` to the file's import from `../exerciseSets`.

- [ ] **Step 3: See them fail.** `npx vitest run --root client src/app/__tests__/exerciseSets.test.js > "$S/t3-red.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 1: the message test reads "2204 lb", and `maxLoadText` is not a function.
      The "takes the limit" case at 2204.6 lb may pass already; that is its guard on the
      boundary, not a failure to chase.
- [ ] **Step 4: Write `maxLoadText` and use it.** In `exerciseSets.js`, after `fromLoadKg`:

  ```js
  /**
   * MAX_LOAD_KG as `system` shows a load: "1000" in kg, or "2204.6" in lb. The
   * save's message and the load input's max both read it.
   * @param {"metric" | "imperial"} system
   */
  export const maxLoadText = (system) => fromLoadKg(MAX_LOAD_KG, system);
  ```

  and make the message:

  ```js
  if (loadKg !== null && (loadKg < 0 || loadKg > MAX_LOAD_KG)) {
    return { error: `Load is from 0 to ${maxLoadText(system)} ${weightUnit(system)}` };
  }
  ```

- [ ] **Step 5: Give `ExerciseCard` the system.** In `ExerciseCard.jsx`, replace the `unitLabel`
      prop with `system`: in the props JSDoc, `unitLabel: string` becomes
      `system: "metric" | "imperial"` (and the sentence that describes `unitLabel` says the
      system names the load unit); the signature takes `system`; add as the component's first
      line `const unitLabel = weightUnit(system);`; and the input's max becomes
      `max={maxLoadText(system)}`. Import `maxLoadText` with the other names from
      `../../../app/exerciseSets`, and add `import { weightUnit } from "../../../app/units";`.
      In `DashboardWorkoutModal.jsx`, pass `system={system}` in place of
      `unitLabel={weightUnit(system)}`, and drop `weightUnit` from its units import if nothing
      else there uses it (lint says so).
- [ ] **Step 6: Run the client suite.** Expected: exit 0. A test that read the input's `max`
      as the number `2204.6` still passes: the DOM attribute is the string "2204.6" either way.
- [ ] **Step 7: Commit**, then **mutate** on the committed tree: make `maxLoadText` return
      `fromLoadKg(MAX_LOAD_KG, "metric")` (the imperial cases fail); make the message drop
      `weightUnit(system)` (the message tests fail). Restore each.
- [ ] **Step 8:** Measure coverage after, run the gates, push and open the PR. The PR body says
      the visible change: "Load is from 0 to 2204 lb" now reads "… 2204.6 lb".

---

## Task 4: The body validators on the pair

Spec section 2, third bullet. **Branch:** `refactor/one-validation-message`.

**Files:**

- Modify: `server/src/services/http/requestValidationService.js:17-49`
- Modify: `server/src/services/http/apiSchemaService.js:308-345` and its imports
- Test: `server/src/services/http/__tests__/requestValidationService.test.js`

- [ ] **Step 1: Start Postgres, measure server coverage before.** Build the client first
      (Conventions): the server's branch figure reads one lower with `client/dist` present.
- [ ] **Step 2: Pin the wordings.** Before changing any code, add to
      `requestValidationService.test.js` (import `getValidationMessage` from
      `../apiSchemaService.js` and `wgerExercisesQuerySchema` from
      `../../../routes/external/validation.js`):

  ```js
  describe("one message builder for bodies, queries and params", () => {
    const issue = (path, message = "Too big") => ({ issues: [{ path, message }] });

    test("a body issue keeps an array index in its path", () => {
      expect(getValidationMessage(issue(["sets", 0, "reps"]))).toBe("sets.0.reps: Too big");
    });

    test("a body issue with no path names the request", () => {
      expect(getValidationMessage(issue([]))).toBe("request: Too big");
    });

    test("a body error with no issue says the body is invalid", () => {
      expect(getValidationMessage(undefined)).toBe("Invalid request body.");
      expect(getValidationMessage({ issues: [] })).toBe("Invalid request body.");
    });

    test("a query error with no issue says the request is invalid", () => {
      expect(getSchemaValidationMessage(undefined, "query")).toBe("Invalid request.");
    });

    test("cuts a message to 240 characters", () => {
      expect(getValidationMessage(issue(["name"], "x".repeat(400)))).toHaveLength(240);
      expect(getSchemaValidationMessage(issue(["name"], "x".repeat(400)), "query")).toHaveLength(
        240
      );
    });

    test("a wger list filter with an empty entry is refused at the filter's own path", () => {
      const { error } = validateSchemaInput(wgerExercisesQuerySchema, { muscle: [""] }, "query");

      expect(error).toBe(PINNED);
    });
  });
  ```

  Before writing `PINNED`, print the current answer:
  `node --input-type=module -e "import { validateSchemaInput } from './server/src/services/http/requestValidationService.js'; import { wgerExercisesQuerySchema } from './server/src/routes/external/validation.js'; console.log(JSON.stringify(validateSchemaInput(wgerExercisesQuerySchema, { muscle: [''] }, 'query').error));"`
  and declare `const PINNED = <that string>;` inside the describe. It must start with
  `muscle:`. If it holds an index (`muscle.0:`), stop and report: the spec's claim that no
  query answer changes is then wrong.

- [ ] **Step 3: Run them on the old code.** `npm run test -w server -- src/services/http/__tests__/requestValidationService.test.js > "$S/t4-pins.txt" 2>&1; echo "exit=$?"`.
      Expected: exit 0. These pin today's answers; they are what the fold must keep.
- [ ] **Step 4: Fold.** In `requestValidationService.js`, make the builder and the parser take
      the empty-issue message, and keep a `0` in a path:

  ```js
  /**
   * The first issue in a zod error as `path: message`, cut to 240 characters. An
   * issue with no path is labelled with `fallbackPath`, and an error with no
   * issue reads `emptyMessage`. An array index stays in the path, as `sets.0`.
   *
   * @param {{ issues?: Array<{ path?: PropertyKey[], message?: string }> } | null | undefined} error
   * @param {string} [fallbackPath]
   * @param {string} [emptyMessage]
   */
  export const getSchemaValidationMessage = (
    error,
    fallbackPath = "request",
    emptyMessage = "Invalid request."
  ) => {
    const issue = error?.issues?.[0];
    if (!issue) return emptyMessage;
    const pathParts = Array.isArray(issue.path) ? issue.path.filter((part) => part !== "") : [];
    const path = pathParts.length ? pathParts.join(".") : fallbackPath;
    return toShortError(`${path}: ${issue.message}`) || emptyMessage;
  };

  /**
   * Parses `input` with `schema`, in zod 3's wording (validationMessages.js).
   * Returns `{ data, error: "" }` on success, and `{ data: null, error }` with
   * the first issue's message on failure.
   *
   * @template {import("zod").ZodType} Schema
   * @param {Schema} schema
   * @param {unknown} input
   * @param {string} [fallbackPath]
   * @param {string} [emptyMessage]
   */
  export const validateSchemaInput = (schema, input, fallbackPath = "request", emptyMessage) => {
    const result = schema.safeParse(input, { error: validationMessage });
    if (result.success) return { data: result.data, error: "" };
    return {
      data: null,
      error: getSchemaValidationMessage(result.error, fallbackPath, emptyMessage)
    };
  };
  ```

  In `apiSchemaService.js`, import `getSchemaValidationMessage` and `validateSchemaInput` from
  `./requestValidationService.js`, and replace `getValidationMessage` and `validateBody`:

  ```js
  /**
   * The first issue in a zod error as `path: message`, cut to 240 characters. The
   * path is "request" when the issue names none.
   * @param {{ issues?: Array<{ path?: PropertyKey[], message?: string }> } | null | undefined} error
   */
  export const getValidationMessage = (error) =>
    getSchemaValidationMessage(error, "request", BODY_INVALID);

  /**
   * Parses `req.body` with `schema`, in zod 3's wording (validationMessages.js),
   * and returns the parsed data. On failure it answers 400 with the first issue
   * and returns null, so a route must return as soon as this returns null.
   * @template {import("zod").ZodType} S
   * @param {BodyRequest} req
   * @param {JsonResponse} res
   * @param {S} schema
   * @returns {import("zod").output<S> | null}
   */
  export const validateBody = (req, res, schema) => {
    const { data, error } = validateSchemaInput(schema, req.body || {}, "request", BODY_INVALID);
    if (!error) return data;
    res.status(400).json({ error });
    return null;
  };
  ```

  with `// The message for a body error that names no issue.` and
  `const BODY_INVALID = "Invalid request body.";` above `getValidationMessage`. Drop the
  `validationMessage` import from `apiSchemaService.js` if nothing else there uses it (lint
  says so). If the checker rejects `getSchemaValidationMessage`'s widened `error` type at a
  caller, keep `import("zod").ZodError | undefined` and give `getValidationMessage` the cast it
  needs instead; do not add a pragma.

- [ ] **Step 5: Run the whole server suite.** Expected: exit 0. The pins from Step 2 pass, and
      `workoutSessionBodySchema.test.js:136` (`exerciseSets.0.sets.0: …`) still passes.
- [ ] **Step 6: Commit**, then **mutate** on the committed tree: change the filter back to
      `filter(Boolean)` (the index pin and `workoutSessionBodySchema.test.js:136` fail); change
      `BODY_INVALID` to `"Invalid request."` (the empty-issue pin fails). Restore each.
- [ ] **Step 7:** Measure coverage after, run the gates, push and open the PR. The PR body
      names the one departure: a path part that is the empty string is now dropped for bodies
      too, which no schema here can produce.

---

## Task 5: One `signUp` helper

Spec section 2, last bullet. **Branch:** `test/one-sign-up`.

**Files:**

- Create: `server/src/__tests__/signUp.js`
- Modify, each deleting its local `signUp` and its JSDoc: `server/src/routes/dashboard/write/__tests__/mealLogs.integration.test.js:18`,
  `progressMetrics.integration.test.js:16`, `savedExercises.integration.test.js:16`,
  `userWrites.integration.test.js:23`, `workoutSessions.integration.test.js:19`,
  `workoutSessionSets.integration.test.js:17` (all in that folder),
  `server/src/routes/dashboard/__tests__/collectionReads.integration.test.js:16`,
  `planSwaps.integration.test.js:51`, `progression.integration.test.js:56` (that folder), and
  `server/src/routes/integrations/__tests__/stravaConnect.integration.test.js:64`

- [ ] **Step 1: Start Postgres.**
- [ ] **Step 2: Write the helper.** `server/src/__tests__/signUp.js`:

  ```js
  // Signs a supertest agent up for the server's integration tests, as the
  // profile each test picks, and hands back the CSRF token for its writes.
  import { expect } from "vitest";
  import { getCsrf } from "./csrf.js";

  /**
   * Signs `agent` up as `email` with `profile`, expects the 200, and returns the
   * CSRF token read after it. Written without a branch, because this file counts
   * toward the server's coverage although only tests call it.
   * @param {ReturnType<typeof import("supertest").agent>} agent
   * @param {string} email
   * @param {Record<string, unknown>} profile
   */
  export const signUp = async (agent, email, profile) => {
    const response = await agent
      .post("/api/auth/signup")
      .set("X-CSRF-Token", await getCsrf(agent))
      .send({ email, password: "StrongPass123!", profile });
    expect(response.status).toBe(200);
    return getCsrf(agent);
  };
  ```

- [ ] **Step 3: Move each test onto it.** In each of the ten files: cut the `profile: { … }`
      object out of the local `signUp` into a module constant `const PROFILE = { … };` placed
      where the local `signUp` was, with the comment `// The profile this file's accounts sign
up with.`; delete the local `signUp` and its JSDoc; import
      `import { signUp } from "<relative path>/__tests__/signUp.js";` beside the existing
      `getCsrf` import; and change every call `signUp(agent, email)` to
      `signUp(agent, email, PROFILE)`. Keep `planSwaps.integration.test.js`'s `age: AGE`.
      Remove the file's `getCsrf` import only if nothing else in it calls `getCsrf` (lint says
      so). The six profiles stay as they are: they are what each file's assertions were written
      against.
- [ ] **Step 4: Run the server suite.** Expected: exit 0, the same count as on `main`.
- [ ] **Step 5: Check no copy is left.**
      `grep -rn "const signUp = async (agent, email)" server/src > "$S/t5-left.txt"; echo "found exit=$?"`.
      Expected: exit 1 (nothing found).
- [ ] **Step 6: Commit**, run the gates, push and open the PR.

---

## Task 6: One JSON read

Spec section 4. **Branch:** `fix/one-json-read`.

**Files:**

- Modify: `client/src/app/network.js:63-80`
- Test: `client/src/app/__tests__/network.test.js:137-175`
- Modify: `client/src/app/events.js` at `:300-305`, `:442-446`, `:463-467`, `:719-723`,
  `:755-759`, `:791-794`, `:818-821`, `:924-928`, `:953-957`, `:980-984`, `:1010-1014`
- Modify: `client/src/app/hooks/useDashboardData.js:8`, `:191-195`, `:260-264`, `:385-389`
- Test: `client/src/app/__tests__/events.test.js`, `client/src/app/__tests__/events.handlers.test.js`,
  `client/src/app/hooks/__tests__/useDashboardData.test.jsx`

- [ ] **Step 1: Measure client coverage before.**
- [ ] **Step 2: Write the failing helper tests.** In `network.test.js`, import `readJson` and
      `throwIfRefused` with `requestJson`, and add after the `requestJson` block:

  ```js
  describe("readJson", () => {
    test("returns a success's parsed body", async () => {
      await expect(readJson(answer(true, { done: 1 }), "Try again.")).resolves.toEqual({ done: 1 });
    });

    test("throws the fallback, not the parser's text, when a success's body cannot be read", async () => {
      const page = answer(true, new SyntaxError("Unexpected token '<'"));

      await expect(readJson(page, "Try again.")).rejects.toThrow(/^Try again\.$/);
    });

    test("throws the server's message for a refusal", async () => {
      await expect(
        readJson(answer(false, { error: "No such plan." }), "Try again.")
      ).rejects.toThrow("No such plan.");
    });
  });

  describe("throwIfRefused", () => {
    test("lets a success through without reading its body", async () => {
      const json = vi.fn();

      await expect(throwIfRefused({ ok: true, json }, "Try again.")).resolves.toBeUndefined();
      expect(json).not.toHaveBeenCalled();
    });

    test("throws the fallback when the refusal says nothing it can read", async () => {
      await expect(
        throwIfRefused(answer(false, new SyntaxError("bad json")), "Try again.")
      ).rejects.toThrow("Try again.");
    });
  });
  ```

  and inside the `requestJson` block:

  ```js
  test("throws the fallback when a success's body cannot be read", async () => {
    const apiFetch = vi
      .fn()
      .mockResolvedValue(answer(true, new SyntaxError("Unexpected token '<'")));

    await expect(requestJson(apiFetch, "/api/x", undefined, "Try again.")).rejects.toThrow(
      "Try again."
    );
  });
  ```

- [ ] **Step 3: See them fail.** Expected: `readJson` and `throwIfRefused` are not functions,
      and `requestJson` resolves `{}` instead of throwing.
- [ ] **Step 4: Write the helpers.** In `network.js`, replace `requestJson` and its JSDoc with:

  ```js
  /**
   * Throws an Error with the server's message, or `fallback` when the refusal says
   * nothing it can read, unless `response` succeeded. Reads no body on a success.
   * @param {{ ok: boolean, json: () => Promise<unknown> }} response
   * @param {string} fallback
   * @returns {Promise<void>}
   */
  export const throwIfRefused = async (response, fallback) => {
    if (response.ok) return;
    const data = /** @type {ErrorBody} */ (await response.json().catch(() => ({})));
    throw new Error(data?.error || fallback);
  };

  /**
   * The parsed body of a successful `response`. A refusal throws as
   * throwIfRefused does, and a success whose body is not JSON, a proxy's HTML
   * page for one, throws `fallback` rather than the parser's own text. The read
   * is typed unknown; each caller casts it to its route's answer.
   * @param {{ ok: boolean, json: () => Promise<unknown> }} response
   * @param {string} fallback
   * @returns {Promise<unknown>}
   */
  export const readJson = async (response, fallback) => {
    await throwIfRefused(response, fallback);
    try {
      return await response.json();
    } catch {
      throw new Error(fallback);
    }
  };

  /**
   * The parsed answer to `apiFetch(path, options)`, read by readJson. The swap,
   * Strava and progression-answer requests share it.
   * @param {ApiFetch} apiFetch
   * @param {string} path
   * @param {RequestInit | undefined} options
   * @param {string} fallback
   * @returns {Promise<unknown>}
   */
  export const requestJson = async (apiFetch, path, options, fallback) =>
    readJson(await apiFetch(path, options), fallback);
  ```

- [ ] **Step 5: Run `network.test.js`.** Expected: exit 0.
- [ ] **Step 6: Write each site's failing test.** For each site below, find the handler's
      existing refusal test that answers `ok: false` with a `json` that throws `"not json"`,
      copy it next to itself, rename it "shows <message> when a success's body cannot be read",
      flip `ok: false` to `ok: true`, make the `json` throw
      `new SyntaxError("Unexpected token '<'")`, and assert the message below where the
      original asserts its own. Where a handler has no such refusal test, write one from its
      nearest success test the same way.

  | Site                      | Handler                 | The message shown                           |
  | ------------------------- | ----------------------- | ------------------------------------------- |
  | `events.js:300`           | `onSubmit` (generate)   | "Something went wrong."                     |
  | `events.js:442`           | `onAuthSubmit`, sign-up | "Unable to create account."                 |
  | `events.js:463`           | `onAuthSubmit`, sign-in | "Unable to authenticate."                   |
  | `events.js:719`           | `submitGoals`           | "Unable to save goals."                     |
  | `events.js:755`           | `submitProfile`         | "Unable to save profile."                   |
  | `events.js:924`           | `submitProgressMetric`  | "Unable to save progress metric."           |
  | `events.js:953`           | `saveExerciseToPlan`    | "Unable to save exercise."                  |
  | `events.js:980`           | `removeSavedExercise`   | "Unable to remove saved exercise."          |
  | `events.js:1010`          | `deleteImportedWorkout` | "Unable to delete that workout."            |
  | `useDashboardData.js:191` | weather                 | the error kind the refusal shows, unchanged |
  | `useDashboardData.js:260` | air quality             | the error kind the refusal shows, unchanged |
  | `useDashboardData.js:385` | dashboard               | "Unable to load dashboard." (no cache)      |

  `changePassword` (`:791`) and `deleteAccount` (`:818`) read no success body: their test is
  that a 2xx whose `json` throws still succeeds (`{ ok: true }` for the password, and the
  delete proceeds), which must pass before and after.

- [ ] **Step 7: See the new tests fail.** Run the three test files. Expected: the ten message
      rows fail with the parser's text ("Unexpected token '<'"); the weather and air-quality
      rows and the two `throwIfRefused` sites pass already, as guards.
- [ ] **Step 8: Switch the sites.** Import `readJson` and `throwIfRefused` from `./network` in
      `events.js` and from `../network` in `useDashboardData.js` (beside `fetchWithTimeout`). At
      each of the twelve reading sites, replace

  ```js
  if (!res.ok) {
    const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
    throw new Error(payload?.error || "<message>");
  }
  const data = /** @type {Wire<X>} */ (await res.json());
  ```

  with

  ```js
  const data = /** @type {Wire<X>} */ (await readJson(res, "<message>"));
  ```

  keeping each site's own `<message>` and `X`. At `changePassword` and `deleteAccount`,
  replace the `if (!res.ok) { … }` block with `await throwIfRefused(res, "<message>");`. Fix the
  two catch comments that say "a body that is not JSON" is thrown as is: it is now the
  fallback. Remove the `ErrorBody` typedef import from either file if nothing else uses it
  (typecheck and lint say so).

- [ ] **Step 9: Run the client suite.** Expected: exit 0. Every existing "not json" test is a
      refusal and passes unchanged.
- [ ] **Step 10: Commit**, then **mutate** on the committed tree: make `readJson`'s catch
      rethrow the parser's error (the helper and site tests fail); make `throwIfRefused` return
      early for every response (the refusal tests fail). Restore each.
- [ ] **Step 11:** Measure coverage after, run the gates and the E2E suite, push and open the PR.
      The PR body names the visible change: a 2xx with an unreadable body shows the request's
      fallback message instead of the parser's text, and swaps, Strava and progression stop on
      it instead of carrying on with `{}`.

---

## Task 7: The SummaryView colours the theme overrides

Spec section 5. **Branch:** `chore/drop-dead-summary-colours`.

**Files:**

- Modify: `client/src/pages/dashboard/views/SummaryView.css`

- [ ] **Step 1: List the candidates.** Run the scan the spec describes (the controller's
      `css-overlap.mjs`, which matches each SummaryView selector and colour property against
      theme.css's `.dashboard-page .summary-view` rules) and record its 19 lines in
      `$S/t7-candidates.txt`. For each, open the theme rule it names and confirm it is not inside
      an `@media` block or a state (`:hover`, `.active` on a different element): a candidate whose
      overriding rule is conditional is dropped from the list and reported.
- [ ] **Step 2: Capture `main`.** Build `main`
      (`npm -w client run build`), and with `capture.mjs` (the phase-4 plan's Tools section, with
      the AQI states the clean-up's Task 2 added) capture the dashboard states that show these
      rules: the summary with the weather answer stubbed (`/api/weather/recommendation`, a forecast
      with at least two rows) and the air-quality answer stubbed, the range toggle on each of its
      ranges, and the chart drawn from a dashboard with sessions on several days. Add those
      states to the capture script if it lacks them, desktop and phone width.
- [ ] **Step 3: Delete the declarations.** Delete each confirmed declaration from
      `SummaryView.css`. A rule left empty goes too. Leave any comment that described a deleted
      colour only if it still describes something; otherwise delete it.
- [ ] **Step 4: Capture the branch and compare.** Build, capture, and
      `node capture.mjs compare <main-dir> <branch-dir>`. Expected: 0 differences in pixels and
      in computed styles. Any difference means a declaration was not dead: restore it, report it,
      and compare again.
- [ ] **Step 5: Search the build.** For each deleted value, search `client/dist/assets/*.css` for
      one declaration of it as Lightning CSS writes it (it shortens colours: `#ffffff` becomes
      `#fff`): it must appear only where another rule still uses it.
- [ ] **Step 6: Commit**, run the gates, push and open the PR. The PR body lists each deleted
      declaration with the theme rule that overrode it, and the compare's result.

---

## Task 8: Close-out

**Branch:** `docs/loose-ends-close-out`.

- [ ] **Step 1:** This plan's status line becomes `done`, with the date, every PR, `main`'s
      commit, and every departure from the text above; the spec's becomes `applied`, with a
      correction wherever the work found otherwise.
- [ ] **Step 2:** The handoff memory and the clean-up memory gain the outcome.
- [ ] **Step 3:** After the merge, delete this plan's local branches with `git branch -d`.
