# Inspection follow-ups, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the six follow-ups the 2026-11-28 inspection's fixes turned up:

- a blank string read as 0;
- sign-up's fixed ft and lb;
- two pound-to-kg constants;
- a Strava import beside an app workout;
- PlansView's second Escape handler;
- the 500-workout read cap.

**Architecture:** Seven independent PRs, each test-first, in the order below. Tasks 1 to 3
and 5 are client or shared helpers and change nothing a user sees, except as each says. Tasks 4,
6 and 7 are server changes that carry two owner decisions (2026-11-29, below).

**Tech Stack:** React 19 + Vite, Express 5, Prisma 7 on Postgres, zod 4, Vitest with v8
coverage, Playwright, JSDoc type checking (`checkJs`), gh CLI.

**Status: done 2026-11-30** (Tasks 1 to 7 are #477, #478, #482, #480, #479, #476 and #481, all live; main `ac9dcb4`). Every file, line and count below was read or measured on `b145e43`.

**Prerequisite:** merge #465 to #474 first. Task 1 edits `toBodyWeightLb`, which #474 adds, and
Tasks 4 and 7 build on #469's import filter in `progression.js`. Branch every task from
`origin/main` after those merges, and re-read each cited line, because those PRs move some of them.

---

## The owner's decisions (2026-11-29)

1. **A Strava import beside an app workout: the app log wins.** Saving an app workout on a day
   that has a strength-type import (`WeightTraining`, `Workout` or `Crossfit`) removes the import.
   It is remembered as deleted here, so no sync brings it back. Runs, rides and other cardio
   imports are untouched. This reverses one rule of the Strava spec
   (`docs/specs/2026-11-12-strava-import-design.md`, "The import rules": "An import already in
   the app stays when a workout is logged in the app on the same day afterwards").
2. **The 500-workout cap: separate caps, plus progression's own query.**
   - App workouts and imports are read with a cap each, so imports never push lifting history out.
   - Progression reads every trained week, and the last four weeks' sets, through a lean query of
     its own, so its deload cycle never depends on any cap.
   - Records and PR tags keep reading the dashboard's list, now 500 app workouts.

## What the research found

Each item below was checked against the code, not assumed.

| #   | Item                                  | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Reachable today?                                                                                                                                                           |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A blank string read as 0              | Adding `" "` to both numeric-coercion contracts' `ABSENT` rows failed the client contract's `toNumberOrNull`, physique `toFiniteNumber`, `toLoadKg` and `fromLoadKg` cases (4 tests). On the server it failed `toNumberOrNull` (`rowValues.js`), external `toFiniteNumber`, `toNullableNumber` and `toRate`, which also reach `mapWorkoutSession`, `readSet` and `pm25NowCast` (14 tests). All six guard with `value === ""`, so `Number(" ")`, which is `0`, gets past them. | No: every form input that feeds these is `type="number"`, whose value is `""` for anything not a number. It is the ADR 0001 trap, waiting for a text input or an upstream. |
| 2   | Sign-up starts in ft and lb           | `App.jsx:114-115` (`useState("ft")`, `useState("lb")`), and the two resets in `events.js` (`onAuthModeChange`, `:407-408`, and after sign-up, `:447-448`). The home flow already reads the region (`App.jsx:85-90`, `:255-256`). `AuthPage` already supports cm and kg.                                                                                                                                                                                                       | Yes, for every metric-region visitor.                                                                                                                                      |
| 3   | Two pound-to-kg constants             | `0.453592` in `units.js` `toKg` and `toLb` and in `SettingsView.jsx:46`; the exact `0.45359237` in `exerciseSets.js:45` and in `units.js` after #474. Over every whole pound from 1 to 2,000 the two round alike. They differ only at 584 kg (past the 400 kg profile limit) and at 9 tenth-pound values, the first 190.7 lb (86 kg becomes 87).                                                                                                                              | Only at those edges.                                                                                                                                                       |
| 4   | A Strava import beside an app workout | `hasAppWorkoutOn` (`stravaImportRepository.js:95`) skips a strength import only when the app workout is already saved. In-gym mode keeps a session on the device, and the outbox holds a save, so the import often lands first and both stay.                                                                                                                                                                                                                                 | Yes, by the spec's design.                                                                                                                                                 |
| 5   | PlansView's second Escape handler     | `PlansView.jsx:166-176` adds a `window` keydown listener, and its own comment calls it a second copy of `ModalPortal`'s, which is `useCloseOnEscape` on `document`. A browser sends Escape through `document` and then `window`, so both fire. Its tests dispatch on `window`, which never reaches `document`, so only the copy is tested.                                                                                                                                    | No user-visible effect; the house rule is one guard.                                                                                                                       |
| 6   | The 500-workout cap                   | `userReadRepository.js:67` caps every session together, ordered by `createdAt`. An import's `createdAt` is when it was imported, and imports have no sets. `liftRecords`, `prSessions` (client) and `buildProgression` (`registerProgressionRoutes.js:103`) read only that list.                                                                                                                                                                                              | When an account passes 500 sessions: about three years of three lifts a week, sooner with daily Strava runs.                                                               |

---

## Conventions for every task

- **Branch and PR.** Branch from `origin/main` as `fix/<name>` (or `feat/`), one PR per task.
  Start every command with `cd "D:/ai-workout"`, upper-case D.
- **Test first.** Write the test, watch it fail for the reason given, then write the code.
- **Mutations.** After green, apply each listed mutation, confirm it applied, and confirm a test
  fails. Write the runner with the Write tool into the scratchpad, as in ADR 0015.
- **Gates before the PR:**
  - `npm run format:check`, `npm run lint`, `npm run knip`, `npm run typecheck`, `npm run build`
    and `npm run test:scripts`;
  - `npm run test:coverage -w <side> -- --coverage.reporter=json-summary --coverage.reporter=text-summary`
    for each side touched, the server measured with `client/dist` on disk;
  - `npx playwright test` for any client change.
- **E2E spacing.** Space E2E runs at least 16 minutes apart. Back-to-back runs trip the server's
  limiter, and sign-up then fails with 429.
- **Coverage.** Floors are unchanged. On `b145e43` the slack is under 1 for client functions
  (0.87) and for server functions (0.28) and branches, so every function and branch a task adds
  must be covered.
- **Commits.** Messages end with `Co-Authored-By: claude-flow <ruv@ruv.net>`, and PR bodies end
  with the claude-flow line.

---

### Task 1: A blank string is absent in every numeric helper

**Files:**

- Modify: `client/src/__tests__/numericCoercion.contract.test.js` (the `ABSENT` list, `:23-27`)
- Modify: `server/src/__tests__/numericCoercion.contract.test.js` (the `ABSENT` list, `:86-90`)
- Modify: `client/src/app/units.js` (`toNumberOrNull`, `:94-98`; `toBodyWeightLb`, from #474)
- Modify: `client/src/pages/home/components/physique/math.js` (`toFiniteNumber`, `:62-66`)
- Modify: `server/src/repositories/rowValues.js` (`toNumberOrNull`, `:44-48`)
- Modify: `server/src/services/external/externalDataService.js` (`toFiniteNumber`, `:295-299`)
- Modify: `server/src/services/dashboard/dashboardDataBuildersService.js` (`toNullableNumber`, `:53-59`)
- Modify: `server/src/services/platform/errorTrackingService.js` (`toRate`, `:42-49`)
- Modify: `docs/adr/0001-absent-is-not-zero.md` (append a paragraph)

- [ ] **Step 1: Add the blank string to both contracts' ABSENT rows**

In each contract, the list ends with `["undefined", undefined]`. Add one row after it:

```js
const ABSENT = [
  ["null", null],
  ["an empty string", ""],
  ["undefined", undefined],
  // Number(" ") is 0 too, so a blank string is one more spelling of no reading.
  ["a blank string", " "]
];
```

In the client file, widen the JSDoc type above it from `[string, null | "" | undefined][]` to
`[string, null | "" | " " | undefined][]`.

- [ ] **Step 2: Run both contracts and watch them fail**

Run: `npm run test -w client -- src/__tests__/numericCoercion.contract.test.js`
Expected: 4 failed, all "treats a blank string as absent" or "shows a blank string as no load",
for `toFiniteNumber (physique/math)`, `toNumberOrNull (app/units)`, `toLoadKg` and `fromLoadKg`.

Run: `npm run test -w server -- src/__tests__/numericCoercion.contract.test.js`
Expected: 14 failed, the `toNumberOrNull`, `toNullableNumber`, `toFiniteNumber
(externalDataService)`, `toRate`, `pm25NowCast`, `readSet` and `mapWorkoutSession` rows.

- [ ] **Step 3: Give the six guards the same blank test**

In each of the six functions, replace `value === ""` in its opening guard with a blank test. The
client `toNumberOrNull` becomes:

```js
export const toNumberOrNull = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
```

The other five are the same edit, keeping each one's own return value:

- physique `toFiniteNumber` returns `fallback`;
- server `toNumberOrNull`, external `toFiniteNumber` and `toNullableNumber` return `null`;
- `toRate` returns `fallback`.

Update each function's doc comment where it lists the absent forms: "(null, undefined, or an
empty or blank string)".

- [ ] **Step 4: Drop toBodyWeightLb's local guard**

`toNumberOrNull` now covers the blank, so in `client/src/app/units.js` the guard from #474
becomes:

```js
export const toBodyWeightLb = (typed, measurementSystem) => {
  const value = toNumberOrNull(typed);
  if (value === null) return "";
  if (measurementSystem === "imperial") return String(value);
  return String(Math.round((value / KG_PER_LB) * 100) / 100);
};
```

- [ ] **Step 5: Run both suites**

Run: `npm run test -w client` and `npm run test -w server`
Expected: all pass, including `units.test.js`'s "sends %s as blank, never as 0" case for `"  "`,
which now passes through `toNumberOrNull`.

- [ ] **Step 6: Record it in ADR 0001**

Append to `docs/adr/0001-absent-is-not-zero.md`:

```markdown
**A blank string is absent too (2026-11-29).** `Number(" ")` is `0` as well, and every
helper in both contracts guarded `""` but not `" "`. None was reachable, because each
form input is `type="number"`, but the contracts now list `" "` with the other absent
forms, and the six guards that missed it test for a blank string. Measured before the
fix: 4 client and 14 server contract tests failed.
```

- [ ] **Step 7: Mutations**

For each of the six guards, revert the blank test to `value === ""` and confirm the contract
fails. Also restore `toBodyWeightLb`'s pre-Step-4 line and confirm nothing fails: it is now an
equivalent second guard, which is why Step 4 removes it.

- [ ] **Step 8: Gates, commit and PR**

Commit message: `fix: a blank string is absent in every numeric helper`. Run E2E, because this
is a client change.

---

### Task 2: Sign-up starts in the region's units

**Files:**

- Modify: `client/src/app/units.js` (add `preferredUnits`)
- Modify: `client/src/App.jsx:85-90`, `:114-115`, `:255-256`
- Modify: `client/src/app/events.js:407-408`, `:447-448`
- Test: `client/src/app/__tests__/units.test.js`, `client/src/app/__tests__/events.test.js`,
  `client/src/__tests__/App.test.jsx`

- [ ] **Step 1: Write the failing tests**

In `units.test.js`, import `preferredUnits` and add:

```js
describe("preferredUnits", () => {
  test("is cm and kg in a metric region", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");

    expect(preferredUnits()).toEqual({ heightUnit: "cm", weightUnit: "kg" });
  });

  test("is ft and lb in an imperial one", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");

    expect(preferredUnits()).toEqual({ heightUnit: "ft", weightUnit: "lb" });
  });
});
```

In `events.test.js`, beside "empties both forms when the mode actually changes" (`:522`), add:

```js
test("resets sign-up's units to the region's", () => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
  build({ authMode: "login" }).onAuthModeChange("signup");

  expect(deps.setSignupHeightUnit).toHaveBeenCalledWith("cm");
  expect(deps.setSignupWeightUnit).toHaveBeenCalledWith("kg");
});
```

Use the same `build` and `deps` the neighbouring tests use, and restore the spies the way that
file's other locale tests do.

In `App.test.jsx`, add:

```js
test("sign-up opens in the region's units", async () => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
  await renderSettled("/auth");

  expect(auth.props.signupHeightUnit).toBe("cm");
  expect(auth.props.signupWeightUnit).toBe("kg");
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npm run test -w client -- src/app/__tests__/units.test.js src/app/__tests__/events.test.js src/__tests__/App.test.jsx`
Expected:

- `preferredUnits` is not exported;
- the events test fails, receiving "ft" and "lb";
- the App test fails, receiving "ft".

- [ ] **Step 3: Add preferredUnits and use it in all five places**

In `client/src/app/units.js`, below `getPreferredMeasurementSystem`:

```js
/**
 * The height and weight units the region reads: cm and kg, or ft and lb for the
 * imperial system. The home flow and sign-up both start in them.
 * @returns {{ heightUnit: "cm" | "ft", weightUnit: "kg" | "lb" }}
 */
export const preferredUnits = () =>
  getPreferredMeasurementSystem() === "imperial"
    ? { heightUnit: "ft", weightUnit: "lb" }
    : { heightUnit: "cm", weightUnit: "kg" };
```

In `App.jsx`:

- `:85-90`: `useState(() => preferredUnits().heightUnit)` and
  `useState(() => preferredUnits().weightUnit)`;
- `:114-115`: the same two initialisers for `signupHeightUnit` and `signupWeightUnit`;
- `:255-256`, in `resetPersonalFlow`:

  ```js
  const { heightUnit: height, weightUnit: weight } = preferredUnits();
  setHeightUnit(height);
  setWeightUnit(weight);
  ```

  Then remove the `preferredSystem` local, which is no longer used.

In `events.js`, at both resets (`:407-408` and `:447-448`):

```js
const units = preferredUnits();
setSignupHeightUnit(units.heightUnit);
setSignupWeightUnit(units.weightUnit);
```

Import `preferredUnits` in both files.

- [ ] **Step 4: Run the client suite**

Run: `npm run test -w client`
Expected: all pass. The existing sign-up tests run in jsdom's en-US, which is still ft and lb.

- [ ] **Step 5: Mutations**

Each of these must be caught:

- the signup initialisers fixed back to `"ft"` and `"lb"`;
- each events.js reset fixed back to `"ft"` and `"lb"`;
- `preferredUnits` with its branches swapped.

- [ ] **Step 6: Gates, commit and PR**

Commit message: `fix(client): sign-up starts in the region's units`. E2E runs in Playwright's
default en-US, so `smoke.spec.js`'s ft and lb placeholders still hold. Confirm that with the run.

---

### Task 3: One pound-to-kilogram constant

**Files:**

- Modify: `client/src/app/units.js` (export `KG_PER_LB`, which #474 adds privately; use it in
  `toKg` and `toLb`)
- Modify: `client/src/app/exerciseSets.js:45` (import it instead of its own)
- Modify: `client/src/pages/dashboard/views/SettingsView.jsx:46`
- Test: `client/src/app/__tests__/units.test.js`

- [ ] **Step 1: Write the failing test**

In `units.test.js`'s "weight conversion" describe:

```js
// The one constant is the exact definition. 190.7 lb is the first tenth of a
// pound where it and the 0.453592 the converters used to carry round apart.
test("converts with the exact pound", () => {
  expect(toKg("190.7", "lb")).toBe("87");
  expect(KG_PER_LB).toBe(0.45359237);
});
```

Import `KG_PER_LB`.

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test -w client -- src/app/__tests__/units.test.js`
Expected: FAIL, because `KG_PER_LB` is not exported and `toKg` gives "86".

- [ ] **Step 3: One constant**

- In `units.js`, change `const KG_PER_LB = 0.45359237;` to `export const KG_PER_LB = 0.45359237;`
  with a one-line JSDoc summary, and move it above `toKg`.
- In `toKg`, replace `0.453592` with `KG_PER_LB`, and do the same in `toLb`.
- In `exerciseSets.js`, delete `const KG_PER_LB = 0.45359237;` and add `KG_PER_LB` to its import
  from `./units`.
- In `SettingsView.jsx:46`, replace `0.453592` with `KG_PER_LB`, imported from `../../../app/units`.

- [ ] **Step 4: Run the client suite**

Run: `npm run test -w client`
Expected: all pass. If a test pinned a value at one of the edges, it fails here. Change it only
if the new value is the exact one, and say so in the PR.

- [ ] **Step 5: Confirm one constant remains**

Run: `grep -rn "0\.4535" client/src --include=*.js --include=*.jsx | grep -v __tests__`
Expected: one line, the export in `units.js`.

- [ ] **Step 6: Gates, commit and PR**

Commit message: `refactor(client): one pound-to-kilogram constant`. The PR names the measured
edges: 9 tenth-pound values, the first 190.7 lb, and 584 kg, which no input allows.

---

### Task 4: An app workout replaces a same-day strength import

**Files:**

- Modify: `server/src/repositories/stravaImportRepository.js` (add `removeImportsOn`)
- Modify: `server/src/routes/dashboard/write/registerWorkoutAndGoalRoutes.js` (call it after a save)
- Modify: `server/src/index.js:845` (wire it)
- Modify: `docs/specs/2026-11-12-strava-import-design.md` (its status line)
- Test: `server/src/repositories/__tests__/stravaImportRepository.test.js`,
  `server/src/routes/dashboard/write/__tests__/workoutSessions.integration.test.js`

- [ ] **Step 1: Write the repository tests**

In `stravaImportRepository.test.js`, after the `deleteImportById` tests, with the file's
`createUser`, `RUN`, `appSession` and `rowsOf`:

```js
const LIFT = { ...RUN, externalId: "9002", sport: "WeightTraining", focus: "Weight training" };

test("removeImportsOn removes that day's imports of the sports named, and remembers them", async () => {
  const user = await createUser(EMAILS[0]);
  await saveImport({ userId: user.id, workout: LIFT });
  await saveImport({ userId: user.id, workout: RUN });

  const removed = await removeImportsOn({
    userId: user.id,
    date: "2026-11-12",
    sports: ["WeightTraining", "Workout", "Crossfit"]
  });

  expect(removed).toBe(1);
  expect((await rowsOf(user.id)).map((row) => row.sport)).toEqual(["Run"]);
  expect(await isDeletedHere({ userId: user.id, externalId: "9002" })).toBe(true);
  expect(await isDeletedHere({ userId: user.id, externalId: "9001" })).toBe(false);
});

test("removeImportsOn leaves another day, another user, and a workout logged in the app", async () => {
  const [a, b] = await Promise.all([createUser(EMAILS[0]), createUser(EMAILS[1])]);
  await saveImport({ userId: a.id, workout: { ...LIFT, workoutDate: "2026-11-11" } });
  await saveImport({ userId: b.id, workout: LIFT });
  await appSession(a.id, "2026-11-12");

  expect(
    await removeImportsOn({ userId: a.id, date: "2026-11-12", sports: ["WeightTraining"] })
  ).toBe(0);
  expect(await rowsOf(a.id)).toHaveLength(2);
  expect(await rowsOf(b.id)).toHaveLength(1);
});

test("removeImportsOn for an unknown user removes nothing", async () => {
  expect(
    await removeImportsOn({ userId: "nobody", date: "2026-11-12", sports: ["WeightTraining"] })
  ).toBe(0);
});
```

Add `removeImportsOn` to the file's destructured repository.

- [ ] **Step 2: Run them and watch them fail**

Run: `npm run test -w server -- src/repositories/__tests__/stravaImportRepository.test.js`
Expected: FAIL, "removeImportsOn is not a function".

- [ ] **Step 3: Add removeImportsOn**

In `stravaImportRepository.js`, after `deleteImportById`, and add it to the returned object:

```js
/**
 * Deletes the user's imports dated `date` whose sport is one of `sports`, and
 * remembers each as deleted here, so no sync brings it back. Returns how many.
 * @param {{ userId: string, date: string, sports: string[] }} args
 */
const removeImportsOn = async ({ userId, date, sports }) => {
  const userPk = await getUserPk(prisma, userId);
  if (!userPk) return 0;
  const rows = await prisma.workoutSession.findMany({
    where: {
      userId: userPk,
      source: SOURCE,
      workoutDate: dateOnlyToDate(date),
      sport: { in: sports }
    },
    select: { id: true, externalId: true }
  });
  if (!rows.length) return 0;
  // A row with a source always has an external id (migration 008's check).
  await prisma.$transaction([
    prisma.workoutSession.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } }),
    prisma.stravaDeletedActivity.createMany({
      data: rows.map((row) => ({
        userId: userPk,
        externalId: /** @type {string} */ (row.externalId)
      })),
      skipDuplicates: true
    })
  ]);
  return rows.length;
};
```

- [ ] **Step 4: Run the repository tests**

Run: `npm run test -w server -- src/repositories/__tests__/stravaImportRepository.test.js`
Expected: PASS.

- [ ] **Step 5: Write the route test**

In `workoutSessions.integration.test.js`, inside the `POST /api/dashboard/workout-sessions`
describe:

```js
// The owner's decision (2026-11-29): the app's own log of a day wins over a
// strength activity Strava brought in first. A run that day stays.
test("removes a same-day strength import, and keeps a run", async () => {
  const user = await prisma.appUser.findFirstOrThrow({
    where: { email: "workout-sessions@example.com" }
  });
  const imported = (externalId, sport) => ({
    userId: user.id,
    source: "strava",
    externalId,
    sport,
    focus: sport,
    workoutDate: new Date("2026-05-20T00:00:00Z")
  });
  await prisma.workoutSession.createMany({
    data: [imported("71", "WeightTraining"), imported("72", "Run")]
  });

  const response = await postWorkout(agent, csrfToken, {
    date: "2026-05-20",
    focus: "Push",
    duration: 45
  });

  expect(response.status).toBe(200);
  const sports = (await prisma.workoutSession.findMany({ where: { userId: user.id } })).map(
    (row) => row.sport
  );
  expect(sports.sort()).toEqual([null, "Run"]);
  expect(await prisma.stravaDeletedActivity.count({ where: { externalId: "71" } })).toBe(1);
});
```

- [ ] **Step 6: Run it and watch it fail**

Run: `npm run test -w server -- src/routes/dashboard/write/__tests__/workoutSessions.integration.test.js`
Expected: FAIL, because the sports also hold "WeightTraining".

- [ ] **Step 7: Call it from the route and wire it**

In `registerWorkoutAndGoalRoutes.js`:

- import `STRENGTH_SPORTS` from `../../../services/integrations/stravaImport.js`;
- add to the deps typedef:

  ```js
   * @property {ReturnType<typeof import("../../../repositories/stravaImportRepository.js").createStravaImportRepository>["removeImportsOn"]} removeImportsOn
  ```

- add `removeImportsOn` to the destructured deps;
- after the `saveWorkoutSession` call and its link warning:

  ```js
  // The app's own log of a day replaces a strength activity Strava brought in
  // first (owner decision, 2026-11-29); a cardio import that day stays.
  await removeImportsOn({
    userId: /** @type {AuthUser} */ (req.user).id,
    date: session.date,
    sports: [...STRENGTH_SPORTS]
  });
  ```

In `index.js`, beside `deleteImportById: stravaImports.deleteImportById,` (`:845`), add
`removeImportsOn: stravaImports.removeImportsOn,`. Every test that builds this route's deps by
hand needs a `removeImportsOn: async () => 0` stub. Find them with
`grep -rn "deleteImportById:" server/src --include=*.test.js`.

- [ ] **Step 8: Run the server suite**

Run: `npm run test -w server`
Expected: all pass. The Strava service's import-time skip (`decideImport`) is unchanged.

- [ ] **Step 9: Record the reversal on the spec**

The spec is a dated record, so its rule text stays. Append to its status line, line 3 of
`docs/specs/2026-11-12-strava-import-design.md`:

```markdown
One rule is reversed by the owner on 2026-11-29: an app workout saved on the day of a
strength-type import now removes the import (`docs/plans/2026-11-29-inspection-follow-ups.md`,
Task 4).
```

- [ ] **Step 10: Mutations**

Each of these must be caught:

- `sport: { in: sports }` removed, so a run is removed too;
- the `createMany` dropped, so the import is not remembered;
- the route's call removed;
- `workoutDate` dropped from the `where`.

- [ ] **Step 11: Gates, commit and PR**

Commit message: `feat(server): an app workout replaces a same-day strength import`. This adds a
server function, so confirm server function slack with the json-summary, measured with
`client/dist` on disk.

---

### Task 5: One Escape handler for the Plans day details

**Files:**

- Modify: `client/src/pages/dashboard/views/PlansView.jsx:166-176`
- Test: `client/src/pages/dashboard/views/__tests__/PlansView.test.jsx:390-435`, `:895`

- [ ] **Step 1: Point the Escape tests at document**

`useCloseOnEscape`, which `ModalPortal` uses, listens on `document`. Change every
`fireEvent.keyDown(window, …)` in this file to `fireEvent.keyDown(document, …)`: lines 394, 401,
407, 409, 429 and 895.

In "removes the very listener it added, not a fresh reference" (`:412-435`), spy on `document`
instead of `window`:

```js
const added = vi.spyOn(document, "addEventListener");
const removed = vi.spyOn(document, "removeEventListener");
```

That test now checks the shared hook's teardown, which no other test checks.

- [ ] **Step 2: Run the file**

Run: `npm run test -w client -- src/pages/dashboard/views/__tests__/PlansView.test.jsx`
Expected: PASS. Both handlers are still there, and Escape now reaches the modal's.

- [ ] **Step 3: Remove the second copy**

Delete the comment and the `useEffect` at `PlansView.jsx:166-176`, the one that adds the `window`
keydown listener. `PlansView` keeps another `useEffect`, so the import stays.

- [ ] **Step 4: Run the file again**

Run: `npm run test -w client -- src/pages/dashboard/views/__tests__/PlansView.test.jsx`
Expected: PASS. If "Escape closes it" fails, the modal's own handler is not reaching the dialog.
Stop and investigate; do not restore the copy.

- [ ] **Step 5: Mutation**

Remove `useCloseOnEscape(open, onClose)` from `ModalPortal` and confirm "Escape closes it" fails.
Before Step 3 it would have survived, because the copy closed the dialog.

- [ ] **Step 6: Gates, commit and PR**

Commit message: `refactor(client): the Plans day details close on Escape through ModalPortal alone`.
`e2e/a11y.spec.js`'s keyboard-dismissal check covers this in a real browser.

---

### Task 6: App workouts and imports are capped separately

**Files:**

- Modify: `server/src/repositories/userReadRepository.js:66-73`, `:105-116`, `:158-171`
- Modify: `server/README.md`, the Data access section's caps sentence
- Test: `server/src/repositories/__tests__/userReadRepository.test.js`

- [ ] **Step 1: Write the failing test**

In `userReadRepository.test.js`, inside its `describe("userReadRepository")`, with the file's
`baseUserDoc` and `createUserWithDashboard`:

```js
// Imports have no sets and are dated by when they came in, so 500 of them must
// not push an older workout logged in the app out of the dashboard.
test("imports never push app workouts out of the dashboard", async () => {
  const doc = baseUserDoc();
  await createUserWithDashboard(doc);
  const user = await prisma.appUser.findFirstOrThrow({ where: { email: doc.email } });
  await prisma.workoutSession.create({
    data: {
      userId: user.id,
      workoutDate: new Date("2026-01-05T00:00:00Z"),
      focus: "Lower A",
      createdAt: new Date("2026-01-05T18:00:00Z")
    }
  });
  await prisma.workoutSession.createMany({
    data: Array.from({ length: 500 }, (_, index) => ({
      userId: user.id,
      source: "strava",
      externalId: String(10000 + index),
      sport: "Run",
      focus: "Run",
      workoutDate: new Date("2026-02-01T00:00:00Z")
    }))
  });

  const found = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
  const sessions = found.dashboard.workoutSessions;

  expect(sessions).toHaveLength(501);
  expect(sessions.some((session) => session.focus === "Lower A")).toBe(true);
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm run test -w server -- src/repositories/__tests__/userReadRepository.test.js`
Expected: FAIL, length 500 with no "Lower A".

- [ ] **Step 3: Two capped reads, merged newest first**

Split the cap in `COLLECTION_LIMITS`:

```js
const COLLECTION_LIMITS = {
  appWorkoutSessions: 500,
  importedWorkoutSessions: 500,
  calorieEntries: 1000,
  mealLogs: 800,
  progressMetrics: 400,
  generatedPlans: GENERATED_PLAN_LIMIT,
  savedExercises: 200
};
```

Replace the one `workoutSession.findMany` in `loadWithCollections` with two:

```js
      prisma.workoutSession.findMany({
        where: { userId: userPk, source: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: COLLECTION_LIMITS.appWorkoutSessions,
        include: WORKOUT_SESSION_INCLUDE
      }),
      prisma.workoutSession.findMany({
        where: { userId: userPk, source: { not: null } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: COLLECTION_LIMITS.importedWorkoutSessions,
        include: WORKOUT_SESSION_INCLUDE
      }),
```

Destructure them as `appSessions` and `importedSessions`. Then build `workoutSessions` from both,
in the order one query gave before:

```js
// The two reads in one list, newest first, as the single read gave them.
const workoutSessions = [...appSessions, ...importedSessions].sort(
  (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1)
);
```

In the mapper (`:115`), `workouts: workoutSessions.slice(0, COLLECTION_LIMITS.workoutSessions)`
becomes `workouts: workoutSessions`. Each kind is already capped. Update the `COLLECTION_LIMITS`
comment to say app workouts and imports are capped apart.

- [ ] **Step 4: Run the server suite**

Run: `npm run test -w server`
Expected: all pass.

- [ ] **Step 5: Mutations**

Each of these must be caught:

- `source: null` removed from the app read;
- the import read's `take` set to 0;
- the sort reversed. Check that a dashboard-order test fails; if none does, add one that saves an
  app workout and then an import and expects the import first.

- [ ] **Step 6: Docs, gates, commit and PR**

Update the README sentence on caps to read: "app workouts and imports are capped at 500 each".
Commit message: `fix(server): app workouts and imports are capped separately on read`.

---

### Task 7: Progression reads every trained week

**Files:**

- Modify: `server/src/services/planning/progression.js` (export `recentWindowStart`)
- Modify: `server/src/repositories/workoutSessionRepository.js` (add `listProgressionHistory`)
- Modify: `server/src/routes/dashboard/registerProgressionRoutes.js:94-108` (use it)
- Modify: `server/src/index.js` (wire it)
- Test: `server/src/services/planning/__tests__/progression.test.js`,
  `server/src/repositories/__tests__/workoutSessionRepository.test.js`,
  `server/src/routes/dashboard/__tests__/progressionRoutes.test.js`

- [ ] **Step 1: Write the window test**

In `progression.test.js`:

```js
test("recentWindowStart is four weeks before the week of today", () => {
  // 2026-11-11 is a Wednesday; its week starts on Monday 9 November.
  expect(recentWindowStart("2026-11-11")).toBe("2026-10-12");
});
```

Run: `npm run test -w server -- src/services/planning/__tests__/progression.test.js`
Expected: FAIL, because it is not exported.

- [ ] **Step 2: Export the window start buildProgression already uses**

In `progression.js`, beside `weekStartOf`:

```js
/**
 * The first date whose sets the week's loads read: WINDOW_DAYS before the week
 * of `today`. Sessions before it count only as trained weeks.
 * @param {string} today a date key
 */
export const recentWindowStart = (today) => addDays(weekStartOf(today), -WINDOW_DAYS);
```

In `buildProgression`, replace `const windowStart = addDays(weekStart, -WINDOW_DAYS);` with
`const windowStart = recentWindowStart(today);`, so there is one definition. Run the file again;
expect PASS.

- [ ] **Step 3: Write the repository test**

In `workoutSessionRepository.test.js`, change the repository line at the top (`:11`) to
`const { saveWorkoutSession, listProgressionHistory } = createWorkoutSessionRepository({ prisma });`,
then add, with the file's `createUser(email)`:

```js
// Progression's history: every app workout's date, and sets only for those on or
// after `since`, which is all its window reads.
test("listProgressionHistory lists every app workout, with sets only in the window", async () => {
  const user = await createUser("progression-history@example.com");
  const make = (date, withSet) =>
    prisma.workoutSession.create({
      data: {
        userId: user.id,
        workoutDate: new Date(`${date}T00:00:00Z`),
        focus: "Lower",
        ...(withSet
          ? {
              exerciseSets: {
                create: [
                  {
                    userId: user.id,
                    exerciseName: "Squat",
                    exerciseOrder: 0,
                    setNumber: 1,
                    reps: 5,
                    loadKg: 100
                  }
                ]
              }
            }
          : {})
      }
    });
  await make("2026-09-01", true);
  await make("2026-11-02", true);
  await prisma.workoutSession.create({
    data: {
      userId: user.id,
      source: "strava",
      externalId: "5",
      sport: "Run",
      focus: "Run",
      workoutDate: new Date("2026-11-03T00:00:00Z")
    }
  });

  const history = await listProgressionHistory({ userId: user.id, since: "2026-10-12" });

  expect(history.map((session) => session.date).sort()).toEqual(["2026-09-01", "2026-11-02"]);
  const old = history.find((session) => session.date === "2026-09-01");
  const recent = history.find((session) => session.date === "2026-11-02");
  expect(old?.exerciseSets).toEqual([]);
  expect(recent?.exerciseSets).toHaveLength(1);
});
```

The `exerciseSets.create` fields are the `ExerciseSet` model's (`server/prisma/schema.prisma:72`);
`sessionId` is filled by the nested create. If the file's `beforeEach` does not already remove
this email's user, add it to whatever list it cleans.

Run: `npm run test -w server -- src/repositories/__tests__/workoutSessionRepository.test.js`
Expected: FAIL, "listProgressionHistory is not a function".

- [ ] **Step 4: Add listProgressionHistory**

In `workoutSessionRepository.js`, inside `createWorkoutSessionRepository`, and add it to the
returned object:

```js
/**
 * Progression's history for a user: every workout logged in the app, dated, and
 * with its sets only when it is on or after `since`, the start of the window its
 * loads read. Imports are left out; progression counts only the plan's workouts.
 * @param {{ userId: string, since: string }} args
 */
const listProgressionHistory = async ({ userId, since }) => {
  const userPk = await getUserPk(prisma, userId);
  if (!userPk) return [];
  const logged = { userId: userPk, source: null, workoutDate: { not: null } };
  const [dated, recent] = await Promise.all([
    prisma.workoutSession.findMany({
      where: logged,
      select: { id: true, workoutDate: true, createdAt: true }
    }),
    prisma.workoutSession.findMany({
      where: { ...logged, workoutDate: { gte: dateOnlyToDate(since) } },
      include: WORKOUT_SESSION_INCLUDE
    })
  ]);
  const withSets = new Map(recent.map((row) => [row.id, mapWorkoutSession(row)]));
  return dated.map(
    (row) =>
      withSets.get(row.id) ?? {
        date: toDateOnly(row.workoutDate),
        createdAt: toIso(row.createdAt),
        exerciseSets: []
      }
  );
};
```

Run the repository test again; expect PASS.

- [ ] **Step 5: Write the route test**

In `progressionRoutes.test.js`:

```js
// The route reads its sessions from listProgressionHistory, not from the
// dashboard's capped list.
test("the week is built from listProgressionHistory's sessions", async () => {
  const listProgressionHistory = vi.fn(async () => []);
  const doc = {
    dashboard: { plans: [], workoutSessions: [] },
    profile: { notes: "" }
  };
  const app = buildApp({
    findUserWithDashboard: async () => /** @type {any} */ (doc),
    listProgressionHistory
  });

  await request(app).get("/api/dashboard/progression?today=2026-11-11");

  expect(listProgressionHistory).toHaveBeenCalledWith({ userId: "u-1", since: "2026-10-12" });
});
```

Add `listProgressionHistory: async () => []` to `buildApp`'s defaults. If the route
clamps `today` through `clientToday`, pin the clock the way the file's other tests do, so
2026-11-11 is kept.

Run: `npm run test -w server -- src/routes/dashboard/__tests__/progressionRoutes.test.js`
Expected: FAIL, because it is never called.

- [ ] **Step 6: Use it in loadWeek and wire it**

In `registerProgressionRoutes.js`, add `listProgressionHistory` to the deps typedef, with the
`ReturnType<…createWorkoutSessionRepository>["listProgressionHistory"]` shape the other
repository deps use, and to the destructured deps. Then in `loadWeek`:

```js
const [decisions, sessions] = await Promise.all([
  listWeekDecisions({ userId, weekStart: weekStartOf(today) }),
  listProgressionHistory({ userId, since: recentWindowStart(today) })
]);
return buildProgression({
  plan: dashboard.plans[0] ?? null,
  sessions,
  decisions,
  today,
  notes: profile.notes
});
```

Import `recentWindowStart`. In `index.js`, change `const { saveWorkoutSession } =
createWorkoutSessionRepository({ prisma });` to also take `listProgressionHistory`, and pass it
in the deps object beside `listWeekDecisions` (`:829`). Update the `loadWeek` comment: its
sessions come from `listProgressionHistory`, not the dashboard read.

- [ ] **Step 7: Run the server suite**

Run: `npm run test -w server`
Expected: all pass. `progression.integration.test.js` runs the route against Postgres, so it now
reads through the new query.

- [ ] **Step 8: Mutations**

Each of these must be caught:

- `source: null` removed;
- `gte` changed to `gt`;
- the lean arm's `date` returning null;
- `loadWeek` passing `dashboard.workoutSessions` again.

- [ ] **Step 9: Gates, commit and PR**

Commit message: `feat(server): progression reads every trained week, not the capped dashboard list`.
This adds two server functions, so confirm server function slack.

---

## Close-out

- [ ] **Merge.** Merge each PR only when CLEAN, with the owner's OK for that PR, as its own
      `gh pr merge N --merge`. Watch `main`'s CI and Deploy go green before the next.
- [ ] **Status line.** In this plan, replace the status line with
      `**Status: done <date>** (#a to #b, all live; main <sha>)` and every departure from the tasks
      above. Do this in a docs PR.
- [ ] **Floors.** If a phase's coverage rose, open one floor PR per side.
- [ ] **Memory.** Update `inspection-2026-11-28.md`: the follow-ups are done.

## Self-review

- **Coverage of the six items:** Task 1 is item 1, Task 2 item 2, Task 3 item 3, Task 4 item 4
  (decision 1), Task 5 item 5, and Tasks 6 and 7 item 6 (decision 2).
- **Names:** these are used consistently across tasks: `preferredUnits`, `KG_PER_LB`,
  `removeImportsOn`, `STRENGTH_SPORTS`, `recentWindowStart`, `listProgressionHistory`,
  `appWorkoutSessions` and `importedWorkoutSessions`.
- **Lines to re-read:** a task that cites a line on `b145e43` re-reads it after #465 to #474
  merge, because #469, #472 and #474 move lines in `progression.js`, `PlansView.jsx` and `units.js`.
