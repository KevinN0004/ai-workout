# Test overhaul, phase 3: speed, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `npm test` much faster by running the plan quality gate separately and the server test files side by side.

**Architecture:** The gate gets its own Vitest config, npm script and CI step. The server suite runs four workers, each with a database that `globalSetup` creates and migrates and the setup file points it at.

**Tech Stack:** Vitest 5, Postgres 18, GitHub Actions.

Spec: `docs/specs/2026-12-31-test-speed-design.md`.

## Global constraints

- Gates before each pull request: `npm run lint`, `typecheck`, `format:check`, `knip`, `npm test`, `build`, `test:coverage`, and `test:plans`.
- `main` requires an up-to-date branch: run `gh pr update-branch N` when it moves.
- Each pull request merges only on the owner's word. Never read `server/.env`.
- From a worktree with no `server/.env`, use a throwaway cluster with trust auth, and export `DATABASE_URL` for it with empty `REDIS_URL`, `REDIS_HOST` and `SENTRY_DSN`.
- Coverage floors do not change.

## Task 1: The plan quality gate has its own command (PR 1)

**Files:** create `vitest.plans.config.js` and record 0022; modify `vitest.config.js`, `package.json`, `.github/workflows/ci.yml`, `scripts/__tests__/repo-invariants.test.mjs`, `CLAUDE.md`, `README.md`, `docs/adr/README.md`.

- [ ] **Step 1: Branch** from the branch holding this plan: `git switch -c test/plan-gate-command`.
- [ ] **Step 2: Time it before.** `npm run test:scripts` and note the duration and test count.
- [ ] **Step 3: Apply** (save as a file and `git apply` it):

````diff
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index 9e8c9bd..7548e0e 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -67,6 +67,10 @@ jobs:
       - name: Script Tests
         run: npm run test:scripts

+      # Too slow for npm test, so it has its own command (decision record 0022).
+      - name: Plan Quality Gate
+        run: npm run test:plans
+
       - name: Dependency Audit
         run: npx --yes audit-ci@7.1.0 --config security/audit-ci.json

diff --git a/package.json b/package.json
index 368267b..770447c 100644
--- a/package.json
+++ b/package.json
@@ -15,6 +15,7 @@
     "test": "npm run test:scripts && npm run test -w client && npm run test -w server",
     "test:all": "npm run test",
     "test:scripts": "vitest run",
+    "test:plans": "vitest run --config vitest.plans.config.js",
     "test:coverage": "npm run test:coverage -w client && npm run test:coverage -w server",
     "test:e2e": "playwright test",
     "test:e2e:ui": "playwright test --ui",
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index 295344f..b42def4 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -662,6 +662,20 @@ describe("every GitHub Action is pinned to a commit", () => {
   });
 });

+// npm test leaves the plan quality gate out, so CI is what makes it a gate.
+describe("the plan quality gate", () => {
+  test("CI runs npm run test:plans", () => {
+    const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
+    expect(ci).toMatch(/^\s*run: npm run test:plans\s*$/m);
+  });
+
+  test("the command runs the gate's own config", () => {
+    const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
+    expect(pkg.scripts["test:plans"]).toBe("vitest run --config vitest.plans.config.js");
+    expect(existsSync(path.join(repoRoot, "vitest.plans.config.js"))).toBe(true);
+  });
+});
+
 describe("the secret scan", () => {
   const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
   const job = ci.slice(ci.indexOf("  secrets:"), ci.indexOf("  test:"));
diff --git a/vitest.config.js b/vitest.config.js
index 8aa634b..9aedb67 100644
--- a/vitest.config.js
+++ b/vitest.config.js
@@ -1,15 +1,17 @@
 /**
  * The root Vitest project runs the *.test.mjs files under scripts/ only;
- * `npm test` runs it first, as `test:scripts`. The workspaces have their own
- * configs: client/vite.config.js and server/vitest.config.js.
+ * `npm test` runs it first, as `test:scripts`, all but the plan quality gate
+ * (vitest.plans.config.js). The workspaces have their own configs.
  */
-import { defineConfig } from "vitest/config";
+import { configDefaults, defineConfig } from "vitest/config";

 export default defineConfig({
   test: {
     // Matched by filename, so tests in scripts/__tests__/ are found without
     // naming the folder.
     include: ["scripts/**/*.test.mjs"],
+    // The gate's sweeps have their own run (decision record 0022).
+    exclude: [...configDefaults.exclude, "**/*.gate.test.mjs"],
     // Tooling scripts run under Node, never in a browser.
     environment: "node"
   }
diff --git a/vitest.plans.config.js b/vitest.plans.config.js
new file mode 100644
index 0000000..a0e8e81
--- /dev/null
+++ b/vitest.plans.config.js
@@ -0,0 +1,12 @@
+/**
+ * The plan quality gate's own Vitest run (`npm run test:plans`): the sweeps of
+ * every plan the generator writes, which are too slow for `npm test`.
+ */
+import { defineConfig } from "vitest/config";
+
+export default defineConfig({
+  test: {
+    include: ["scripts/**/*.gate.test.mjs"],
+    environment: "node"
+  }
+});
diff --git a/CLAUDE.md b/CLAUDE.md
index 6cbe5d0..de00bb5 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -212,6 +212,7 @@ npm run build            # builds the CLIENT only
 npm run start            # starts the server
 npm test                 # scripts/ tests, then client, then server (Vitest)
 npm run test:scripts     # the scripts/ tests only: repo invariants, the header ratchet
+npm run test:plans       # the plan quality gate (NOT part of `npm test`)
 npm run test:coverage    # the same suites with a v8 coverage report
 npm run test:e2e         # Playwright smoke suite (NOT part of `npm test`)
 npm run test:e2e:ui      # the same suite in Playwright's UI mode
@@ -303,6 +304,9 @@ expected symptom of switching sides, not a broken container

 - ALWAYS run `npm test`, `npm run lint` and `npm run typecheck` after making code changes
 - ALWAYS verify `npm run build` succeeds before committing
+- **Run `npm run test:plans` after changing the planner** (`services/planning/`) or the
+  planner's answer lists in `client/src/lib/constants.js`. `npm test` leaves it out, and CI
+  runs it ([0022](docs/adr/0022-plan-gate-outside-npm-test.md)).
 - **Both suites run in a shuffled order** (`sequence.shuffle`). A failure names its seed:
   `--sequence.seed=N` replays it, and the fix is a test that stands alone, never a rerun.
   Wait for anything lazy with `findBy`, and give a test that spends a shared rate-limit
diff --git a/README.md b/README.md
index 16dccae..facda65 100644
--- a/README.md
+++ b/README.md
@@ -323,6 +323,7 @@ both workspaces enforce coverage floors:
 ```bash
 npm run test:coverage
 npm run test:scripts
+npm run test:plans      # the plan quality gate, which `npm test` leaves out
 npm run lint && npm run format:check && npm run knip && npm run typecheck
 ```

diff --git a/docs/adr/0022-plan-gate-outside-npm-test.md b/docs/adr/0022-plan-gate-outside-npm-test.md
new file mode 100644
index 0000000..fd524ba
--- /dev/null
+++ b/docs/adr/0022-plan-gate-outside-npm-test.md
@@ -0,0 +1,19 @@
+# 0022. Run the plan quality gate outside npm test
+
+Accepted. Decided on 2026-12-31 in the third phase of the test overhaul
+(`docs/specs/2026-12-31-test-speed-design.md`).
+
+## Decision
+
+The plan quality gate runs as `npm run test:plans`, its own CI step, and not in `npm test`.
+
+## Why
+
+`npm test` took about 170 s on the development machine, and the gate's sweeps of every plan
+were 66 s of it. What they check changes only when the planner or its answer lists do.
+
+## Consequences
+
+- A planner change can pass `npm test` and fail the gate. Run `npm run test:plans` after
+  changing one. CI runs it on every pull request, and a repository check keeps that step.
+- A new gate is named `*.gate.test.mjs` under `scripts/`, which is what both configs read.
diff --git a/docs/adr/README.md b/docs/adr/README.md
index c734773..7623639 100644
--- a/docs/adr/README.md
+++ b/docs/adr/README.md
@@ -39,3 +39,4 @@ wording. Only references to other places in `CLAUDE.md`, and one miscount, were
 | [0019](0019-server-tests-own-database.md)       | Run the server tests in their own database                                             |
 | [0020](0020-tests-run-shuffled.md)              | Run both suites in a shuffled order                                                    |
 | [0021](0021-a-test-that-prints-fails.md)        | Fail a client test that prints a console error or warning                              |
+| [0022](0022-plan-gate-outside-npm-test.md)      | Run the plan quality gate outside npm test                                             |
````

- [ ] **Step 4: Check.** `git add -N . && npm run test:scripts; git reset -q`: passes, in seconds, without the gate's four tests. `npm run test:plans`: 4 tests pass. Delete the CI step's `run:` line, see the new repository check fail, and put it back.
- [ ] **Step 5: Gates, commit** `test: run the plan quality gate outside npm test`, **and open the pull request.**

## Task 2: A database per server test worker (PR 2)

**Files:** create record 0023; modify `server/vitest.database.js`, `server/vitest.setup.js`, `server/vitest.config.js`, `server/src/__tests__/testDatabase.test.js`, `server/README.md`, `CLAUDE.md`, `README.md`, `docs/adr/README.md`.

**Interfaces produced:** `workerDatabaseUrl(rawUrl, worker) -> string`; `globalSetup(project)` creates `project.config.maxWorkers` databases.

- [ ] **Step 1: Branch** from Task 1's branch: `git switch -c test/database-per-worker`.
- [ ] **Step 2: Before.** In `server/`, run `npx vitest run --sequence.seed=1 --coverage --coverage.reporter=json-summary`; keep the duration, the test count and `coverage/coverage-summary.json`'s totals. Build the client first, as the gates do.
- [ ] **Step 3: Apply:**

````diff
diff --git a/CLAUDE.md b/CLAUDE.md
index de00bb5..ad51a88 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -439,9 +439,11 @@ expected symptom of switching sides, not a broken container
 - Server tests need Postgres: `npm run postgres:local:start -w server` first, or every
   test that reaches the database fails with `Can't reach database server`, which is
   environmental, not a regression. Read the run's `Tests` line for failures before
-  trusting any server count. The suite runs in its own database, the configured one with
-  `_test` on its name, which `server/vitest.database.js` creates and migrates, so it never
-  touches development data ([0019](docs/adr/0019-server-tests-own-database.md)). The
+  trusting any server count. Each of the suite's four workers has its own database, the
+  configured one with `_test_1` and on, which `server/vitest.database.js` creates and
+  migrates, so a run never touches development data
+  ([0019](docs/adr/0019-server-tests-own-database.md),
+  [0023](docs/adr/0023-a-database-per-test-worker.md)). The
   compose database works just as well — `docker compose up -d`, then the `DATABASE_URL`
   from `env.example`; CI runs the full suite on the same `postgres:18` image compose
   uses. `npx playwright test --list` lists the E2E suite's tests, across its two
diff --git a/README.md b/README.md
index facda65..eff3014 100644
--- a/README.md
+++ b/README.md
@@ -314,8 +314,8 @@ failure, add `-- --sequence.seed=N`.

 The server tests need a running Postgres; without one, about a hundred of them fail
 with `Can't reach database server`, which is environmental, not a regression. They run
-in their own database, the configured one with `_test` on its name, so a run never
-touches your development data.
+in their own databases, the configured one with `_test_1` to `_test_4` on its name, so a
+run never touches your development data.

 Before calling a change ready, run what CI runs. `npm test` measures no coverage, and
 both workspaces enforce coverage floors:
diff --git a/docs/adr/0023-a-database-per-test-worker.md b/docs/adr/0023-a-database-per-test-worker.md
new file mode 100644
index 0000000..a22fb07
--- /dev/null
+++ b/docs/adr/0023-a-database-per-test-worker.md
@@ -0,0 +1,22 @@
+# 0023. Give each server test worker its own database
+
+Accepted. Decided on 2026-12-31 in the third phase of the test overhaul
+(`docs/specs/2026-12-31-test-speed-design.md`).
+
+## Decision
+
+The server suite runs test files in four workers, each in its own database, `_test_1` to
+`_test_4` after the configured name.
+
+## Why
+
+The suite was 78 s of `npm test`, one file at a time, because the files shared a database
+that several of them empty.
+
+## Consequences
+
+- The databases are migrated, not copied from a template: a copy drops a database's own
+  settings, and the migrations set its time zone that way.
+- A test may take its database to be its worker's alone, not the whole server. One that
+  reads a server-wide view filters on `current_database()`.
+- This replaces the single database of record 0019; its local-only guard stands.
diff --git a/docs/adr/README.md b/docs/adr/README.md
index 7623639..224bc40 100644
--- a/docs/adr/README.md
+++ b/docs/adr/README.md
@@ -40,3 +40,4 @@ wording. Only references to other places in `CLAUDE.md`, and one miscount, were
 | [0020](0020-tests-run-shuffled.md)              | Run both suites in a shuffled order                                                    |
 | [0021](0021-a-test-that-prints-fails.md)        | Fail a client test that prints a console error or warning                              |
 | [0022](0022-plan-gate-outside-npm-test.md)      | Run the plan quality gate outside npm test                                             |
+| [0023](0023-a-database-per-test-worker.md)      | Give each server test worker its own database                                          |
diff --git a/server/README.md b/server/README.md
index ae46bac..845ed47 100644
--- a/server/README.md
+++ b/server/README.md
@@ -397,10 +397,8 @@ npm run postgres:local:start -w server
 npm run test -w server
 ```

-The suite runs in its own database, the configured one with `_test` on its name, so a run
-never touches your development data. `vitest.database.js` creates and migrates it before
-the first test, and refuses a database server that is not local.
-
-`vitest.config.js` sets `fileParallelism: false` deliberately. Suites share that database
-and several call `prisma.appUser.deleteMany({})`, so running files in parallel let one
-truncate rows another was mid-request on.
+Test files run side by side in four workers. Each worker has its own database, the
+configured one with `_test_1` to `_test_4` on its name, so a run never touches your
+development data and one file's `prisma.appUser.deleteMany({})` cannot empty another's
+rows. `vitest.database.js` creates and migrates them before the first test, and refuses a
+database server that is not local.
diff --git a/server/src/__tests__/testDatabase.test.js b/server/src/__tests__/testDatabase.test.js
index e2a3953..856bcf5 100644
--- a/server/src/__tests__/testDatabase.test.js
+++ b/server/src/__tests__/testDatabase.test.js
@@ -1,8 +1,9 @@
-// The server suite's database is the configured one with `_test` on its name, so
-// `npm test` never empties the development accounts. vitest.database.js derives
-// that URL and refuses a database server that is not local.
+// Each server test worker has its own database, named after the configured one,
+// so `npm test` never empties the development accounts. vitest.database.js derives
+// those URLs and refuses a database server that is not local.
 import { describe, expect, test } from "vitest";
-import { assertLocalDatabase, testDatabaseUrl } from "../../vitest.database.js";
+import { assertLocalDatabase, testDatabaseUrl, workerDatabaseUrl } from "../../vitest.database.js";
+import { prisma } from "../db/prisma.js";

 describe("testDatabaseUrl", () => {
   test.each([
@@ -26,6 +27,11 @@ describe("testDatabaseUrl", () => {
       "postgresql://me@localhost:5432",
       "postgresql://me@localhost:5432/me_test"
     ],
+    [
+      "keeps a worker's database name",
+      "postgres://u:p@localhost:5432/app_test_3",
+      "postgres://u:p@localhost:5432/app_test_3"
+    ],
     ["leaves an empty value empty", "", ""],
     ["leaves a value it cannot parse alone", "not a url", "not a url"]
   ])("%s", (_label, input, expected) => {
@@ -39,6 +45,33 @@ describe("testDatabaseUrl", () => {
   });
 });

+describe("workerDatabaseUrl", () => {
+  test.each([
+    ["app", "app_test_2"],
+    ["app_test", "app_test_2"],
+    ["app_test_4", "app_test_2"]
+  ])("gives worker 2 of %s the database %s", (name, expected) => {
+    expect(workerDatabaseUrl(`postgresql://u:p@localhost:5432/${name}`, 2)).toBe(
+      `postgresql://u:p@localhost:5432/${expected}`
+    );
+  });
+
+  test.each(["", "not a url"])("leaves %j alone", (value) => {
+    expect(workerDatabaseUrl(value, 1)).toBe(value);
+  });
+
+  // The setup file, seen from inside a worker: the client the suites use is on
+  // this worker's database, in the time zone the migrations set.
+  test("is where this worker's queries go", async () => {
+    const [row] = /** @type {Array<{ name: string, zone: string }>} */ (
+      await prisma.$queryRaw`select current_database()::text as name, current_setting('TimeZone') as zone`
+    );
+
+    expect(row.name).toMatch(new RegExp(`_test_${process.env.VITEST_POOL_ID}$`));
+    expect(row.zone).toBe("UTC");
+  });
+});
+
 describe("assertLocalDatabase", () => {
   test.each(["postgresql://u:p@localhost:5432/app", "postgresql://u:p@127.0.0.1:55432/app", ""])(
     "accepts %j",
diff --git a/server/vitest.config.js b/server/vitest.config.js
index d66b686..4f9a3a7 100644
--- a/server/vitest.config.js
+++ b/server/vitest.config.js
@@ -6,16 +6,14 @@ import { defineConfig } from "vitest/config";

 export default defineConfig({
   test: {
-    // Every suite shares one Postgres database and several call
-    // `prisma.appUser.deleteMany({})` in beforeAll/beforeEach. Running test
-    // files in parallel lets one suite truncate rows another is mid-request
-    // on, which surfaced as intermittent 500s on dashboard write routes.
-    // Serialize files so DB state stays owned by one suite at a time.
-    fileParallelism: false,
-    // The suite runs in its own database, `_test` after the configured name,
-    // on a local server only: suites truncate app_users with no `where`, and
-    // every relation cascades. globalSetup creates and migrates it once, and the
-    // setup file points each worker at it (decision record 0019).
+    // Test files run side by side, each worker in its own database: suites call
+    // `prisma.appUser.deleteMany({})`, which in a shared one would empty rows
+    // another file is mid-request on. Four is a CI runner's cores, and keeps the
+    // workers' pools well under Postgres's connection limit.
+    maxWorkers: 4,
+    // The databases are `_test_1` and on, after the configured name, on a local
+    // server only. globalSetup creates and migrates them once, and the setup
+    // file points each worker at its own (decision records 0019 and 0022).
     globalSetup: ["./vitest.database.js"],
     setupFiles: ["./vitest.setup.js"],
     // A new order every run, so a test that leans on another fails. The run
diff --git a/server/vitest.database.js b/server/vitest.database.js
index f598be9..9452c8b 100644
--- a/server/vitest.database.js
+++ b/server/vitest.database.js
@@ -1,11 +1,12 @@
-// The server suite's database: the configured one with `_test` on its name, so a
-// run leaves development data alone. Vitest runs the default export once before
-// the tests; vitest.setup.js points every worker at the same database.
+// The server suite's databases: the configured one's name with `_test` and the
+// worker's number, so a run leaves development data alone. Vitest runs the default
+// export once before the tests; vitest.setup.js points each worker at its own.
 import path from "node:path";
 import { fileURLToPath } from "node:url";
 import dotenv from "dotenv";

-const SUFFIX = "_test";
+// A test database's name ends in `_test`, or `_test_` and a worker's number.
+const TEST_NAME = /_test(_\d+)?$/;
 const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", ""]);
 const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "db/postgres");
 // Postgres's "invalid_catalog_name": the database asked for does not exist.
@@ -53,7 +54,7 @@ export const assertLocalDatabase = (rawUrl) => {

 /**
  * The suite's database URL: `rawUrl` with `_test` on its database name, unless
- * the name already ends so. With no name Postgres uses the user's, so the suite
+ * the name already ends as a test database's does. With no name Postgres uses the user's, so the suite
  * uses that plus `_test`. An empty or unreadable value comes back as it was, for
  * the guard and the connection to report.
  *
@@ -70,8 +71,29 @@ export const testDatabaseUrl = (rawUrl) => {
     return value;
   }
   const name = decodeURIComponent(url.pathname.slice(1));
-  if (name.endsWith(SUFFIX)) return value;
-  url.pathname = `/${name || decodeURIComponent(url.username) || "postgres"}${SUFFIX}`;
+  if (TEST_NAME.test(name)) return value;
+  url.pathname = `/${name || decodeURIComponent(url.username) || "postgres"}_test`;
+  return url.href;
+};
+
+/**
+ * One worker's database URL: the suite's, with the worker's number after `_test`.
+ * Empty and unreadable values come back as testDatabaseUrl leaves them.
+ *
+ * @param {string} rawUrl
+ * @param {number | string} worker Vitest's VITEST_POOL_ID, from 1 to maxWorkers.
+ * @returns {string}
+ */
+export const workerDatabaseUrl = (rawUrl, worker) => {
+  const value = testDatabaseUrl(rawUrl);
+  let url;
+  try {
+    url = new URL(value);
+  } catch {
+    return value;
+  }
+  const name = decodeURIComponent(url.pathname.slice(1)).replace(TEST_NAME, "");
+  url.pathname = `/${name}_test_${worker}`;
   return url.href;
 };

@@ -116,26 +138,35 @@ const ensureDatabase = async (Client, url) => {
   return true;
 };

-/** Vitest's globalSetup: creates and migrates the suite's database before any test runs. */
-export default async function globalSetup() {
+/**
+ * Vitest's globalSetup: creates and migrates one database per worker before any
+ * test runs. Each is migrated rather than copied from a template, because a copy
+ * drops the database's own settings, the UTC time zone among them.
+ *
+ * @param {{ config: { maxWorkers: number } }} project
+ */
+export default async function globalSetup(project) {
   dotenv.config({ quiet: true });
   // Matches prisma.js's own resolution order.
   const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
   // Before anything is opened: a server that is not local gets no database.
   assertLocalDatabase(configured);
-  const url = testDatabaseUrl(configured);
-  if (!url) return;
+  if (!configured.trim()) return;

   // Imported here, not above: vitest.setup.js imports this file in every worker,
   // and a module loaded there is cached before a test file can mock it.
   const { Client, Pool } = await import("pg");
   const { applyMigrations } = await import("./src/db/postgresMigrations.js");
-  if (!(await ensureDatabase(Client, url))) return;
+  // One at a time: two databases cannot be created from template0 at once.
+  for (let worker = 1; worker <= project.config.maxWorkers; worker += 1) {
+    const url = workerDatabaseUrl(configured, worker);
+    if (!(await ensureDatabase(Client, url))) return;

-  const pool = new Pool({ connectionString: url });
-  try {
-    await applyMigrations({ pool, migrationsDir: MIGRATIONS_DIR, log: () => {} });
-  } finally {
-    await pool.end();
+    const pool = new Pool({ connectionString: url });
+    try {
+      await applyMigrations({ pool, migrationsDir: MIGRATIONS_DIR, log: () => {} });
+    } finally {
+      await pool.end();
+    }
   }
 }
diff --git a/server/vitest.setup.js b/server/vitest.setup.js
index 6e58a64..1586de4 100644
--- a/server/vitest.setup.js
+++ b/server/vitest.setup.js
@@ -1,8 +1,8 @@
 // Runs in every worker before its test file: refuses a database server that is
-// not local, then points the worker at the suite's own database
+// not local, then points the worker at its own test database
 // (vitest.database.js).
 import dotenv from "dotenv";
-import { assertLocalDatabase, testDatabaseUrl } from "./vitest.database.js";
+import { assertLocalDatabase, workerDatabaseUrl } from "./vitest.database.js";

 dotenv.config({ quiet: true });

@@ -12,5 +12,7 @@ const configured = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
 assertLocalDatabase(configured);

 // Test files import prisma.js after this file, and dotenv leaves a key that is
-// already set, so the whole run reads and writes the suite's own database.
-if (configured) process.env.DATABASE_URL = testDatabaseUrl(configured);
+// already set, so the worker reads and writes only its own database.
+if (configured) {
+  process.env.DATABASE_URL = workerDatabaseUrl(configured, process.env.VITEST_POOL_ID || 1);
+}
````

- [ ] **Step 4: Run twenty seeds** with coverage, as in Step 2. Every seed passes with the same covered counts, equal to Step 2's: no file under `src` changes. A failure is a test that shares something between files; fix it at its source, or stop and tell the owner.
- [ ] **Step 5: Gates, commit** `test: give each server test worker its own database`, **and open the pull request,** with the times before and after.

## Task 3: Close out (PR 3)

- [ ] Set the spec's status to **applied** with each pull request and merge commit, the measured times, and what differed from this plan.
- [ ] `npm run test:scripts`, `format:check` and `build`, then commit `docs: close out the test speed phase` and open the pull request.
