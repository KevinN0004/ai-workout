# Review follow-ups, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the four items the reviews of `docs/plans/2026-11-29-inspection-follow-ups.md`
left open:

- MealView's second Escape handler;
- the progression routes' full dashboard read;
- a leftover same-day Strava strength import that nothing removes;
- Dependabot PR #418.

**Architecture:** Three independent test-first PRs (Tasks 1 to 3), then one dependency PR gated
on the owner (Task 4). None needs an owner decision: each follows a rule the owner already set
or a fix already made elsewhere.

**Tech Stack:** React 19 + Vite, Express 5, Prisma 7 on Postgres, Vitest with v8 coverage,
Playwright, JSDoc type checking, gh CLI.

**Status: done, 2026-11-30.** Task 1 is #485, Task 2 #486 and Task 3 #487. Task 4 is PR
483, Dependabot's replacement for #418, with 24 updates; it was rebased and merged with
server coverage above every floor under coverage-v8 5.1.2. The pound constant, #482, merged
first. Every file, line and figure below was read or measured on `27f7a20`, before any of
them.

Task 3 also removes an import that Strava edits into a strength activity on an app-workout
day: it saves the edit first, so the row reaches the day `removeImportsOn` matches. After
#483, locally:

- every gate and all 52 E2E tests passed under Playwright 1.65.1;
- the main chunk measured 482.59 kB, up from 473.00 kB;
- `npm ci` failed while VS Code held a native ESLint resolver binary open, and `npm install`
  repaired the tree.

---

## What the research found

| #   | Item                             | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Cost of leaving it                                                                                         |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1   | MealView's second Escape handler | `MealView.jsx:177-187` adds a `window` keydown listener that closes the meal details. Its own comment calls it a second copy of `ModalPortal`'s. `MealDetailsModal.jsx:23` renders the dialog through `ModalPortal`, whose `useCloseOnEscape` listens on `document`. The tests dispatch on `window` (`MealView.test.jsx:597`, `:606`, `:651`) and spy on `window` (`:624-625`), so they test only the copy. This is the same shape #479 fixed in PlansView.                          | A mutation of the real handler survives the suite.                                                         |
| 2   | Progression's dashboard read     | `loadWeek` (`registerProgressionRoutes.js:100-115`) runs `findUserWithDashboard`, the read of seven collections, only for `dashboard.plans[0]` and `profile.notes`. Each PUT or DELETE answer calls `loadWeek` twice (`:158` and `:173`). Measured locally on an account with 500 workouts of 12 sets, 800 meals, 400 metrics, 1,000 calorie entries and 200 plans: the full read takes **46 ms** median and maps about **1.5 MB**. The two queries that replace it take **0.6 ms**. | About 46 ms and 1.5 MB per GET, double that per answer. More on Neon, where the rows cross the network.    |
| 3   | A leftover strength import       | #480 removes a same-day strength import when an app workout is saved, best-effort. If that removal fails, the import stays. `decideImport` (`stravaImport.js:16-21`) returns `"update"` for any existing import before it checks for an app workout that day, so no later sync removes it. `decideImport`'s test still pins `"update"` for an existing strength import on an app-workout day (`stravaImport.test.js:24-35`), the rule the owner reversed.                            | Rare: it needs a database error in the removal. The duplicate then stays until the next app save that day. |
| 4   | Dependabot #418                  | 20 minor and patch bumps: vitest and coverage-v8 5.0.5 to 5.1.1, Prettier 3.9.10 to 3.10.1, Playwright 1.64.1 to 1.65.1, knip 6.42.1 to 6.47.0, vite 8.3.5 to 8.3.8, Sentry 11.9.0 to 11.16.0, argon2 0.45.1 to 0.45.2, and others. Its CI ran before at least 18 merges, and the branch is behind `main` (merge state BLOCKED).                                                                                                                                                     | Updates wait, and the PR's green checks no longer prove anything.                                          |

**Item 4 was measured locally on `27f7a20`.** The Dependabot branch was merged into it in a
temporary worktree with no conflict, then:

- `npm ci` and `prisma generate` ran.
- format:check passed: Prettier 3.10.1 reformats nothing.
- lint passed with 0 warnings, and knip, typecheck and build passed; `index-*.js` is 473.11 kB.
- test:scripts passed: 211.
- Client coverage passed: 3,705 tests, statements 6473/6520, branches 4250/4436, functions
  1482/1489, lines 5793/5811. Every floor is met.
- argon2, the one native package bumped, hashes.
- Prettier 3.10.1 rewrites number literals exactly as CLAUDE.md describes for 3.9.10:
  `93.80` becomes `93.8`, `5.` becomes `5`, `99.0` stays, and CSS `99.0%` becomes `99%`.

**Not checked:**

- The server tests and server coverage under the new vitest and coverage-v8. They need
  `server/.env`, which this work may not read, so CI is the check.
- E2E under Playwright 1.65.1. Its browsers were not installed in the worktree.

**Not verified:** whether Strava is live in production. Memory records it as off until the owner
registers the app and sets the five `STRAVA_*` settings. If it is off, no production account
holds a leftover strength import today, so Task 3 needs no one-off clean-up.

---

## Conventions for every task

These are the same as in `docs/plans/2026-11-29-inspection-follow-ups.md`.

- **Branch:** branch from `origin/main`, one PR per task. Start every command with
  `cd "D:/ai-workout"`.
- **Test first:** write the test, watch it fail for the stated reason, then write the code.
- **Mutations:** after each change goes green, apply each listed mutation, confirm it applied,
  and confirm a test fails. Write the runner with the Write tool into the scratchpad.
- **Gates:**
  - format:check, lint, knip, typecheck, build and test:scripts;
  - `test:coverage` with `--coverage.reporter=json-summary` for each side touched, the server
    measured with `client/dist` on disk;
  - E2E for a client change.
- **E2E timing:** at least 16 minutes apart. The local API limiter's counts persist in Redis, and
  a run within 15 minutes of another fails at sign-up with "Unable to initialize security token".
- **Coverage:** floors are unchanged. Server function slack has been under 0.5, so every new
  function and branch is covered.
- **Commits:** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. PR bodies end with the
  claude-flow line.

---

### Task 1: One Escape handler for the meal details

**Files:**

- Modify: `client/src/pages/dashboard/views/MealView.jsx:177-187`
- Test: `client/src/pages/dashboard/views/__tests__/MealView.test.jsx:592-655`

- [ ] **Step 1: Point the Escape tests at document**

Change every `fireEvent.keyDown(window, …)` in `MealView.test.jsx` to `fireEvent.keyDown(document, …)`.
That is lines 597, 606 and 651.

In "removes the very listener it added, rather than a fresh reference" (`:618-640`), spy on
`document` and keep only the bubbling listener. `useFocusTrap` also adds a capturing `keydown`
on `document` (`useFocusTrap.js:104`, with `true`), and #479 found that taking the last
`keydown` picks the focus trap's listener instead.

```js
test("ModalPortal's Escape listener is removed when the details close, by the same reference", async () => {
  // The focus trap adds its own capturing keydown on document, so only the
  // bubbling one, useCloseOnEscape's, is followed. ModalPortal.test.jsx's
  // "stops listening once unmounted" checks the same teardown by behaviour.
  const added = vi.spyOn(document, "addEventListener");
  const removed = vi.spyOn(document, "removeEventListener");
  /** @param {import("vitest").MockInstance} spy */
  const escapeFns = (spy) =>
    spy.mock.calls
      .filter(([type, , options]) => type === "keydown" && !options)
      .map(([, fn]) => fn);

  richMeal();
  renderView();
  const dialog = await openMeal();
  const listener = escapeFns(added).at(-1);
  expect(listener).toBeTypeOf("function");

  fireEvent.click(within(dialog).getByLabelText("Close"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  expect(escapeFns(removed)).toContain(listener);
});
```

- [ ] **Step 2: Run the file**

Run: `npm run test -w client -- src/pages/dashboard/views/__tests__/MealView.test.jsx`
Expected: PASS. Both handlers are still present, and Escape now reaches the modal's.

- [ ] **Step 3: Remove the second copy**

Delete the comment and the `useEffect` at `MealView.jsx:177-187`. `useEffect` stays imported,
because `MealView` uses it again at `:192`.

- [ ] **Step 4: Run the file again**

Expected: PASS. If "Escape closes it" fails, stop and investigate; do not restore the copy.

- [ ] **Step 5: Mutations**

Each must be caught:

- `useCloseOnEscape(open, onClose)` removed from `client/src/components/ModalPortal.jsx`. This one
  survives with the copy present and must be caught without it.
- `useCloseOnEscape`'s cleanup removing a different function, for example
  `(event) => closeOnEscape(event)`.

- [ ] **Step 6: Gates, commit and PR**

Commit message: `refactor(client): the meal details close on Escape through ModalPortal alone`.

---

### Task 2: Progression reads only what it uses

**Files:**

- Modify: `server/src/repositories/generatedPlanRepository.js` (add `findNewestPlan`)
- Modify: `server/src/routes/dashboard/registerProgressionRoutes.js:28-118`, `:145-178`
- Modify: `server/src/index.js` (the repository line near `:376`, and the deps object)
- Test: `server/src/repositories/__tests__/generatedPlanRepository.test.js`
- Test: `server/src/routes/dashboard/__tests__/progressionRoutes.test.js`

- [ ] **Step 1: Write the repository tests**

Use the test file's existing user helper and cleanup.

```js
describe("findNewestPlan", () => {
  // The progression routes read only the newest plan, in the order the dashboard
  // read gives plans (GENERATED_PLAN_ORDER).
  test("is the user's newest plan, mapped as the dashboard maps it", async () => {
    const user = await createUser("newest-plan@example.com");
    await prisma.generatedPlan.create({
      data: { userId: user.id, planText: "old", createdAt: new Date("2026-11-01T10:00:00Z") }
    });
    await prisma.generatedPlan.create({
      data: { userId: user.id, planText: "new", createdAt: new Date("2026-11-02T10:00:00Z") }
    });

    const plan = await findNewestPlan({ userId: user.id });

    expect(plan?.plan).toBe("new");
    expect(plan).toHaveProperty("payload");
  });

  test("is null for a user with no plan, and for an unknown user", async () => {
    const user = await createUser("no-plan@example.com");
    expect(await findNewestPlan({ userId: user.id })).toBeNull();
    expect(await findNewestPlan({ userId: "nobody" })).toBeNull();
  });

  test("never returns another user's plan", async () => {
    const [a, b] = await Promise.all([
      createUser("plan-a@example.com"),
      createUser("plan-b@example.com")
    ]);
    await prisma.generatedPlan.create({ data: { userId: b.id, planText: "b's" } });
    expect(await findNewestPlan({ userId: a.id })).toBeNull();
  });
});
```

Run it and watch it fail: `findNewestPlan is not a function`.

- [ ] **Step 2: Add findNewestPlan**

In `generatedPlanRepository.js`, inside the factory, add the following and include it in the
returned object. Also update the factory's `/** */` summary.

```js
/**
 * The user's newest plan, mapped as the dashboard read maps it, or null when the
 * user or any plan is missing. The progression routes read this one plan only.
 * @param {{ userId: string }} args
 */
const findNewestPlan = async ({ userId }) => {
  const userPk = await getUserPk(prisma, userId);
  if (!userPk) return null;
  const row = await prisma.generatedPlan.findFirst({
    where: { userId: userPk },
    orderBy: GENERATED_PLAN_ORDER
  });
  return row ? mapGeneratedPlan(row) : null;
};
```

Run the repository tests; expect PASS.

- [ ] **Step 3: Write the route tests**

In `progressionRoutes.test.js`, replace `buildApp`'s `findUserWithDashboard` and
`mapDbDocToUser` defaults with:

```js
    findUserRow: async () => null,
    findNewestPlan: async () => null,
```

Adapt the existing tests to match:

- the "user row gone" tests get `findUserRow` returning null;
- the "week is built from listProgressionHistory's sessions" test gets
  `findUserRow: async () => /** @type {any} */ ({ profile: { notes: "" } })`. Its getter spy on
  `dashboard.workoutSessions` has no dashboard to watch any more, so delete it, and keep the
  `toHaveBeenCalledWith({ userId: "u-1", since: "2026-10-12" })` assertion.

Then add:

```js
// An answer reads the plan, the profile and the sessions once, and only the
// week's answers again after it saves.
test("an answer reads its inputs once and the week's answers twice", async () => {
  const findNewestPlan = vi.fn(async () => planWithLift);
  const findUserRow = vi.fn(async () => /** @type {any} */ ({ profile: { notes: "" } }));
  const listProgressionHistory = vi.fn(async () => []);
  const listWeekDecisions = vi.fn(async () => ({}));
  const app = buildApp({ findUserRow, findNewestPlan, listProgressionHistory, listWeekDecisions });

  await request(app).delete("/api/dashboard/progression/2026-11-09/week");

  expect(findNewestPlan).toHaveBeenCalledTimes(1);
  expect(findUserRow).toHaveBeenCalledTimes(1);
  expect(listProgressionHistory).toHaveBeenCalledTimes(1);
  expect(listWeekDecisions).toHaveBeenCalledTimes(2);
});
```

`planWithLift` is a saved plan whose payload has one day and one prescription, so the week is
not null. Build it the way the file or `progression.test.js` already builds one. Pin the clock
to 2026-11-11, as the file's other tests do, so 2026-11-09 is this week's Monday. Run and
watch the tests fail.

- [ ] **Step 4: Use the lean inputs in the route**

In `registerProgressionRoutes.js`:

- In the deps typedef, replace `findUserWithDashboard` and `mapDbDocToUser`, and the
  `MappedUser`/`LoadedUser` typedefs if nothing else uses them, with:

  ```js
   * @property {ReturnType<typeof import("../../repositories/userReadRepository.js").createUserReadRepository>["findUserRow"]} findUserRow
   * @property {ReturnType<typeof import("../../repositories/generatedPlanRepository.js").createGeneratedPlanRepository>["findNewestPlan"]} findNewestPlan
  ```

  Then update the destructured deps and the `registerProgressionRoutes` summary.

- Replace `loadWeek` with:

```js
// What the week of `today` is built from, apart from its answers: the profile
// note, the newest plan and the sessions listProgressionHistory reads. Undefined
// when the user row is gone.
/**
 * @param {string} userId
 * @param {string} today
 */
const loadInputs = async (userId, today) => {
  const [user, plan, sessions] = await Promise.all([
    findUserRow(userId),
    findNewestPlan({ userId }),
    listProgressionHistory({ userId, since: recentWindowStart(today) })
  ]);
  if (!user) return undefined;
  return { plan, sessions, notes: user.profile.notes };
};

// The week from its inputs and its current answers, or null when the plan has
// no saved structure.
/**
 * @param {NonNullable<Awaited<ReturnType<typeof loadInputs>>>} inputs
 * @param {string} userId
 * @param {string} today
 */
const weekFrom = async (inputs, userId, today) =>
  buildProgression({
    plan: inputs.plan,
    sessions: inputs.sessions,
    decisions: await listWeekDecisions({ userId, weekStart: weekStartOf(today) }),
    today,
    notes: inputs.notes
  });
```

- **GET:** call `loadInputs`. If it returns undefined, answer 404 `NO_USER`. Otherwise answer
  `{ progression: await weekFrom(inputs, userId, today) }`.
- **`answer`:** call `loadInputs(userId, weekStart)` once and keep it. Build the first week with
  `weekFrom(inputs, …)`. After the save or removal, answer with
  `weekFrom(inputs, userId, weekStart)`; only the answers changed.

`profile.notes` comes from `findUserRow`'s `profile`, the same `toJsonObject(row.profile)` the
dashboard read gives. The plan is `mapGeneratedPlan` of the newest row, in the dashboard read's
own order.

- [ ] **Step 5: Wire it**

In `index.js`:

- take `findNewestPlan` from `createGeneratedPlanRepository` (near `:376`);
- add it, and `findUserRow` if it is not already there, to the deps object the dashboard routes
  get.

Run `npm run test -w server`; expect all to pass. `progression.integration.test.js` exercises the
route against Postgres.

- [ ] **Step 6: Mutations**

Each must be caught:

- `orderBy` dropped from `findNewestPlan`;
- the `if (!user) return undefined;` line removed;
- `answer` calling `loadInputs` again after it saves;
- `notes: user.profile.notes` changed to `notes: ""`. If this survives, add an assertion that an
  injury note reaches the week: `progression.test.js` shows how notes change a lift.

- [ ] **Step 7: Gates, commit and PR**

Commit message: `perf(server): progression reads the profile, the newest plan and its history, not the dashboard`.
The PR quotes the measurement above: 46 ms and 1.5 MB against 0.6 ms, local.

---

### Task 3: A sync removes a leftover same-day strength import

**Files:**

- Modify: `server/src/services/integrations/stravaImport.js:10-21`
- Modify: `server/src/services/integrations/stravaService.js:147-183`
- Modify: `server/src/routes/dashboard/write/registerWorkoutAndGoalRoutes.js:118-119` (comment)
- Modify: `docs/specs/2026-11-12-strava-import-design.md` (the reversed rule's note)
- Test: `server/src/services/integrations/__tests__/stravaImport.test.js:23-35`
- Test: `server/src/services/integrations/__tests__/stravaService.test.js`

- [ ] **Step 1: Change decideImport's tests**

The test at `stravaImport.test.js:23-35` pins the reversed rule. Replace it with:

```js
test.each([...STRENGTH_SPORTS])(
  "an imported %s on a day with an app workout is removed (owner decision, 2026-11-29)",
  (sport) => {
    expect(
      decideImport({
        workout: workoutOf(sport),
        deletedHere: false,
        appWorkoutThatDay: true,
        existing: true
      })
    ).toBe("remove-duplicate");
  }
);

test("an imported run on a day with an app workout is updated", () => {
  expect(
    decideImport({
      workout: workoutOf("Run"),
      deletedHere: false,
      appWorkoutThatDay: true,
      existing: true
    })
  ).toBe("update");
});
```

- [ ] **Step 2: Write the service test**

In `stravaService.test.js`, beside "a strength activity created as an app workout lands is
removed again" (`:467`), using the file's `fakeImports`:

```js
test("an already-imported strength activity on a day with an app workout is removed", async () => {
  // A removal the workout route could not make (it is best-effort) is made by
  // the next sync that lists the activity.
  const imports = fakeImports({ existing: ["9002"], appDays: ["2026-11-12"] });
  // Build the service and run one activity through importWorkout or the
  // catch-up, as the neighbouring tests do, for a WeightTraining activity 9002
  // dated 2026-11-12.

  expect(imports.state.removedOn).toEqual([{ date: "2026-11-12", sports: [...STRENGTH_SPORTS] }]);
  expect(imports.state.saved).toEqual([]);
});
```

Fill in the run step from the neighbouring tests' own setup. The fake's `existing` list makes
`hasImport` true. Run both files and watch them fail.

- [ ] **Step 3: decideImport removes, importWorkout acts**

In `stravaImport.js`:

```js
/**
 * What to do with an activity: "skip-deleted" when the user deleted it here;
 * "remove-duplicate" for an imported strength-type activity on a day with an
 * app-logged workout, which the app log replaces (owner decision, 2026-11-29);
 * "update" for any other import already here; "skip-duplicate" for a new
 * strength-type activity on such a day; and "create" otherwise.
 * @param {{ workout: { sport: string | null }, deletedHere: boolean, appWorkoutThatDay: boolean, existing: boolean }} facts
 */
export const decideImport = ({ workout, deletedHere, appWorkoutThatDay, existing }) => {
  if (deletedHere) return "skip-deleted";
  const duplicate = appWorkoutThatDay && STRENGTH_SPORTS.has(String(workout.sport));
  if (existing) return duplicate ? "remove-duplicate" : "update";
  if (duplicate) return "skip-duplicate";
  return "create";
};
```

In `stravaService.js` `importWorkout`, straight after `decideImport`:

```js
// An import the app log replaces goes, as the workout route would have removed it.
if (decision === "remove-duplicate") {
  await imports.removeImportsOn({
    userId,
    // appWorkoutThatDay is only true for a dated workout.
    date: /** @type {string} */ (workout.workoutDate),
    sports: [...STRENGTH_SPORTS]
  });
  return { decision: "skip-duplicate", saved: null };
}
```

Callers then see "skip-duplicate", which the webhook and the catch-up already handle. Check with
`grep -rn "decision" server/src/services/integrations server/src/routes/integrations` that
nothing else switches on the decision names.

- [ ] **Step 4: Update the route comment and the spec**

In `registerWorkoutAndGoalRoutes.js:118-119`, the comment becomes:

```js
// would stall the client's outbox behind it. An import left by a failure
// goes at the next app save that day, or the next sync that lists it.
```

In `docs/specs/2026-11-12-strava-import-design.md`, add one sentence to the "Reversed
2026-11-29" note: a sync also removes an already-imported strength activity it lists on a day
with an app workout (the catch-up lists the last 7 days).

- [ ] **Step 5: Run the server suite**

Run: `npm run test -w server`
Expected: all pass.

- [ ] **Step 6: Mutations**

Each must be caught:

- the `existing` arm always returning `"update"`;
- the `existing` arm without the strength check, so it removes a run too;
- the `remove-duplicate` branch in `importWorkout` removed.

- [ ] **Step 7: Gates, commit and PR**

Commit message: `feat(server): a sync removes a strength import an app workout replaced`.

---

### Task 4: Dependabot #418

The owner approves each outward step here: the comment and the merge.

- [ ] **Step 1: Ask Dependabot to rebase.** With the owner's OK, comment `@dependabot rebase` on
      #418. Do not use `gh pr update-branch`: a merge commit from someone else stops Dependabot
      maintaining the PR.
- [ ] **Step 2: Watch its CI on the new head.** Every required check must pass, including
      "Tests (Node 24)", which runs the server's `test:coverage` under the new coverage-v8.
  - From that job's log, read the server coverage totals and compute each metric's slack.
  - If coverage-v8 5.1.1 counts differently and a server floor fails, stop and report. Floors
    are never lowered.
- [ ] **Step 3: Merge it** with the owner's OK, then watch `main`'s CI and Deploy.
- [ ] **Step 4: Update the local checkout.**
  - Run `npm ci`, then `npm run prisma:generate -w server`, because `npm ci` deletes the
    generated client.
  - Run `npx playwright install chromium`, for Playwright 1.65.1.
  - Run E2E once.
- [ ] **Step 5: Optional docs line.** CLAUDE.md says "Prettier 3.9.10, measured". The same
      behaviour was measured under 3.10.1 (see the findings above), so the version can be updated in
      a docs PR.

---

## Order and close-out

- **Order:** #482 first, then Tasks 1 to 3 in any order. Each is independent, but run one
  implementer at a time, because Postgres and the E2E ports are shared. Task 4 comes last, so
  every new test runs once more under the new tool versions.
- **Clean-up:** the leftover folder `D:\ai-workout-dep` (a full install), from the #418 check, needs
  removing by hand. A protection rule blocks deleting it from a session.
- **Close-out:** replace this plan's status line with the PRs, and update the memory file
  `inspection-2026-11-28.md`.

## Self-review

- **Coverage:** each of the four items has a task. Item 3's owner rule is the 2026-11-29
  decision, and item 2 needs no decision.
- **Names:** used consistently across tasks: `findNewestPlan`, `loadInputs`, `weekFrom`,
  `remove-duplicate`, `STRENGTH_SPORTS`, `removeImportsOn`.
- **Unverified premises, called out above:** whether Strava is live in production; server tests
  and E2E under #418's versions.
