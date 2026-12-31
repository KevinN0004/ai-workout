# Test Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every test passes in any order, and `npm test` never touches the development database.

**Architecture:** A new `server/vitest.database.js` gives the server suite its own `_test` database, created and migrated once per run, and `vitest.setup.js` points each worker at it. Seven order-dependent tests are made to stand alone, and then both suites shuffle their order on every run.

**Tech Stack:** Vitest 5, Testing Library, Express 5, Postgres (`pg`), JavaScript with JSDoc types (`checkJs`).

**Spec:** `docs/specs/2026-12-31-test-reliability-design.md`

## Global constraints

- Run every command from `D:/ai-workout`, with an uppercase drive letter, in Git Bash.
- Before a server test run, `export REDIS_URL= REDIS_HOST= SENTRY_DSN=`.
- Every new source file opens with a header comment of at most four lines of text; every export has a prose `/** */` summary (`docs/code-readability-sop.md`).
- No coverage floor changes, and covered counts stay `main`'s. On `9843915` they were: client 6717/6762 statements, 4354/4536 branches, 1556/1562 functions, 5997/6015 lines; server 4349/4460, 2960/3152, 801/816, 3795/3873. If `main` has moved, take them from `main`'s own coverage run. For the server that run still empties the development database.
- Never read `server/.env`. The scripts below load it at run time and print no connection string.
- Commit and push only when the owner asks. Each merge needs the owner to name the PR.
- PRs: the spec and this plan (with `docs/README.md`), then Task 1, Task 2 and Task 3.

## Files

| File                                                                                | Change | Responsibility                                                          |
| ----------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------- |
| `server/vitest.database.js`                                                         | create | the suite's database: its URL, the local-only guard, create and migrate |
| `server/src/__tests__/testDatabase.test.js`                                         | create | the URL and guard rules                                                 |
| `server/vitest.setup.js`                                                            | modify | refuses a remote server, points each worker at the suite's database     |
| `server/vitest.config.js`                                                           | modify | `globalSetup` (Task 1), shuffle (Task 2)                                |
| `client/vite.config.js`                                                             | modify | shuffle                                                                 |
| `client/src/__tests__/App.test.jsx`                                                 | modify | waits for the planner                                                   |
| `client/src/pages/dashboard/__tests__/DashboardPage.integration.test.jsx`           | modify | waits for the workout modal                                             |
| `server/src/__tests__/index.test.js`                                                | modify | the quota test builds its own app                                       |
| `server/src/routes/integrations/__tests__/stravaWebhook.integration.test.js`        | modify | the flood test builds its own app                                       |
| `docs/adr/0019-server-tests-own-database.md`, `docs/adr/0020-tests-run-shuffled.md` | create | why each rule exists                                                    |
| `docs/adr/README.md`, `CLAUDE.md`, `README.md`, `server/README.md`                  | modify | the rules and their index                                               |

---

### Task 1: The server suite's own database (PR 1)

**Files:**

- Create: `server/vitest.database.js`, `server/src/__tests__/testDatabase.test.js`, `docs/adr/0019-server-tests-own-database.md`
- Modify: `server/vitest.setup.js`, `server/vitest.config.js`, `docs/adr/README.md`, `CLAUDE.md`, `README.md`, `server/README.md`

**Interfaces produced:** `testDatabaseUrl(rawUrl: string) -> string`, `assertLocalDatabase(rawUrl: string) -> void`, and the module's default export, Vitest's `globalSetup`.

- [ ] **Step 1: Branch**

```bash
git switch -c test/server-test-database
```

from `main` with the spec and this plan merged, or from the branch that holds them.

- [ ] **Step 2: Write the failing test**

Create `server/src/__tests__/testDatabase.test.js`:

```js
// The server suite's database is the configured one with `_test` on its name, so
// `npm test` never empties the development accounts. vitest.database.js derives
// that URL and refuses a database server that is not local.
import { describe, expect, test } from "vitest";
import { assertLocalDatabase, testDatabaseUrl } from "../../vitest.database.js";

describe("testDatabaseUrl", () => {
  test.each([
    [
      "adds _test to the database name",
      "postgresql://u:p@127.0.0.1:55432/ai_workout",
      "postgresql://u:p@127.0.0.1:55432/ai_workout_test"
    ],
    [
      "keeps a name that already ends in _test",
      "postgres://u:p@localhost:5432/ai_workout_test",
      "postgres://u:p@localhost:5432/ai_workout_test"
    ],
    [
      "keeps the query string and an encoded password",
      "postgresql://u:p%40ss@localhost:5432/app?sslmode=disable",
      "postgresql://u:p%40ss@localhost:5432/app_test?sslmode=disable"
    ],
    [
      "names a URL with no database after its user, as Postgres would",
      "postgresql://me@localhost:5432",
      "postgresql://me@localhost:5432/me_test"
    ],
    ["leaves an empty value empty", "", ""],
    ["leaves a value it cannot parse alone", "not a url", "not a url"]
  ])("%s", (_label, input, expected) => {
    expect(testDatabaseUrl(input)).toBe(expected);
  });

  test("gives the same answer when applied twice", () => {
    const once = testDatabaseUrl("postgresql://u:p@localhost/app");

    expect(testDatabaseUrl(once)).toBe(once);
  });
});

describe("assertLocalDatabase", () => {
  test.each(["postgresql://u:p@localhost:5432/app", "postgresql://u:p@127.0.0.1:55432/app", ""])(
    "accepts %j",
    (url) => {
      expect(() => assertLocalDatabase(url)).not.toThrow();
    }
  );

  test("refuses a server that is not local, naming its host", () => {
    expect(() => assertLocalDatabase("postgresql://u:p@db.example.com:5432/app")).toThrow(
      /non-local database \(host: db\.example\.com\)/
    );
  });

  test("refuses a URL whose host it cannot read", () => {
    expect(() => assertLocalDatabase("not a url")).toThrow(/could not be parsed/);
  });
});
```

- [ ] **Step 3: See it fail**

Run: `npm run test -w server -- src/__tests__/testDatabase.test.js`
Expected: `Error: Cannot find module '../../vitest.database.js'`, then `Tests  no tests`.

- [ ] **Step 4: Write the module**

Create `server/vitest.database.js`:

```js
// The server suite's database: the configured one with `_test` on its name, so a
// run leaves development data alone. Vitest runs the default export once before
// the tests; vitest.setup.js points every worker at the same database.
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const SUFFIX = "_test";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "db/postgres");
// Postgres's "invalid_catalog_name": the database asked for does not exist.
const NO_SUCH_DATABASE = "3D000";

/**
 * Refuses to run the server suite against anything but a local database server.
 *
 * The suite creates a database on the server it is given, and several suites run
 * `prisma.appUser.deleteMany({})` with no `where`, which cascades to every
 * workout, meal log, metric, calorie entry, plan and saved exercise. On a shared
 * server that would add a database to someone else's host, or empty a `_test`
 * database that other people use.
 *
 * It deliberately has no escape hatch: an env var to bypass it would be set by
 * the same person, in the same file, under the same time pressure that causes
 * the mistake.
 *
 * @param {string} rawUrl The configured URL. An empty one passes, so the suites
 *   that never touch Postgres still run.
 */
export const assertLocalDatabase = (rawUrl) => {
  if (!rawUrl) return;
  let host;
  try {
    // The postgres:// scheme parses fine with the WHATWG URL parser.
    host = new URL(rawUrl.trim()).hostname.toLowerCase();
  } catch {
    // postgres.js has its own fallback for a URL too malformed to parse. A URL
    // we cannot read is one whose host we cannot vouch for, so refuse rather
    // than guess -- failing closed is the whole point of this function.
    throw new Error(
      "Refusing to run the server test suite: DATABASE_URL could not be parsed, so its host " +
        "cannot be verified as local. Fix the URL in server/.env, or point it at localhost."
    );
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run the server test suite against a non-local database (host: ${host}). ` +
        "The suite creates a database on that server and empties its tables. " +
        "Point DATABASE_URL at localhost in server/.env before running tests."
    );
  }
};

/**
 * The suite's database URL: `rawUrl` with `_test` on its database name, unless
 * the name already ends so. With no name Postgres uses the user's, so the suite
 * uses that plus `_test`. An empty or unreadable value comes back as it was, for
 * the guard and the connection to report.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export const testDatabaseUrl = (rawUrl) => {
  const value = rawUrl.trim();
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    return value;
  }
  const name = decodeURIComponent(url.pathname.slice(1));
  if (name.endsWith(SUFFIX)) return value;
  url.pathname = `/${name || decodeURIComponent(url.username) || "postgres"}${SUFFIX}`;
  return url.href;
};

/**
 * Creates the database `url` names when the server does not have it: UTF8 from
 * the empty template, so it matches CI whatever the cluster's own encoding is.
 *
 * @param {typeof import("pg").Client} Client
 * @param {string} url
 * @returns {Promise<boolean>} False when no server let us in.
 */
const ensureDatabase = async (Client, url) => {
  const probe = new Client({ connectionString: url });
  try {
    await probe.connect();
    return true;
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code !== NO_SUCH_DATABASE) {
      process.stderr.write(
        `[test database] cannot connect to Postgres (${code || message}), so the tests that need ` +
          "it will fail. Check that it is running and that DATABASE_URL matches it.\n"
      );
      return false;
    }
  } finally {
    await probe.end();
  }

  const adminUrl = new URL(url);
  const name = decodeURIComponent(adminUrl.pathname.slice(1));
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.href });
  await admin.connect();
  try {
    await admin.query(
      `create database ${admin.escapeIdentifier(name)} encoding 'UTF8' template template0`
    );
  } finally {
    await admin.end();
  }
  return true;
};

/** Vitest's globalSetup: creates and migrates the suite's database before any test runs. */
export default async function globalSetup() {
  dotenv.config({ quiet: true });
  // Matches prisma.js's own resolution order.
  const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  // Before anything is opened: a server that is not local gets no database.
  assertLocalDatabase(configured);
  const url = testDatabaseUrl(configured);
  if (!url) return;

  // Imported here, not above: vitest.setup.js imports this file in every worker,
  // and a module loaded there is cached before a test file can mock it.
  const { Client, Pool } = await import("pg");
  const { applyMigrations } = await import("./src/db/postgresMigrations.js");
  if (!(await ensureDatabase(Client, url))) return;

  const pool = new Pool({ connectionString: url });
  try {
    await applyMigrations({ pool, migrationsDir: MIGRATIONS_DIR, log: () => {} });
  } finally {
    await pool.end();
  }
}
```

- [ ] **Step 5: See it pass**

Run: `npm run test -w server -- src/__tests__/testDatabase.test.js`
Expected: `Tests  12 passed (12)`.

- [ ] **Step 6: Point the workers at it**

Replace all of `server/vitest.setup.js` with:

```js
// Runs in every worker before its test file: refuses a database server that is
// not local, then points the worker at the suite's own database
// (vitest.database.js).
import dotenv from "dotenv";
import { assertLocalDatabase, testDatabaseUrl } from "./vitest.database.js";

dotenv.config({ quiet: true });

// Matches prisma.js's own resolution order.
const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

assertLocalDatabase(configured);

// Test files import prisma.js after this file, and dotenv leaves a key that is
// already set, so the whole run reads and writes the suite's own database.
if (configured) process.env.DATABASE_URL = testDatabaseUrl(configured);
```

- [ ] **Step 7: Add the globalSetup**

In `server/vitest.config.js`, replace:

```text
    // Refuses to run against a non-local database. Suites truncate app_users
    // with no `where`, and every relation cascades, so a server/.env pointing
    // at staging or production would lose every account.
    // See the file for why it has no escape hatch.
    setupFiles: ["./vitest.setup.js"],
```

with:

```text
    // The suite runs in its own database, `_test` after the configured name,
    // on a local server only: suites truncate app_users with no `where`, and
    // every relation cascades. globalSetup creates and migrates it once, and the
    // setup file points each worker at it (decision record 0019).
    globalSetup: ["./vitest.database.js"],
    setupFiles: ["./vitest.setup.js"],
```

- [ ] **Step 8: Prove the development database survives**

Write this to your scratch folder as `canary.cjs`:

```js
// Plant a row in the configured development database, or check that it is still
// there and remove it. Run from server/: node <this> plant | check.
// Prints no connection string.
const { createRequire } = require("node:module");

const load = createRequire("D:/ai-workout/server/package.json");
load("dotenv").config({ quiet: true });
const pg = load("pg");
const EMAIL = "canary@example.invalid";

(async () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  if (process.argv[2] === "plant") {
    await client.query(
      "insert into app_users (email, password_hash) values ($1, 'canary') on conflict do nothing",
      [EMAIL]
    );
    console.log("planted");
  } else {
    const found = await client.query("delete from app_users where email = $1", [EMAIL]);
    console.log(`canary survived=${found.rowCount === 1}`);
  }
  await client.end();
})().catch((error) => {
  console.error(`canary failed: ${error.code || error.message}`);
  process.exitCode = 1;
});
```

Run, with `S` set to the scratch folder:

```bash
cd server
node "$S/canary.cjs" plant
npm run test:coverage
node "$S/canary.cjs" check
cd ..
```

Expected: `planted`; `Test Files  98 passed (98)`, `Tests  3388 passed (3388)` and no floor error; then `canary survived=true`. The covered counts (add `-- --coverage.reporter=json-summary` and read `server/coverage/coverage-summary.json`) are `main`'s.

- [ ] **Step 9: Check the three ways it can go wrong**

```bash
cd server
for url in "postgresql://postgres:x@127.0.0.1:1/ai_workout" \
           "postgresql://postgres:wrong-on-purpose@127.0.0.1:55432/ai_workout" \
           "postgresql://u:p@db.example.com:5432/app"; do
  DATABASE_URL="$url" npx vitest run src/__tests__/testDatabase.test.js
done
cd ..
```

Expected, in turn:

- `[test database] cannot connect to Postgres (ECONNREFUSED) ...`, then `Tests  12 passed (12)`.
- `[test database] cannot connect to Postgres (28P01) ...`, then `Tests  12 passed (12)`.
- `Refusing to run the server test suite against a non-local database (host: db.example.com)`, and a non-zero exit.

- [ ] **Step 10: Record the decision**

Create `docs/adr/0019-server-tests-own-database.md`:

```markdown
# 0019. The server tests run in their own database

Accepted. Decided on 2026-12-31 in the first phase of the test overhaul
(`docs/specs/2026-12-31-test-reliability-design.md`).

## Decision

The server suite runs in the configured database's name plus `_test`.
`server/vitest.database.js` derives that URL and, as Vitest's `globalSetup`, creates the
database when it is missing, UTF8 from `template0`, and applies the SQL migrations.
`vitest.setup.js` sets `DATABASE_URL` to it in every worker before a test imports the Prisma
client. The local-only guard lives in the same file and runs before anything connects.

## Why

- **The suite shared the development database.** `server/.env` names one database, the one
  `npm run dev` uses. Sixteen test files call `prisma.appUser.deleteMany({})` with no `where`,
  and every relation cascades, so each `npm test` deleted every local account and its
  history. The local-only guard kept that on the developer's own machine and did not prevent
  it.
- **UTF8 is named** because a new database otherwise takes the cluster's encoding, which
  follows the machine: the local cluster this was written against is WIN1252, and CI's is
  UTF8.

## Consequences

- A developer's accounts survive a test run.
- Tests need no `migrate:postgres` first. The app and the E2E suite still do.
- The E2E suite still uses the development database, where it creates its accounts and deletes
  them.
- With no Postgres answering, the run warns and goes on, so the suites that need none still
  pass.
```

Add this row at the end of the table in `docs/adr/README.md`:

```text
| [0019](0019-server-tests-own-database.md)       | Run the server tests in their own database                                             |
```

- [ ] **Step 11: Update the rules and READMEs**

In `CLAUDE.md`, replace:

```markdown
Compose starts an empty database, so `npm -w server run migrate:postgres` is required
before the server or its test suite will work against it.
```

with:

```markdown
Compose starts an empty database, so `npm -w server run migrate:postgres` is required
before the server will work against it; the server tests create and migrate their own.
```

Replace:

```text
  trusting any server count. The compose database works just as well —
  `docker compose up -d`, `npm -w server run migrate:postgres`, then the `DATABASE_URL`
  from `env.example`; CI runs the full suite on the same `postgres:18` image compose
```

with:

```text
  trusting any server count. The suite runs in its own database, the configured one with
  `_test` on its name, which `server/vitest.database.js` creates and migrates, so it never
  touches development data ([0019](docs/adr/0019-server-tests-own-database.md)). The
  compose database works just as well — `docker compose up -d`, then the `DATABASE_URL`
  from `env.example`; CI runs the full suite on the same `postgres:18` image compose
```

Replace:

```text
  `index.js`, `db/prisma.js` and `vitest.setup.js` call `dotenv.config()` with no path,
```

with:

```text
  `index.js`, `db/prisma.js`, `vitest.setup.js` and `vitest.database.js` call
  `dotenv.config()` with no path,
```

In `README.md`, replace:

```markdown
The server tests need a running Postgres; without one, about a hundred of them fail
with `Can't reach database server`, which is environmental, not a regression.
```

with:

```markdown
The server tests need a running Postgres; without one, about a hundred of them fail
with `Can't reach database server`, which is environmental, not a regression. They run
in their own database, the configured one with `_test` on its name, so a run never
touches your development data.
```

In `server/README.md`, under "Testing Notes", replace:

```markdown
`vitest.config.js` sets `fileParallelism: false` deliberately. Suites share one database
and several call `prisma.appUser.deleteMany({})`, so running files in parallel let one
truncate rows another was mid-request on.
```

with:

```markdown
The suite runs in its own database, the configured one with `_test` on its name, so a run
never touches your development data. `vitest.database.js` creates and migrates it before
the first test, and refuses a database server that is not local.

`vitest.config.js` sets `fileParallelism: false` deliberately. Suites share that database
and several call `prisma.appUser.deleteMany({})`, so running files in parallel let one
truncate rows another was mid-request on.
```

- [ ] **Step 12: Run the gates**

```bash
npm run format        # aligns the table rows added above
npm run format:check && npm run lint && npm run knip && npm run typecheck && npm run build
npm run test:coverage
git add -A -- server docs CLAUDE.md README.md
npm run test:scripts  # after git add: its link checks read tracked files
```

Expected: every command exits 0, lint with 0 warnings. `git status` shows no file beyond those this task names.

- [ ] **Step 13: Commit, when the owner asks**

```bash
git commit -m "test: give the server suite its own database" -m "npm test emptied the development database: 16 test files call deleteMany on app_users with no where. The suite now runs in the configured name plus _test, which vitest.database.js creates and migrates, and the local-only guard moved there." -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 2: Every test stands alone, then shuffle (PR 2)

**Files:**

- Create: `docs/adr/0020-tests-run-shuffled.md`
- Modify: the two client test files, the two server test files, `client/vite.config.js`, `server/vitest.config.js`, `docs/adr/README.md`, `CLAUDE.md`, `README.md`

- [ ] **Step 1: Branch**

```bash
git switch main && git pull && git switch -c test/shuffled-order
```

after Task 1's PR has merged.

- [ ] **Step 2: See the five client failures**

```bash
cd client
for name in "shows the planner" "clears whatever the last plan left behind"; do
  npx vitest run src/__tests__/App.test.jsx -t "$name"
done
for name in "closes workout modal with cancel" "submits workout modal and shows success toast" "dismisses toast from close button"; do
  npx vitest run src/pages/dashboard/__tests__/DashboardPage.integration.test.jsx -t "$name"
done
cd ..
```

Expected: each run has `1 failed`: `Unable to find an element by: [data-testid="planner"]`, `TypeError: Cannot read properties of null (reading 'form')`, and three times ``Unable to find an accessible element with the role "heading" and name `/log workout/i` ``.

- [ ] **Step 3: Make `App.test.jsx` wait**

In `client/src/__tests__/App.test.jsx`, in the top `beforeEach`, after the `dash.props = ...` line, add:

```text
    planner.props = /** @type {PlannerSetupModalProps} */ (/** @type {unknown} */ (null));
```

Replace:

```text
    test("clears whatever the last plan left behind", () => {
      setPath("/");
      render(<App />);
      act(() => home.props.openPlannerFromProfile());
      const original = planner.props.form.goal;
```

with:

```text
    test("clears whatever the last plan left behind", async () => {
      setPath("/");
      render(<App />);
      act(() => home.props.openPlannerFromProfile());
      await screen.findByTestId("planner");
      const original = planner.props.form.goal;
```

Replace:

```text
    test("shows the planner", () => {
      setPath("/");
      render(<App />);

      act(() => home.props.openPlannerFromProfile());

      expect(screen.getByTestId("planner")).toBeInTheDocument();
    });
```

with:

```text
    test("shows the planner", async () => {
      setPath("/");
      render(<App />);

      act(() => home.props.openPlannerFromProfile());

      expect(await screen.findByTestId("planner")).toBeInTheDocument();
    });
```

In "reaches the result page from the structure the server parsed", replace:

```text
      await renderSettled("/");

      act(() => home.props.openPlannerFromProfile());
      await act(async () =>
```

with:

```text
      await renderSettled("/");

      act(() => home.props.openPlannerFromProfile());
      await screen.findByTestId("planner");
      await act(async () =>
```

The comment in "a signed-in visitor's planner starts on their own goal" describes a stale `planner.props`, which can no longer happen. Replace:

```text
      // Read from dash.props, not planner.props: the DashboardPage mock does not
      // render props.plannerModal, so planner.props would be whatever the last
      // HomePage-based test left behind. That stale value is the default goal,
      // which means the fallback assertion below would pass against code that
      // never reads the profile at all.
```

with:

```text
      // Read from dash.props, not planner.props: the DashboardPage mock does not
      // render props.plannerModal, so the planner never renders here and
      // planner.props stays null.
```

- [ ] **Step 4: Make the dashboard integration test wait**

In `client/src/pages/dashboard/__tests__/DashboardPage.integration.test.jsx`, in "closes workout modal with cancel", replace:

```text
    expect(screen.getByRole("heading", { name: /log workout/i })).toBeInTheDocument();
```

with:

```text
    expect(
      await screen.findByRole("heading", { name: /log workout/i }, LAZY_VIEW)
    ).toBeInTheDocument();
```

In "submits workout modal and shows success toast" and in "dismisses toast from close button", replace:

```text
    const modalTitle = screen.getByRole("heading", { name: /log workout/i });
```

with:

```text
    const modalTitle = await screen.findByRole("heading", { name: /log workout/i }, LAZY_VIEW);
```

- [ ] **Step 5: See them pass**

Run Step 2's commands again. Expected: each `1 passed`. Then:

```bash
npm run test -w client -- src/__tests__/App.test.jsx src/pages/dashboard/__tests__/DashboardPage.integration.test.jsx
```

Expected: `Tests  94 passed (94)`.

- [ ] **Step 6: See the two server failures**

```bash
cd server
npx vitest run src/__tests__/index.test.js --sequence.shuffle --sequence.seed=2
npx vitest run src/routes/integrations/__tests__/stravaWebhook.integration.test.js --sequence.shuffle --sequence.seed=3
cd ..
```

Expected: `1 failed | 17 passed` ("serves anonymous callers until the free quota runs out"), then `8 failed | 1 passed`.

- [ ] **Step 7: Give the quota test its own app**

In `server/src/__tests__/index.test.js`, replace:

```text
  // Anonymous access and the anonymous quota share one per-IP limiter bucket, so
  // they are asserted together rather than in two order-dependent tests.
  test("POST /api/generate serves anonymous callers until the free quota runs out", async () => {
    const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
```

with:

```text
  // Its own app, so no other test here has spent any of the free quota. Anonymous
  // access and the quota share one per-IP limiter bucket, so they are asserted
  // together.
  test("POST /api/generate serves anonymous callers until the free quota runs out", async () => {
    vi.resetModules();
    const { app: freshApp } = await import("../index.js");
    const freshServer = freshApp.listen(0);
    await new Promise((resolve) => freshServer.once("listening", resolve));
    // A server listening on a port reports its address as an AddressInfo.
    const { port } = /** @type {import("node:net").AddressInfo} */ (freshServer.address());
    const freshUrl = `http://127.0.0.1:${port}`;

    const csrfResponse = await fetch(`${freshUrl}/api/csrf-token`);
```

In the same test, replace ``fetch(`${baseUrl}/api/generate`, {`` inside `callGenerate` with ``fetch(`${freshUrl}/api/generate`, {``, and replace the test's ending:

```text
        process.env.GEMINI_API_KEY = previousApiKey;
      }
    }
  });
```

with:

```text
        process.env.GEMINI_API_KEY = previousApiKey;
      }
      await new Promise((resolve) => freshServer.close(resolve));
    }
  });
```

The same three lines end the rate-limit test further down; change only the quota test's.

- [ ] **Step 8: Give the flood test its own app**

In `server/src/routes/integrations/__tests__/stravaWebhook.integration.test.js`, replace:

```js
// Last, since the limit's window outlasts the file.
describe("the webhook's own limit", () => {
  test("a flood is cut off at 120 requests a minute", async () => {
    /** @type {import("supertest").Response | undefined} */
    let last;
    for (let count = 0; count < 121; count += 1) {
      last = await request(app).get("/webhooks/strava?hub.verify_token=x&hub.challenge=c");
    }
```

with:

```js
// Its own app, so the flood spends that app's 120 a minute and not the one every
// other test here shares.
describe("the webhook's own limit", () => {
  test("a flood is cut off at 120 requests a minute", async () => {
    vi.resetModules();
    const { app: floodedApp } = await import("../../../index.js");
    /** @type {import("supertest").Response | undefined} */
    let last;
    for (let count = 0; count < 121; count += 1) {
      last = await request(floodedApp).get("/webhooks/strava?hub.verify_token=x&hub.challenge=c");
    }
```

- [ ] **Step 9: See them pass**

Run Step 6's commands again. Expected: `18 passed (18)`, then `9 passed (9)`.

- [ ] **Step 10: Turn the shuffle on**

In `client/vite.config.js`, after `globals: true,` add:

```text
    // A new order every run, so a test that leans on another fails. The run
    // prints its seed; --sequence.seed=N replays it (decision record 0020).
    sequence: { shuffle: true },
```

In `server/vitest.config.js`, after `setupFiles: ["./vitest.setup.js"],` add:

```text
    // A new order every run, so a test that leans on another fails. The run
    // prints its seed; --sequence.seed=N replays it (decision record 0020).
    sequence: { shuffle: true },
```

- [ ] **Step 11: Twenty seeds, both suites**

Write this to your scratch folder as `seeds.sh`:

```bash
#!/usr/bin/env bash
# Both suites on twenty seeds with coverage: every run passes and covers the same.
# Usage: bash seeds.sh <folder for the logs>
cd "D:/ai-workout" || exit 1
export REDIS_URL= REDIS_HOST= SENTRY_DSN=
for side in client server; do
  for seed in $(seq 1 20); do
    npm run test:coverage -w $side -- --sequence.seed=$seed --coverage.reporter=json-summary \
      > "$1/$side-$seed.log" 2>&1
    code=$?
    node -e '
      const total = require(process.argv[1]).total;
      const counts = ["statements", "branches", "functions", "lines"]
        .map((m) => `${m}=${total[m].covered}/${total[m].total}`);
      console.log(process.argv[2], counts.join(" "));
    ' "D:/ai-workout/$side/coverage/coverage-summary.json" "$side seed=$seed exit=$code"
  done
done
```

Run it in the background: `bash "$S/seeds.sh" "$S"`. It takes about 40 minutes.
Expected: 40 lines, all `exit=0`, every client line with one set of counts and every server line with another, both `main`'s. A failing seed is a test that still leans on another: replay it with `npm run test -w <side> -- --sequence.seed=N`, find what it leans on, and fix that test.

- [ ] **Step 12: Record the decision**

Create `docs/adr/0020-tests-run-shuffled.md`:

```markdown
# 0020. Tests run in a shuffled order

Accepted. Decided on 2026-12-31 in the first phase of the test overhaul
(`docs/specs/2026-12-31-test-reliability-design.md`).

## Decision

`sequence: { shuffle: true }` in `client/vite.config.js` and `server/vitest.config.js`, so
files, and the tests in each, run in a new order every time. Every run prints its seed, and
`--sequence.seed=N` replays it. The tests under `scripts/` run in file order.

## Why

Both suites passed as written and failed when shuffled: 12 of 15 client seeds and 4 of 9
server seeds. Seven tests depended on what ran before them. Five read a `React.lazy` modal
without waiting, which worked only once another test had loaded its chunk. Two spent, or
expected to find unspent, a rate-limit counter that a whole file shares.

A fixed seed would never fail a pull request that did not cause the problem, and would
never find a new one either.

## Consequences

- A test that leans on another fails soon after it lands, and the seed in the log replays it.
- It can fail a pull request that did not cause it. The fix is to make the test stand alone,
  not to run it again until it passes.
- A test waits for anything lazy with `findBy`, and a test that spends a shared counter
  imports its own app (`vi.resetModules()`, then `await import`).
```

Add this row at the end of the table in `docs/adr/README.md`:

```text
| [0020](0020-tests-run-shuffled.md)              | Run both suites in a shuffled order                                                    |
```

- [ ] **Step 13: State the rule**

In `CLAUDE.md`, after the line ``- ALWAYS verify `npm run build` succeeds before committing``, add:

```markdown
- **Both suites run in a shuffled order** (`sequence.shuffle`). A failure names its seed:
  `--sequence.seed=N` replays it, and the fix is a test that stands alone, never a rerun.
  Wait for anything lazy with `findBy`, and give a test that spends a shared rate-limit
  counter its own app ([0020](docs/adr/0020-tests-run-shuffled.md)).
```

In `README.md`, under "Testing", after the block that runs one workspace, add:

```markdown
Both suites run in a new order every time and print the seed they used. To replay a
failure, add `-- --sequence.seed=N`.
```

- [ ] **Step 14: Run the gates**

```bash
npm run format
npm run format:check && npm run lint && npm run knip && npm run typecheck && npm run build
npm run test:coverage
git add -A -- client server docs CLAUDE.md README.md
npm run test:scripts
```

Expected: every command exits 0, lint with 0 warnings. `git status` shows no file beyond those this task names.

- [ ] **Step 15: Commit, when the owner asks**

```bash
git commit -m "test: make every test stand alone, then shuffle both suites" -m "Five client tests read a lazy modal without waiting and two server tests spent a rate-limit counter their file shares. Both suites now run in a new order each time." -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 3: Close out

**Files:**

- Modify: `docs/specs/2026-12-31-test-reliability-design.md`

- [ ] **Step 1: Record what happened**

In the spec, change the status line to say it was applied, naming both PRs and their merge commits, and list anything that went differently from this plan. Confirm CI and Deploy are green on `main` first:

```bash
gh run list --branch main --limit 4
```

- [ ] **Step 2: Commit, when the owner asks**

```bash
git add docs/specs/2026-12-31-test-reliability-design.md
git commit -m "docs: close out the test reliability phase" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```
