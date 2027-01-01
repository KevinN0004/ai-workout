# Project Organisation Implementation Plan

Status: **applied** 2026-12-31, in #628 (`684e79b`), #629 (`e074411`), #630 (`1989a26`), #631 (`9fb1352`) and #632 (`c71d45d`). This plan and its spec went in as #627 (`0f18cc1`).

Done differently from the text:

- **Task 5 did not stand alone.** It was built on task 4's branch with task 1's merged in, not on `main`: it edits `index.js` after both, and imports a module task 4 creates. After the other four merged, GitHub reported conflicts when asked to update #632. The branches have two common ancestors and git merges them cleanly, so `main` was merged into it locally (`9350296`).
- **More comments were stale than Step 10 lists:** in `client/src/app/errorTracking.js`, `generateRoutes.js`, `sessionService.js`, `envValidationService.test.js`, `rateLimitStore.test.js` and `staticClient.test.js`.
- **The gates ran `test:scripts` and `test:coverage` instead of `npm test` and `test:coverage`,** which cover the same suites once.
- **The end-to-end suite needed `CLIENT_DIST_PATH`** set to a copy of the build outside the worktree. The server does not serve the page from a path with a dot-folder such as `.claude/`, so 12 tests failed and 7 did not run at first; then all 53 passed. The fault is older than this work and is not fixed.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Text matches the code, hooks stop leaving folders, the dashboard's views and the range formatter are written once, the plan and input-cleaning modules sit with their domain, and the rate limiters and security headers are modules of their own.

**Architecture:** Five PRs after the docs one, each standing alone. None changes what a user or an API caller can observe: the first is text, the second a hook's working folder, the third removes repeated code, the fourth moves modules and their imports, and the fifth moves the limiters and headers into two middleware modules that `index.js` calls in the same order.

**Tech Stack:** JavaScript with JSDoc types (`checkJs`), React 19, Express 5, express-rate-limit, helmet, Vitest 5.

**Spec:** `docs/specs/2026-12-31-project-organisation-design.md`

Task 0 (the local clean-up) is done: see the spec, "Done on 2026-12-31".

**Checked before writing this down:** on 2026-12-31 the edits of all five tasks were applied together to a throwaway copy of `8bd657b`. Client tests passed, and server tests passed against a scratch Postgres 18, with coverage leaving the same number of statements, branches, functions and lines uncovered. Lint, knip, the format check (after formatting the edited imports) and the build were clean. The end-to-end suite was not run, and no task was tried on its own.

## Global constraints

- Run every command from the repository root, in Git Bash, with an uppercase drive letter (`D:/ai-workout`, or the worktree's own path).
- Before a server test run, `export REDIS_URL= REDIS_HOST= SENTRY_DSN=`. Postgres must be listening; `npm run postgres:local:start -w server` starts it, and does not return when piped.
- Never read `server/.env`.
- In a git worktree, run `npm install` there first. `server/` pins its own `@types/node`, and without it the type check fails in `requestContext.test.js`; one script test also needs `node_modules` at the root.
- Run `npx prettier --write` on the files you edited before the gates: moving or removing a name rewraps its statement.
- Every new source file opens with a header comment of at most four lines of text; every export has a prose `/** */` summary (`docs/code-readability-sop.md`).
- Every task ends with the gates: `npm test`, `npm run test:coverage`, `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm run knip`, `npm run build`.
- No coverage floor changes.
- Read a test run's `Tests` line, and redirect instead of piping when a command's exit code matters.
- Commit and push only when the owner asks. Each merge needs the owner to name the PR. One PR per task, after the docs PR that holds the spec and this plan.
- Line numbers below are `8bd657b`'s. Find the text, not the number, if `main` has moved.

## Files

| Task | Create                                                        | Modify or move                                                                                          |
| ---- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1    |                                                               | READMEs, `Dockerfile`, six dated documents, comments in `index.js` and `errorTrackingService.js`        |
| 2    |                                                               | `scripts/run-claude-helper.cjs`, its test                                                               |
| 3    |                                                               | `lib/constants.js`, `DashboardPage.jsx`, `lib/exerciseSets.js`, `lib/workoutSession.js`, `planUtils.js` |
| 4    | `server/src/services/http/inputCoercion.js`, its test         | the two plan modules, their tests and fixtures (moved), every importer                                  |
| 5    | `server/src/middleware/rateLimiters.js`, `securityHeaders.js` | `server/src/index.js`, three test files, stale comments, ADR 0004, READMEs                              |

---

### Task 1: Text the code has outgrown (PR 1)

**Files:**

- Modify: `server/README.md`, `client/README.md`, `README.md`, `Dockerfile`, `server/src/index.js` (comments), `server/src/services/platform/errorTrackingService.js` (comment), and the specs and plans dated 2026-12-25, 2026-12-26 and 2026-12-27

- [ ] **Step 1: Branch**

```bash
git switch -c docs/fix-stale-text origin/main
```

- [ ] **Step 2: `server/README.md`, the sign-up bullet**

Replace

```text
- **Signup does not validate the shape of an email**, only that it is a non-empty string
  of at most 254 characters (`signupBodySchema`). The address is a login identifier and
  the app sends no mail, so this is a data-quality gap rather than a hole; adding a format
  check would reject addresses existing rows may already hold.
```

with

```text
- **Signup checks the shape of an email**, lower-cased, against zod's address pattern
  (`signupEmailSchema`), and answers its own message when it fails. Login does not, so an
  account made before the check still signs in. The address is at most 254 characters
  (`signupBodySchema`).
```

- [ ] **Step 3: `server/README.md`, the layout tree and the data-access table**

In the tree, change the comments of three lines to:

```text
|-- scripts/                    # Migration runner, local Postgres, Strava webhook, db push guard
|   |-- middleware/             # Request context, request text checks and error handling
|   `-- services/               # auth, dashboard, external, http, integrations, planning, platform
```

In the table under "Data access", add after the `rowValues.js` row (Prettier aligns the columns in Step 8):

```text
| `exerciseSetReads.js` | Loads workouts' logged sets, up to a limit per read |
| `uniqueIndexRetry.js` | Runs a save again when a concurrent one took its id |
```

- [ ] **Step 4: `client/README.md`**

Under "API Access", change `(40 s for plan generation, 5 s for logout)` to `(20 s for plan generation, 5 s for logout)`.

- [ ] **Step 5: `README.md`**

Under "Deployment", replace

```text
- every request the client makes is a relative path — each `/api/...` call in
  `client/src` is a literal, with no base-URL constant — so a bundle served from
  another host sends `/api/auth/me` to that host, and CORS is never reached
```

with

```text
- every request the client makes to this server is a relative path — each `/api/...`
  call in `client/src` is a literal, with no base-URL constant — so a bundle served
  from another host sends `/api/auth/me` to that host, and CORS is never reached
  (only the weather goes elsewhere, straight to Open-Meteo)
```

In "Repository Layout", change the `server/scripts/` and `middleware/` comments, and add the `mobile/` line after the two `e2e/` lines:

```text
|   |-- scripts/              # local Postgres, migration runner, Strava webhook, db push guard
|       |-- middleware/       # request context, request text checks, error handler
|-- mobile/                   # Capacitor Android shell that loads the live site
```

- [ ] **Step 6: `Dockerfile`, lines 3 to 6**

```text
# One image, not two, because the client cannot reach a cross-origin API:
# every request it makes to the server is a relative /api path and both cookies
# are SameSite=Lax. See server/src/staticClient.js for the full reasoning. The
# server serves client/dist itself, so this image is the whole deployable.
```

- [ ] **Step 7: The two code comments, and the status lines**

`server/src/index.js`, above `upstreamIpRateLimitWindowMs` (line 382), replace

```text
// Requests to the routes that call an outside service, per IP, in an hour. The
// quotas are the app's own: Open-Meteo allows its callers 10,000 a day and
// OpenAQ 60 a minute, so the /api limit alone lets one IP spend Open-Meteo's
// day in about eight hours. A dashboard visit takes two.
```

with

```text
// Requests to the routes that call an outside service, per IP, in an hour. The
// quotas are the app's own: OpenAQ allows its callers 60 a minute, so the /api
// limit alone lets one IP use up that allowance for every visitor. A dashboard
// load takes one, for the air quality.
```

and at line 882 change `// The routes that call Open-Meteo, OpenAQ, wger or TheMealDB for a request.` to `// The routes that call OpenAQ, wger or TheMealDB for a request.`

`server/src/services/platform/errorTrackingService.js`, replace

```text
// `urlQueryParams` is stricter than the guide: `false` rather than its deny
// list. The weather and air-quality routes take the visitor's coordinates as
// query parameters, and the server's own Open-Meteo request carries them too,
// so with queries collected they reach the event's request URL and query
// string and every outgoing-request breadcrumb. `false` drops the query from
// all three, as the log lines drop it.
```

with

```text
// `urlQueryParams` is stricter than the guide: `false` rather than its deny
// list. The air-quality route takes the visitor's coordinates as query
// parameters, and its OpenAQ request carries them too, so with queries
// collected they reach the event's request URL and query string and every
// outgoing-request breadcrumb. `false` drops the query from all three, as the
// log lines drop it.
```

Under the title of each dated document, add a blank line and its status line. Change nothing else in them.

| Documents                                                                | Line to add                                                                   |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `docs/specs/2026-12-25-plateau-and-effort-trends-design.md` and its plan | ``Status: **applied** 2026-12-26, in #601 (`1761cc9`) and #602 (`8cb59d0`).`` |
| `docs/specs/2026-12-26-browser-direct-weather-design.md` and its plan    | ``Status: **applied** 2026-12-27, in #603 (`e944dd9`) and #604 (`7303a0a`).`` |
| `docs/specs/2026-12-27-android-health-shell-design.md` and its plan      | ``Status: **applied** 2026-12-29, in #605 (`40221fb`) and #609 (`79ade5c`).`` |

- [ ] **Step 8: Check**

```bash
npx prettier --write README.md client/README.md server/README.md docs/specs/2026-12-2[567]-*.md docs/plans/2026-12-2[567]-*.md
git diff --stat
git grep -nE "40 s for plan|does not validate the shape|server's own Open-Meteo|call Open-Meteo" -- README.md client/README.md server
```

Expected: the diff lists only the files above, and `git grep` prints nothing. Then run the gates.

- [ ] **Step 9: Commit** (when the owner has asked)

```bash
git add README.md client/README.md server/README.md Dockerfile server/src/index.js server/src/services/platform/errorTrackingService.js docs/specs docs/plans
git commit -m "docs: correct text the code has outgrown"
```

---

### Task 2: Hook helpers run at the project root (PR 2)

**Files:**

- Modify: `scripts/run-claude-helper.cjs`
- Test: `scripts/__tests__/repo-invariants.test.mjs` (the `describe("scripts/run-claude-helper.cjs", …)` block, line 385)

- [ ] **Step 1: Branch**

```bash
git switch -c fix/helper-working-folder origin/main
```

- [ ] **Step 2: Write the failing test**

Add `realpathSync,` to the `node:fs` import at the top of the test file, after `readFileSync,`. Then add this test at the end of the `describe` block:

```js
// A helper keeps its state under the folder it runs in, so one started while the
// shell was in client/ or server/ left a .claude-flow/ folder there.
test("runs the helper at the project root, wherever the shell is", () => {
  const dir = projectWith("console.log(process.cwd());");
  const elsewhere = path.join(dir, "client");
  mkdirSync(elsewhere);
  const result = spawnSync(process.execPath, [wrapper, "h.cjs"], {
    cwd: elsewhere,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    encoding: "utf8"
  });

  // Compared as real paths: Windows may name the temp folder the short way.
  expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(dir));
});
```

- [ ] **Step 3: Run it to see it fail**

```bash
npx vitest run scripts/__tests__/repo-invariants.test.mjs -t "project root"
```

Expected: FAIL, the received path ending in `client`.

- [ ] **Step 4: Fix the wrapper**

In `scripts/run-claude-helper.cjs`, change the `spawnSync` line to:

```js
const result = spawnSync(process.execPath, [helper, ...args], { cwd: root, stdio: "inherit" });
```

and at the end of the block comment above the requires (not the file header, which is at its four lines), add:

```text
 * It runs at the project root, since claude-flow's helpers keep their state
 * under the folder they run in.
```

- [ ] **Step 5: Run the script tests and the hook checks**

```bash
npm run test:scripts
node scripts/run-claude-helper.cjs hook-handler.cjs status >/dev/null 2>&1; echo $?
```

Expected: all pass, and `0`. Then run the gates.

- [ ] **Step 6: Commit** (when the owner has asked)

```bash
git add scripts/run-claude-helper.cjs scripts/__tests__/repo-invariants.test.mjs
git commit -m "fix: run hook helpers at the project root"
```

---

### Task 3: One list of views and one range formatter (PR 3)

**Files:**

- Modify: `client/src/lib/constants.js`, `client/src/pages/dashboard/DashboardPage.jsx`, `client/src/lib/exerciseSets.js`, `client/src/lib/workoutSession.js`, `client/src/pages/dashboard/lib/planUtils.js`, `client/README.md`
- Test: `client/src/lib/__tests__/constants.test.js`, `client/src/lib/__tests__/exerciseSets.test.js`

**Interfaces produced:** `DASHBOARD_VIEWS: string[]` from `lib/constants.js`; `rangeText(range: { min: number, max: number } | null): string` from `lib/exerciseSets.js`.

- [ ] **Step 1: Branch**

```bash
git switch -c refactor/client-single-sources origin/main
```

- [ ] **Step 2: Write the failing tests**

In `constants.test.js`, add `DASHBOARD_ROUTE_VIEW_MAP,` and `DASHBOARD_VIEWS,` to the import from `"../constants"`, and append:

```js
describe("the dashboard's views", () => {
  test("are the eight the page renders", () => {
    expect(DASHBOARD_VIEWS).toEqual([
      "summary",
      "workouts",
      "calories",
      "plans",
      "meal",
      "tips",
      "settings",
      "home"
    ]);
  });

  test("each is named by its own URL slug, and no slug is the summary", () => {
    expect(DASHBOARD_ROUTE_VIEW_MAP).toEqual({
      "": "summary",
      ...Object.fromEntries(DASHBOARD_VIEWS.map((view) => [view, view]))
    });
  });
});
```

In `exerciseSets.test.js`, add `rangeText,` to the import from `"../exerciseSets"`, and append:

```js
describe("rangeText", () => {
  test.each([
    [{ min: 8, max: 10 }, "8-10"],
    [{ min: 30, max: 30 }, "30"],
    [null, ""]
  ])("%j reads %j", (range, text) => {
    expect(rangeText(range)).toBe(text);
  });
});
```

- [ ] **Step 3: Run them to see them fail**

```bash
npm run test -w client -- src/lib/__tests__/constants.test.js src/lib/__tests__/exerciseSets.test.js
```

Expected: FAIL — `DASHBOARD_VIEWS` is undefined and `rangeText` is not a function.

- [ ] **Step 4: One list of views**

In `client/src/lib/constants.js`, replace the `DASHBOARD_ROUTE_VIEW_MAP` block with:

```js
/**
 * Every dashboard view, by the name its URL carries: one per branch of
 * DashboardPage's renderActiveDashboardView. "summary" is /dashboard itself.
 */
export const DASHBOARD_VIEWS = [
  "summary",
  "workouts",
  "calories",
  "plans",
  "meal",
  "tips",
  "settings",
  "home"
];

/**
 * The view a "/dashboard/<slug>" URL names: each view under its own name, and no
 * slug at all as the summary.
 * @type {Record<string, string>}
 */
export const DASHBOARD_ROUTE_VIEW_MAP = {
  "": "summary",
  ...Object.fromEntries(DASHBOARD_VIEWS.map((view) => [view, view]))
};
```

In `DashboardPage.jsx`:

1. After `import { NO_PLAN_LINK } from "../../lib/plans";`, add `import { DASHBOARD_VIEWS } from "../../lib/constants";`
2. Replace the whole `DASH_VIEW_TO_ROUTE` object literal (its `@type` line included) with:

```js
/** @type {Record<string, string>} */
const DASH_VIEW_TO_ROUTE = Object.fromEntries(
  DASHBOARD_VIEWS.map((view) => [view, view === "summary" ? "/dashboard" : `/dashboard/${view}`])
);
```

3. Delete `DASH_VIEW_ORDER` and its comment (`// Every view the page can render, one per branch of renderActiveDashboardView.`).
4. Change `DASH_VIEW_ORDER.includes(dashView)` to `DASHBOARD_VIEWS.includes(dashView)`.

`DASH_DRAWER_ITEMS` stays: it is a subset, with labels.

- [ ] **Step 5: One range formatter**

In `client/src/lib/exerciseSets.js`, add above `newCard`:

```js
/**
 * A prescribed range as a card writes it, in a field or its placeholder:
 * "8-10", or "30" when it is one value; "" for none.
 * @param {{ min: number, max: number } | null} range
 */
export const rangeText = (range) =>
  range ? (range.min === range.max ? `${range.min}` : `${range.min}-${range.max}`) : "";
```

In `client/src/lib/workoutSession.js`: delete `rangeTextOf` and its comment, add `rangeText` to the import from `"./exerciseSets"`, and use `rangeText` in the two places in `replaceExercise`.

In `client/src/pages/dashboard/lib/planUtils.js`: delete `rangeText` and its comment, change `import { newCard } from "../../../lib/exerciseSets";` to `import { newCard, rangeText } from "../../../lib/exerciseSets";`.

- [ ] **Step 6: `client/README.md`**

Replace

```text
chunk. Adding a view means adding it to `DASH_VIEW_TO_ROUTE` in `DashboardPage.jsx` and
to `DASHBOARD_ROUTE_VIEW_MAP` in `lib/constants.js` — the first maps view to URL, the
second maps URL back to view.
```

with

```text
chunk. Adding a view means adding its name to `DASHBOARD_VIEWS` in `lib/constants.js` and
a branch to `renderActiveDashboardView` in `DashboardPage.jsx`; both URL maps are built
from that list.
```

- [ ] **Step 7: Run the client tests**

```bash
npm run test -w client
```

Expected: PASS. `routing.test.js` and `DashboardPage.test.jsx` already pin every view's URL both ways, so they are the proof that the built maps match the old ones. Then run the gates.

- [ ] **Step 8: Commit** (when the owner has asked)

```bash
git add client/src/lib client/src/pages/dashboard client/README.md
git commit -m "refactor: list the dashboard's views once, and share one range formatter"
```

---

### Task 4: Move the misfiled server modules (PR 4)

Two commits: the plan modules, then the cleaners.

**Files:**

- Move: `server/src/services/dashboard/planPayloadService.js` and `planPromptService.js`, their tests and `__tests__/fixtures/`, to `server/src/services/planning/`
- Create: `server/src/services/http/inputCoercion.js`, `server/src/services/http/__tests__/inputCoercion.test.js`
- Modify: every importer (listed below), `server/README.md`, `CLAUDE.md`

**Interfaces produced:** `services/http/inputCoercion.js` exports `cleanText`, `cleanHttpUrl`, `collapseWhitespace`, `toNullableNumber`, `toPositiveInt`, `toCleanArray` and `toCleanNameArray`, with their current signatures.

- [ ] **Step 1: Branch, and record the test counts**

```bash
git switch -c refactor/server-misfiled-modules origin/main
export REDIS_URL= REDIS_HOST= SENTRY_DSN=
npm run test:scripts > /tmp/scripts-before.log 2>&1; echo $?
npm run test -w client > /tmp/client-before.log 2>&1; echo $?
npm run test -w server > /tmp/server-before.log 2>&1; echo $?
grep -hE "^ +(Test Files|Tests) " /tmp/scripts-before.log /tmp/client-before.log /tmp/server-before.log
```

Expected: three `0`s. Keep the six lines.

- [ ] **Step 2: Move the plan modules**

```bash
cd server/src/services
git mv dashboard/planPayloadService.js planning/planPayloadService.js
git mv dashboard/planPromptService.js planning/planPromptService.js
git mv dashboard/__tests__/planPayloadService.test.js planning/__tests__/planPayloadService.test.js
git mv dashboard/__tests__/planPromptService.test.js planning/__tests__/planPromptService.test.js
git mv dashboard/__tests__/fixtures planning/__tests__/fixtures
cd ../../..
```

- [ ] **Step 3: Rewrite the paths**

```bash
git grep -lE "dashboard/(planPayloadService|planPromptService|__tests__/fixtures)" -- server client/src scripts |
  xargs sed -i -E \
    -e 's#services/dashboard/(planPayloadService|planPromptService|__tests__/fixtures)#services/planning/\1#g' \
    -e 's#"\.\./\.\./dashboard/planPayloadService\.js"#"../planPayloadService.js"#g' \
    -e 's#"\.\./dashboard/planPayloadService\.js"#"./planPayloadService.js"#g'
git grep -nE "dashboard/(planPayloadService|planPromptService|__tests__/fixtures)" -- server client/src scripts
```

Expected: the second command prints nothing (and so exits 1). The first rewrites, on `8bd657b`: `generateRoutes.js`, the plan and workout repositories, `progression.js`, `swaps.js`, `scripts/evals/`, two lines of `server/README.md`, and the server and client tests that import the modules or load the fixtures.

- [ ] **Step 4: `CLAUDE.md`**

Change `` `planning/` (the rule-based plan generator, progression and swaps) `` to `` `planning/` (the rule-based plan generator, the saved plan's payload, the notes prompt, progression and swaps) ``.

- [ ] **Step 5: Check the counts, and commit**

```bash
npm run test:scripts > /tmp/scripts-after.log 2>&1; echo $?
npm run test -w client > /tmp/client-after.log 2>&1; echo $?
npm run test -w server > /tmp/server-after.log 2>&1; echo $?
grep -hE "^ +(Test Files|Tests) " /tmp/scripts-after.log /tmp/client-after.log /tmp/server-after.log
npm run typecheck > /tmp/typecheck.log 2>&1; echo $?
```

Expected: the same six lines as Step 1, and `0` from the type check. The client's plan tests load the fixtures by path, so a wrong path shows as a lower count. Then (when the owner has asked):

```bash
git add -A server client/src scripts CLAUDE.md
git commit -m "refactor: move the plan payload and notes prompt to planning"
```

- [ ] **Step 6: Move the `cleanHttpUrl` tests first**

Create `server/src/services/http/__tests__/inputCoercion.test.js` from these lines, followed by the whole `describe("cleanHttpUrl", …)` block and the two comment lines above it, cut unchanged from `services/dashboard/__tests__/dashboardDataBuildersService.test.js`:

```js
// The cleaners every route and service reads untrusted text and numbers with.
import { describe, expect, test } from "vitest";
import { cleanHttpUrl } from "../inputCoercion.js";
```

In the old test file, remove `cleanHttpUrl,` from its import. Its `describe("buildSavedExerciseEntry's video link", …)` block stays.

```bash
npm run test -w server -- src/services/http/__tests__/inputCoercion.test.js
```

Expected: FAIL, `../inputCoercion.js` does not exist.

- [ ] **Step 7: Create the module**

Create `server/src/services/http/inputCoercion.js` with this header:

```js
/**
 * Turns request and setting values into stored ones: text trimmed and capped,
 * links kept only when http(s), numbers range-checked, and absent input kept
 * absent rather than read as 0. Shared by routes, services and index.js.
 */
```

Under it, cut from `dashboardDataBuildersService.js`, unchanged, the seven functions with their comments: `cleanText`, `cleanHttpUrl`, `collapseWhitespace`, `toNullableNumber`, `toPositiveInt`, `toCleanArray`, `toCleanNameArray` (lines 26 to 124).

In `dashboardDataBuildersService.js`, replace the header and import what it still uses:

```js
/**
 * Request input to stored values: the option lists the profile accepts, the
 * defaults, and a builder for each of the workout, meal, metric, saved-exercise
 * and profile bodies. index.js hands these to the routes; apiSchemaService
 * reads the lists.
 */
import crypto from "crypto";
import {
  cleanHttpUrl,
  cleanText,
  toCleanArray,
  toCleanNameArray,
  toNullableNumber
} from "../http/inputCoercion.js";
```

- [ ] **Step 8: Point every importer at it**

The JSDoc types:

```bash
names='(cleanText|cleanHttpUrl|collapseWhitespace|toNullableNumber|toPositiveInt|toCleanArray|toCleanNameArray)\b'
git grep -lE "dashboardDataBuildersService\.js\"\)\.$names" -- server/src |
  xargs sed -i -E \
    -e "s#services/dashboard/dashboardDataBuildersService\.js(\"\)\.$names)#services/http/inputCoercion.js\1#g" \
    -e "s#\"\.\./dashboard/dashboardDataBuildersService\.js(\"\)\.$names)#\"../http/inputCoercion.js\1#g" \
    -e "s#\"\./dashboardDataBuildersService\.js(\"\)\.$names)#\"../http/inputCoercion.js\1#g"
```

The `import` statements, by hand. In each file, import the moved names from `services/http/inputCoercion.js` (by the file's own relative path) and leave the other names where they are:

| File (under `server/src/`)                                 | Moved names                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `index.js`                                                 | `cleanText`, `toCleanArray`, `toCleanNameArray`, `toNullableNumber`, `toPositiveInt` |
| `routes/generateRoutes.js`                                 | `collapseWhitespace`                                                                 |
| `services/external/externalDataService.js`                 | `cleanHttpUrl`                                                                       |
| `services/external/__tests__/externalDeps.js`              | `cleanText`, `toNullableNumber`, `toPositiveInt`                                     |
| `services/external/__tests__/externalRequests.test.js`     | `cleanText`, `toNullableNumber`                                                      |
| `services/auth/__tests__/authUserService.test.js`          | `cleanText`                                                                          |
| `__tests__/numericCoercion.contract.test.js`               | `toNullableNumber`                                                                   |
| `routes/__tests__/authRoutes.test.js`                      | `cleanText`                                                                          |
| `routes/__tests__/generateRoutes.test.js`                  | `cleanText`, `toCleanArray`, `toNullableNumber`                                      |
| `routes/dashboard/__tests__/dashboardReadRoutes.test.js`   | `cleanText`, `toNullableNumber`                                                      |
| `routes/dashboard/write/__tests__/workoutPlanLink.test.js` | `cleanText`                                                                          |
| `routes/external/__tests__/airQualityRoutes.test.js`       | `cleanText`, `toNullableNumber`                                                      |
| `routes/external/__tests__/wgerRoutes.test.js`             | `cleanText`                                                                          |

- [ ] **Step 9: `CLAUDE.md`**

Change `(request validation, API schemas, error responses)` to `(request validation, input coercion, API schemas, error responses)`.

- [ ] **Step 10: Check**

```bash
npm run typecheck > /tmp/typecheck.log 2>&1; echo $?
npm run test -w server > /tmp/server-after.log 2>&1; echo $?
grep -hE "^ +(Test Files|Tests) " /tmp/server-after.log
```

Expected: `0` and `0`; the server's `Tests` count of Step 1, in one more test file. The type check fails on any importer left behind. Then run the gates.

- [ ] **Step 11: Commit** (when the owner has asked)

```bash
git add -A server CLAUDE.md
git commit -m "refactor: move the input cleaners to services/http"
```

---

### Task 5: Rate limiters and security headers leave `index.js` (PR 5, after Task 4)

**Files:**

- Create: `server/src/middleware/rateLimiters.js`, `server/src/middleware/securityHeaders.js`
- Test: `server/src/middleware/__tests__/rateLimiters.test.js`, `server/src/middleware/__tests__/securityHeaders.test.js`
- Modify: `server/src/index.js`, `server/src/__tests__/index.test.js`, `server/src/__tests__/numericCoercion.contract.test.js`, `server/src/routes/__tests__/generateRoutes.test.js`, the comments of Step 10, `docs/adr/0004-file-length-is-a-smell.md`, `README.md`, `server/README.md`

**Interfaces produced:**

- `createRateLimiters({ env, metrics, makeStore })` returns `apiLimiter`, `authLimiter`, `loginEmailLimiter`, `signupExistingLimiter`, `credentialLimiter`, `credentialAccountLimiter`, `writeIpLimiter`, `writeAccountLimiter`, `upstreamIpLimiter`, `generateLimiter`, `anonGenerateLimiter`, `generateDailyLimiter`, `stravaWebhookLimiter` and `shellRateLimit` (`{ windowMs, limit, store }`)
- `registerSecurityHeaders(app, env)`

- [ ] **Step 1: Branch, and record the coverage counts**

```bash
git switch -c refactor/split-server-entry origin/main
export REDIS_URL= REDIS_HOST= SENTRY_DSN=
npm run test:coverage -w server -- --coverage.reporter=json-summary --coverage.reporter=text-summary > /tmp/coverage-before.log 2>&1; echo $?
cp server/coverage/coverage-summary.json /tmp/coverage-before.json
grep -hE "^ +(Test Files|Tests) " /tmp/coverage-before.log
```

Expected: `0`.

- [ ] **Step 2: Write the failing limiter test**

Create `server/src/middleware/__tests__/rateLimiters.test.js`:

```js
// The limiters read their settings from the env object they are handed, and need
// no booted app: each refuses with its own message and counts the refusal.
import express from "express";
import { MemoryStore } from "express-rate-limit";
import request from "supertest";
import { describe, expect, test } from "vitest";
import { createRateLimiters } from "../rateLimiters.js";

/**
 * @param {NodeJS.ProcessEnv} env
 */
const build = (env) => {
  const metrics = { rateLimited: 0 };
  /** @type {string[]} */
  const scopes = [];
  const limiters = createRateLimiters({
    env,
    metrics,
    makeStore: (scope) => {
      scopes.push(scope);
      return new MemoryStore();
    }
  });
  return { limiters, metrics, scopes };
};

describe("createRateLimiters", () => {
  test("reads a limit from the env object, and refuses past it", async () => {
    const { limiters, metrics } = build({ API_RATE_LIMIT_MAX: "1" });
    const app = express();
    app.use(limiters.apiLimiter);
    app.get("/thing", (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).get("/thing").expect(200);
    const refused = await request(app).get("/thing").expect(429);

    expect(refused.body).toEqual({ error: "Too many requests. Please try again shortly." });
    expect(metrics.rateLimited).toBe(1);
  });

  test("gives every limiter a store named for its scope", () => {
    expect(build({}).scopes.sort()).toEqual([
      "api_global",
      "auth",
      "credential",
      "credential_account",
      "generate",
      "generate_anonymous",
      "generate_daily",
      "login_email",
      "signup_existing",
      "spa_fallback",
      "strava_webhook",
      "upstream_ip",
      "write_account",
      "write_ip"
    ]);
  });
});
```

```bash
npm run test -w server -- src/middleware/__tests__/rateLimiters.test.js
```

Expected: FAIL, `../rateLimiters.js` does not exist.

- [ ] **Step 3: Create `server/src/middleware/rateLimiters.js`**

The scope names are the Redis key prefixes, and the messages and log lines are what clients and operators see: all are `index.js`'s, unchanged.

```js
/**
 * The server's rate limiters: each one's window, cap, key and answer, read from
 * the environment. index.js mounts them, and the order it mounts them in matters.
 */
import { createHash } from "crypto";
import { rateLimit } from "express-rate-limit";
import { cleanText, toPositiveInt } from "../services/http/inputCoercion.js";
import { requestLogPath } from "../services/http/requestLogPath.js";

// The key of the per-account limiters: the signed-in user's id, which
// attachOptionalUser sets ahead of them, or "" with no session.
/** @param {import("express").Request} req */
const signedInUserKey = (req) =>
  String(/** @type {{ id?: unknown } | null | undefined} */ (req.user)?.id ?? "");

// Keyed on a hash of the email, normalised as the login route normalises it,
// so case variants share a count and the store never holds the address.
// Successful logins give their count back, so only failures are limited. Every
// email is limited alike and answered as authLimiter answers, so the limit
// does not tell a caller whether an account exists.
/** @param {import("express").Request} req */
const loginEmailKey = (req) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  return email ? createHash("sha256").update(email).digest("hex") : "";
};

// Whether a save was refused, for both daily limits. The library asks only once
// an answer is sent, so a caller who hangs up mid-save, whose row is stored all
// the same, stays counted. Its skipFailedRequests would give that count back.
/** @type {import("express-rate-limit").ValueDeterminingMiddleware<boolean>} */
const saveWasRefused = (_req, res) => res.statusCode >= 400;

const SIGN_IN_REFUSED = { error: "Too many sign-in attempts. Please try again later." };
const PASSWORD_REFUSED = { error: "Too many attempts. Please try again later." };
// Both daily save limits answer alike, so a caller cannot tell which one it met.
// A 429 keeps an offline entry in the outbox to be sent again
// (classifySendFailure).
const SAVES_REFUSED = { error: "Too many saves today. Please try again tomorrow." };

/**
 * Builds every limiter index.js mounts, and the settings of the SPA fallback's,
 * each with a store of its own so their counts stay apart.
 *
 * @param {object} deps
 * @param {NodeJS.ProcessEnv} deps.env Read here, so dotenv has run by now.
 * @param {{ rateLimited: number }} deps.metrics
 * @param {(scope: string) => import("express-rate-limit").Store} deps.makeStore
 */
export const createRateLimiters = ({ env, metrics, makeStore }) => {
  /**
   * The handler of a limiter that refuses: counted, logged without the account,
   * the address or the email, and answered with a 429 and `body`.
   *
   * @param {string} scope
   * @param {string} logMessage
   * @param {Record<string, unknown>} body
   * @returns {import("express").RequestHandler}
   */
  const refuse = (scope, logMessage, body) => (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      { event: "rate_limited", scope, method: req.method, path: requestLogPath(req) },
      logMessage
    );
    res.status(429).json(body);
  };

  const apiLimiter = rateLimit({
    windowMs: toPositiveInt(env.API_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.API_RATE_LIMIT_MAX, 300),
    store: makeStore("api_global"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("api_global", "Request rate limited.", {
      error: "Too many requests. Please try again shortly."
    })
  });

  const authLimiter = rateLimit({
    windowMs: toPositiveInt(env.AUTH_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.AUTH_RATE_LIMIT_MAX, 25),
    store: makeStore("auth"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("auth", "Auth request rate limited.", SIGN_IN_REFUSED)
  });

  // Failed logins for one email, from any IP. The per-IP limit above cannot stop
  // guesses at one account spread across many addresses; this can.
  const loginEmailLimiter = rateLimit({
    windowMs: toPositiveInt(env.LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.LOGIN_EMAIL_RATE_LIMIT_MAX, 10),
    store: makeStore("login_email"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    // No usable email: the route answers 400, and there is nothing to key on.
    skip: (req) => !loginEmailKey(req),
    keyGenerator: loginEmailKey,
    handler: refuse("login_email", "Login rate limited for one email.", SIGN_IN_REFUSED)
  });

  // Sign-ups one IP is told hit an existing email. Each such 409 reveals that an
  // account exists, so this bounds how many emails one address can check. Only a
  // 409 is counted: every other answer gives its count back, so new accounts and
  // refused passwords spend nothing. No RateLimit headers, which would
  // overwrite authLimiter's.
  const signupExistingLimiter = rateLimit({
    windowMs: toPositiveInt(env.SIGNUP_EXISTING_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
    limit: toPositiveInt(env.SIGNUP_EXISTING_RATE_LIMIT_MAX, 5),
    store: makeStore("signup_existing"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 409,
    handler: refuse(
      "signup_existing",
      "Signup rate limited after existing-email answers.",
      SIGN_IN_REFUSED
    )
  });

  // Guards the two routes that re-verify a signed-in caller's own password.
  // Those requests arrive with a valid session already in hand, so the shared
  // login/signup budget above does not apply to them, and the global /api
  // limiter alone is far too loose a bound on a per-guess argon2id verify.
  const credentialLimiter = rateLimit({
    windowMs: toPositiveInt(env.CREDENTIAL_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.CREDENTIAL_RATE_LIMIT_MAX, 10),
    store: makeStore("credential"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("credential", "Credential verification rate limited.", PASSWORD_REFUSED)
  });

  // Wrong passwords on those two routes for one account, from any IP. The per-IP
  // limit above cannot stop a stolen session guessing from many addresses. Only
  // a wrong password (the routes' 401) is counted: a change that succeeds, or a
  // new password the policy refuses, gives its count back. One budget for both
  // routes, with no RateLimit headers, which would overwrite
  // credentialLimiter's. With no session there is nothing to key on, and the
  // route's requireAuth answers 401.
  const credentialAccountLimiter = rateLimit({
    windowMs: toPositiveInt(env.CREDENTIAL_ACCOUNT_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX, 10),
    store: makeStore("credential_account"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    skip: (req) => !signedInUserKey(req),
    keyGenerator: signedInUserKey,
    handler: refuse(
      "credential_account",
      "Credential verification rate limited for one account.",
      PASSWORD_REFUSED
    )
  });

  // Saves that add a row, per account and per IP, in a day. Each request's size
  // is capped, but nothing else bounds how much one caller stores: a largest
  // workout takes about 121 KiB on disk, so the /api limit alone lets one IP add
  // over 3 GiB a day. The IP cap stops fresh sign-ups escaping the account cap.
  // Both give back the count of a save the route refuses, which adds no row, and
  // set no RateLimit headers, which would overwrite apiLimiter's. This one is
  // keyed on the address, as apiLimiter is. "Successful" is the library's word
  // for a request whose count is given back.
  const writeIpLimiter = rateLimit({
    windowMs: toPositiveInt(env.WRITE_IP_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.WRITE_IP_RATE_LIMIT_MAX, 1000),
    store: makeStore("write_ip"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: saveWasRefused,
    handler: refuse("write_ip", "Daily save limit reached.", SAVES_REFUSED)
  });

  // Keyed on the signed-in user, which attachOptionalUser sets ahead of it. A
  // request with no session is answered 401 by the route's requireAuth, which,
  // like any refusal, gives its count back.
  const writeAccountLimiter = rateLimit({
    windowMs: toPositiveInt(env.WRITE_ACCOUNT_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.WRITE_ACCOUNT_RATE_LIMIT_MAX, 200),
    store: makeStore("write_account"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: saveWasRefused,
    keyGenerator: signedInUserKey,
    handler: refuse("write_account", "Daily save limit reached.", SAVES_REFUSED)
  });

  // Requests to the routes that call an outside service, per IP, in an hour. The
  // quotas are the app's own: OpenAQ allows its callers 60 a minute, so the /api
  // limit alone lets one IP use up that allowance for every visitor. A dashboard
  // load takes one, for the air quality. Keyed on the address, so fresh sign-ups
  // share one budget, and with no RateLimit headers, which would overwrite
  // apiLimiter's.
  const upstreamIpLimiter = rateLimit({
    windowMs: toPositiveInt(env.UPSTREAM_IP_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
    limit: toPositiveInt(env.UPSTREAM_IP_RATE_LIMIT_MAX, 60),
    store: makeStore("upstream_ip"),
    standardHeaders: false,
    legacyHeaders: false,
    handler: refuse("upstream_ip", "Outside-service requests rate limited.", {
      error: "Too many requests. Please try again later."
    })
  });

  const generateLimiter = rateLimit({
    windowMs: toPositiveInt(env.GENERATE_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.GENERATE_RATE_LIMIT_MAX, 20),
    store: makeStore("generate"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("generate", "Generate request rate limited.", {
      error: "Workout generation rate limit reached. Please wait and retry."
    })
  });

  // Anonymous callers may still try the generator, but on a much tighter budget
  // so an unauthenticated visitor cannot drain the Gemini quota. Only callers
  // without a session are counted. Uses the library's default IP key generator
  // so IPv6 clients are bucketed by prefix rather than by single address.
  const anonGenerateLimiter = rateLimit({
    windowMs: toPositiveInt(env.ANON_GENERATE_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.ANON_GENERATE_RATE_LIMIT_MAX, 3),
    store: makeStore("generate_anonymous"),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => Boolean(req.user),
    handler: refuse("generate_anonymous", "Anonymous generate quota reached.", {
      error: "Free plan limit reached. Sign in to keep generating workout plans.",
      requiresAuth: true
    })
  });

  // The day's Gemini budget, one for every caller together: the per-IP limits
  // above cannot bound the Gemini bill, because free sign-ups from many
  // addresses each get their own. Every request that reaches it counts, failures
  // included, because a Gemini call whose notes are cut off or refused has still
  // been paid for. Past it the request goes on with geminiBudgetSpent set, and
  // the route answers the plan with the rule-written notes: plans cost nothing
  // to build, so refusing them would only let one caller switch plan generation
  // off for everyone for a day. Standard headers are off so a caller is not told
  // how much is left.
  const generateDailyLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: toPositiveInt(env.GENERATE_DAILY_LIMIT, 200),
    store: makeStore("generate_daily"),
    keyGenerator: () => "all",
    standardHeaders: false,
    legacyHeaders: false,
    handler: (req, _res, next) => {
      req.geminiBudgetSpent = true;
      next();
    }
  });

  // Strava's webhook, a server-to-server call that carries no CSRF token, so it
  // is mounted ahead of /api with its own limit. Strava sends a handful of
  // events a day per athlete, and every event is checked with Strava before
  // anything changes, so a flood costs only API calls, which this caps.
  const stravaWebhookLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    store: makeStore("strava_webhook"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("strava_webhook", "Strava webhook rate limited.", {
      error: "Too many requests."
    })
  });

  return {
    apiLimiter,
    authLimiter,
    loginEmailLimiter,
    signupExistingLimiter,
    credentialLimiter,
    credentialAccountLimiter,
    writeIpLimiter,
    writeAccountLimiter,
    upstreamIpLimiter,
    generateLimiter,
    anonGenerateLimiter,
    generateDailyLimiter,
    stravaWebhookLimiter,
    // staticClient.js builds the SPA fallback's limiter from these. It bounds
    // the fallback, which reads index.html from disk on every page request. A
    // browser fetches the shell once per full page load and calls /api on each
    // one, so with this above the /api budget the /api limiter answers a real
    // visitor first; this one only meets a caller that requests pages alone.
    shellRateLimit: {
      windowMs: toPositiveInt(env.SPA_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
      limit: toPositiveInt(env.SPA_RATE_LIMIT_MAX, 600),
      store: makeStore("spa_fallback")
    }
  };
};
```

```bash
npm run test -w server -- src/middleware/__tests__/rateLimiters.test.js
```

Expected: PASS.

- [ ] **Step 4: Write the failing header test**

Create `server/src/middleware/__tests__/securityHeaders.test.js`:

```js
// The headers every response carries, built from the env the module is handed.
import express from "express";
import request from "supertest";
import { describe, expect, test } from "vitest";
import { registerSecurityHeaders } from "../securityHeaders.js";

/**
 * @param {NodeJS.ProcessEnv} env
 */
const appWith = (env) => {
  const app = express();
  registerSecurityHeaders(app, env);
  app.get("/page", (_req, res) => {
    res.send("ok");
  });
  app.get("/api/thing", (_req, res) => {
    res.json({});
  });
  return app;
};

describe("registerSecurityHeaders", () => {
  test("keeps /api answers out of the browser's cache, and no other path", async () => {
    const app = appWith({});
    const api = await request(app).get("/api/thing");
    const page = await request(app).get("/page");

    expect(api.headers["cache-control"]).toBe("no-store");
    expect(page.headers["cache-control"]).toBeUndefined();
  });

  test("lets the client reach the Sentry origin its DSN names, and nothing more of it", async () => {
    const app = appWith({ VITE_SENTRY_DSN: "https://public@o1.ingest.sentry.io/2" });
    const policy = (await request(app).get("/page")).headers["content-security-policy"];

    expect(policy).toContain("https://o1.ingest.sentry.io");
    expect(policy).not.toContain("public@");
  });

  test("sends HSTS in production only", async () => {
    const dev = await request(appWith({ NODE_ENV: "development" })).get("/page");
    const prod = await request(appWith({ NODE_ENV: "production" })).get("/page");

    expect(dev.headers["strict-transport-security"]).toBeUndefined();
    expect(prod.headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
  });
});
```

```bash
npm run test -w server -- src/middleware/__tests__/securityHeaders.test.js
```

Expected: FAIL, `../securityHeaders.js` does not exist.

- [ ] **Step 5: Create `server/src/middleware/securityHeaders.js`**

The directives, policies and comments are `index.js`'s, unchanged.

```js
/**
 * The headers every response carries: helmet's, with a CSP that lets the client
 * load and reach what it uses, the Permissions-Policy helmet does not set, and
 * no-store on /api. index.js mounts them ahead of CORS and the body parser.
 */
import helmet from "helmet";

// helmet does not set a Permissions-Policy. The app uses two of these
// features, the location for the dashboard's weather and the screen wake lock
// for in-gym mode, both for its own origin only; the rest are off. Every name
// here must be one Chromium knows on every platform: an unknown one makes it
// log an error, which e2e/deployable.spec.js fails on. `bluetooth` is left out
// for that reason, since Chromium on Linux does not know it.
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=(self)",
  "screen-wake-lock=(self)",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "display-capture=()"
].join(", ");

// The client reports to Sentry when it is built with VITE_SENTRY_DSN (see
// client/src/app/errorTracking.js). Render hands a service's variables to both
// the Docker build and this process, so the policy derives the one ingest
// origin from the same value instead of allowing every sentry.io host.
// connect-src is where an injected script would exfiltrate to; a wildcard
// would let it report into anyone's project. `.origin` also drops the key the
// DSN carries as userinfo. Anything that does not parse as http(s) adds
// nothing -- the client's SDK rejects the same value, so both sides stay off.
/** @param {string | undefined} dsn */
const sentryIngestOriginOf = (dsn) => {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
};

/**
 * Mounts the security headers on `app`, in the order responses need them. `env`
 * is read when this is called, so dotenv has run by then.
 *
 * @param {import("express").Express} app
 * @param {NodeJS.ProcessEnv} env
 */
export const registerSecurityHeaders = (app, env) => {
  const sentryIngestOrigin = sentryIngestOriginOf(env.VITE_SENTRY_DSN);

  app.use(
    helmet({
      // This process serves the SPA as well as the API, so the document needs to
      // be able to load its own bundle. `default-src 'none'` alone blocked the
      // script and the stylesheet and rendered a blank page.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          "default-src": ["'none'"],
          "script-src": ["'self'"],
          // The built CSS @imports Google Fonts, which then loads the font files
          // from fonts.gstatic.com.
          "style-src": ["'self'", "https://fonts.googleapis.com"],
          "font-src": ["'self'", "https://fonts.gstatic.com"],
          // wger and placehold.co serve exercise imagery, themealdb the meal
          // thumbnails; blob:/data: are the PDF export path.
          "img-src": [
            "'self'",
            "data:",
            "blob:",
            "https://wger.de",
            "https://placehold.co",
            "https://www.themealdb.com"
          ],
          // The browser asks Open-Meteo for the weather itself (client/src/lib/weather.js).
          "connect-src": [
            "'self'",
            "https://api.open-meteo.com",
            ...(sentryIngestOrigin ? [sentryIngestOrigin] : [])
          ],
          // Session Replay compresses in a worker it starts from a blob: URL.
          // Only needed, so only allowed, when the client reports at all.
          ...(sentryIngestOrigin ? { "worker-src": ["'self'", "blob:"] } : {}),
          // The web app manifest (vite-plugin-pwa) is fetched under manifest-src,
          // which falls back to default-src 'none'.
          "manifest-src": ["'self'"],
          "frame-ancestors": ["'none'"],
          "base-uri": ["'self'"],
          "form-action": ["'self'"],
          "object-src": ["'none'"]
        }
      },
      // The SPA is served from its own origin, so the default same-origin CORP
      // would block it from reading these responses.
      crossOriginResourcePolicy: { policy: "cross-origin" },
      referrerPolicy: { policy: "no-referrer" },
      hsts: env.NODE_ENV === "production" ? { maxAge: 31536000, includeSubDomains: true } : false
    })
  );
  // Sets the permissions policy on every response, the SPA's pages included.
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
    next();
  });
  // Keeps every /api answer, a limiter's or the CSRF check's included, out of
  // the browser's HTTP cache, where an account's data would outlive its
  // sign-out. The service worker caches no API answer, so nothing reads one
  // from there.
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
};
```

```bash
npm run test -w server -- src/middleware/__tests__/securityHeaders.test.js
```

Expected: PASS.

- [ ] **Step 6: `index.js`, imports**

- Delete the imports of `helmet`, `rateLimit` (`express-rate-limit`), `createHash` (`crypto`) and `requestLogPath`.
- Remove `defaultGoals` from the builders import, `toCleanNameArray` from the `inputCoercion.js` import and `parseRedisPort` from the session service import.
- Remove `serializeCacheKeyPart` from the `createHttpCacheService` destructuring and `normalizePlainText` from the `externalDataService` destructuring.
- Add:

```js
import { createRateLimiters } from "./middleware/rateLimiters.js";
import { registerSecurityHeaders } from "./middleware/securityHeaders.js";
```

- [ ] **Step 7: `index.js`, the pipeline and the settings**

Replace everything from the comment `// The client reports to Sentry when it is built with VITE_SENTRY_DSN` down to the end of the `app.use("/api", …)` block that sets `Cache-Control` with:

```text
registerSecurityHeaders(app, process.env);
```

`app.use(cors(corsOptionsDelegate));` and the lines after it stay.

In "Configuration", delete every `…RateLimitWindowMs`, `…RateLimitMax` and `generateDailyLimit` constant, with their comments: from `const apiRateLimitWindowMs` down to `const spaRateLimitMax`. `dashboardCollectionDefaultLimit` and everything after it stay.

- [ ] **Step 8: `index.js`, the limiters and the mounting**

Under "Rate limiters", keep the comment about Redis and `rateLimitStore`. Replace everything from `const apiLimiter = rateLimit({` to the end of the `stravaWebhookLimiter` block with:

```js
const {
  apiLimiter,
  authLimiter,
  loginEmailLimiter,
  signupExistingLimiter,
  credentialLimiter,
  credentialAccountLimiter,
  writeIpLimiter,
  writeAccountLimiter,
  upstreamIpLimiter,
  generateLimiter,
  anonGenerateLimiter,
  generateDailyLimiter,
  stravaWebhookLimiter,
  shellRateLimit
} = createRateLimiters({ env: process.env, metrics, makeStore: rateLimitStore });
```

`registerStravaWebhook(app, …)` stays. The two path lists (`rowAddingSavePaths`, `upstreamPaths`), which were inside the deleted range, move under "Limits and CSRF on /api", and the credential comment goes with its two lines. That section becomes:

```js
// The routes that add a row: a workout (under either path), a calorie entry, a
// meal, a metric or a saved exercise. The others update a row the user has.
const rowAddingSavePaths = [
  "/api/dashboard/workouts",
  "/api/dashboard/workout-sessions",
  "/api/dashboard/calories",
  "/api/dashboard/meal-logs",
  "/api/dashboard/progress-metrics",
  "/api/dashboard/saved-exercises"
];
// The routes that call OpenAQ, wger or TheMealDB for a request.
const upstreamPaths = ["/api/air-quality", "/api/wger", "/api/mealdb"];

app.use("/api", apiLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/signup", authLimiter);
// Bound by method rather than by path: GET /api/auth/me is the session check
// the client calls on every page load and must never share this budget, so
// this is applied to the POST and DELETE routes individually instead of with
// app.use("/api/auth/me", ...), which would also throttle that GET.
app.post("/api/auth/password", credentialLimiter);
app.delete("/api/auth/me", credentialLimiter);
app.use("/api/generate", attachOptionalUser, anonGenerateLimiter, generateLimiter);
app.use("/api", ensureCsrfTokenCookie);
app.use("/api", requireCsrfToken);
// After the CSRF check and on POST alone, so only a request the route will run
// can spend the shared budget, and nobody can exhaust it with free ones.
app.post("/api/generate", generateDailyLimiter);
// After the CSRF check, so only a login the route will run is counted, and a
// forged cross-site post cannot spend a victim's allowance.
app.post("/api/auth/login", loginEmailLimiter);
// After the CSRF check for the same reason: a forged post cannot spend it.
app.post("/api/auth/signup", signupExistingLimiter);
// After the CSRF check too, so a forged post cannot spend an account's budget.
app.post("/api/auth/password", attachOptionalUser, credentialAccountLimiter);
app.delete("/api/auth/me", attachOptionalUser, credentialAccountLimiter);
// After the CSRF check as well, so a forged post cannot spend a victim's saves.
app.post(rowAddingSavePaths, writeIpLimiter, attachOptionalUser, writeAccountLimiter);
// Only a signed-in caller can spend the app's outside-service quotas, and a
// request with no session is refused before it is counted.
app.use(upstreamPaths, requireAuth, upstreamIpLimiter);
```

In the `registerClientStatic` call, replace the three-line `shellRateLimit: { … }` object with `shellRateLimit`.

Delete the `__testables` export.

- [ ] **Step 9: The three tests that used `__testables`**

`server/src/__tests__/index.test.js`: change `import { app, __testables } from "../index.js";` to `import { app } from "../index.js";`, add:

```js
import { parseCookies, parseEnvBoolean, parseRedisPort } from "../services/auth/sessionService.js";
import {
  buildDashboard,
  buildMealLogEntry,
  buildProfile,
  buildWorkoutSessionEntry,
  isCompleteSignupProfile
} from "../services/dashboard/dashboardDataBuildersService.js";
import { httpCacheDeps } from "../services/external/__tests__/externalDeps.js";
import { createHttpCacheService } from "../services/external/httpCacheService.js";
import { cleanText, toNullableNumber } from "../services/http/inputCoercion.js";
```

and replace the `const { … } = __testables;` statement with:

```js
// The cache's key helpers are pure, so an instance built for them alone will do.
const { buildExternalCacheKey, mergeCacheStatuses, serializeCacheKeyPart } =
  createHttpCacheService(httpCacheDeps());
```

`server/src/__tests__/numericCoercion.contract.test.js`:

- delete `import { __testables as indexTestables } from "../index.js";`
- add `toPositiveInt` to the import from `inputCoercion.js`
- change the two lines that build `pm25NowCast` to:

```js
// The NowCast and toFiniteNumber are built through the factory, from the app's
// real dependencies, so no export exists only for this file.
const { pm25NowCast, toFiniteNumber } = createExternalDataService(externalDataDeps());
```

- change `indexTestables.toPositiveInt` (twice) to `toPositiveInt`, and `indexTestables.toFiniteNumber` to `toFiniteNumber`

`server/src/routes/__tests__/generateRoutes.test.js`: delete `import { __testables as indexTestables } from "../../index.js";`, add `toPositiveInt` to the import from `inputCoercion.js`, and change `toPositiveInt: indexTestables.toPositiveInt,` to `toPositiveInt,`.

- [ ] **Step 10: The comments the split makes stale**

| File (under `server/src/`)                         | Change                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `services/platform/rateLimitStore.js`, header      | `The store behind index.js's rate limiters:` to `The store behind the rate limiters:`                                                                                                                                                                                                                             |
| `services/platform/rateLimitStore.js`              | ``The limiters in `index.js` are built at module scope, but Redis connects`` to ``The limiters are built when `index.js` loads, but Redis connects``                                                                                                                                                              |
| `staticClient.js`                                  | `which index.js builds from the SPA_RATE_LIMIT_*` to `which middleware/rateLimiters.js builds from the SPA_RATE_LIMIT_*`                                                                                                                                                                                          |
| `services/http/inputCoercion.js`, `toPositiveInt`  | `index.js reads every positive integer setting with it, and hands it to` to `index.js and the rate limiters read their positive integer settings with it, and index.js hands it to`                                                                                                                               |
| `services/http/apiSchemaService.js`, `__testables` | ``Test-only access, following the `__testables` convention in index.js.`` to `Test-only access.`                                                                                                                                                                                                                  |
| `services/platform/errorTrackingService.js`        | ``Test-only access, following the `__testables` convention in index.js.`` to `Test-only access.`                                                                                                                                                                                                                  |
| `services/external/__tests__/airQuality.test.js`   | the four lines from `// Built through the real factory rather than reached through index.js's` to `// offers a seam, so it is used instead, with the app's real dependencies.` to `// Built through the real factory, with the app's real dependencies, so no production` and `// export exists only for a test.` |

- [ ] **Step 11: The record and the READMEs**

Append to `docs/adr/0004-file-length-is-a-smell.md`:

```text

**2026-12-31: the rate limiters and security headers left `index.js`.** It had grown from 933
lines and 6 limiters to 1,305 and 13. A limit changes for abuse-policy reasons and a header
with what the client loads, neither of them wiring, so they moved to
`middleware/rateLimiters.js` and `middleware/securityHeaders.js`, which tests build without
booting the app. `index.js` keeps the wiring and the mounting order.
```

In `README.md`'s layout tree, the `middleware/` comment becomes `# request context and text checks, security headers, rate limiters, errors`; in `server/README.md`'s it becomes `# Request context and text checks, security headers, rate limiters, errors`.

- [ ] **Step 12: Check, and compare the coverage counts**

```bash
npm run test:coverage -w server -- --coverage.reporter=json-summary --coverage.reporter=text-summary > /tmp/coverage-after.log 2>&1; echo $?
grep -hE "^ +(Test Files|Tests) " /tmp/coverage-after.log
node -e 'const { readFileSync } = require("node:fs"); for (const f of [process.argv[1], "server/coverage/coverage-summary.json"]) { const t = JSON.parse(readFileSync(f, "utf8")).total; console.log(["statements", "branches", "functions", "lines"].map((k) => `${k} ${t[k].covered}/${t[k].total}`).join("  ")); }' /tmp/coverage-before.json
```

Expected: `0`; five more tests in two more files; and for no metric more uncovered (total minus covered) after than before (on `8bd657b` both runs left 111 statements, 185 branches, 15 functions and 78 lines uncovered). The function floor had about one function to spare: if a floor fails with no new uncovered code, it is the smaller total, so cover something uncovered rather than touch the floor.

Then `npm run lint`, which names any import left unused, the rest of the gates, and the end-to-end suite, whose `deployable` project reads the headers from the running server (once: a second run within a quarter of an hour trips the limiters):

```bash
npm run build > /tmp/build.log 2>&1; echo $?
npm run test:e2e > /tmp/e2e.log 2>&1; echo $?
```

Expected: `0` and `0`.

- [ ] **Step 13: Commit** (when the owner has asked)

```bash
git add -A server docs/adr/0004-file-length-is-a-smell.md README.md
git commit -m "refactor: move the rate limiters and security headers out of index.js"
```

---

### Task 6: Close out

- [ ] Set the status line of the spec and of this plan to **applied**, with the PRs and merge commits, and list under it anything done differently from the text.
- [ ] Commit (when the owner has asked) as its own docs PR.
