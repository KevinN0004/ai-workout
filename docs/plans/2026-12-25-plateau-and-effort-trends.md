# Plateau and Effort Trends Implementation Plan

Status: **applied** 2026-12-26, in #601 (`1761cc9`) and #602 (`8cb59d0`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Logs' Progress panel names the lifts that stopped improving and the lifts that feel harder at the same weight.

**Architecture:** A new pure module, `trends.js`, reads the sessions the dashboard already holds and reuses the set arithmetic in `progress.js`. `ProgressPanel.jsx` shows its flags in a "Worth a look" block. No server, database or CSS change.

**Tech Stack:** React 19, JavaScript with JSDoc types (`checkJs`), Vitest, Testing Library.

**Spec:** `docs/specs/2026-12-25-plateau-and-effort-trends-design.md`

## Global constraints

- Run every command from `D:/ai-workout`, with an uppercase drive letter.
- Every source and test file starts with a header comment of at most four lines of text; every export has a prose `/** */` summary (`docs/code-readability-sop.md`).
- Numbers from a set are read through `toNumberOrNull`. A missing value is never 0.
- Client source imports no server code. The contract test may.
- No coverage floor changes.
- Commit and push only when the owner asks. Each merge needs the owner to name the PR.
- Two PRs: the spec and this plan (with `docs/README.md`), then Tasks 1 to 3. The roadmap is updated after the second merges (Task 4).

## Files

| File                                                                     | Change | Responsibility                            |
| ------------------------------------------------------------------------ | ------ | ----------------------------------------- |
| `client/src/pages/dashboard/lib/progress.js`                             | modify | exports the set arithmetic, and `liftsIn` |
| `client/src/pages/dashboard/lib/trends.js`                               | create | the two flags                             |
| `client/src/pages/dashboard/lib/__tests__/trends.test.js`                | create | each rule at its edges                    |
| `client/src/pages/dashboard/lib/__tests__/trends.contract.test.js`       | create | the effort rule against the server's      |
| `client/src/pages/dashboard/components/ProgressPanel.jsx`                | modify | the block                                 |
| `client/src/pages/dashboard/components/__tests__/ProgressPanel.test.jsx` | modify | the block's words, units and absence      |

---

### Task 1: Export the set arithmetic

A refactor with no change in behavior, so the existing tests are its test.

**Files:**

- Modify: `client/src/pages/dashboard/lib/progress.js`
- Test: `client/src/pages/dashboard/lib/__tests__/progress.test.js` (unchanged)

**Interfaces produced:** `dayOf(key) -> number`, `weekStartOf(day) -> number`, `inOrder(sessions) -> {session, day}[]`, `liftsIn(session) -> Map<key, {name, sets}>`, `loadOf(set) -> number | null`, `repsOf(set) -> number | null`, `noBests() -> Bests`, `raise(bests, sets, date) -> PrMark["record"][]`.

- [ ] **Step 1: Branch**

```bash
git switch -c feat/d3-trends
```

from the branch or `main` that holds the spec and this plan.

- [ ] **Step 2: Add `export` to the helpers**

Add `export` in front of `const dayOf`, `const inOrder`, `const loadOf`, `const repsOf` and `const raise`. Their comments already summarize them.

Replace the comment and declaration of `weekStartOf` with:

```js
/**
 * The day count of the Monday on or before `day`. Day 0, 1 January 1970, was a
 * Thursday, so a day's weekday counted from Monday is (day - 4) mod 7.
 * @param {number} day
 */
export const weekStartOf = (day) => day - ((((day - 4) % 7) + 7) % 7);
```

Replace the comment and declaration of `noBests` with:

```js
/**
 * A lift with no record yet.
 * @returns {Bests}
 */
export const noBests = () => ({
```

(the object body stays as it is).

- [ ] **Step 3: Pull the per-session grouping out of `walk`**

Add after `repsOf`:

```js
/**
 * A session's lifts by key, each with its spelling and sets. A lift is its name
 * ignoring case and surrounding space; two cards of one lift are one.
 * @param {any} session
 */
export const liftsIn = (session) => {
  /** @type {Map<string, { name: string, sets: any[] }>} */
  const trained = new Map();
  for (const exercise of listOf(session.exerciseSets)) {
    const name = String(exercise.name).trim();
    const entry = trained.get(name.toLowerCase()) ?? { name, sets: [] };
    entry.sets.push(...listOf(exercise.sets));
    trained.set(name.toLowerCase(), entry);
  }
  return trained;
};
```

In `walk`, delete the `const trained = new Map();` block and its `for (const exercise ...)` loop, and change the next loop's head to:

```js
    for (const [key, { name, sets }] of liftsIn(session)) {
```

Shorten the comment on `walk` to:

```js
/**
 * Walks the sessions in order, keeping each lift's records, and its records as
 * of `cutoffDay`, and every record a session beat.
 * @param {unknown} sessions
 * @param {number} cutoffDay
 */
```

- [ ] **Step 4: Run the existing tests**

Run: `npm run test -w client -- src/pages/dashboard/lib/__tests__/progress.test.js src/pages/dashboard/components/__tests__/ProgressPanel.test.jsx`
Expected: PASS, same count as before the edit.

- [ ] **Step 5: Commit** (when the owner has asked for commits)

```bash
git add client/src/pages/dashboard/lib/progress.js
git commit -m "refactor: export the progress set arithmetic"
```

---

### Task 2: The two flags

**Files:**

- Create: `client/src/pages/dashboard/lib/trends.js`
- Test: `client/src/pages/dashboard/lib/__tests__/trends.test.js`
- Test: `client/src/pages/dashboard/lib/__tests__/trends.contract.test.js`

**Interfaces produced:**
`trendsOf(sessions: unknown, today: string) -> Trend[]`, where
`Trend = { name: string, flag: "stalled" } | { name: string, flag: "effort", loadKg: number }`,
most recently trained lift first, `stalled` before `effort` for one lift.

- [ ] **Step 1: Write the rule tests**

`client/src/pages/dashboard/lib/__tests__/trends.test.js`:

```js
/** The D3 trend flags, each rule at its edges. "Today" is Wednesday 2026-11-04. */
import { describe, expect, test } from "vitest";
import { trendsOf } from "../trends";

const TODAY = "2026-11-04";

let saved = 0;
/**
 * @param {string} date
 * @param {unknown[]} sets
 * @param {string} [name]
 */
const session = (date, sets, name = "Squat") => {
  saved += 1;
  return {
    id: `s-${saved}`,
    date,
    createdAt: new Date(Date.UTC(2026, 0, 1) + saved * 1000).toISOString(),
    exerciseSets: [{ name, sets }]
  };
};
/**
 * @param {number | null} reps
 * @param {number | null} [loadKg]
 * @param {number | string | null} [rpe]
 */
const set = (reps, loadKg = null, rpe = null) => ({ reps, loadKg, rpe });

/** @param {unknown[]} sessions */
const flags = (sessions) => trendsOf(sessions, TODAY).map((trend) => trend.flag);

/**
 * One earlier session and two recent ones, the recent two logging `recent`.
 * @param {unknown[]} earlier
 * @param {unknown[]} recent
 */
const block = (earlier, recent = earlier) => [
  session("2026-10-12", earlier),
  session("2026-10-26", recent),
  session("2026-11-02", recent)
];

describe("a stalled lift", () => {
  test("is one whose last two weeks beat nothing from the four before", () => {
    expect(trendsOf(block([set(5, 100)]), TODAY)).toEqual([{ name: "Squat", flag: "stalled" }]);
  });

  test.each([
    ["a heavier load", set(5, 102.5)],
    ["more reps at the same load", set(6, 100)],
    ["a better e1RM at a lighter load", set(10, 95)]
  ])("is not one with %s", (_label, better) => {
    expect(flags(block([set(5, 100)], [better]))).toEqual([]);
  });

  test("is judged by its heaviest set when every set is above 10 reps", () => {
    expect(flags(block([set(12, 100)]))).toEqual(["stalled"]);
    expect(flags(block([set(12, 100)], [set(13, 100)]))).toEqual([]);
  });

  test("counts more reps only for a bodyweight lift", () => {
    expect(flags(block([set(8)]))).toEqual(["stalled"]);
    expect(flags(block([set(8)], [set(9)]))).toEqual([]);
    expect(flags(block([set(5, 100), set(10)], [set(5, 100), set(15)]))).toEqual(["stalled"]);
  });

  test("is not one when the earlier sessions carry no load and the recent ones do", () => {
    expect(flags(block([set(8)], [set(5, 100)]))).toEqual([]);
  });

  // With the last session on 11-02, recent is after 10-19 and earlier 09-21 to 10-19.
  test.each([
    ["2026-10-19", ["stalled"]],
    ["2026-10-20", []],
    ["2026-09-21", ["stalled"]],
    ["2026-09-20", []]
  ])("with its earlier session on %s, gives %j", (date, expected) => {
    const sets = [set(5, 100)];
    expect(
      flags([session(date, sets), session("2026-10-26", sets), session("2026-11-02", sets)])
    ).toEqual(expected);
  });

  test("needs two recent sessions", () => {
    const sets = [set(5, 100)];
    expect(flags([session("2026-10-12", sets), session("2026-11-02", sets)])).toEqual([]);
  });

  test("counts no session without a rep", () => {
    const sets = [set(5, 100)];
    expect(
      flags([
        session("2026-10-12", sets),
        session("2026-10-26", [set(0, 100)]),
        session("2026-11-02", sets)
      ])
    ).toEqual([]);
    expect(flags(block([set(null)]))).toEqual([]);
  });

  test.each([
    ["2026-10-21", ["stalled"]],
    ["2026-10-20", []]
  ])("last trained on %s, gives %j", (last, expected) => {
    const sets = [set(5, 100)];
    expect(
      flags([session("2026-09-29", sets), session("2026-10-13", sets), session(last, sets)])
    ).toEqual(expected);
  });
});

/**
 * Three sessions at 100 kg with no earlier session, so nothing can be stalled.
 * @param {(number | string | null)[]} rpes
 * @param {number | null} [loadKg]
 */
const run = (rpes, loadKg = 100) =>
  ["2026-10-26", "2026-10-28", "2026-11-02"].map((date, index) =>
    session(date, [set(5, loadKg, rpes[index])])
  );

describe("rising effort", () => {
  test("is three sessions at one load, each harder, the last above 8", () => {
    expect(trendsOf(run([7, 8, 9]), TODAY)).toEqual([
      { name: "Squat", flag: "effort", loadKg: 100 }
    ]);
  });

  test.each([
    ["the last at 8", run([6, 7, 8])],
    ["no rise", run([9, 9, 9])],
    ["a null RPE", run([7, null, 9])],
    ["a blank RPE", run([7, "", 9])],
    ["no load", run([7, 8, 9], null)],
    ["a 0 kg load", run([7, 8, 9], 0)],
    ["two sessions", run([7, 8, 9]).slice(1)]
  ])("is not flagged with %s", (_label, sessions) => {
    expect(flags(sessions)).toEqual([]);
  });

  test("is not flagged when the working load changed", () => {
    const [, second, third] = run([7, 8, 9]);
    expect(flags([session("2026-10-26", [set(5, 97.5, 7)]), second, third])).toEqual([]);
  });

  test("reads only the sets at a session's heaviest load", () => {
    const [, second, third] = run([7, 8, 9]);
    const first = session("2026-10-26", [set(5, 100, 7), set(5, 80, 10)]);
    expect(flags([first, second, third])).toEqual(["effort"]);
  });

  // The window opens 28 days before Monday 11-02.
  test.each([
    ["2026-10-05", true],
    ["2026-10-04", false]
  ])("with its first session on %s, is flagged: %j", (date, expected) => {
    const [, second, third] = run([7, 8, 9]);
    expect(flags([session(date, [set(5, 100, 7)]), second, third]).includes("effort")).toBe(
      expected
    );
  });

  // The later session also becomes the lift's last, so it reads as stalled too.
  test("ignores a session dated after this week", () => {
    expect(flags([...run([7, 8, 9]), session("2026-11-09", [set(5, 100, 6)])])).toContain("effort");
  });
});

describe("the flags together", () => {
  test("list the lift trained last first, its stall before its effort", () => {
    const bench = block([set(5, 80)]).map((entry) => ({
      ...entry,
      exerciseSets: [{ name: "Bench press", sets: entry.exerciseSets[0].sets }]
    }));
    const squat = [
      session("2026-10-12", [set(5, 100, 7)]),
      session("2026-10-26", [set(5, 100, 8)], "squat "),
      session("2026-11-03", [set(5, 100, 9)])
    ];

    expect(trendsOf([...bench, ...squat], TODAY)).toEqual([
      { name: "Squat", flag: "stalled" },
      { name: "Squat", flag: "effort", loadKg: 100 },
      { name: "Bench press", flag: "stalled" }
    ]);
  });

  test("ignore a session with no date, and anything that is not a list", () => {
    expect(trendsOf([session("", [set(5, 100)])], TODAY)).toEqual([]);
    expect(trendsOf(undefined, TODAY)).toEqual([]);
  });
});
```

- [ ] **Step 2: Write the contract test**

`client/src/pages/dashboard/lib/__tests__/trends.contract.test.js`:

```js
/**
 * The panel's "felt harder" flag and the plan's RPE deload are one rule in two
 * places; this runs both on the same sessions. Every case ends before this week,
 * the part of the history both read.
 */
import { describe, expect, test } from "vitest";
import { trendsOf } from "../trends";
import { buildProgression } from "../../../../../../server/src/services/planning/progression.js";

const TODAY = "2026-11-04";
const LIFT = "Contract lift";
const DATES = ["2026-10-19", "2026-10-23", "2026-10-28"];

/**
 * @param {number | null} rpe
 * @param {number | null} [loadKg]
 */
const set = (rpe, loadKg = 100) => ({ reps: 5, loadKg, rpe });

/**
 * @param {Record<string, unknown>[][]} setsBySession
 * @param {string[]} [dates]
 */
const logged = (setsBySession, dates = DATES) =>
  setsBySession.map((sets, index) => ({
    id: `s-${index}`,
    date: dates[index],
    createdAt: `${dates[index]}T10:00:00.000Z`,
    exerciseSets: [{ name: LIFT, sets }]
  }));

/** @param {ReturnType<typeof logged>} sessions */
const planDeloads = (sessions) => {
  const progression = buildProgression({
    plan: {
      level: "intermediate",
      injuries: "",
      payload:
        /** @type {import("../../../../../../server/src/services/dashboard/planPayloadService.js").PlanPayload} */ (
          /** @type {unknown} */ ({
            days: [{ prescriptions: [{ name: LIFT, sets: 3, reps: { min: 3, max: 8 } }] }]
          })
        )
    },
    sessions,
    decisions: {},
    today: TODAY,
    notes: ""
  });
  return progression?.lifts[0].why.startsWith("RPE rose") ?? false;
};

/** @param {ReturnType<typeof logged>} sessions */
const panelFlags = (sessions) => trendsOf(sessions, TODAY).some((trend) => trend.flag === "effort");

describe("the panel's effort flag agrees with the plan's deload", () => {
  test.each([
    ["a rise past 8", logged([[set(7)], [set(8)], [set(9)]]), true],
    ["a rise ending at 8", logged([[set(6)], [set(7)], [set(8)]]), false],
    ["a flat effort", logged([[set(9)], [set(9)], [set(9)]]), false],
    ["a changed load", logged([[set(7, 97.5)], [set(8)], [set(9)]]), false],
    ["a missing RPE", logged([[set(7)], [set(null)], [set(9)]]), false],
    ["two sessions", logged([[set(8)], [set(9)]], DATES.slice(1)), false],
    ["a lighter back-off set", logged([[set(7), set(10, 80)], [set(8.5)], [set(9)]]), true],
    [
      "averaged sets",
      logged([
        [set(7), set(8)],
        [set(8), set(8.5)],
        [set(8), set(9)]
      ]),
      true
    ],
    [
      "an older hard session",
      logged([[set(9.5)], [set(7)], [set(8)], [set(9)]], ["2026-10-12", ...DATES]),
      true
    ],
    [
      "a first session outside the window",
      logged([[set(7)], [set(8)], [set(9)]], ["2026-10-04", "2026-10-23", "2026-10-28"]),
      false
    ]
  ])("%s", (_label, sessions, expected) => {
    expect(planDeloads(sessions)).toBe(expected);
    expect(panelFlags(sessions)).toBe(expected);
  });
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `npm run test -w client -- src/pages/dashboard/lib/__tests__/trends`
Expected: FAIL, `Failed to resolve import "../trends"`.

- [ ] **Step 4: Write `client/src/pages/dashboard/lib/trends.js`**

```js
/**
 * Logs' trend flags (roadmap D3): the lifts with no new best in two weeks, and
 * the lifts that felt harder at one load three sessions running.
 */
import { toNumberOrNull } from "../../../lib/units";
import { dayOf, inOrder, liftsIn, loadOf, noBests, raise, repsOf, weekStartOf } from "./progress";

/**
 * One thing worth a look about a lift; `loadKg` is the load that felt harder.
 * @typedef {{ name: string, flag: "stalled" } | { name: string, flag: "effort", loadKg: number }} Trend
 */

/** @typedef {{ day: number, sets: any[] }} Entry */

const ACTIVE_DAYS = 14;
const RECENT_DAYS = 14;
const EARLIER_DAYS = 42;
// The effort rule is the server's (services/planning/progression.js), and
// trends.contract.test.js holds these to it.
const WINDOW_DAYS = 28;
const EASY_RPE = 8;

/**
 * Each lift's sessions in order, with its latest spelling and the place of the
 * session it was last trained in.
 * @param {unknown} sessions
 */
const byLift = (sessions) => {
  /** @type {Map<string, { name: string, lastSession: number, history: Entry[] }>} */
  const lifts = new Map();
  inOrder(sessions).forEach(({ session, day }, index) => {
    for (const [key, { name, sets }] of liftsIn(session)) {
      const lift = lifts.get(key) ?? { name, lastSession: index, history: [] };
      lift.name = name;
      lift.lastSession = index;
      lift.history.push({ day, sets });
      lifts.set(key, lift);
    }
  });
  return lifts;
};

/**
 * Whether the two weeks up to the lift's last session, two sessions at least,
 * beat nothing from the four weeks before them.
 * @param {Entry[]} history
 */
const isStalled = (history) => {
  const loaded = history.some(({ sets }) => sets.some((set) => loadOf(set) !== null));
  const repped = history.filter(({ sets }) => sets.some((set) => repsOf(set) !== null));
  if (!repped.length) return false;
  const lastDay = repped[repped.length - 1].day;
  const cut = lastDay - RECENT_DAYS;
  const recent = repped.filter(({ day }) => day > cut);
  const earlier = repped.filter(({ day }) => day <= cut && day >= lastDay - EARLIER_DAYS);
  if (recent.length < 2 || !earlier.length) return false;
  const best = noBests();
  for (const { sets } of earlier) raise(best, sets, "");
  if (loaded && best.heaviestKg === null) return false;
  // Each set is measured against the earlier bests alone, and a loaded lift's
  // unloaded reps are no record.
  return !recent.some(({ sets }) =>
    sets.some((set) => raise({ ...best }, [set], "").some((record) => !loaded || record !== "reps"))
  );
};

/**
 * A session's working load, the heaviest it logged, and the average RPE at that
 * load, null when none has one; nothing when no set carries a load.
 * @param {Entry} entry
 */
const effortOf = ({ sets }) => {
  const loads = sets.flatMap((set) => {
    const kg = loadOf(set);
    return kg === null ? [] : [{ kg, rpe: toNumberOrNull(set.rpe) }];
  });
  if (!loads.length) return [];
  const working = Math.max(...loads.map(({ kg }) => kg));
  const rpes = loads.flatMap(({ kg, rpe }) => (kg === working && rpe !== null ? [rpe] : []));
  const rpe = rpes.length ? rpes.reduce((sum, value) => sum + value, 0) / rpes.length : null;
  return [{ working, rpe }];
};

/**
 * The load the lift's last three sessions shared while each felt harder than
 * the one before, the last above 8, or null. A session with no RPE breaks the run.
 * @param {Entry[]} history
 * @param {number} monday this week's, as a day count
 */
const harderLoad = (history, monday) => {
  const run = history
    .filter(({ day }) => day >= monday - WINDOW_DAYS && day < monday + 7)
    .flatMap(effortOf)
    .slice(-3);
  if (run.length < 3) return null;
  const [first, second, last] = run;
  if (first.working !== last.working || second.working !== last.working) return null;
  if (first.rpe === null || second.rpe === null || last.rpe === null) return null;
  const rising = first.rpe < second.rpe && second.rpe < last.rpe && last.rpe > EASY_RPE;
  return rising ? last.working : null;
};

/**
 * The flags for the lifts trained in the two weeks up to `today`, a
 * "YYYY-MM-DD", most recently trained first, a lift's stall before its effort.
 * @param {unknown} sessions
 * @param {string} today
 * @returns {Trend[]}
 */
export const trendsOf = (sessions, today) => {
  const now = dayOf(today);
  const monday = weekStartOf(now);
  return [...byLift(sessions).values()]
    .filter(({ history }) => now - history[history.length - 1].day <= ACTIVE_DAYS)
    .sort((a, b) => b.lastSession - a.lastSession)
    .flatMap(({ name, history }) => {
      /** @type {Trend[]} */
      const trends = [];
      if (isStalled(history)) trends.push({ name, flag: "stalled" });
      const loadKg = harderLoad(history, monday);
      if (loadKg !== null) trends.push({ name, flag: "effort", loadKg });
      return trends;
    });
};
```

- [ ] **Step 5: Run the tests**

Run: `npm run test -w client -- src/pages/dashboard/lib/__tests__/trends`
Expected: PASS, both files. A failure here is a finding about the rule or the fixture: check it against the spec before changing either.

- [ ] **Step 6: Prove the two subtle guards are tested**

Make each edit, run Step 5's command, expect FAIL, then undo it:

1. delete `if (loaded && best.heaviestKg === null) return false;`
2. change `day < monday + 7` to `day < monday`

- [ ] **Step 7: Format, then commit** (when asked)

```bash
npx prettier --write client/src/pages/dashboard/lib
git add client/src/pages/dashboard/lib
git commit -m "feat: find stalled lifts and rising effort"
```

---

### Task 3: The "Worth a look" block

**Files:**

- Modify: `client/src/pages/dashboard/components/ProgressPanel.jsx`
- Test: `client/src/pages/dashboard/components/__tests__/ProgressPanel.test.jsx`

**Interfaces consumed:** `trendsOf(sessions, today)` from Task 2.

- [ ] **Step 1: Write the failing tests**

Add to `ProgressPanel.test.jsx`, before `describe("PrTag"`:

```jsx
/**
 * One lift at 100 kg for 5 on three dates, with an RPE for each or none.
 * @param {string} name
 * @param {string[]} dates
 * @param {(number | null)[]} [rpes]
 */
const sameLoad = (name, dates, rpes = []) =>
  dates.map((date, index) =>
    session(date, [exercise(name, "squat", [{ ...reps(5, 100), rpe: rpes[index] ?? null }])])
  );
// A stall needs an earlier session; effort alone has all three within two weeks.
const stalledBench = () => sameLoad("Bench press", ["2026-10-12", "2026-10-26", "2026-11-02"]);
const harderSquat = () => sameLoad("Squat", ["2026-10-26", "2026-10-28", "2026-11-03"], [7, 8, 9]);

const trendLines = () =>
  within(screen.getByRole("list", { name: "Worth a look" }))
    .getAllByRole("listitem")
    .map((item) => item.textContent);
const EASIER_WEEK = "If this goes on, take an easier week.";

describe("worth a look", () => {
  test("names each flag, the lift trained last first, and suggests an easier week", () => {
    renderPanel([...stalledBench(), ...harderSquat()]);

    expect(trendLines()).toEqual([
      "Squat: felt harder at 100 kg three sessions running",
      "Bench press: no new best in the last 2 weeks"
    ]);
    expect(screen.getByText(EASIER_WEEK)).toBeInTheDocument();
  });

  test("shows the load in pounds under an imperial region", () => {
    renderPanel(harderSquat(), "imperial");

    expect(trendLines()).toEqual(["Squat: felt harder at 220.5 lb three sessions running"]);
    expect(screen.queryByText(EASIER_WEEK)).toBeNull();
  });

  test("counts a lift with both flags once", () => {
    renderPanel(sameLoad("Squat", ["2026-10-12", "2026-10-26", "2026-11-02"], [7, 8, 9]));

    expect(trendLines()).toHaveLength(2);
    expect(screen.queryByText(EASIER_WEEK)).toBeNull();
  });

  test("is left out when nothing is flagged", () => {
    renderPanel(liftsOnDays(3));

    expect(screen.queryByRole("heading", { name: "Worth a look" })).toBeNull();
    expect(screen.queryByText(EASIER_WEEK)).toBeNull();
  });
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm run test -w client -- src/pages/dashboard/components/__tests__/ProgressPanel.test.jsx`
Expected: FAIL, `Unable to find an accessible element with the role "list" and name "Worth a look"`. The "left out" test passes already.

- [ ] **Step 3: Add the block to `ProgressPanel.jsx`**

Replace the header:

```js
/**
 * Logs' Progress panel (roadmap B2): this week's hard sets per muscle group
 * against the four before and each lift's records (progress.js), the lifts worth
 * a look (trends.js), and a workout row's PR tag for a session that set a record.
 */
```

Add the import after the `progress` one:

```js
import { trendsOf } from "../lib/trends";
```

Add after `recordLine`:

```js
/**
 * One flag's line, its load in the region's unit.
 * @param {import("../lib/trends.js").Trend} trend
 * @param {"metric" | "imperial"} system
 */
const trendLine = (trend, system) =>
  trend.flag === "stalled"
    ? `${trend.name}: no new best in the last 2 weeks`
    : `${trend.name}: felt harder at ${fromLoadKg(trend.loadKg, system)} ${weightUnit(system)} three sessions running`;
```

Inside the component, after `const recordsId = useId();` add:

```js
const trendsId = useId();
```

and after the `records` line:

```js
const trends = useMemo(() => trendsOf(sessions, today), [sessions, today]);
// Two flags on one lift are one lift struggling, not two.
const flaggedLifts = new Set(trends.map((trend) => trend.name)).size;
```

Between the "This week's sets" block and the `{/* ---- Records ---- */}` comment add:

```text
      {/* ---- Worth a look ---- */}
      {!!trends.length && (
        <div className="progress-block">
          <h4 id={trendsId}>Worth a look</h4>
          <ul className="progress-records" aria-labelledby={trendsId}>
            {trends.map((trend) => (
              <li key={`${trend.flag}-${trend.name.toLowerCase()}`}>
                {trendLine(trend, measurementSystem)}
              </li>
            ))}
          </ul>
          {flaggedLifts > 1 && (
            <p className="muted progress-note">If this goes on, take an easier week.</p>
          )}
        </div>
      )}
```

The block reuses the records' classes, so no stylesheet changes.

In the component's own `/** */` comment, change "The sets table and the records each show only when they have a row" to "The sets table, the flags and the records each show only when they have a row".

- [ ] **Step 4: Run the tests**

Run: `npm run test -w client -- src/pages/dashboard/components/__tests__/ProgressPanel.test.jsx src/pages/dashboard/views/__tests__/WorkoutsView.test.jsx`
Expected: PASS.

- [ ] **Step 5: Format and run the whole gate**

```bash
npx prettier --write client/src/pages/dashboard
docker compose up -d   # or: npm run postgres:local:start -w server
npm run test:coverage > "$TMPDIR/d3-coverage.log" 2>&1; echo $?
npm run lint
npm run typecheck
npm run format:check
npm run knip
npm run build
```

Expected: every command exits 0. Read the log's `Tests` lines. Give the log a path in the scratch directory if `$TMPDIR` is unset.

- [ ] **Step 6: See it in the app**

Run `npm run dev`, sign up a throwaway local account, log one lift at the same load and reps on three dates (today, 3 days ago, 3 weeks ago), and open Logs. Expected: "Worth a look" between the sets table and the records, with the stall line. Check a phone-width window too. Delete the account afterwards and stop the dev server.

- [ ] **Step 7: Commit** (when asked)

```bash
git add client/src/pages/dashboard/components
git commit -m "feat: show stalled lifts and rising effort in Progress"
```

---

### Task 4: Record it on the roadmap (after the code PR merges)

- [ ] **Step 1:** On the "AI Workout Roadmap" artifact, set `status/D3` to done in its `status` collection, with a note naming the PR and saying it was built in JavaScript in the browser, not as a Python job.
- [ ] **Step 2:** Edit the D3 entry in the page to say what was built: stalled-lift and rising-effort flags in Logs' Progress panel; no job, table or server change.
