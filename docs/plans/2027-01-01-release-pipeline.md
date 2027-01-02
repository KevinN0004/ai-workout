# Release Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the image CI tested, through staging and then production, with automatic and manual rollback, on free tiers.

**Architecture:** CI's container job builds the image, migrates from it, checks it and pushes it to `ghcr.io` under the commit. `scripts/release.mjs` releases that image: it migrates from the image, calls Render's deploy hook with its digest, waits for an instance that reports the commit, checks it, and moves the environment's image tag. The Deploy workflow runs it for staging and then production, a Rollback workflow reuses it, and CI fails a migration the live release cannot work with.

**Tech Stack:** GitHub Actions, GitHub Container Registry, `docker buildx imagetools`, Render (image-backed services, deploy hooks), Neon Postgres, Vitest. Scripts in `scripts/` import only Node built-ins and each other.

**Spec:** `docs/specs/2027-01-01-release-pipeline-design.md`

Every change below was made in a scratch clone while the plan was written: each test was run
and seen to fail, then to pass, and the migration check was also run end to end against a
throwaway Postgres. Nothing here has run in GitHub Actions or against Render, and no Docker
image was built.

## Global constraints

- `fix/deploy-tested-commit` is merged into `main` first. Every change below is written
  against that code (on top of `1c8025b`).
- Run commands from the repository root, with an uppercase drive letter (`D:/...`), in Git
  Bash. In a new worktree, run `npm install` first.
- A block headed **Create** or **Replace** is the whole file. A block headed **Change** is a
  unified diff: save it to a file outside the repository and `git apply` it, or make the
  same edit by hand. If `main` has moved and a hunk no longer applies, make that edit by hand.
- Server tests need Postgres. Never read `server/.env` or `.postgres-pw`. In the main
  checkout, `npm run postgres:local:start -w server`. In a worktree, use a throwaway
  cluster and stop it when done:

```bash
W="$(cygpath -m "$(mktemp -d)")"
PG="C:/Program Files/PostgreSQL/18/bin"
"$PG/initdb.exe" -A trust -E UTF8 --locale=C -U postgres -D "$W/pgdata" > "$W/initdb.log" 2>&1
"$PG/pg_ctl.exe" start -D "$W/pgdata" -o "-p 55666 -h 127.0.0.1" -l "$W/pg.log" -w > "$W/pg_ctl.log" 2>&1
export REDIS_URL= REDIS_HOST= SENTRY_DSN= DATABASE_URL=postgres://postgres@127.0.0.1:55666/ai_workout_test
# ... the tests ...
"$PG/pg_ctl.exe" stop -D "$W/pgdata" -m fast
```

- Every new source file opens with a header comment of at most four lines of text, every
  export has a `/** */` summary, and every action is pinned to a commit SHA.
- No coverage floor changes.
- Commit and push only when the owner asks. Each merge needs the owner to name the PR.

## Order

| PR  | Branch                       | Holds                  | Owner does                                 | Spec step |
| --- | ---------------------------- | ---------------------- | ------------------------------------------ | --------- |
| A   | `docs/release-pipeline-spec` | the spec and this plan |                                            |           |
| B   | `ci/publish-tested-image`    | Tasks 1 to 3           | before merging, set `VITE_SENTRY_DSN`      | 1         |
|     |                              | Task 4                 | staging, the public package, the rehearsal | 2, 3      |
| C   | `ci/staging-releases`        | Tasks 5 and 6          |                                            | 4         |
| D   | `ci/image-production`        | Tasks 7 and 8          | switch production over (Task 8)            | 5         |
| E   | `ci/rollback-safety`         | Task 9                 |                                            | 6         |
|     |                              | Task 10                | prove it                                   | Testing   |

Each task branches from `main` with the earlier PRs merged, and each PR is safe to stop
after.

## Files

| File                                               | Change | Task          |
| -------------------------------------------------- | ------ | ------------- |
| `.github/dependabot.yml`                           | modify | 8             |
| `.github/workflows/ci.yml`                         | modify | 3, 6, 9       |
| `.github/workflows/deploy.yml`                     | modify | 6, 8          |
| `.github/workflows/rollback.yml`                   | create | 7, 8          |
| `Dockerfile`                                       | modify | 3             |
| `docs/deploy-runbook.md`                           | modify | 6, 8, 9       |
| `env.example`                                      | modify | 1             |
| `README.md`                                        | modify | 1, 6, 8       |
| `render.yaml`                                      | modify | 8             |
| `scripts/__tests__/check-rollback-safety.test.mjs` | create | 9             |
| `scripts/__tests__/manual-deploy.test.mjs`         | modify | 5, 8          |
| `scripts/__tests__/release.test.mjs`               | create | 5             |
| `scripts/__tests__/repo-invariants.test.mjs`       | modify | 3, 6, 7, 8, 9 |
| `scripts/__tests__/smoke-check.test.mjs`           | create | 2             |
| `scripts/check-rollback-safety.mjs`                | create | 9             |
| `scripts/manual-deploy.mjs`                        | modify | 5, 6, 8       |
| `scripts/README.md`                                | modify | 2, 6, 8, 9    |
| `scripts/release.mjs`                              | create | 5             |
| `scripts/smoke-check.mjs`                          | create | 2             |
| `server/src/__tests__/index.startup.test.js`       | modify | 1             |
| `server/src/index.js`                              | modify | 1             |
| `server/src/routes/__tests__/systemRoutes.test.js` | modify | 1             |
| `server/src/routes/systemRoutes.js`                | modify | 1             |

---

## PR B: publish the tested image

### Task 1: The app reports its commit

**Interfaces:** Produces: `createSystemRoutes({ commit })`; `GET /api/health` and
`GET /api/ready` answer with `commit`, read from `APP_COMMIT`, `""` when unset.

- [ ] **Step 1: Branch**

```bash
git switch -c ci/publish-tested-image origin/main
```

- [ ] **Step 2: Write the failing tests**

Change `server/src/routes/__tests__/systemRoutes.test.js`:

```diff
diff --git a/server/src/routes/__tests__/systemRoutes.test.js b/server/src/routes/__tests__/systemRoutes.test.js
index 960a7eb..0f8f2d7 100644
--- a/server/src/routes/__tests__/systemRoutes.test.js
+++ b/server/src/routes/__tests__/systemRoutes.test.js
@@ -247,3 +247,21 @@ describe("registerSystemRoutes defaults", () => {
     expect((await request(app).get("/api/metrics")).status).toBe(200);
   });
 });
+
+// A release check asks the running instance which commit it is, so that it
+// cannot pass against the instance it was meant to replace.
+describe("the commit an instance was built from", () => {
+  const commit = "a".repeat(40);
+
+  test.each(["/api/health", "/api/ready"])("%s reports it", async (path) => {
+    const response = await request(buildApp({ commit })).get(path);
+
+    expect(response.body.commit).toBe(commit);
+  });
+
+  test("is empty when the build named none", async () => {
+    const response = await request(buildApp()).get("/api/health");
+
+    expect(response.body.commit).toBe("");
+  });
+});
```

Change `server/src/__tests__/index.startup.test.js`:

```diff
diff --git a/server/src/__tests__/index.startup.test.js b/server/src/__tests__/index.startup.test.js
index 5668741..6146ce4 100644
--- a/server/src/__tests__/index.startup.test.js
+++ b/server/src/__tests__/index.startup.test.js
@@ -54,30 +54,52 @@ const freePort = () =>
     });
   });

+/**
+ * Starts a server on a free port with `settings`, and stops it once its health
+ * check has answered.
+ *
+ * @param {Record<string, string>} [settings]
+ * @returns {Promise<unknown>} The health check's answer.
+ */
+const healthOfStartedServer = async (settings = {}) => {
+  const port = await freePort();
+  // The database is not required, so the server starts without one.
+  const env = {
+    ...ENV,
+    POSTGRES_STARTUP_REQUIRED: "false",
+    API_RATE_LIMIT_MAX: "1000",
+    PORT: String(port),
+    ...settings
+  };
+  const server = spawn(process.execPath, [entry], {
+    cwd: new URL(".", import.meta.url),
+    env,
+    stdio: "ignore"
+  });
+  const exited = new Promise((resolve) => server.once("exit", resolve));
+  try {
+    const response = await vi.waitFor(
+      async () => {
+        const answer = await fetch(`http://127.0.0.1:${port}/api/health`);
+        expect(answer.ok).toBe(true);
+        return answer;
+      },
+      { timeout: 20_000, interval: 200 }
+    );
+    return await response.json();
+  } finally {
+    server.kill();
+    await exited;
+  }
+};
+
 describe("a server that starts", () => {
   test("listens on the PORT it is given", async () => {
-    const port = await freePort();
-    // The database is not required, so the server starts without one.
-    const env = {
-      ...ENV,
-      POSTGRES_STARTUP_REQUIRED: "false",
-      API_RATE_LIMIT_MAX: "1000",
-      PORT: String(port)
-    };
-    const server = spawn(process.execPath, [entry], {
-      cwd: new URL(".", import.meta.url),
-      env,
-      stdio: "ignore"
-    });
-    const exited = new Promise((resolve) => server.once("exit", resolve));
-    try {
-      await vi.waitFor(
-        async () => expect((await fetch(`http://127.0.0.1:${port}/api/health`)).ok).toBe(true),
-        { timeout: 20_000, interval: 200 }
-      );
-    } finally {
-      server.kill();
-      await exited;
-    }
+    expect(await healthOfStartedServer()).toMatchObject({ status: "ok" });
+  }, 30_000);
+
+  test("reports the commit its image was built from", async () => {
+    const commit = "c".repeat(40);
+    expect(await healthOfStartedServer({ APP_COMMIT: commit })).toMatchObject({ commit });
   }, 30_000);
 });
```

- [ ] **Step 3: See them fail**

Run: `npm run test -w server -- src/routes/__tests__/systemRoutes.test.js src/__tests__/index.startup.test.js`

Expected: 4 failed, 17 passed. The failures say the answer's `commit` is missing.

- [ ] **Step 4: Report the commit**

Change `server/src/routes/systemRoutes.js`:

```diff
diff --git a/server/src/routes/systemRoutes.js b/server/src/routes/systemRoutes.js
index 22ec1dc..a258fe4 100644
--- a/server/src/routes/systemRoutes.js
+++ b/server/src/routes/systemRoutes.js
@@ -35,6 +35,7 @@ const tokenMatches = (provided, expected) => {
  * @property {() => boolean} errorTrackingEnabled
  * @property {string} [metricsToken]
  * @property {boolean} [isProduction]
+ * @property {string} [commit] The commit this build is, "" when none was named.
  */

 /**
@@ -66,7 +67,8 @@ export const registerSystemRoutes = (app, deps) => {
     errorTrackingConfigured,
     errorTrackingEnabled,
     metricsToken = "",
-    isProduction = false
+    isProduction = false,
+    commit = ""
   } = deps;
   /**
    * @param {number} totalMs
@@ -85,6 +87,7 @@ export const registerSystemRoutes = (app, deps) => {
     res.json({
       status: "ok",
       requestId: req.requestId || "",
+      commit,
       uptimeSec: Math.round((Date.now() - serverBootAtMs) / 1000)
     });
   });
@@ -126,6 +129,7 @@ export const registerSystemRoutes = (app, deps) => {
     const payload = {
       status: ready ? "ready" : "not_ready",
       requestId: req.requestId || "",
+      commit,
       dependencies: {
         postgres: {
           configured: Boolean(postgresStatus.configured),
```

Change `server/src/index.js`:

```diff
diff --git a/server/src/index.js b/server/src/index.js
index fe5f942..e32fde3 100644
--- a/server/src/index.js
+++ b/server/src/index.js
@@ -540,6 +540,8 @@ registerApiRoutes(app, {
   // than opening it -- see the note on metricsGuard in systemRoutes.js.
   metricsToken: cleanText(process.env.METRICS_TOKEN || "", 200),
   isProduction: process.env.NODE_ENV === "production",
+  // The Docker image sets it; a release check reads it back from /api/health.
+  commit: cleanText(process.env.APP_COMMIT || "", 40),
   isUpstreamFailureStatus,
   toNullableNumber,
   toFiniteNumber,
```

Change `env.example`:

```diff
diff --git a/env.example b/env.example
index 736cf2f..8f589ed 100644
--- a/env.example
+++ b/env.example
@@ -12,6 +12,9 @@ POSTGRES_URL=
 # ---- Core --------------------------------------------------------------
 PORT=5000
 NODE_ENV=development
+# The commit this build is, reported by /api/health and /api/ready. The Docker
+# image sets it; leave it empty anywhere else.
+APP_COMMIT=
 # Origins allowed to make credentialed calls besides the server's own, which
 # passes in production, and outside it only when loopback (DNS rebinding).
 # Comma-separated. Development sets it to the Vite origin; production may
```

Change `README.md`:

```diff
diff --git a/README.md b/README.md
index 09a9a89..381fc84 100644
--- a/README.md
+++ b/README.md
@@ -188,6 +188,7 @@ Common server variables:
 | Variable                                                                    | Purpose                                                                                  | Default                                                     |
 | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
 | `PORT`                                                                      | API server port                                                                          | `5000`                                                      |
+| `APP_COMMIT`                                                                | The commit this build is, reported by `/api/health` and `/api/ready`                     | unset; the Docker image sets it                             |
 | `DATABASE_URL` / `POSTGRES_URL`                                             | Postgres connection string                                                               | unset                                                       |
 | `POSTGRES_STARTUP_REQUIRED`                                                 | Fail startup if Postgres is unavailable                                                  | `true` in production, otherwise `false`                     |
 | `POSTGRES_SSL`                                                              | Enable TLS — **only when `DATABASE_URL` carries no `sslmode`**, which otherwise wins     | `false`                                                     |
```

- [ ] **Step 5: See them pass, and check types**

Run: `npm run test -w server -- src/routes/__tests__/systemRoutes.test.js src/__tests__/index.startup.test.js` then `npm run typecheck`

Expected: 21 passed; typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add server/src env.example README.md
git commit -m "feat: report the commit an instance was built from"
```

### Task 2: A check that runs against any deployment

**Interfaces:** Produces: `journeyCheck({ baseUrl })` and `readonlyCheck({ baseUrl, commit })`,
both throwing on failure; `node scripts/smoke-check.mjs <journey|readonly> <url> [commit]`.

- [ ] **Step 1: Write the failing test**

Create `scripts/__tests__/smoke-check.test.mjs`:

```js
import { createServer } from "node:http";
import { afterEach, describe, expect, test } from "vitest";
import { journeyCheck, readonlyCheck } from "../smoke-check.mjs";

const COMMIT = "a".repeat(40);
const APP = '<!doctype html><div id="root"></div>';

const readBody = async (request) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  return raw ? JSON.parse(raw) : null;
};

const readCookies = (header = "") =>
  Object.fromEntries(
    header
      .split("; ")
      .filter(Boolean)
      .map((pair) => pair.split("="))
  );

let server;
afterEach(() => new Promise((resolve) => server.close(resolve)));

/**
 * A stand-in for a deployment: the routes the checks call, with the app's
 * cookies. Sign-up replaces the CSRF token, and a write that does not send the
 * current one is refused.
 */
const startFake = async ({ ready = true, loseWorkouts = false, unknownServesApp = false } = {}) => {
  const state = { csrf: "first", password: "", workouts: [], accounts: 0 };

  server = createServer(async (request, response) => {
    const body = await readBody(request);
    const { pathname } = new URL(request.url, "http://fake");
    const cookies = readCookies(request.headers.cookie);
    const json = (status, payload, cookie = []) => {
      response.writeHead(status, { "content-type": "application/json", "set-cookie": cookie });
      response.end(JSON.stringify(payload));
    };
    const app = () => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(APP);
    };
    const write = request.method !== "GET";
    const sent = request.headers["x-csrf-token"];
    if (write && (sent !== state.csrf || cookies.csrfToken !== state.csrf)) {
      return json(403, { error: "csrf" });
    }

    if (pathname === "/" || pathname === "/dashboard/settings") return app();
    if (pathname === "/api/health") return json(200, { status: "ok", commit: COMMIT });
    if (pathname === "/api/ready") {
      return json(ready ? 200 : 503, { status: ready ? "ready" : "not_ready" });
    }
    if (pathname === "/api/csrf-token") {
      return json(200, { csrfToken: state.csrf }, [`csrfToken=${state.csrf}; Path=/; Secure`]);
    }
    if (pathname === "/api/auth/signup") {
      state.password = body.password;
      state.accounts += 1;
      state.csrf = "second";
      return json(200, { user: {} }, ["sid=s1; HttpOnly; Path=/; Secure", "csrfToken=second"]);
    }
    if (pathname === "/api/nope") return unknownServesApp ? app() : json(404, { error: "no" });

    if (cookies.sid !== "s1") return json(401, { error: "Not signed in." });
    if (pathname === "/api/auth/me") {
      if (body.password !== state.password) return json(401, { error: "Password is incorrect." });
      state.accounts -= 1;
      return json(200, { ok: true }, ["sid=; Path=/; Max-Age=0"]);
    }
    if (request.method === "POST") {
      if (!loseWorkouts) state.workouts.unshift(body);
      return json(200, { workoutSession: body });
    }
    return json(200, { workoutSessions: state.workouts.slice(0, 1) });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, state };
};

describe("journeyCheck", () => {
  test("signs up, logs a workout, reads it back and deletes the account", async () => {
    const { baseUrl, state } = await startFake();

    await journeyCheck({ baseUrl });

    expect(state.workouts).toHaveLength(1);
    expect(state.workouts[0]).toMatchObject({ focus: "Smoke check", exercises: ["Squat"] });
    expect(state.accounts).toBe(0);
  });

  test("fails when the workout is not read back, and still deletes the account", async () => {
    const { baseUrl, state } = await startFake({ loseWorkouts: true });

    await expect(journeyCheck({ baseUrl })).rejects.toThrow("the saved workout was not read back");
    expect(state.accounts).toBe(0);
  });
});

describe("readonlyCheck", () => {
  test("passes a ready instance that reports the commit", async () => {
    const { baseUrl, state } = await startFake();

    await readonlyCheck({ baseUrl, commit: COMMIT });

    expect(state.accounts).toBe(0);
    expect(state.workouts).toHaveLength(0);
  });

  test("needs no commit when none is given", async () => {
    const { baseUrl } = await startFake();

    await expect(readonlyCheck({ baseUrl })).resolves.toBeUndefined();
  });

  test("fails an instance built from another commit", async () => {
    const { baseUrl } = await startFake();

    await expect(readonlyCheck({ baseUrl, commit: "b".repeat(40) })).rejects.toThrow(
      `health reports commit "${COMMIT}"`
    );
  });

  test("fails an instance that is not ready", async () => {
    const { baseUrl } = await startFake({ ready: false });

    await expect(readonlyCheck({ baseUrl })).rejects.toThrow("/api/ready: expected HTTP 200");
  });

  test("fails when an unknown /api path serves the app", async () => {
    const { baseUrl } = await startFake({ unknownServesApp: true });

    await expect(readonlyCheck({ baseUrl })).rejects.toThrow("/api/nope: expected HTTP 404");
  });
});
```

- [ ] **Step 2: See it fail**

Run: `npx vitest run scripts/__tests__/smoke-check.test.mjs`

Expected: FAIL, `Cannot find module '../smoke-check.mjs'`.

- [ ] **Step 3: Write the check**

Create `scripts/smoke-check.mjs`:

```js
#!/usr/bin/env node
/*
 * Checks a running deployment over HTTP. `journey` signs up, logs a workout,
 * reads it back and deletes the account (CI and staging); `readonly` changes
 * nothing (production). node scripts/smoke-check.mjs <mode> <url> [commit]
 */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 30_000;
const PROFILE = {
  firstName: "Smoke",
  lastName: "Check",
  age: 30,
  heightCm: 170,
  weightKg: 70,
  sex: "Female",
  activity: "Moderate"
};

/** A fetch against one origin that keeps cookies and sends the CSRF token, as the app's client does. */
const createClient = (baseUrl) => {
  const jar = new Map();

  return async (path, { method = "GET", body } = {}) => {
    const headers = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
    if (method !== "GET") headers["x-csrf-token"] = jar.get("csrfToken") ?? "";
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(new URL(path, baseUrl), {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { path, status: response.status, text, json };
  };
};

const expectStatus = (response, status) => {
  if (response.status === status) return;
  throw new Error(
    `${response.path}: expected HTTP ${status}, got ${response.status} ${response.text.slice(0, 200)}`
  );
};

/** Uses the app as a person would, on an account it creates and deletes again. */
export const journeyCheck = async ({ baseUrl }) => {
  const request = createClient(baseUrl);
  const email = `smoke-${randomUUID()}@example.com`;
  const password = `Pw-${randomUUID()}`;

  expectStatus(await request("/api/csrf-token"), 200);
  const account = { email, password, profile: PROFILE };
  expectStatus(await request("/api/auth/signup", { method: "POST", body: account }), 200);

  let failure;
  try {
    const workout = {
      date: new Date().toISOString().slice(0, 10),
      focus: "Smoke check",
      duration: 30,
      exercises: ["Squat"],
      sets: 1,
      reps: 5
    };
    const saved = await request("/api/dashboard/workout-sessions", {
      method: "POST",
      body: workout
    });
    expectStatus(saved, 200);
    const listed = await request("/api/dashboard/workout-sessions?limit=1&offset=0");
    expectStatus(listed, 200);
    if (listed.json?.workoutSessions?.[0]?.focus !== workout.focus) {
      throw new Error("the saved workout was not read back");
    }
  } catch (error) {
    failure = error;
  }

  // Deleted whatever happened, so a failing check does not leave accounts behind.
  const removed = await request("/api/auth/me", { method: "DELETE", body: { password } });
  if (failure) throw failure;
  expectStatus(removed, 200);
};

/**
 * Looks without changing anything. With a `commit`, the instance must also
 * report it, so the instance being replaced cannot pass.
 */
export const readonlyCheck = async ({ baseUrl, commit = "" }) => {
  const request = createClient(baseUrl);

  const health = await request("/api/health");
  expectStatus(health, 200);
  if (commit && health.json?.commit !== commit) {
    throw new Error(`health reports commit "${health.json?.commit ?? ""}", not ${commit}`);
  }
  expectStatus(await request("/api/ready"), 200);
  for (const path of ["/", "/dashboard/settings"]) {
    const page = await request(path);
    expectStatus(page, 200);
    if (!page.text.includes('id="root"')) throw new Error(`${path} did not serve the app`);
  }
  expectStatus(await request("/api/nope"), 404);
};

const main = async () => {
  const [mode, baseUrl, commit] = process.argv.slice(2);
  const checks = { journey: journeyCheck, readonly: readonlyCheck };
  if (!checks[mode] || !baseUrl) {
    throw new Error("Usage: node scripts/smoke-check.mjs <journey|readonly> <url> [commit]");
  }
  await checks[mode]({ baseUrl, commit });
  console.log(`${mode} check passed: ${baseUrl}`);
};

// Only when run directly. Importing it must not call anything.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(`Check failed: ${error.message}`);
    process.exitCode = 1;
  });
}
```

Change `scripts/README.md`:

```diff
diff --git a/scripts/README.md b/scripts/README.md
index 704c7a1..ad4e129 100644
--- a/scripts/README.md
+++ b/scripts/README.md
@@ -6,6 +6,7 @@ Repo-level tooling. Everything here runs under Node and is linted. The tests are
 | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
 | `check-audit-allowlist.mjs`      | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                            |
 | `manual-deploy.mjs`              | Does by hand what `.github/workflows/deploy.yml` does, in the same order: check the inputs and the checked-out commit, migrate, call the Render deploy hook for that commit, then wait for the _new_ instance to report ready                            | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `deploy.yml` also imports its helpers |
+| `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                                  |
 | `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                     |
 | `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                             |
 | `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                     |
```

- [ ] **Step 4: See it pass**

Run: `npx vitest run scripts/__tests__/smoke-check.test.mjs`

Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git add scripts
git commit -m "feat: check a running deployment over HTTP"
```

### Task 3: CI publishes the image it tested

**Interfaces:** Produces: `ghcr.io/kevinn0004/ai-workout:<commit>` (and `:staging` until
Task 6), carrying `APP_COMMIT` and the label `org.opencontainers.image.revision`.

- [ ] **Step 1: Write the failing tests**

Change `scripts/__tests__/repo-invariants.test.mjs`:

```diff
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index f6805a8..c0a1aa5 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -694,6 +694,41 @@ describe("every GitHub Action is pinned to a commit", () => {
   });
 });

+describe("CI publishes the image it tested", () => {
+  // What deploys is the image the container job built and ran, so it is pushed
+  // only after those checks, only from main, and by the one job that may write
+  // packages.
+  const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
+  const job = ci.split(/^ {2}container:\r?$/m)[1]?.split(/^ {2}[\w-]+:\r?$/m)[0] ?? "";
+  const steps = job.split(/^ {6}- name: /m).slice(1);
+  const stepAt = (name) => steps.findIndex((step) => step.startsWith(name));
+
+  test("only the container job may write packages", () => {
+    expect(ci.match(/packages: write/g)).toHaveLength(1);
+    expect(job).toMatch(/^ {4}permissions:\r?\n(?: {6}[^\r\n]*\r?\n)*? {6}packages: write\r?$/m);
+  });
+
+  test("it publishes only a push to main, after the checks", () => {
+    const publish = stepAt("Publish The Image");
+    expect(publish).toBeGreaterThan(stepAt("Smoke The Deployable"));
+    expect(steps[publish]).toContain(
+      "if: github.event_name == 'push' && github.ref == 'refs/heads/main'"
+    );
+    expect(steps[publish]).toContain("docker push");
+  });
+
+  test("it migrates from the image, with nothing installed on the runner", () => {
+    expect(job).toContain("ai-workout:ci npm run migrate:postgres -w server");
+    expect(job).not.toContain("npm ci");
+  });
+
+  // With provenance attached, a newer Docker pushes an index rather than the
+  // image, and a release reads the commit from the image's own label.
+  test("it builds one plain image, so a release can read its commit", () => {
+    expect(steps[stepAt("Build Image")]).toContain("docker build --provenance=false ");
+  });
+});
+
 // npm test leaves the plan quality gate out, so CI is what makes it a gate.
 describe("the plan quality gate", () => {
   test("CI runs npm run test:plans", () => {
```

- [ ] **Step 2: See them fail**

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs`

Expected: 4 failed, 111 passed.

- [ ] **Step 3: Build once, check, publish**

Change `Dockerfile`:

```diff
diff --git a/Dockerfile b/Dockerfile
index f8fec3c..c5cfa8a 100644
--- a/Dockerfile
+++ b/Dockerfile
@@ -63,6 +63,16 @@ RUN npm run prisma:generate -w server
 # The migration runner reads plain .sql from here; it is not part of server/src.
 COPY server/db ./server/db

+# Which commit this image is: /api/health reports it, the deploy waits for it,
+# and the labels carry it in the registry. Declared after the installs, so a new
+# commit does not rebuild them. VITE_SENTRY_DSN is set again for the server,
+# whose CSP must allow the host the bundle above was built to report to.
+ARG APP_COMMIT
+ARG VITE_SENTRY_DSN
+ENV APP_COMMIT=$APP_COMMIT VITE_SENTRY_DSN=$VITE_SENTRY_DSN
+LABEL org.opencontainers.image.source=https://github.com/KevinN0004/ai-workout \
+      org.opencontainers.image.revision=$APP_COMMIT
+
 # node:slim ships a non-root `node` user. Running as root would let a
 # path-traversal bug in static serving read the whole filesystem.
 USER node
```

Change `.github/workflows/ci.yml`:

```diff
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index 7548e0e..3b3fc68 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -188,11 +188,19 @@ jobs:
   # migrate, then start -- against a real database. 002_password_changed_at.sql
   # adds a column userReadRepository selects on every user read, so starting
   # the image against an unmigrated database fails every authenticated request.
+  #
+  # On a push to main, the image that passed is the one that is published, and
+  # so the one a deploy runs.
   container:
     name: Container image
     runs-on: ubuntu-latest
     timeout-minutes: 20

+    # Only this job writes packages: it pushes the image it has just checked.
+    permissions:
+      contents: read
+      packages: write
+
     services:
       postgres:
         image: postgres:18
@@ -210,27 +218,33 @@ jobs:

     env:
       DATABASE_URL: postgres://postgres:postgres@localhost:5432/ai_workout_test
+      IMAGE: ghcr.io/kevinn0004/ai-workout

     steps:
       - name: Checkout
         uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1

+      # For scripts/smoke-check.mjs, which imports only node builtins, so
+      # nothing is installed on the runner.
       - name: Setup Node
         uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
         with:
           node-version-file: ".nvmrc"
-          cache: "npm"

+      # The DSN is public by design (it ships to every browser), so it is a
+      # variable, not a secret. Unset, the client reports nothing. No
+      # provenance, so that what is pushed is the image itself: a release reads
+      # the commit from its label.
       - name: Build Image
-        run: docker build -t ai-workout:ci .
-
-      # From the runner, not the image: the release sequence runs migrations as
-      # a separate step precisely so the image never has to.
-      - name: Install Dependencies
-        run: npm ci
+        env:
+          APP_COMMIT: ${{ github.sha }}
+          VITE_SENTRY_DSN: ${{ vars.VITE_SENTRY_DSN }}
+        run: docker build --provenance=false --build-arg APP_COMMIT --build-arg VITE_SENTRY_DSN -t ai-workout:ci .

+      # With the runner inside the image, as a release does: a step of its own,
+      # before the start, with the code that is about to run.
       - name: Apply Postgres Migrations
-        run: npm -w server run migrate:postgres
+        run: docker run --rm --network host -e DATABASE_URL ai-workout:ci npm run migrate:postgres -w server

       # --network host so the container reaches the postgres service on
       # localhost:5432. Inside a bridged container, localhost is the container.
@@ -260,25 +274,25 @@ jobs:
       # image is only a valid deployable if it serves the client from its own
       # origin -- a bundle on another host cannot reach this API at all, since
       # every client call is a relative path and both cookies are SameSite=Lax.
+      # `readonly` is what a production release is checked with, `journey` what
+      # staging is.
       - name: Smoke The Deployable
         run: |
-          set -e
-          echo "--- client shell at / ---"
-          curl --silent --fail http://localhost:5000/ | grep -q 'id="root"'
-
-          echo "--- a client route falls back to the shell ---"
-          curl --silent --fail http://localhost:5000/dashboard/settings | grep -q 'id="root"'
-
-          echo "--- the API answers JSON, not the shell ---"
-          curl --silent --fail http://localhost:5000/api/health | grep -q '"status":"ok"'
+          node scripts/smoke-check.mjs readonly http://localhost:5000 "$GITHUB_SHA"
+          node scripts/smoke-check.mjs journey http://localhost:5000

-          echo "--- an unknown /api path 404s instead of returning the shell ---"
-          code=$(curl --silent --output /tmp/api404 --write-out '%{http_code}' http://localhost:5000/api/nope)
-          test "$code" = "404"
-          ! grep -q 'id="root"' /tmp/api404
-
-          echo "--- readiness reports postgres connected ---"
-          curl --silent http://localhost:5000/api/ready | grep -q '"postgres":{"configured":true,"connected":true'
+      # The image that has just passed, under the commit it was built from.
+      # `staging` is where the staging service points until the deploy moves it.
+      - name: Publish The Image
+        if: github.event_name == 'push' && github.ref == 'refs/heads/main'
+        env:
+          GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
+        run: |
+          echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
+          for tag in "$GITHUB_SHA" staging; do
+            docker tag ai-workout:ci "$IMAGE:$tag"
+            docker push "$IMAGE:$tag"
+          done

       - name: Container Logs
         if: ${{ !cancelled() }}
```

- [ ] **Step 4: See them pass**

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs` then `npm run format:check`

Expected: 115 passed; format check exits 0. The image itself is built and checked by the
pull request's **Container image** check.

- [ ] **Step 5: Commit**

```bash
git add Dockerfile .github/workflows/ci.yml scripts
git commit -m "ci: publish the image the container job tested"
```

- [ ] **Step 6: Gates, then the PR**

**Gates** (from the repository root; every one must pass):

```bash
npm run lint && npm run typecheck && npm run format:check && npm run knip
npm run test:coverage && npm run test:scripts && npm run build
```

- [ ] **Step 7 (owner): before merging,** set the repository variable `VITE_SENTRY_DSN`
      (Settings → Secrets and variables → Actions → Variables) to the browser DSN that
      production's Render service has now. It is public by design.
- [ ] **Step 8: After merging,** watch the CI run on `main`: **Publish The Image** pushes
      `ghcr.io/kevinn0004/ai-workout:<merge commit>` and `:staging`. Deploys do not change yet.

## Task 4 (owner): staging, and the rehearsal

After PR B has merged and CI has published an image. Nothing here touches production.

- [ ] **Step 1:** In Render, open the Blueprint and turn **Auto Sync** off. Do this first: a
      sync would overwrite dashboard changes that disagree with `render.yaml`.
- [ ] **Step 2:** In Neon, create an empty database for staging, not a branch of production.
      Copy its pooled connection string, with `?sslmode=verify-full`.
- [ ] **Step 3:** In Render, create a web service from this repository: name
      `ai-workout-staging`, branch `main`, runtime Docker, free plan, region Oregon,
      Auto-Deploy **Off**, health check path `/api/ready`. Environment: `NODE_ENV=production`
      and `DATABASE_URL` (the staging string), nothing else.
- [ ] **Step 4:** In GitHub, Settings → Environments → new environment `staging`, deployment
      branches `main` only, with secrets `STAGING_DATABASE_URL`, `STAGING_DEPLOY_HOOK_URL`
      (the staging service's Settings → Deploy Hook) and `STAGING_SERVICE_URL`
      (`https://<service>.onrender.com`).
- [ ] **Step 5:** In GitHub, Packages → `ai-workout` → Package settings → change visibility
      to **Public**.
- [ ] **Step 6: Rehearse.** In Render, staging service → Settings → Source → Edit → the
      existing image `ghcr.io/kevinn0004/ai-workout:staging`, then Deploy. Pass: it goes
      live, `/api/health` reports the commit CI published, and the service's address has not
      changed.

Both services share the free plan's 750 instance hours a month.

### If the address changes, or Render will not switch the source

Stop, and keep Render building from the repository. Switch staging back, and carry on with
these differences; releases then promote commits instead of images:

- Task 6: both **Release** steps in `deploy.yml` use `--by commit` (correct its header
  comment to match), the invariant's staging line expects `--by commit`, and the
  runbook's Staging section leaves out the switch to the image.
- Task 7 is unchanged (`rollback.yml` already says `--by commit`).
- Skip Task 8. `render.yaml` and `manual-deploy.mjs` stay as they are after Task 6.

## PR C: release through staging

### Task 5: One script releases an image, and rolls one back

**Interfaces:**

- Consumes: `judgeRun`, `readRemoteMain`, `readBaseline`, `triggerDeploy`,
  `waitForNewInstance` from `manual-deploy.mjs`; `journeyCheck`, `readonlyCheck` from Task 2.
- Produces: `triggerDeploy({ hookUrl, commit, image })` (an image must be named by digest),
  `waitForNewInstance({ ..., commit })`, and from `release.mjs`: `IMAGE`,
  `createRegistry({ run })`, `runRelease({ environment, commit, by, steps })`,
  `runRollback({ requested, by, steps, history })`, and the command line
  `may-deploy | deploy <staging|production> --by <image|commit> | rollback --by <image|commit>`.

If the new instance never reports ready, or fails its check, `runRelease` deploys the
environment's last release again.

- [ ] **Step 1: Branch**

```bash
git switch -c ci/staging-releases origin/main
```

- [ ] **Step 2: Write the failing tests for a deploy by image**

Change `scripts/__tests__/manual-deploy.test.mjs`:

```diff
diff --git a/scripts/__tests__/manual-deploy.test.mjs b/scripts/__tests__/manual-deploy.test.mjs
index 8148d26..8877285 100644
--- a/scripts/__tests__/manual-deploy.test.mjs
+++ b/scripts/__tests__/manual-deploy.test.mjs
@@ -301,10 +301,11 @@ describe("readBaseline", () => {
 });

 describe("waitForNewInstance", () => {
-  const run = (service, baseline, attempts = 6) =>
+  const run = (service, baseline, attempts = 6, commit = undefined) =>
     waitForNewInstance({
       serviceUrl: "https://svc.example",
       baseline,
+      commit,
       attempts,
       intervalMs: 15_000,
       fetchImpl: service.fetchImpl,
@@ -313,6 +314,23 @@ describe("waitForNewInstance", () => {
       log: () => {}
     });

+  const WANTED = "d".repeat(40);
+  const running = (commit, uptimeSec) => JSON.stringify({ status: "ready", commit, uptimeSec });
+
+  test("with a commit, does not count a younger instance built from another", async () => {
+    // A restart, or a deploy started from the dashboard, is also a new instance.
+    const service = fakeService((poll) => running(poll < 3 ? "e".repeat(40) : WANTED, 20));
+
+    expect(await run(service, BASELINE, 6, WANTED)).toMatchObject({ ok: true, attempt: 3 });
+  });
+
+  test("with a commit, still rejects the old instance that already runs it", async () => {
+    // Redeploying the live commit: only the uptime tells the two apart.
+    const service = fakeService((_poll, nowMs) => running(WANTED, 905 + (nowMs - START) / 1000));
+
+    expect((await run(service, BASELINE, 3, WANTED)).ok).toBe(false);
+  });
+
   test("keeps waiting while the old instance answers ready, then returns on the new one", async () => {
     // Three polls of the old instance -- each of which the previous version of
     // this wait accepted -- and then the switch-over.
@@ -402,6 +420,35 @@ describe("triggerDeploy", () => {
     expect(await result).toEqual({ ok: false, status: 404 });
   });

+  const DIGEST = `ghcr.io/owner/app@sha256:${"c".repeat(64)}`;
+
+  test("names an image by digest instead, for a service that runs images", async () => {
+    const calls = [];
+    const fetchImpl = async (url) => {
+      calls.push(new URL(url));
+      return { ok: true, status: 201 };
+    };
+
+    await triggerDeploy({ hookUrl: VALID.hookUrl, commit: OLDER, image: DIGEST, fetchImpl });
+
+    expect(calls[0].searchParams.get("imgURL")).toBe(DIGEST);
+    expect(calls[0].searchParams.has("ref")).toBe(false);
+  });
+
+  // A tag can be moved between the check and the deploy; a digest cannot.
+  test.each(["", "ghcr.io/owner/app:staging", "ghcr.io/owner/app@sha256:abc"])(
+    "posts nothing when the image is %j",
+    async (image) => {
+      const calls = [];
+      const fetchImpl = async (url) => calls.push(url);
+
+      await expect(
+        triggerDeploy({ hookUrl: VALID.hookUrl, commit: OLDER, image, fetchImpl })
+      ).rejects.toThrow("by digest");
+      expect(calls).toEqual([]);
+    }
+  );
+
   // With no ref, Render builds the newest commit on main, so a missing one must
   // stop here rather than fall back to that.
   test.each(["", undefined, "main", "abc1234"])(
```

- [ ] **Step 3: See them fail**

Run: `npx vitest run scripts/__tests__/manual-deploy.test.mjs`

Expected: 5 failed, 58 passed.

- [ ] **Step 4: Name an image in the hook, and wait for its commit**

Change `scripts/manual-deploy.mjs`:

```diff
diff --git a/scripts/manual-deploy.mjs b/scripts/manual-deploy.mjs
index 4307635..e29f91a 100644
--- a/scripts/manual-deploy.mjs
+++ b/scripts/manual-deploy.mjs
@@ -178,6 +178,16 @@ export const readUptimeSec = (body) => {
   return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
 };

+/** The commit a body says its instance was built from, or "" when it says none. */
+const readCommit = (body) => {
+  try {
+    const { commit } = JSON.parse(body);
+    return typeof commit === "string" ? commit : "";
+  } catch {
+    return "";
+  }
+};
+
 /**
  * Whether the instance that just answered started after the baseline was taken.
  *
@@ -229,14 +239,16 @@ export const readBaseline = async (
 };

 /**
- * Polls /api/ready until an instance younger than the baseline reports ready.
- * Resolves { ok: true, attempt, body } or { ok: false } after the last attempt.
+ * Polls /api/ready until an instance younger than the baseline reports ready
+ * and, when a `commit` is given, reports that commit. Resolves
+ * { ok: true, attempt, body } or { ok: false } after the last attempt.
  * The clock, fetch and sleep are injectable so the tests can drive a
  * switch-over without a network or a real 15-second wait.
  */
 export const waitForNewInstance = async ({
   serviceUrl,
   baseline,
+  commit = "",
   attempts = POLL_ATTEMPTS,
   intervalMs = POLL_INTERVAL_MS,
   fetchImpl = fetch,
@@ -257,15 +269,19 @@ export const waitForNewInstance = async ({

     const ready = body.includes('"status":"ready"');
     const uptimeSec = readUptimeSec(body);
-    if (ready && isNewInstance({ baseline, observedUptimeSec: uptimeSec, nowMs: now() })) {
+    const fresh = ready && isNewInstance({ baseline, observedUptimeSec: uptimeSec, nowMs: now() });
+    const running = readCommit(body);
+    if (fresh && (!commit || running === commit)) {
       return { ok: true, attempt, body };
     }

-    const state = ready
-      ? `the old instance is still serving (uptime ${uptimeSec ?? "unknown"}s)`
-      : body.includes('"status"')
-        ? body.slice(0, 160)
-        : "(no response yet)";
+    const state = fresh
+      ? `a new instance is serving another commit (${running || "none reported"})`
+      : ready
+        ? `the old instance is still serving (uptime ${uptimeSec ?? "unknown"}s)`
+        : body.includes('"status"')
+          ? body.slice(0, 160)
+          : "(no response yet)";
     log(`  attempt ${attempt}/${attempts}: ${state}`);
     if (attempt < attempts) await sleepImpl(intervalMs);
   }
@@ -273,16 +289,24 @@ export const waitForNewInstance = async ({
 };

 /**
- * POSTs the deploy hook naming the commit to build. With no `ref`, Render builds
- * whatever is newest on the branch, so anything but a full commit hash is an
- * error rather than a hook without one.
+ * POSTs the deploy hook naming what to run: an `image` by digest, for a service
+ * that runs images, or else the `commit` to build, for one that builds from the
+ * repository. Given neither, Render takes the newest there is, so that is an
+ * error rather than a hook that names nothing.
  */
-export const triggerDeploy = async ({ hookUrl, commit, fetchImpl = fetch }) => {
-  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) {
-    throw new Error(`A deploy needs a full commit hash, not "${commit ?? ""}".`);
-  }
+export const triggerDeploy = async ({ hookUrl, commit, image, fetchImpl = fetch }) => {
   const url = new URL(hookUrl);
-  url.searchParams.set("ref", commit);
+  if (image !== undefined) {
+    if (!/@sha256:[0-9a-f]{64}$/.test(image)) {
+      throw new Error(`A deploy needs an image by digest, not "${image}".`);
+    }
+    url.searchParams.set("imgURL", image);
+  } else {
+    if (!/^[0-9a-f]{40}$/.test(commit ?? "")) {
+      throw new Error(`A deploy needs a full commit hash, not "${commit ?? ""}".`);
+    }
+    url.searchParams.set("ref", commit);
+  }
   const response = await fetchImpl(url.href, { method: "POST" });
   return { ok: response.ok, status: response.status };
 };
```

- [ ] **Step 5: See them pass, and commit**

Run: `npx vitest run scripts/__tests__/manual-deploy.test.mjs`

Expected: 63 passed.

```bash
git add scripts
git commit -m "feat: name an image by digest in a deploy"
```

- [ ] **Step 6: Write the failing tests for a release**

Create `scripts/__tests__/release.test.mjs`:

```js
import { describe, expect, test } from "vitest";
import { createRegistry, IMAGE, runRelease, runRollback } from "../release.mjs";

const COMMIT = "a".repeat(40);
const LAST = "b".repeat(40);
const UNRELEASED = "c".repeat(40);
const NEW = `sha256:${"1".repeat(64)}`;
const OLD = `sha256:${"2".repeat(64)}`;

/** A registry held in memory: which digest each tag names, and each digest's commit. */
const fakeRegistry = (tags, commits = { [NEW]: COMMIT, [OLD]: LAST }) => {
  const moved = [];
  return {
    moved,
    digestOf: async (tag) => tags[tag] ?? null,
    commitOf: async (digest) => commits[digest] ?? "",
    tag: async (digest, names) => {
      moved.push([digest, names]);
    }
  };
};

const BEFORE = { [COMMIT]: NEW, staging: OLD, production: OLD };

/**
 * Steps that record what they were asked to do. `fails` names the calls that
 * throw, each as the step and which call of it: "check#1".
 */
const fakeSteps = ({ tags = BEFORE, commits, fails = [] } = {}) => {
  const calls = [];
  const step =
    (name) =>
    async (...args) => {
      calls.push([name, ...args]);
      const key = `${name}#${calls.filter(([called]) => called === name).length}`;
      if (fails.includes(key)) throw new Error(`${key} failed`);
    };
  return {
    calls,
    registry: fakeRegistry(tags, commits),
    migrate: step("migrate"),
    trigger: step("trigger"),
    waitForLive: step("waitForLive"),
    check: step("check")
  };
};

const names = (steps) => steps.calls.map(([name]) => name);
const triggered = (steps) =>
  steps.calls.filter(([name]) => name === "trigger").map(([, release]) => release);

const release = (steps, environment = "production", by = "image") =>
  runRelease({ environment, commit: COMMIT, by, steps, log: () => {} });

describe("runRelease", () => {
  test("migrates from the commit's image, deploys it by digest, checks it, then tags it", async () => {
    const steps = fakeSteps();

    await release(steps);

    expect(names(steps)).toEqual(["migrate", "trigger", "waitForLive", "check"]);
    expect(steps.calls[0][1]).toBe(`${IMAGE}@${NEW}`);
    expect(triggered(steps)).toEqual([{ commit: COMMIT, image: `${IMAGE}@${NEW}` }]);
    expect(steps.registry.moved).toEqual([[NEW, ["production", `release-${COMMIT}`]]]);
  });

  test("gives staging only its own tag", async () => {
    const steps = fakeSteps();

    await release(steps, "staging");

    expect(steps.registry.moved).toEqual([[NEW, ["staging"]]]);
  });

  test("names the commit, not the image, for a service that builds from the repository", async () => {
    const steps = fakeSteps();

    await release(steps, "production", "commit");

    expect(triggered(steps)).toEqual([{ commit: COMMIT }]);
  });

  test("does nothing without an image for the commit", async () => {
    const steps = fakeSteps({ tags: { production: OLD } });

    await expect(release(steps)).rejects.toThrow("no image");
    expect(names(steps)).toEqual([]);
  });

  test("deploys nothing when the migrations fail", async () => {
    const steps = fakeSteps({ fails: ["migrate#1"] });

    await expect(release(steps)).rejects.toThrow("migrate#1 failed");
    expect(names(steps)).toEqual(["migrate"]);
    expect(steps.registry.moved).toEqual([]);
  });

  test("puts nothing back when Render refuses the deploy, which changed nothing", async () => {
    const steps = fakeSteps({ fails: ["trigger#1"] });

    await expect(release(steps)).rejects.toThrow("trigger#1 failed");
    expect(names(steps)).toEqual(["migrate", "trigger"]);
    expect(steps.registry.moved).toEqual([]);
  });

  test.each(["waitForLive", "check"])(
    "puts the last release back when %s fails, and moves no tag",
    async (name) => {
      const steps = fakeSteps({ fails: [`${name}#1`] });

      await expect(release(steps)).rejects.toThrow(`${name}#1 failed`);
      expect(triggered(steps)[1]).toEqual({ commit: LAST, image: `${IMAGE}@${OLD}` });
      expect(names(steps).slice(-2)).toEqual(["trigger", "waitForLive"]);
      expect(steps.registry.moved).toEqual([]);
    }
  );

  test("reports the first failure when putting the release back fails too", async () => {
    const steps = fakeSteps({ fails: ["check#1", "waitForLive#2"] });

    await expect(release(steps)).rejects.toThrow("check#1 failed");
  });

  test("has nothing to put back before the first release", async () => {
    const steps = fakeSteps({ tags: { [COMMIT]: NEW }, fails: ["check#1"] });

    await expect(release(steps)).rejects.toThrow("check#1 failed");
    expect(triggered(steps)).toHaveLength(1);
  });

  test("does not redeploy the release that has just failed", async () => {
    const steps = fakeSteps({ tags: { [COMMIT]: NEW, production: NEW }, fails: ["check#1"] });

    await expect(release(steps)).rejects.toThrow("check#1 failed");
    expect(triggered(steps)).toHaveLength(1);
  });
});

describe("runRollback", () => {
  const LIVE = { production: NEW, [`release-${COMMIT}`]: NEW, [`release-${LAST}`]: OLD };
  const history = () => [COMMIT, UNRELEASED, LAST];
  const rollback = (steps, requested = "") =>
    runRollback({ requested, by: "image", steps, history, log: () => {} });

  test("goes back to the nearest earlier release on main, migrating nothing", async () => {
    const steps = fakeSteps({ tags: LIVE });

    await rollback(steps);

    expect(names(steps)).toEqual(["trigger", "waitForLive", "check"]);
    expect(triggered(steps)).toEqual([{ commit: LAST, image: `${IMAGE}@${OLD}` }]);
    expect(steps.registry.moved).toEqual([[OLD, ["production"]]]);
  });

  test("goes to the release asked for", async () => {
    const steps = fakeSteps({ tags: LIVE });

    await rollback(steps, LAST);

    expect(steps.registry.moved).toEqual([[OLD, ["production"]]]);
  });

  test("refuses a commit that has not run in production", async () => {
    const steps = fakeSteps({ tags: LIVE });

    await expect(rollback(steps, UNRELEASED)).rejects.toThrow("no release tag");
    expect(names(steps)).toEqual([]);
  });

  test("needs something to have been released", async () => {
    const steps = fakeSteps({ tags: {} });

    await expect(rollback(steps)).rejects.toThrow("Nothing has been released");
  });

  test("asks for a commit when the live image names none", async () => {
    const steps = fakeSteps({ tags: LIVE, commits: {} });

    await expect(rollback(steps)).rejects.toThrow("name the commit");
  });

  test("leaves the tag where it was when the check fails, and deploys nothing more", async () => {
    const steps = fakeSteps({ tags: LIVE, fails: ["check#1"] });

    await expect(rollback(steps)).rejects.toThrow("check#1 failed");
    expect(triggered(steps)).toHaveLength(1);
    expect(steps.registry.moved).toEqual([]);
  });
});

describe("createRegistry", () => {
  const registry = (answer) => {
    const calls = [];
    const run = (args) => {
      calls.push(args);
      return { status: 0, stdout: "", stderr: "", ...answer };
    };
    return { calls, ...createRegistry({ run }) };
  };

  test("reads the digest a tag names", async () => {
    const { calls, digestOf } = registry({ stdout: `${NEW}\n` });

    expect(await digestOf("staging")).toBe(NEW);
    expect(calls).toEqual([["inspect", `${IMAGE}:staging`, "--format", "{{.Manifest.Digest}}"]]);
  });

  test("is null for a tag that does not exist", async () => {
    const { digestOf } = registry({
      status: 1,
      stderr: `ERROR: ${IMAGE}:production: not found\n`
    });

    expect(await digestOf("production")).toBe(null);
  });

  test("fails on any other error rather than calling the tag missing", async () => {
    const { digestOf } = registry({ status: 1, stderr: "ERROR: failed to authorize: 403" });

    await expect(digestOf("production")).rejects.toThrow("403");
  });

  test.each([
    [`${COMMIT}\n`, COMMIT],
    ["<no value>\n", ""]
  ])("reads the commit from the revision label %j", async (stdout, commit) => {
    const { calls, commitOf } = registry({ stdout });

    expect(await commitOf(NEW)).toBe(commit);
    expect(calls[0][1]).toBe(`${IMAGE}@${NEW}`);
  });

  test("moves tags to a digest without rewriting its manifest", async () => {
    const { calls, tag } = registry({});

    await tag(NEW, ["production", `release-${COMMIT}`]);

    expect(calls).toEqual([
      [
        "create",
        "--prefer-index=false",
        "-t",
        `${IMAGE}:production`,
        "-t",
        `${IMAGE}:release-${COMMIT}`,
        `${IMAGE}@${NEW}`
      ]
    ]);
  });

  test("reports a tag that could not be moved", async () => {
    const { tag } = registry({ status: 1, stderr: "denied: permission_denied" });

    await expect(tag(NEW, ["staging"])).rejects.toThrow("permission_denied");
  });
});
```

- [ ] **Step 7: See them fail**

Run: `npx vitest run scripts/__tests__/release.test.mjs`

Expected: FAIL, `Cannot find module '../release.mjs'`.

- [ ] **Step 8: Write the release**

Create `scripts/release.mjs`:

```js
#!/usr/bin/env node
/*
 * Releases the image CI published for a commit, or puts an earlier release back
 * on production, for the Deploy and Rollback workflows and for a run by hand:
 * node scripts/release.mjs may-deploy | deploy <environment> | rollback
 */

/*
 * Usage
 *
 *   node scripts/release.mjs may-deploy
 *       GITHUB_EVENT_NAME, GITHUB_REF, COMMIT; writes deploy=true|false
 *   node scripts/release.mjs deploy <staging|production> --by <image|commit>
 *       COMMIT, DATABASE_URL, DEPLOY_HOOK_URL, SERVICE_URL
 *   node scripts/release.mjs rollback --by <image|commit>
 *       DEPLOY_HOOK_URL, SERVICE_URL, and COMMIT to name the release to go to
 *
 * `--by image` is for a service that runs the published image, `--by commit`
 * for one that builds from the repository. Moving a tag needs `docker login
 * ghcr.io` with a token that may write packages.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  judgeRun,
  readBaseline,
  readRemoteMain,
  triggerDeploy,
  waitForNewInstance
} from "./manual-deploy.mjs";
import { journeyCheck, readonlyCheck } from "./smoke-check.mjs";

export const IMAGE = "ghcr.io/kevinn0004/ai-workout";
const USAGE =
  "Usage: node scripts/release.mjs may-deploy | deploy <staging|production> --by <image|commit> | rollback --by <image|commit>";
// How far back a rollback looks for an earlier release before giving up.
const ROLLBACK_SEARCH = 100;

const runImagetools = (args) => {
  const result = spawnSync("docker", ["buildx", "imagetools", ...args], { encoding: "utf8" });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.error ? result.error.message : (result.stderr ?? "")
  };
};

/**
 * The published images and their tags, read and moved in the registry through
 * `docker buildx imagetools`, which pulls nothing and needs no Docker daemon.
 */
export const createRegistry = ({ run = runImagetools } = {}) => {
  const inspect = (ref, format) => run(["inspect", ref, "--format", format]);

  return {
    /** The digest a tag names, or null when there is no such tag. */
    digestOf: async (tag) => {
      const result = inspect(`${IMAGE}:${tag}`, "{{.Manifest.Digest}}");
      if (result.status === 0) return result.stdout.trim();
      // Anything else -- no access, no network -- must not read as "no release".
      if (/: not found\s*$/m.test(result.stderr)) return null;
      throw new Error(`Could not read ${IMAGE}:${tag}: ${result.stderr.trim()}`);
    },

    /** The commit an image's revision label names, or "" when it has none. */
    commitOf: async (digest) => {
      const label = '{{index .Image.Config.Labels "org.opencontainers.image.revision"}}';
      const result = inspect(`${IMAGE}@${digest}`, label);
      if (result.status !== 0) {
        throw new Error(`Could not read ${IMAGE}@${digest}: ${result.stderr.trim()}`);
      }
      const commit = result.stdout.trim();
      return /^[0-9a-f]{40}$/.test(commit) ? commit : "";
    },

    /** Points each tag at the image, copying its manifest so the digest stays. */
    tag: async (digest, tags) => {
      const names = tags.flatMap((name) => ["-t", `${IMAGE}:${name}`]);
      const result = run(["create", "--prefer-index=false", ...names, `${IMAGE}@${digest}`]);
      if (result.status !== 0) {
        throw new Error(`Could not tag ${digest}: ${result.stderr.trim()}`);
      }
    }
  };
};

/** What the deploy hook is given: the image too, for a service that runs images. */
const releaseOf = (by, digest, commit) =>
  by === "image" ? { commit, image: `${IMAGE}@${digest}` } : { commit };

const deployAndWait = async (release, steps) => {
  const baseline = await steps.trigger(release);
  await steps.waitForLive(release, baseline);
};

/** Deploys what the environment's tag names: the last release that passed there. */
const restore = async ({ environment, previous, failed, by, steps, log }) => {
  if (!previous || previous === failed) {
    log(`${environment} has no earlier release to put back.`);
    return;
  }
  const commit = await steps.registry.commitOf(previous);
  if (by === "commit" && !commit) {
    log(`The last ${environment} release names no commit, so put it back by hand.`);
    return;
  }
  log(`Putting the last ${environment} release back (${commit || previous}).`);
  await deployAndWait(releaseOf(by, previous, commit), steps);
};

/**
 * Migrates from the commit's image, deploys it, waits for it and checks it, and
 * only then moves the environment's tag. If the new instance never reports
 * ready, or fails its check, the environment's last release is deployed again.
 */
export const runRelease = async ({ environment, commit, by, steps, log = console.log }) => {
  const { registry } = steps;
  const digest = await registry.digestOf(commit);
  if (!digest) throw new Error(`There is no image for ${commit}: CI has not published it.`);
  const previous = await registry.digestOf(environment);

  await steps.migrate(`${IMAGE}@${digest}`);
  const release = releaseOf(by, digest, commit);
  const baseline = await steps.trigger(release);
  try {
    await steps.waitForLive(release, baseline);
    await steps.check(release);
  } catch (error) {
    log(`Failed: ${error.message}`);
    try {
      await restore({ environment, previous, failed: digest, by, steps, log });
    } catch (restoreError) {
      log(`Could not put the last release back: ${restoreError.message}`);
    }
    throw error;
  }

  const tags = environment === "production" ? [environment, `release-${commit}`] : [environment];
  await registry.tag(digest, tags);
  log(`Released ${commit} to ${environment}.`);
};

/** The release to go back to: the one asked for, or the nearest earlier one on main. */
const chooseRollback = async ({ requested, current, history, isReleased }) => {
  if (requested) {
    if (await isReleased(requested)) return requested;
    throw new Error(`${requested} has not run in production: it has no release tag.`);
  }
  if (!current) {
    throw new Error("The live image names no commit, so name the commit to roll back to.");
  }
  for (const commit of history(current).slice(1, ROLLBACK_SEARCH + 1)) {
    if (await isReleased(commit)) return commit;
  }
  throw new Error("No earlier commit on main has a release tag.");
};

/**
 * Puts an earlier release back on production, checks it and moves the
 * production tag. It runs no migration and leaves main as it is.
 */
export const runRollback = async ({ requested, by, steps, history, log = console.log }) => {
  const { registry } = steps;
  const live = await registry.digestOf("production");
  if (!live) throw new Error("Nothing has been released to production yet.");
  const current = await registry.commitOf(live);
  const commit = await chooseRollback({
    requested,
    current,
    history,
    isReleased: async (candidate) => (await registry.digestOf(`release-${candidate}`)) !== null
  });

  const digest = await registry.digestOf(`release-${commit}`);
  const release = releaseOf(by, digest, commit);
  log(`Rolling production back from ${current || "an unnamed commit"} to ${commit}.`);
  await deployAndWait(release, steps);
  await steps.check(release);
  await registry.tag(digest, ["production"]);
  log(`Production is back on ${commit}.`);
};

const need = (name) => {
  const value = process.env[name] ?? "";
  if (!value) throw new Error(`${name} is not set.`);
  return value;
};

const git = (args) => {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr?.trim()}`);
  return result.stdout.trim();
};

/** The real steps: Docker for the registry and migrations, Render over HTTP. */
const createSteps = ({ environment, hookUrl, serviceUrl }) => {
  // Only an image carries its commit for certain: Render's own build may not.
  const expected = (release) => (release.image ? release.commit : "");

  return {
    registry: createRegistry(),
    migrate: async (image) => {
      // The runner is in the image, so nothing is installed here. DATABASE_URL
      // passes into it by name, never on the command line.
      const command = ["run", "--rm", "-e", "DATABASE_URL", image];
      const { status, error } = spawnSync(
        "docker",
        [...command, "npm", "run", "migrate:postgres", "-w", "server"],
        { stdio: "inherit" }
      );
      if (error) throw new Error(`Could not run docker: ${error.message}. Nothing was deployed.`);
      if (status !== 0) throw new Error(`The migrations exited ${status}; nothing was deployed.`);
    },
    trigger: async (release) => {
      const baseline = await readBaseline(serviceUrl);
      const { ok, status } = await triggerDeploy({ hookUrl, ...release });
      if (!ok) throw new Error(`The deploy hook returned HTTP ${status}.`);
      return baseline;
    },
    waitForLive: async (release, baseline) => {
      const result = await waitForNewInstance({
        serviceUrl,
        baseline,
        commit: expected(release)
      });
      if (result.ok) return;
      throw new Error(
        "The new instance did not report ready. If the attempts said the old one is still " +
          "serving, the new one never passed Render's health check: read that deploy's logs " +
          "there. If /api/ready says not_ready with postgres healthy, check REDIS_URL."
      );
    },
    check: async (release) => {
      if (environment === "staging") await journeyCheck({ baseUrl: serviceUrl });
      else await readonlyCheck({ baseUrl: serviceUrl, commit: expected(release) });
    }
  };
};

const mayDeploy = () => {
  const verdict = judgeRun({
    eventName: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    commit: process.env.COMMIT,
    mainHead: readRemoteMain(process.cwd())
  });
  console.log(verdict.message);
  if (verdict.error) process.exitCode = 1;
  else if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `deploy=${verdict.deploy}\n`);
  }
};

const main = async () => {
  const [command, ...args] = process.argv.slice(2);
  if (command === "may-deploy") return mayDeploy();

  const by = args[args.indexOf("--by") + 1];
  const environment = command === "rollback" ? "production" : args[0];
  if (
    !["deploy", "rollback"].includes(command) ||
    !["staging", "production"].includes(environment) ||
    !["image", "commit"].includes(by)
  ) {
    throw new Error(USAGE);
  }
  const hookUrl = need("DEPLOY_HOOK_URL");
  const serviceUrl = need("SERVICE_URL").replace(/\/+$/, "");
  const steps = createSteps({ environment, hookUrl, serviceUrl });

  if (command === "deploy") {
    need("DATABASE_URL");
    await runRelease({ environment, commit: need("COMMIT"), by, steps });
    return;
  }
  const requested = process.env.COMMIT
    ? git(["rev-parse", "--verify", `${process.env.COMMIT}^{commit}`])
    : "";
  const history = (commit) => git(["rev-list", "--first-parent", commit]).split("\n");
  await runRollback({ requested, by, steps, history });
};

// Only when run directly. Importing it must not migrate or deploy anything.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  await main().catch((error) => {
    console.error(`FAILED: ${error.message}`);
    process.exitCode = 1;
  });
}
```

- [ ] **Step 9: See them pass, and commit**

Run: `npx vitest run scripts/__tests__/release.test.mjs` then `npm run lint && npm run format:check && npm run knip`

Expected: 24 passed; the three checks exit 0.

```bash
git add scripts
git commit -m "feat: release and roll back the published image"
```

### Task 6: Deploy releases to staging, then production

**Needs:** Task 4 done. Production still builds from the repository, now after staging
passes, and is named by commit.

- [ ] **Step 1: Write the failing tests**

Change `scripts/__tests__/repo-invariants.test.mjs`:

```diff
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index c0a1aa5..4c95249 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -13,6 +13,7 @@ import { tmpdir } from "node:os";
 import path from "node:path";
 import { fileURLToPath } from "node:url";
 import { afterAll, describe, expect, test } from "vitest";
+import { IMAGE } from "../release.mjs";

 const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

@@ -596,83 +597,90 @@ describe("the rate-limit-redis / express-rate-limit pairing", () => {
   });
 });

-describe("the Deploy workflow deploys only this repository's own pushes", () => {
+describe("the Deploy workflow releases only this repository's own pushes", () => {
   // The repository is public, and deploy.yml's `branches: [main]` filter matches
   // the triggering CI run's head branch NAME -- a pull request from a fork whose
   // branch is called `main` matches too, and its CI run completes in this
-  // repository's context, with the production secrets. The job condition is
-  // what stops a stranger triggering production deploys. Read as text rather
-  // than parsed: the yaml package is not a declared dependency, and knip would
-  // rightly flag importing it.
+  // repository's context, with the deploy secrets. Each job's condition is what
+  // stops a stranger triggering a release. Read as text rather than parsed: the
+  // yaml package is not a declared dependency, and knip would rightly flag
+  // importing it.
   const workflow = readFileSync(path.join(repoRoot, ".github", "workflows", "deploy.yml"), "utf8");
-  const condition = (
-    (workflow.match(/^ {4}if: >-\r?\n([\s\S]*?)^ {4}environment:/m) || [])[1] ?? ""
-  )
-    .replace(/\s+/g, " ")
-    .trim();
-  const [manual, automatic = ""] = condition.split(" || (");
-
-  test("the job condition was found", () => {
-    // Guards the regex: if the block moves, the tests below must not pass
-    // vacuously on an empty string.
-    expect(manual).toBe("github.event_name == 'workflow_dispatch'");
-    expect(automatic).not.toBe("");
-  });
-
-  test("an automatic deploy requires a green CI run for a push to this repository", () => {
-    expect(automatic).toContain("vars.AUTO_DEPLOY == 'true'");
-    expect(automatic).toContain("github.event.workflow_run.conclusion == 'success'");
-    expect(automatic).toContain("github.event.workflow_run.event == 'push'");
-    expect(automatic).toContain(
-      "github.event.workflow_run.head_repository.full_name == github.repository"
-    );
-  });
+  // Every job, each the text from its name to the next job's.
+  const jobs = (workflow.split(/^jobs:\r?$/m)[1] ?? "").split(/^ {2}(?=[\w-]+:\r?$)/m).slice(1);
+  const jobNamed = (name) => jobs.find((job) => job.startsWith(`${name}:`)) ?? "";
+  const stepsOf = (job) => job.split(/^ {6}- name: /m).slice(1);
+  const nameOf = (step) => step.split(/\r?\n/)[0];
+  const releaseStep = (name) =>
+    stepsOf(jobNamed(name)).find((step) => nameOf(step) === "Release") ?? "";
+
+  test("releases to staging, then to production", () => {
+    // The tests below run once for each of these, so a job added or lost must
+    // fail here rather than go unchecked.
+    expect(jobs.map((job) => job.split(":")[0])).toEqual(["staging", "production"]);
+    expect(jobNamed("production")).toMatch(/^ {4}needs: staging\r?$/m);
+  });
+
+  describe.each(["staging", "production"])("the %s job", (name) => {
+    const job = jobNamed(name);
+    const condition = ((job.match(/^ {4}if: >-\r?\n([\s\S]*?)^ {4}environment:/m) || [])[1] ?? "")
+      .replace(/\s+/g, " ")
+      .trim();
+    const [manual, automatic = ""] = condition.split(" || (");
+
+    test("requires a green CI run for a push to this repository", () => {
+      // Also guards the regex: a condition that moved must not pass vacuously.
+      expect(manual).toBe("github.event_name == 'workflow_dispatch'");
+      expect(automatic).toContain("vars.AUTO_DEPLOY == 'true'");
+      expect(automatic).toContain("github.event.workflow_run.conclusion == 'success'");
+      expect(automatic).toContain("github.event.workflow_run.event == 'push'");
+      expect(automatic).toContain(
+        "github.event.workflow_run.head_repository.full_name == github.repository"
+      );
+      // One `||` inside the automatic branch would let any single check through.
+      expect(automatic).not.toContain("||");
+    });

-  test("those requirements are all required, not alternatives", () => {
-    // One `||` inside the automatic branch would let any single check through.
-    expect(automatic).not.toContain("||");
-  });
+    test("releases the commit CI passed, and no other", () => {
+      // Without a `ref`, a workflow_run event checks out main's current HEAD.
+      const checkouts = job.match(
+        /uses: actions\/checkout@[^\r\n]*\r?\n(?: {8,}(?!uses:)[^\r\n]*\r?\n)*/g
+      );
+      expect(checkouts).toHaveLength(1);
+      expect(checkouts[0]).toContain(
+        "ref: ${{ github.event.workflow_run.head_sha || github.sha }}"
+      );
+      expect(job).toMatch(
+        /^ {4}env:\r?\n {6}COMMIT: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}\r?$/m
+      );
+      expect(releaseStep(name)).toContain(`node scripts/release.mjs deploy ${name} --by `);
+    });

-  test("the checkout is pinned to the commit CI passed", () => {
-    // Without a `ref`, a workflow_run event checks out main's current HEAD, so a
-    // later push could have its migrations applied by an earlier commit's deploy.
-    const checkouts = workflow.match(
-      /uses: actions\/checkout@[^\r\n]*\r?\n(?: {8,}(?!uses:)[^\r\n]*\r?\n)*/g
-    );
-    expect(checkouts).toHaveLength(1);
-    expect(checkouts[0]).toContain("ref: ${{ github.event.workflow_run.head_sha || github.sha }}");
+    test("changes nothing until the run is checked", () => {
+      const steps = stepsOf(job);
+      const check = steps.findIndex((step) => nameOf(step) === "Check this run may still deploy");
+      expect(steps.slice(0, check).map(nameOf)).toEqual(["Checkout", "Setup Node"]);
+      expect(steps[check]).toContain("node scripts/release.mjs may-deploy");
+      const later = steps.slice(check + 1);
+      expect(later.map(nameOf)).toContain("Release");
+      const ungated = later.filter((s) => !s.includes("if: steps.check.outputs.deploy == 'true'"));
+      expect(ungated.map(nameOf)).toEqual([]);
+    });
   });

-  const steps = workflow.split(/^ {6}- name: /m).slice(1);
-  const stepAt = (name) => steps.findIndex((step) => step.startsWith(name));
-  const COMMIT = "COMMIT: ${{ github.event.workflow_run.head_sha || github.sha }}";
-
   test("a waiting deploy is never cancelled by a newer one", () => {
     // By default a group keeps one waiting run, so a slower run for an older
     // commit could cancel the newer commit's and then stop itself.
     expect(workflow).toMatch(/^concurrency:\r?\n(?: {2}[^\r\n]*\r?\n)*? {2}queue: max\r?$/m);
   });

-  test("the deploy hook is told the commit CI passed", () => {
-    // With no ref, Render builds whatever is newest on main, which CI may not
-    // have passed and whose migrations this run did not apply.
-    const trigger = steps[stepAt("Trigger Render deploy")] ?? "";
-    expect(trigger).toContain(COMMIT);
-    expect(trigger).toContain("commit: process.env.COMMIT");
-  });
-
-  test("nothing changes production until the run is checked", () => {
-    const check = stepAt("Check this run may still deploy");
-    expect(steps.slice(0, check).map((step) => step.split(/\r?\n/)[0])).toEqual([
-      "Checkout",
-      "Setup Node"
-    ]);
-    expect(steps[check]).toContain(COMMIT);
-    expect(steps[check]).toContain("judgeRun(");
-    const later = steps.slice(check + 1);
-    expect(later.length).toBeGreaterThan(0);
-    const ungated = later.filter((s) => !s.includes("if: steps.check.outputs.deploy == 'true'"));
-    expect(ungated.map((step) => step.split(/\r?\n/)[0])).toEqual([]);
+  test("each service is told what to run the way render.yaml builds it", () => {
+    // Staging runs the published image. Production is named by commit until its
+    // service runs images too: a hook given the wrong one is refused.
+    const blueprint = readFileSync(path.join(repoRoot, "render.yaml"), "utf8");
+    const production = /^ {4}runtime: image\r?$/m.test(blueprint) ? "image" : "commit";
+    expect(releaseStep("staging")).toContain("--by image");
+    expect(releaseStep("production")).toContain(`--by ${production}`);
   });
 });

@@ -708,6 +716,14 @@ describe("CI publishes the image it tested", () => {
     expect(job).toMatch(/^ {4}permissions:\r?\n(?: {6}[^\r\n]*\r?\n)*? {6}packages: write\r?$/m);
   });

+  test("the image it publishes is the one a release reads", () => {
+    expect(job).toContain(`IMAGE: ${IMAGE}`);
+  });
+
+  test("it leaves the environment tags to the releases that earn them", () => {
+    expect(steps[stepAt("Publish The Image")]).not.toMatch(/staging|production/);
+  });
+
   test("it publishes only a push to main, after the checks", () => {
     const publish = stepAt("Publish The Image");
     expect(publish).toBeGreaterThan(stepAt("Smoke The Deployable"));
```

- [ ] **Step 2: See them fail**

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs`

Expected: 9 failed, 110 passed.

- [ ] **Step 3: Two jobs, each calling the script**

Replace `.github/workflows/deploy.yml`:

```yaml
name: Deploy

# Releases the commit CI passed to staging and then, if staging is healthy, to
# production. scripts/release.mjs does each release: it migrates from the image
# CI published for that commit, calls Render's deploy hook, waits for the new
# instance, checks it, and moves the environment's image tag. If the new
# instance never reports ready or fails its check, it deploys the last release
# again.
#
# Migrations run before the deploy is triggered, and that ordering is the whole
# reason this workflow exists rather than letting Render deploy on push:
# 002_password_changed_at.sql adds a column userReadRepository selects on every
# user read, so a server started against an unmigrated database fails every
# authenticated request, not just the new routes. render.yaml sets
# autoDeployTrigger: off so nothing can start before this has run.
#
# Staging runs the published image (`--by image`). Production builds from the
# repository, so its hook names the commit (`--by commit`).
#
# Each job's secrets are in its own environment, not repository secrets, and
# that environment is limited to `main`, so a workflow on another branch cannot
# read them. `staging`: STAGING_DATABASE_URL, STAGING_DEPLOY_HOOK_URL and
# STAGING_SERVICE_URL. `production`: PRODUCTION_DATABASE_URL (Neon pooled, with
# ?sslmode=verify-full; docs/deploy-runbook.md, Step 1 says why not `require`),
# RENDER_DEPLOY_HOOK_URL and RENDER_SERVICE_URL.
#
# Automatic deploys after CI on main also need the repository variable
# AUTO_DEPLOY set to "true" (Settings -> Secrets and variables -> Actions ->
# Variables). Until it is set, those runs are skipped rather than failed, so a
# repository with no deployment configured does not go red on every merge. A
# manual "Run workflow" is never gated: that is how the first deploy is done,
# and with the secrets missing it should fail loudly.

on:
  workflow_dispatch:
  workflow_run:
    workflows: ["CI"]
    types: [completed]
    branches: [main]

concurrency:
  group: deploy-production
  cancel-in-progress: false
  # By default one run may wait and a newer one cancels it. A slower run for an
  # older commit would then cancel the newer commit's, and stop itself.
  queue: max

permissions:
  contents: read

jobs:
  staging:
    name: Release to staging
    runs-on: ubuntu-latest
    timeout-minutes: 45
    # Never deploy a red build. workflow_run fires whatever the outcome, so the
    # conclusion has to be checked explicitly -- it is not implied by the
    # trigger. A manual dispatch has no upstream run and is allowed through,
    # and AUTO_DEPLOY does not gate it: switching automatic deploys on is a
    # separate, later decision (see the header).
    #
    # Only a CI run for a push to THIS repository may deploy. The repository is
    # public, and `branches: [main]` above matches the triggering run's head
    # branch NAME -- so a pull request from a fork whose branch is called `main`
    # also matches, and its CI run completes in this repository's context, with
    # these secrets. The job would deploy our main rather than the fork's code,
    # but anyone could trigger production deploys at will and spend the Render
    # build allowance. The event and repository checks close that.
    if: >-
      github.event_name == 'workflow_dispatch' ||
      (vars.AUTO_DEPLOY == 'true' &&
      github.event.workflow_run.conclusion == 'success' &&
      github.event.workflow_run.event == 'push' &&
      github.event.workflow_run.head_repository.full_name == github.repository)
    environment: staging
    permissions:
      contents: read
      # The release moves the image's environment tag.
      packages: write
    env:
      COMMIT: ${{ github.event.workflow_run.head_sha || github.sha }}

    steps:
      # A workflow_run event checks out the default branch's current HEAD, not
      # the commit CI passed. Pin the commit CI ran against. A manual dispatch
      # has no upstream run and uses its own sha.
      - name: Checkout
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.workflow_run.head_sha || github.sha }}

      # Nothing is installed: release.mjs uses node builtins, and the migration
      # runner is inside the image, so no dependency's code runs near a secret.
      - name: Setup Node
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: ".nvmrc"

      # Before anything changes. An automatic run stops here once main has moved
      # on: releasing an older commit would put old code back, and the newer one
      # has a run of its own. If that one's CI fails, nothing deploys until main
      # passes again.
      - name: Check this run may still deploy
        id: check
        run: node scripts/release.mjs may-deploy

      - name: Log in to the registry
        if: steps.check.outputs.deploy == 'true'
        env:
          GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin

      - name: Release
        if: steps.check.outputs.deploy == 'true'
        env:
          DATABASE_URL: ${{ secrets.STAGING_DATABASE_URL }}
          DEPLOY_HOOK_URL: ${{ secrets.STAGING_DEPLOY_HOOK_URL }}
          SERVICE_URL: ${{ secrets.STAGING_SERVICE_URL }}
        run: node scripts/release.mjs deploy staging --by image

  # Only once staging is healthy, and only if main still has not moved on.
  production:
    name: Release to production
    needs: staging
    runs-on: ubuntu-latest
    timeout-minutes: 45
    if: >-
      github.event_name == 'workflow_dispatch' ||
      (vars.AUTO_DEPLOY == 'true' &&
      github.event.workflow_run.conclusion == 'success' &&
      github.event.workflow_run.event == 'push' &&
      github.event.workflow_run.head_repository.full_name == github.repository)
    environment: production
    permissions:
      contents: read
      packages: write
    env:
      COMMIT: ${{ github.event.workflow_run.head_sha || github.sha }}

    steps:
      - name: Checkout
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.workflow_run.head_sha || github.sha }}

      - name: Setup Node
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: ".nvmrc"

      - name: Check this run may still deploy
        id: check
        run: node scripts/release.mjs may-deploy

      - name: Log in to the registry
        if: steps.check.outputs.deploy == 'true'
        env:
          GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin

      - name: Release
        if: steps.check.outputs.deploy == 'true'
        env:
          DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}
          DEPLOY_HOOK_URL: ${{ secrets.RENDER_DEPLOY_HOOK_URL }}
          SERVICE_URL: ${{ secrets.RENDER_SERVICE_URL }}
        run: node scripts/release.mjs deploy production --by commit
```

Change `.github/workflows/ci.yml`:

```diff
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index 3b3fc68..a3a1eb3 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -281,18 +281,16 @@ jobs:
           node scripts/smoke-check.mjs readonly http://localhost:5000 "$GITHUB_SHA"
           node scripts/smoke-check.mjs journey http://localhost:5000

-      # The image that has just passed, under the commit it was built from.
-      # `staging` is where the staging service points until the deploy moves it.
+      # The image that has just passed, under the commit it was built from. The
+      # Deploy workflow moves `staging` and `production` onto it.
       - name: Publish The Image
         if: github.event_name == 'push' && github.ref == 'refs/heads/main'
         env:
           GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
         run: |
           echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
-          for tag in "$GITHUB_SHA" staging; do
-            docker tag ai-workout:ci "$IMAGE:$tag"
-            docker push "$IMAGE:$tag"
-          done
+          docker tag ai-workout:ci "$IMAGE:$GITHUB_SHA"
+          docker push "$IMAGE:$GITHUB_SHA"

       - name: Container Logs
         if: ${{ !cancelled() }}
```

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs`

Expected: 119 passed.

- [ ] **Step 4: Describe it**

Change `README.md`:

```diff
diff --git a/README.md b/README.md
index 381fc84..a216fda 100644
--- a/README.md
+++ b/README.md
@@ -443,13 +443,17 @@ session store and sign every user out.
 4. **GitHub** — create an environment named `production`, limit its deployment
    branches to `main`, and add three environment secrets to it:
    `PRODUCTION_DATABASE_URL` (the same Neon URL), `RENDER_DEPLOY_HOOK_URL` (Render →
-   the service → Settings → Deploy Hook) and `RENDER_SERVICE_URL`.
+   the service → Settings → Deploy Hook) and `RENDER_SERVICE_URL`. Every release
+   goes through a staging service first;
+   [`docs/deploy-runbook.md`](docs/deploy-runbook.md), Staging, sets it up.

 **Deploys are triggered by CI, not by pushing.** `render.yaml` sets
-`autoDeployTrigger: "off"` and `.github/workflows/deploy.yml` applies migrations
-first, then calls the deploy hook for the commit CI passed, then waits for the _new_ instance to report
-ready on `/api/ready` — Render keeps the old one answering until the new one
-passes its health check, so a bare ready proves nothing. That ordering is
+`autoDeployTrigger: "off"`. After a green CI on `main`,
+`.github/workflows/deploy.yml` releases that commit to staging and then to
+production: migrations first, from the image CI published, then the deploy hook,
+then a wait for the _new_ instance to report ready on `/api/ready` — Render
+keeps the old one answering until the new one passes its health check, so a bare
+ready proves nothing — and then a check. That ordering is
 the point — see the release-order note above. Automatic deploys stay off until the
 repository variable `AUTO_DEPLOY` is set to `true`; until then the run after each
 green CI is skipped, and the first deploy is started by hand (see
```

Change `docs/deploy-runbook.md`:

```diff
diff --git a/docs/deploy-runbook.md b/docs/deploy-runbook.md
index 5f96c43..e83e12e 100644
--- a/docs/deploy-runbook.md
+++ b/docs/deploy-runbook.md
@@ -189,21 +189,55 @@ like a password.

 ---

+## Staging
+
+Every release goes to staging first. The staging service runs the image CI
+publishes, `ghcr.io/kevinn0004/ai-workout`, and shares nothing with production.
+
+1. **Neon** — create a second, empty database for staging: a new project, not a
+   branch of production, which holds people's health entries. Copy its pooled
+   string with `?sslmode=verify-full`.
+2. **Render** — New → Web Service from this repository, named
+   `ai-workout-staging`, on the free plan, with only `DATABASE_URL` set. It needs
+   no Redis and no keys: it keeps sessions in memory and reports ready without
+   them. Turn its auto-deploy off.
+3. **GitHub** — an environment named `staging`, limited to `main` like
+   `production`, with the secrets `STAGING_DATABASE_URL`,
+   `STAGING_DEPLOY_HOOK_URL` and `STAGING_SERVICE_URL`.
+4. **GitHub packages** — make the `ai-workout` package public, so Render can pull
+   it without a credential.
+5. **Switch the service to the image.** In its settings, change the source to the
+   existing image `ghcr.io/kevinn0004/ai-workout:staging`.
+
+A free workspace has 750 instance hours a month, shared by both services. Asleep
+they use none.
+
+---
+
 ## Step 5 — First deploy

 Run the workflow manually the first time, so you can watch it:

 Repository → **Actions → Deploy → Run workflow → main**.

-It does three things in order:
+It releases to staging and then, if staging passes, to production. Each release
+(`scripts/release.mjs`) does these in order:

-1. **Applies migrations** against `PRODUCTION_DATABASE_URL`. Every unapplied
-   `.sql` in `server/db/postgres/`, in filename order, recorded in a
-   `schema_migrations` table so re-running is a no-op.
+1. **Applies migrations** to that environment's database, with the runner inside
+   the image CI published for the commit. Every unapplied `.sql` in
+   `server/db/postgres/`, in filename order, recorded in a `schema_migrations`
+   table so re-running is a no-op.
 2. **Triggers the Render deploy** via the hook, after recording the uptime of
    the instance serving now.
 3. **Waits for the new instance** to report `ready` on `/api/ready`, polling for
    up to ~15 minutes.
+4. **Checks it.** On staging it signs up, logs a workout, reads it back and
+   deletes the account. On production it only looks: health, ready, the front
+   page and an unknown `/api` path.
+5. **Tags the image** `staging`, or `production` and `release-<commit>`.
+
+If the new instance never reports ready, or fails its check, the release the
+environment's tag names is deployed again, and the run fails.

 **"Ready" alone would not mean the deploy is live.** Render keeps the previous
 instance serving until the new one passes its health check, so straight after
@@ -219,11 +253,12 @@ app selects on _every_ user read, so a server started against an unmigrated
 database fails every authenticated request — not just the new routes. Migration
 failure stops the deploy.

-**Only the commit CI passed is deployed.** The hook names it, so Render builds
-that commit and not whatever is newest on `main`. An automatic run whose commit
-`main` has moved past changes nothing, because the newer commit has a run of its
-own; if that commit's CI fails, nothing deploys until `main` passes again. A run
-started by hand has to be from `main`.
+**Only the commit CI passed is deployed.** Staging runs the image CI built from
+it, and production's hook names it, so Render builds that commit and not
+whatever is newest on `main`. An automatic run whose commit `main` has moved
+past changes nothing, because the newer commit has a run of its own; if that
+commit's CI fails, nothing deploys until `main` passes again. A run started by
+hand has to be from `main`.

 **Then turn on automatic deploys.** Once that manual run reports ready, add a
 repository variable (a variable, not a secret): Repository → **Settings →
@@ -323,7 +358,7 @@ permanently — by design, because sessions would not survive a spin-down. The
 process is running and telling you something is wrong.

 **Every request fails with a database error after a deploy.**
-Migrations did not run. Check the Deploy workflow's "Apply migrations" step.
+Migrations did not run. Check the log of the Deploy workflow's "Release" step.
 Never deploy by hitting the Render hook directly; that skips the migration.

 **Connection refused / "unsupported startup parameter".**
```

Change `scripts/README.md`:

```diff
diff --git a/scripts/README.md b/scripts/README.md
index ad4e129..1d9b081 100644
--- a/scripts/README.md
+++ b/scripts/README.md
@@ -2,16 +2,17 @@

 Repo-level tooling. Everything here runs under Node and is linted. The tests are in `__tests__/` and run with `npm run test:scripts`. Unlike `client/` and `server/`, `no-console` does not apply: these scripts print by design.

-| Script                           | What it does                                                                                                                                                                                                                                             | Run by                                                                                                                          |
-| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
-| `check-audit-allowlist.mjs`      | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                            |
-| `manual-deploy.mjs`              | Does by hand what `.github/workflows/deploy.yml` does, in the same order: check the inputs and the checked-out commit, migrate, call the Render deploy hook for that commit, then wait for the _new_ instance to report ready                            | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `deploy.yml` also imports its helpers |
-| `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                                  |
-| `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                     |
-| `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                             |
-| `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                     |
-| `run-claude-helper.cjs`          | Runs `.claude/helpers/<name>`, or silently does nothing when it is absent. That directory is gitignored scaffolding, so a fresh clone or cloud session lacks it                                                                                          | Every hook and the status line in `.claude/settings.json` that targets a helper                                                 |
-| `evals/scorePlan.mjs` + `evals/` | Scores a plan for the rule-based generator's quality gate: structure breaks, equipment the profile lacks, and exercises its injuries or pregnancy avoid. `evals/profiles.mjs` holds the named planner profiles whose saved Gemini plans are its fixtures | `evals/__tests__/generatePlan.gate.test.mjs`, in `npm test` ([spec](../docs/specs/2026-11-03-rule-based-plans-design.md))       |
+| Script                           | What it does                                                                                                                                                                                                                                             | Run by                                                                                                                      |
+| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
+| `check-audit-allowlist.mjs`      | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                        |
+| `manual-deploy.mjs`              | Does by hand what `.github/workflows/deploy.yml` does, in the same order: check the inputs and the checked-out commit, migrate, call the Render deploy hook for that commit, then wait for the _new_ instance to report ready                            | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `release.mjs` imports its helpers |
+| `release.mjs`                    | Releases the image CI published for a commit to staging or production, and rolls production back: migrate, deploy hook, wait, check, tag; the last release again if the new one does not come up or fails its check                                      | `deploy.yml`                                                                                                                |
+| `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                              |
+| `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                 |
+| `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                         |
+| `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                 |
+| `run-claude-helper.cjs`          | Runs `.claude/helpers/<name>`, or silently does nothing when it is absent. That directory is gitignored scaffolding, so a fresh clone or cloud session lacks it                                                                                          | Every hook and the status line in `.claude/settings.json` that targets a helper                                             |
+| `evals/scorePlan.mjs` + `evals/` | Scores a plan for the rule-based generator's quality gate: structure breaks, equipment the profile lacks, and exercises its injuries or pregnancy avoid. `evals/profiles.mjs` holds the named planner profiles whose saved Gemini plans are its fixtures | `evals/__tests__/generatePlan.gate.test.mjs`, in `npm test` ([spec](../docs/specs/2026-11-03-rule-based-plans-design.md))   |

 The three hook scripts are wired in `.claude/settings.json`, which knip cannot see. `knip.jsonc` therefore declares them as entry points; without that, knip reports each of them as an unused file.

```

Change `scripts/manual-deploy.mjs`:

```diff
diff --git a/scripts/manual-deploy.mjs b/scripts/manual-deploy.mjs
index e29f91a..cf00eca 100644
--- a/scripts/manual-deploy.mjs
+++ b/scripts/manual-deploy.mjs
@@ -34,10 +34,10 @@
  *   node scripts/manual-deploy.mjs             # migrate, deploy, wait
  *
  * The checks, the hook call and the switch-over wait are exported and tested --
- * the Deploy workflow imports the hook call and the wait too, so the two cannot
- * disagree about what is deployed or what "live" means. The steps that change
- * something run only when this file is invoked directly, so importing it is
- * inert.
+ * release.mjs, which the Deploy workflow runs, imports the hook call and the
+ * wait too, so the two cannot disagree about what is deployed or what "live"
+ * means. The steps that change something run only when this file is invoked
+ * directly, so importing it is inert.
  */

 import { spawnSync } from "node:child_process";
```

- [ ] **Step 5: Gates, commit, PR**

**Gates** (from the repository root; every one must pass):

```bash
npm run lint && npm run typecheck && npm run format:check && npm run knip
npm run test:coverage && npm run test:scripts && npm run build
```

```bash
git add .github README.md docs/deploy-runbook.md scripts
git commit -m "ci: release to staging, then production"
```

- [ ] **Step 6: After merging,** watch the Deploy run. Staging goes first: the migrations
      from the image create its schema, then the journey check signs up, logs a workout and
      deletes the account. Production follows, by commit. It has no `production` tag before
      this run, so if its check fails there is nothing to put back automatically: use
      Render's Rollback button.

## PR D: production runs the image

### Task 7: A Rollback workflow

- [ ] **Step 1: Branch**

```bash
git switch -c ci/image-production origin/main
```

- [ ] **Step 2: Write the failing tests**

Change `scripts/__tests__/repo-invariants.test.mjs`:

```diff
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index 4c95249..0a24efd 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -684,6 +684,41 @@ describe("the Deploy workflow releases only this repository's own pushes", () =>
   });
 });

+describe("the Rollback workflow", () => {
+  // "" when the file is missing, so that only these tests fail for it.
+  const read = (name) => {
+    const file = path.join(repoRoot, ".github", "workflows", name);
+    return existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : "";
+  };
+  const rollback = read("rollback.yml");
+  const deploy = read("deploy.yml");
+  const concurrency = (workflow) => workflow.match(/^concurrency:\n(?: {2}.*\n)+/m)?.[0];
+
+  test("waits its turn with deploys, and neither drops the other", () => {
+    expect(concurrency(rollback)).toContain("group: deploy-production");
+    expect(concurrency(rollback)).toContain("queue: max");
+    expect(concurrency(deploy)).toContain("group: deploy-production");
+  });
+
+  test("runs only by hand, from main, in the production environment", () => {
+    expect(rollback).toMatch(/^on:\n {2}workflow_dispatch:\n/m);
+    expect(rollback).not.toMatch(/^ {2}(push|pull_request|workflow_run|schedule):/m);
+    expect(rollback).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
+    expect(rollback).toMatch(/^ {4}environment: production$/m);
+  });
+
+  test("names production to Render the way a deploy does, with no migration", () => {
+    const by = deploy.match(/release\.mjs deploy production --by (\w+)/)?.[1];
+    expect(by).toMatch(/^(image|commit)$/);
+    expect(rollback).toContain(`node scripts/release.mjs rollback --by ${by}\n`);
+    expect(rollback).not.toContain("DATABASE_URL");
+  });
+
+  test("has main's history to find the earlier release in", () => {
+    expect(rollback).toContain("fetch-depth: 0");
+  });
+});
+
 describe("every GitHub Action is pinned to a commit", () => {
   // A tag can be moved or replaced, and a moved tag changes what CI and the
   // deploy run without any change here: the deploy job holds the production
```

- [ ] **Step 3: See them fail**

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs`

Expected: 4 failed, 119 passed.

- [ ] **Step 4: Write the workflow**

Create `.github/workflows/rollback.yml`:

```yaml
name: Rollback

# Puts an earlier release back on production: deploys the image that was tagged
# release-<commit> when it ran there, checks it, and moves `production` to it.
#
# It changes no database and leaves main as it is, so the next green CI would
# release the bad commit again. Set the AUTO_DEPLOY variable to false first,
# revert or fix on main, then set it back. Code rolls back; migrations do not:
# see docs/deploy-runbook.md, "When a deploy goes wrong".

on:
  workflow_dispatch:
    inputs:
      commit:
        description: "A commit on main that has run in production (empty: the release before the live one)"
        required: false
        type: string

# The same group as Deploy, so the two never run at once; `queue: max` keeps a
# newer deploy from cancelling a rollback that is waiting, and the reverse.
concurrency:
  group: deploy-production
  cancel-in-progress: false
  queue: max

permissions:
  contents: read

jobs:
  rollback:
    name: Roll production back
    runs-on: ubuntu-latest
    timeout-minutes: 30
    if: github.ref == 'refs/heads/main'
    environment: production
    permissions:
      contents: read
      # Moving the `production` tag.
      packages: write

    steps:
      # The whole history, to find the release before the live one.
      - name: Checkout
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0

      - name: Setup Node
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: ".nvmrc"

      - name: Log in to the registry
        env:
          GHCR_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin

      - name: Roll back
        env:
          COMMIT: ${{ inputs.commit }}
          DEPLOY_HOOK_URL: ${{ secrets.RENDER_DEPLOY_HOOK_URL }}
          SERVICE_URL: ${{ secrets.RENDER_SERVICE_URL }}
        run: node scripts/release.mjs rollback --by commit
```

- [ ] **Step 5: See them pass, and commit**

Run: `npx vitest run scripts/__tests__/repo-invariants.test.mjs`

Expected: 124 passed.

```bash
git add .github scripts
git commit -m "ci: roll production back from a workflow"
```

### Task 8: Production runs the image

**Interfaces:** Produces: `releaseRun({ commit, databaseUrl, hookUrl, serviceUrl, by, env })`,
the `release.mjs` run that `manual-deploy.mjs` starts.

- [ ] **Step 1: Write the failing tests**

Change `scripts/__tests__/manual-deploy.test.mjs`:

```diff
diff --git a/scripts/__tests__/manual-deploy.test.mjs b/scripts/__tests__/manual-deploy.test.mjs
index 8877285..7d4a189 100644
--- a/scripts/__tests__/manual-deploy.test.mjs
+++ b/scripts/__tests__/manual-deploy.test.mjs
@@ -11,6 +11,7 @@ import {
   readCommits,
   readRemoteMain,
   readUptimeSec,
+  releaseRun,
   triggerDeploy,
   validateDeployInputs,
   waitForNewInstance
@@ -387,6 +388,28 @@ describe("waitForNewInstance", () => {
 const OLDER = "a".repeat(40);
 const NEWER = "b".repeat(40);

+describe("releaseRun", () => {
+  const run = (by) => releaseRun({ commit: NEWER, ...VALID, by, env: { PATH: "x" } });
+
+  test("hands the commit to a production release by image, under the workflow's names", () => {
+    const { args, env } = run();
+
+    expect(path.basename(args[0])).toBe("release.mjs");
+    expect(args.slice(1)).toEqual(["deploy", "production", "--by", "image"]);
+    expect(env).toEqual({
+      PATH: "x",
+      COMMIT: NEWER,
+      DATABASE_URL: VALID.databaseUrl,
+      DEPLOY_HOOK_URL: VALID.hookUrl,
+      SERVICE_URL: VALID.serviceUrl
+    });
+  });
+
+  test("names the commit instead when Render builds production", () => {
+    expect(run("commit").args.slice(-2)).toEqual(["--by", "commit"]);
+  });
+});
+
 describe("triggerDeploy", () => {
   const post = (hookUrl, commit, answer = { ok: true, status: 201 }) => {
     const calls = [];
```

Change `scripts/__tests__/repo-invariants.test.mjs`:

```diff
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index 0a24efd..d8a8dc1 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -675,12 +675,13 @@ describe("the Deploy workflow releases only this repository's own pushes", () =>
   });

   test("each service is told what to run the way render.yaml builds it", () => {
-    // Staging runs the published image. Production is named by commit until its
-    // service runs images too: a hook given the wrong one is refused.
+    // Both run the published image: a hook given a commit is refused by an image
+    // service, and the other way round.
     const blueprint = readFileSync(path.join(repoRoot, "render.yaml"), "utf8");
-    const production = /^ {4}runtime: image\r?$/m.test(blueprint) ? "image" : "commit";
+    expect(blueprint).toMatch(/^ {4}runtime: image\r?$/m);
+    expect(blueprint).toContain(`url: ${IMAGE}:production`);
     expect(releaseStep("staging")).toContain("--by image");
-    expect(releaseStep("production")).toContain(`--by ${production}`);
+    expect(releaseStep("production")).toContain("--by image");
   });
 });

```

- [ ] **Step 2: See them fail**

Run: `npx vitest run scripts/__tests__/manual-deploy.test.mjs scripts/__tests__/repo-invariants.test.mjs`

Expected: 3 failed, 186 passed.

- [ ] **Step 3: Switch production and the manual deploy to the image**

Change `scripts/manual-deploy.mjs`:

```diff
diff --git a/scripts/manual-deploy.mjs b/scripts/manual-deploy.mjs
index cf00eca..1940d01 100644
--- a/scripts/manual-deploy.mjs
+++ b/scripts/manual-deploy.mjs
@@ -1,43 +1,34 @@
 #!/usr/bin/env node
 /*
- * Does by hand what .github/workflows/deploy.yml does, in the same order, for
- * when Actions cannot run it: a billing block, an outage, or a deploy from a
- * machine rather than CI. The usage notes below list its steps, the variables
- * it reads, and why the order matters.
+ * Releases the checked-out commit to production by hand, for when Actions cannot
+ * run the Deploy workflow: it checks the inputs and the commit, then runs the
+ * same release as the workflow's production job (release.mjs).
  */

 /*
  * Usage
  *
- *   1. Validate the inputs                (the workflow does NOT do this)
- *      and the commit checked out         (the workflow judges its run instead)
- *   2. Apply migrations                   <- must precede the deploy
- *   3. Record the instance serving now, then POST the Render deploy hook,
- *      naming that commit
- *   4. Poll /api/ready until the NEW instance reports ready
- *
- * It deploys the commit checked out, whose migrations it applies, so that commit
- * must be one origin/main holds: run `git fetch` and check out main first.
+ *   node scripts/manual-deploy.mjs --dry-run   # check inputs, change nothing
+ *   node scripts/manual-deploy.mjs             # release to production
  *
- * The ordering is the reason the workflow exists rather than letting Render
- * deploy on push: 002_password_changed_at.sql adds a column userReadRepository
- * selects on every user read, so code started against an unmigrated database
- * fails every authenticated request, not just the new routes. Migration failure
- * here stops the deploy, exactly as it does in the workflow.
+ * It releases the commit checked out, whose image CI must have published, so
+ * that commit must be one origin/main holds: run `git fetch` and check out main
+ * first. The release needs Docker, because the migrations run from the image,
+ * and `docker login ghcr.io` with a token that may write packages, to move the
+ * image's tags. If CI never published the image, build and push it first: see
+ * docs/deploy-runbook.md, "If Actions cannot run it".
  *
  * Reads three variables and never prints their values:
  *   PRODUCTION_DATABASE_URL   Neon POOLED string, with ?sslmode=verify-full
  *   RENDER_DEPLOY_HOOK_URL    Render -> the service -> Settings -> Deploy Hook
  *   RENDER_SERVICE_URL        https://<service>.onrender.com
+ * and DEPLOY_BY: "image" (the default), or "commit" while Render builds
+ * production from the repository.
  *
- *   node scripts/manual-deploy.mjs --dry-run   # check inputs, change nothing
- *   node scripts/manual-deploy.mjs             # migrate, deploy, wait
- *
- * The checks, the hook call and the switch-over wait are exported and tested --
- * release.mjs, which the Deploy workflow runs, imports the hook call and the
- * wait too, so the two cannot disagree about what is deployed or what "live"
- * means. The steps that change something run only when this file is invoked
- * directly, so importing it is inert.
+ * The checks, the hook call and the switch-over wait are exported and tested, and
+ * release.mjs imports the last two, so a release by hand and one by the workflow
+ * cannot disagree about what is deployed or what "live" means. Importing this
+ * file is inert.
  */

 import { spawnSync } from "node:child_process";
@@ -368,6 +359,34 @@ export const readCommits = (cwd) => ({
   onMain: git(cwd, ["merge-base", "--is-ancestor", "HEAD", "origin/main"]) !== null
 });

+/**
+ * The release.mjs run that puts `commit` on production, as the Deploy workflow's
+ * production job does, with this script's inputs under the workflow's names.
+ */
+export const releaseRun = ({
+  commit,
+  databaseUrl,
+  hookUrl,
+  serviceUrl,
+  by = "image",
+  env = process.env
+}) => ({
+  args: [
+    fileURLToPath(new URL("./release.mjs", import.meta.url)),
+    "deploy",
+    "production",
+    "--by",
+    by
+  ],
+  env: {
+    ...env,
+    COMMIT: commit,
+    DATABASE_URL: databaseUrl,
+    DEPLOY_HOOK_URL: hookUrl,
+    SERVICE_URL: serviceUrl
+  }
+});
+
 const main = async () => {
   const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
   const dryRun = process.argv.includes("--dry-run");
@@ -406,65 +425,17 @@ const main = async () => {
     return;
   }

-  console.log("\n== applying migrations (must precede the deploy) ==");
-  // One command string, not a command plus an argument array. `shell: true` is
-  // needed because npm is a .cmd on Windows, and with it Node deprecates the
-  // array form (DEP0190): the arguments are concatenated unescaped. Every part
-  // here is a constant, so there is nothing to escape either way.
-  const migrate = spawnSync("npm run migrate:postgres -w server", {
-    cwd: repoRoot,
-    env: { ...process.env, DATABASE_URL: databaseUrl },
-    stdio: "inherit",
-    shell: true
+  // A process of its own: release.mjs imports from this file, so this file
+  // cannot import it back.
+  const { args, env } = releaseRun({
+    commit: commits.head,
+    databaseUrl,
+    hookUrl,
+    serviceUrl,
+    by: process.env.DEPLOY_BY || undefined
   });
-  if (migrate.status !== 0) {
-    console.error(`\n  FAILED: migrations exited ${migrate.status}. The deploy was NOT triggered.`);
-    process.exitCode = 1;
-    return;
-  }
-  console.log("  migrations applied.");
-
-  // Immediately before the hook, so the old instance's uptime is extrapolated
-  // over as short a gap as possible.
-  console.log("\n== recording the instance serving now ==");
-  const baseline = await readBaseline(serviceUrl);
-  console.log(
-    baseline
-      ? `  uptime ${baseline.uptimeSec}s. The deploy is live once a younger instance answers ready.`
-      : "  nothing answering with an uptime. The first ready response will count."
-  );
-
-  console.log("\n== triggering the Render deploy ==");
-  let hookResponse;
-  try {
-    hookResponse = await triggerDeploy({ hookUrl, commit: commits.head });
-  } catch (err) {
-    console.error(`\n  FAILED: could not reach the deploy hook: ${err?.message || String(err)}`);
-    process.exitCode = 1;
-    return;
-  }
-  if (!hookResponse.ok) {
-    console.error(`\n  FAILED: deploy hook returned HTTP ${hookResponse.status}, not accepted.`);
-    process.exitCode = 1;
-    return;
-  }
-  console.log(`  accepted (HTTP ${hookResponse.status}). A hook 200 means queued, not live.`);
-
-  console.log("\n== waiting for the new instance to report ready ==");
-  const result = await waitForNewInstance({ serviceUrl, baseline });
-  if (result.ok) {
-    console.log(`\n  LIVE: the new instance reported ready (attempt ${result.attempt})`);
-    console.log(`  ${result.body.slice(0, 300)}`);
-    return;
-  }
-
-  console.error("\n  The new instance did not report ready within ~15 minutes.");
-  console.error("  If the attempts said the old instance is still serving, the new build");
-  console.error("  never passed Render's health check -- read that deploy's logs in Render.");
-  console.error("  If /api/ready says not_ready with postgres healthy, check REDIS_URL:");
-  console.error("  a configured-but-unreachable Redis falls back to in-memory sessions,");
-  console.error("  and that endpoint stays not_ready by design.");
-  process.exitCode = 1;
+  const release = spawnSync(process.execPath, args, { cwd: repoRoot, env, stdio: "inherit" });
+  process.exitCode = release.status ?? 1;
 };

 // Only when run directly. Importing this file for its validation must not
```

Change `.github/workflows/deploy.yml`:

```diff
diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml
index 80be9e5..52d2d18 100644
--- a/.github/workflows/deploy.yml
+++ b/.github/workflows/deploy.yml
@@ -11,11 +11,11 @@ name: Deploy
 # reason this workflow exists rather than letting Render deploy on push:
 # 002_password_changed_at.sql adds a column userReadRepository selects on every
 # user read, so a server started against an unmigrated database fails every
-# authenticated request, not just the new routes. render.yaml sets
-# autoDeployTrigger: off so nothing can start before this has run.
+# authenticated request, not just the new routes. An image service deploys only
+# when told to, so nothing can start before this has run.
 #
-# Staging runs the published image (`--by image`). Production builds from the
-# repository, so its hook names the commit (`--by commit`).
+# Both services run that published image, and their hooks name it by digest
+# (`--by image`), so what passed CI and staging is what production runs.
 #
 # Each job's secrets are in its own environment, not repository secrets, and
 # that environment is limited to `main`, so a workflow on another branch cannot
@@ -64,8 +64,8 @@ jobs:
     # branch NAME -- so a pull request from a fork whose branch is called `main`
     # also matches, and its CI run completes in this repository's context, with
     # these secrets. The job would deploy our main rather than the fork's code,
-    # but anyone could trigger production deploys at will and spend the Render
-    # build allowance. The event and repository checks close that.
+    # but anyone could trigger production deploys at will. The event and
+    # repository checks close that.
     if: >-
       github.event_name == 'workflow_dispatch' ||
       (vars.AUTO_DEPLOY == 'true' &&
@@ -164,4 +164,4 @@ jobs:
           DATABASE_URL: ${{ secrets.PRODUCTION_DATABASE_URL }}
           DEPLOY_HOOK_URL: ${{ secrets.RENDER_DEPLOY_HOOK_URL }}
           SERVICE_URL: ${{ secrets.RENDER_SERVICE_URL }}
-        run: node scripts/release.mjs deploy production --by commit
+        run: node scripts/release.mjs deploy production --by image
```

Change `.github/workflows/rollback.yml`:

```diff
diff --git a/.github/workflows/rollback.yml b/.github/workflows/rollback.yml
index 5abb369..d0fe14e 100644
--- a/.github/workflows/rollback.yml
+++ b/.github/workflows/rollback.yml
@@ -60,4 +60,4 @@ jobs:
           COMMIT: ${{ inputs.commit }}
           DEPLOY_HOOK_URL: ${{ secrets.RENDER_DEPLOY_HOOK_URL }}
           SERVICE_URL: ${{ secrets.RENDER_SERVICE_URL }}
-        run: node scripts/release.mjs rollback --by commit
+        run: node scripts/release.mjs rollback --by image
```

Change `render.yaml`:

```diff
diff --git a/render.yaml b/render.yaml
index a820c94..1026478 100644
--- a/render.yaml
+++ b/render.yaml
@@ -8,14 +8,20 @@
 # own origin; a separately-hosted bundle cannot reach the API at all. See
 # server/src/staticClient.js.

+# Blueprint Auto Sync is off: this file describes the service for a new setup, and
+# the live one is changed in the dashboard.
+
 services:
   - name: ai-workout
     type: web
-    runtime: docker
+    # The image CI built and checked, pulled rather than built here. A release
+    # names it by digest (.github/workflows/deploy.yml). The `production` tag is
+    # what Render pulls on its own, and it moves only once a release has passed.
+    runtime: image
+    image:
+      url: ghcr.io/kevinn0004/ai-workout:production
     plan: free
     region: oregon
-    dockerfilePath: ./Dockerfile
-    dockerContext: .

     # /api/ready, not /api/health. The liveness endpoint answers 200 without
     # touching anything, so it cannot tell whether Postgres is connected.
@@ -34,13 +40,6 @@ services:
     # deploy fails here, check REDIS_URL first.
     healthCheckPath: /api/ready

-    # Off, deliberately. Migrations must land before the new code starts:
-    # 002_password_changed_at.sql adds a column userReadRepository selects on
-    # every user read, so a server started against an unmigrated database
-    # fails every authenticated request, not just the new routes. Deploys are
-    # triggered by .github/workflows/deploy.yml AFTER it has migrated.
-    autoDeployTrigger: "off"
-
     envVars:
       - key: NODE_ENV
         value: production
@@ -84,12 +83,8 @@ services:
       - key: SENTRY_DSN
         sync: false

-      # The browser's DSN, from a React project. Used twice: the Docker build
-      # bakes it into the bundle, and the server adds its ingest host to the
-      # CSP's connect-src at runtime -- one value, so the two cannot drift.
-      # Unset, the client reports nothing.
-      - key: VITE_SENTRY_DSN
-        sync: false
+      # No VITE_SENTRY_DSN here: the image carries the browser's DSN, from the
+      # GitHub variable CI builds it with, for both the bundle and the CSP.

       # Required, not optional: externalDataService throws "OpenAQ API key is
       # not configured" without it. The route treats that like an upstream
```

Change `docs/deploy-runbook.md`:

````diff
diff --git a/docs/deploy-runbook.md b/docs/deploy-runbook.md
index e83e12e..b621e24 100644
--- a/docs/deploy-runbook.md
+++ b/docs/deploy-runbook.md
@@ -29,7 +29,7 @@ responses — so a store that empties on restart signs everyone out, resets ever
 quota, and drops the cache's stale window, which is the exact problem Redis was
 added to solve.

-Set aside about 30 minutes. Most of it is waiting for the first Docker build.
+Set aside about 30 minutes. Most of it is waiting for CI and the first deploy.

 ---

@@ -110,20 +110,26 @@ six-hour buffer that serves old data when an upstream is down.
 1. Sign up, then **New → Blueprint**.
 2. Connect the GitHub repository and select the `main` branch. Render reads
    [`render.yaml`](../render.yaml) and proposes one web service named
-   `ai-workout`.
+   `ai-workout`, which runs the image CI publishes. That needs the package to be
+   public and an image tagged `production`. On a new setup, tag one yourself
+   after the first green CI on `main`:
+
+   ```bash
+   docker buildx imagetools create -t ghcr.io/kevinn0004/ai-workout:production ghcr.io/kevinn0004/ai-workout:<commit>
+   ```
+
 3. It will prompt for the values `render.yaml` marks `sync: false`. Two you
    already have; the rest are explained beneath the table:

-   | Key               | Value                                |
-   | ----------------- | ------------------------------------ |
-   | `DATABASE_URL`    | The Neon string from step 1          |
-   | `REDIS_URL`       | The Upstash string from step 2       |
-   | `CLIENT_ORIGIN`   | Leave blank (see below)              |
-   | `GEMINI_API_KEY`  | Google AI Studio key, or blank       |
-   | `SENTRY_DSN`      | See below — strongly recommended     |
-   | `VITE_SENTRY_DSN` | See below — optional                 |
-   | `OPENAQ_API_KEY`  | See below — required for air quality |
-   | `METRICS_TOKEN`   | Any long random string, or blank     |
+   | Key              | Value                                |
+   | ---------------- | ------------------------------------ |
+   | `DATABASE_URL`   | The Neon string from step 1          |
+   | `REDIS_URL`      | The Upstash string from step 2       |
+   | `CLIENT_ORIGIN`  | Leave blank (see below)              |
+   | `GEMINI_API_KEY` | Google AI Studio key, or blank       |
+   | `SENTRY_DSN`     | See below — strongly recommended     |
+   | `OPENAQ_API_KEY` | See below — required for air quality |
+   | `METRICS_TOKEN`  | Any long random string, or blank     |

    **`SENTRY_DSN`** — sign up at [sentry.io](https://sentry.io), create a Node
    project, copy the DSN. The error tracking is already built and tested; this
@@ -131,11 +137,10 @@ six-hour buffer that serves old data when an upstream is down.
    Render's log viewer, which on the free tier is thin. You will not know when
    the app breaks.

-   **`VITE_SENTRY_DSN`** — the same for the browser: create a React project and
-   copy its DSN. It is read twice, by the Docker build (which bakes it into the
-   bundle) and by the server (which adds its ingest host to the CSP), so a
-   change only takes effect on a fresh build, not a restart. Leave it blank and
-   the client reports nothing.
+   **The browser's DSN is not set here.** Create a React project in Sentry and
+   save its DSN as a GitHub repository variable, `VITE_SENTRY_DSN`. CI builds it
+   into the image, where the bundle reports to it and the server allows it in the
+   CSP, so a change takes a new image. Without it the client reports nothing.

    **`OPENAQ_API_KEY`** — free key from
    [openaq.org](https://openaq.org). Not optional: the service throws
@@ -163,11 +168,12 @@ six-hour buffer that serves old data when an upstream is down.
    naming another host never reaches the service; outside production only a
    loopback own origin does, which shuts out DNS rebinding against a local server.

-5. Create the service. The first Docker build takes several minutes.
+5. Create the service. Render pulls the image; the first start takes a minute or
+   two.

-**Do not enable auto-deploy.** `render.yaml` sets `autoDeployTrigger: "off"`
-deliberately: migrations must run before new code starts, and that is what the
-GitHub workflow in step 5 does. If Render offers to deploy on push, decline.
+**There is no auto-deploy to turn on.** An image service deploys only when told
+to, which is what the ordering needs: migrations must run before new code
+starts, and the GitHub workflow in step 5 runs them and then deploys.

 ---

@@ -253,12 +259,11 @@ app selects on _every_ user read, so a server started against an unmigrated
 database fails every authenticated request — not just the new routes. Migration
 failure stops the deploy.

-**Only the commit CI passed is deployed.** Staging runs the image CI built from
-it, and production's hook names it, so Render builds that commit and not
-whatever is newest on `main`. An automatic run whose commit `main` has moved
-past changes nothing, because the newer commit has a run of its own; if that
-commit's CI fails, nothing deploys until `main` passes again. A run started by
-hand has to be from `main`.
+**Only the commit CI passed is deployed.** Both services run the image CI built
+from it, named by digest, so nothing is built again on the way to production. An
+automatic run whose commit `main` has moved past changes nothing, because the
+newer commit has a run of its own; if that commit's CI fails, nothing deploys
+until `main` passes again. A run started by hand has to be from `main`.

 **Then turn on automatic deploys.** Once that manual run reports ready, add a
 repository variable (a variable, not a secret): Repository → **Settings →
@@ -281,8 +286,8 @@ exists. A manual run is never gated by the variable.

 A billing block, a GitHub outage, or a deploy from a machine rather than CI all
 leave the workflow unable to start — and it is the only thing that applies
-migrations, so the deploy is blocked with it. `scripts/manual-deploy.mjs` does
-the same four things in the same order from a terminal:
+migrations, so the deploy is blocked with it. `scripts/manual-deploy.mjs` runs
+the production job's release from a terminal, with Docker running:

 ```bash
 PRODUCTION_DATABASE_URL="..." \
@@ -291,15 +296,32 @@ RENDER_SERVICE_URL="https://..." \
   node scripts/manual-deploy.mjs --dry-run   # check the inputs, change nothing
 ```

-Drop `--dry-run` to migrate, trigger the hook, and wait for the new instance to
-report ready — the same switch-over check the workflow makes, from the same
-code. It never prints the values it reads. Migration failure stops it before the hook is
-POSTed, which is the same ordering guarantee the workflow gives.
+Drop `--dry-run` to release: it migrates from the image, calls the deploy hook
+with the image's digest, waits, checks, and moves the tags, from the same code as
+the workflow. It never prints the values it reads. Migration failure stops it
+before the hook is POSTed. It goes straight to production; to try staging first,
+run `node scripts/release.mjs deploy staging --by image` with staging's values in
+`COMMIT`, `DATABASE_URL`, `DEPLOY_HOOK_URL` and `SERVICE_URL`.
+
+It releases the commit you have checked out, so `origin/main` has to hold it: run
+`git fetch` and check out `main` first. It refuses a commit that was never
+merged, and warns when `origin/main` is ahead of the one checked out.
+
+CI must have published that commit's image, and moving its tags needs a login
+that may write packages:
+
+```bash
+echo "$GHCR_TOKEN" | docker login ghcr.io -u YOUR-USERNAME --password-stdin
+```
+
+If Actions never ran for the commit, build and push the image first:

-It deploys the commit you have checked out, and applies that commit's
-migrations, so `origin/main` has to hold it: run `git fetch` and check out
-`main` first. It refuses a commit that was never merged, and warns when
-`origin/main` is ahead of the one checked out.
+```bash
+commit=$(git rev-parse HEAD)
+docker build --provenance=false --build-arg APP_COMMIT="$commit" \
+  --build-arg VITE_SENTRY_DSN="..." -t "ghcr.io/kevinn0004/ai-workout:$commit" .
+docker push "ghcr.io/kevinn0004/ai-workout:$commit"
+```

 It also checks the things the workflow does not, because a bad `DATABASE_URL`
 there fails after the point of no return: a localhost host is refused outright,
@@ -467,9 +489,20 @@ So if you ever want live dependency state, put it on a path that nothing polls.
 **Code rolls back. Migrations do not.** That asymmetry is the whole of this
 section.

-Render keeps previous deploys: **your service → Deploys → the last good one →
-Rollback**. That restores the container in a minute or two and is the right
-first move when the new code is bad.
+A release that fails its check is rolled back by the run itself, which deploys
+the last release again. For one that passed and turns out to be bad:
+
+1. Set the repository variable `AUTO_DEPLOY` to `false`, so that the next green CI
+   does not release `main` again.
+2. **Actions → Rollback → Run workflow → main.** Leave the commit empty for the
+   release before the live one, or name a commit that has run in production (one
+   with a `release-<commit>` tag on the image).
+3. Revert or fix on `main`, then set `AUTO_DEPLOY` back to `true`, and run Deploy
+   by hand if nothing new is merged.
+
+The Rollback workflow deploys that release's image, checks it and moves the
+`production` tag. It runs no migration. If Actions cannot run, Render keeps
+previous deploys: **your service → Deploys → the last good one → Rollback**.

 But the database is still migrated. Whether that is safe depends on the
 migration:
@@ -522,13 +555,12 @@ command budget is generous for personal use.
 **Render free** — 512 MB RAM, spins down after 15 minutes, ~1 minute to wake, no
 shell access. Docker services are supported on this tier.

-- **750 instance hours per _workspace_ per month**, not per service.
-- **Outbound bandwidth and build pipeline minutes also draw on the workspace
-  allowance.** This is the only limit here that can produce an actual charge:
-  exceeding bandwidth is billed, or suspends the service if no payment method
-  is on file. Exceeding pipeline minutes disables new builds until the reset.
-  Every merge to `main` triggers a full Docker build, so builds are the thing
-  to watch.
+- **750 instance hours per _workspace_ per month**, not per service, so
+  production and staging share them.
+- **Outbound bandwidth also draws on the workspace allowance.** This is the only
+  limit here that can produce an actual charge: exceeding it is billed, or
+  suspends the service if no payment method is on file. Render builds nothing,
+  since both services run the image CI publishes, so build minutes are not spent.

 **Sentry free (Developer)** — 5k errors/month, **one user**, 30-day retention,
 unlimited projects, email alerts. Ample for an app this size; the single seat is
````

Change `README.md`:

```diff
diff --git a/README.md b/README.md
index a216fda..adbaf93 100644
--- a/README.md
+++ b/README.md
@@ -429,9 +429,10 @@ session store and sign every user out.
 2. **Upstash** — create a Redis database and copy the `rediss://` URL, which is
    already TLS.
 3. **Render** — New → Blueprint, point it at this repo. `render.yaml` declares
-   the service; Render will prompt for each secret it marks `sync: false`, and a
-   comment beside each one in `render.yaml` says what it is for and whether it is
-   required.
+   the service, which runs the image CI publishes to
+   `ghcr.io/kevinn0004/ai-workout`; Render will prompt for each secret it marks
+   `sync: false`, and a comment beside each one in `render.yaml` says what it is
+   for and whether it is required.
    `CLIENT_ORIGIN` can stay unset: the server allows its own origin. A browser
    sends an `Origin` header on every same-origin write, and Chromium on the
    bundle's `crossorigin` script and stylesheet loads, and the CORS check passes
@@ -447,11 +448,11 @@ session store and sign every user out.
    goes through a staging service first;
    [`docs/deploy-runbook.md`](docs/deploy-runbook.md), Staging, sets it up.

-**Deploys are triggered by CI, not by pushing.** `render.yaml` sets
-`autoDeployTrigger: "off"`. After a green CI on `main`,
-`.github/workflows/deploy.yml` releases that commit to staging and then to
-production: migrations first, from the image CI published, then the deploy hook,
-then a wait for the _new_ instance to report ready on `/api/ready` — Render
+**Deploys are triggered by CI, not by pushing.** Both services run the image CI
+published, and an image service deploys only when told to. After a green CI on
+`main`, `.github/workflows/deploy.yml` releases that commit to staging and then
+to production: migrations first, from that image, then the deploy hook, then a
+wait for the _new_ instance to report ready on `/api/ready` — Render
 keeps the old one answering until the new one passes its health check, so a bare
 ready proves nothing — and then a check. That ordering is
 the point — see the release-order note above. Automatic deploys stay off until the
```

Change `scripts/README.md`:

```diff
diff --git a/scripts/README.md b/scripts/README.md
index 1d9b081..f080e1b 100644
--- a/scripts/README.md
+++ b/scripts/README.md
@@ -2,17 +2,17 @@

 Repo-level tooling. Everything here runs under Node and is linted. The tests are in `__tests__/` and run with `npm run test:scripts`. Unlike `client/` and `server/`, `no-console` does not apply: these scripts print by design.

-| Script                           | What it does                                                                                                                                                                                                                                             | Run by                                                                                                                      |
-| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
-| `check-audit-allowlist.mjs`      | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                        |
-| `manual-deploy.mjs`              | Does by hand what `.github/workflows/deploy.yml` does, in the same order: check the inputs and the checked-out commit, migrate, call the Render deploy hook for that commit, then wait for the _new_ instance to report ready                            | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `release.mjs` imports its helpers |
-| `release.mjs`                    | Releases the image CI published for a commit to staging or production, and rolls production back: migrate, deploy hook, wait, check, tag; the last release again if the new one does not come up or fails its check                                      | `deploy.yml`                                                                                                                |
-| `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                              |
-| `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                 |
-| `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                         |
-| `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                 |
-| `run-claude-helper.cjs`          | Runs `.claude/helpers/<name>`, or silently does nothing when it is absent. That directory is gitignored scaffolding, so a fresh clone or cloud session lacks it                                                                                          | Every hook and the status line in `.claude/settings.json` that targets a helper                                             |
-| `evals/scorePlan.mjs` + `evals/` | Scores a plan for the rule-based generator's quality gate: structure breaks, equipment the profile lacks, and exercises its injuries or pregnancy avoid. `evals/profiles.mjs` holds the named planner profiles whose saved Gemini plans are its fixtures | `evals/__tests__/generatePlan.gate.test.mjs`, in `npm test` ([spec](../docs/specs/2026-11-03-rule-based-plans-design.md))   |
+| Script                           | What it does                                                                                                                                                                                                                                             | Run by                                                                                                                             |
+| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
+| `check-audit-allowlist.mjs`      | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                               |
+| `manual-deploy.mjs`              | Releases the checked-out commit to production by hand: checks the inputs and the commit, then runs the same release as the Deploy workflow's production job                                                                                              | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `release.mjs`, which imports its helpers |
+| `release.mjs`                    | Releases the image CI published for a commit to staging or production, and rolls production back: migrate, deploy hook, wait, check, tag; the last release again if the new one does not come up or fails its check                                      | `deploy.yml`                                                                                                                       |
+| `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                                     |
+| `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                        |
+| `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                                |
+| `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                        |
+| `run-claude-helper.cjs`          | Runs `.claude/helpers/<name>`, or silently does nothing when it is absent. That directory is gitignored scaffolding, so a fresh clone or cloud session lacks it                                                                                          | Every hook and the status line in `.claude/settings.json` that targets a helper                                                    |
+| `evals/scorePlan.mjs` + `evals/` | Scores a plan for the rule-based generator's quality gate: structure breaks, equipment the profile lacks, and exercises its injuries or pregnancy avoid. `evals/profiles.mjs` holds the named planner profiles whose saved Gemini plans are its fixtures | `evals/__tests__/generatePlan.gate.test.mjs`, in `npm test` ([spec](../docs/specs/2026-11-03-rule-based-plans-design.md))          |

 The three hook scripts are wired in `.claude/settings.json`, which knip cannot see. `knip.jsonc` therefore declares them as entry points; without that, knip reports each of them as an unused file.

```

Change `.github/dependabot.yml`:

```diff
diff --git a/.github/dependabot.yml b/.github/dependabot.yml
index 29ddf43..10efdd8 100644
--- a/.github/dependabot.yml
+++ b/.github/dependabot.yml
@@ -40,7 +40,7 @@ updates:
           - "*"

   # The Dockerfile's base image, pinned by digest (`node:24-slim@sha256:...`),
-  # so a moved tag cannot change what Render builds. Each new digest of the tag
+  # so a moved tag cannot change what gets built. Each new digest of the tag
   # (Node patch and minor releases, Debian security fixes) arrives as a PR whose
   # Container image check builds and runs it. A Node major is ignored, as npm
   # majors are above: it has to move with engines and .nvmrc, deliberately.
```

- [ ] **Step 4: Verify**

Run: `npx vitest run scripts/` then `npm run lint && npm run format:check && npm run knip`

Expected: 352 passed; the three checks exit 0.

- [ ] **Step 5: Gates and commit**

**Gates** (from the repository root; every one must pass):

```bash
npm run lint && npm run typecheck && npm run format:check && npm run knip
npm run test:coverage && npm run test:scripts && npm run build
```

```bash
git add .github render.yaml README.md docs/deploy-runbook.md scripts
git commit -m "feat: run production from the image CI published"
```

- [ ] **Step 6 (owner): switch production over.** Open the PR, then, in this order:
  1. Set the repository variable `AUTO_DEPLOY` to `false`.
  2. Merge the PR, and wait for CI on `main` to publish the merge commit's image.
  3. In Render, production service → Settings → Source → Edit → the existing image
     `ghcr.io/kevinn0004/ai-workout:production`, which is the release already live.
     Delete its `VITE_SENTRY_DSN` variable: the image carries it.
  4. Check `/api/health` answers, at the same address as before.
  5. Actions → Deploy → Run workflow → `main`. Watch staging, then production.
  6. Set `AUTO_DEPLOY` back to `true`.

## PR E: the migration check

### Task 9: A migration must work with the live release

**Interfaces:**

- Consumes: `createRegistry` from `release.mjs`.
- Produces: `node scripts/check-rollback-safety.mjs <base>`, and `migrationsChanged(base, cwd)`,
  `addNewMigrations(from, to)`, `rollbackDatabaseUrl(url)`,
  `checkRollbackSafety({ changed, registry, testRelease })`.

Run end to end while planning, against `1c8025b` standing in for the live release: with a
migration that adds a table, all 3441 of its server tests passed, in 75 s; with one that
drops `app_users.password_changed_at`, 359 failed and the check exited 1.

- [ ] **Step 1: Branch**

```bash
git switch -c ci/rollback-safety origin/main
```

- [ ] **Step 2: Write the failing tests**

Create `scripts/__tests__/check-rollback-safety.test.mjs`:

```js
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { workerDatabaseUrl } from "../../server/vitest.database.js";
import {
  addNewMigrations,
  checkRollbackSafety,
  migrationsChanged,
  rollbackDatabaseUrl
} from "../check-rollback-safety.mjs";

const LIVE = "b".repeat(40);
const quiet = () => {};

const registryWith = ({ digest = `sha256:${"1".repeat(64)}`, commit = LIVE } = {}) => ({
  digestOf: vi.fn(async () => digest),
  commitOf: vi.fn(async () => commit)
});

const check = (options) =>
  checkRollbackSafety({
    changed: true,
    registry: registryWith(),
    testRelease: vi.fn(),
    log: quiet,
    ...options
  });

describe("whether a pull request's migrations survive a rollback", () => {
  test("is not asked when no migration changed", async () => {
    const registry = registryWith();
    const testRelease = vi.fn();
    await check({ changed: false, registry, testRelease });
    expect(registry.digestOf).not.toHaveBeenCalled();
    expect(testRelease).not.toHaveBeenCalled();
  });

  test("runs the tests of the release production is running", async () => {
    const registry = registryWith();
    const testRelease = vi.fn();
    await check({ registry, testRelease });
    expect(registry.digestOf).toHaveBeenCalledWith("production");
    expect(testRelease).toHaveBeenCalledWith(LIVE);
  });

  test("has nothing to check before the first release", async () => {
    const testRelease = vi.fn();
    await check({ registry: registryWith({ digest: null }), testRelease });
    expect(testRelease).not.toHaveBeenCalled();
  });

  test("fails when the live image names no commit", async () => {
    await expect(check({ registry: registryWith({ commit: "" }) })).rejects.toThrow(
      "names no commit"
    );
  });

  test("says what a failure means, and keeps its cause", async () => {
    const cause = new Error("npm test exited 1.");
    const testRelease = async () => {
      throw cause;
    };
    await expect(check({ testRelease })).rejects.toMatchObject({
      message: expect.stringContaining("a rollback to it would break"),
      cause
    });
  });
});

// A real repository, so the git command itself is what is tested.
describe("seeing whether the migrations changed", () => {
  let repo;
  let base;
  let elsewhere;
  let migrated;

  const git = (...args) => {
    const settings = [
      "user.name=test",
      "user.email=test@example.com",
      "commit.gpgsign=false"
    ].flatMap((setting) => ["-c", setting]);
    const result = spawnSync("git", [...settings, ...args], { cwd: repo, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };

  const commit = (file) => {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), file);
    git("add", "--all");
    git("commit", "--no-verify", "--quiet", "-m", file);
    return git("rev-parse", "HEAD");
  };

  beforeAll(() => {
    repo = mkdtempSync(path.join(tmpdir(), "rollback-diff-"));
    git("init", "--quiet");
    base = commit("server/db/postgres/001_first.sql");
    elsewhere = commit("README.md");
    migrated = commit("server/db/postgres/002_second.sql");
  });

  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  test("ignores a change outside the migrations", () => {
    git("checkout", "--quiet", elsewhere);
    expect(migrationsChanged(base, repo)).toBe(false);
  });

  test("sees a new migration", () => {
    git("checkout", "--quiet", migrated);
    expect(migrationsChanged(base, repo)).toBe(true);
  });

  test("fails rather than skips when git cannot compare", () => {
    expect(() => migrationsChanged("no-such-ref", repo)).toThrow("no-such-ref");
  });
});

describe("adding a pull request's migrations to the live release", () => {
  let root;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), "rollback-files-"));
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test("copies the ones the release lacks, and leaves its own as they ran", () => {
    const from = path.join(root, "pull-request");
    const to = path.join(root, "release");
    mkdirSync(from);
    mkdirSync(to);
    writeFileSync(path.join(from, "001_first.sql"), "edited afterwards");
    writeFileSync(path.join(from, "002_second.sql"), "select 2;");
    writeFileSync(path.join(from, "README.md"), "notes");
    writeFileSync(path.join(to, "001_first.sql"), "as it ran");

    expect(addNewMigrations(from, to)).toEqual(["002_second.sql"]);
    expect(readFileSync(path.join(to, "001_first.sql"), "utf8")).toBe("as it ran");
    expect(readFileSync(path.join(to, "002_second.sql"), "utf8")).toBe("select 2;");
  });
});

describe("the database the live release is tested against", () => {
  const url = "postgres://postgres:postgres@localhost:5432/ai_workout_test";

  test("is not one this run's tests have written to", () => {
    const theirs = workerDatabaseUrl(rollbackDatabaseUrl(url), 1);
    expect(theirs).not.toBe(workerDatabaseUrl(url, 1));
    expect(new URL(theirs).pathname).toBe("/ai_workout_rollback_test_1");
  });

  test("has to be configured", () => {
    expect(() => rollbackDatabaseUrl("")).toThrow("DATABASE_URL is not set");
  });
});
```

Change `scripts/__tests__/repo-invariants.test.mjs`:

```diff
diff --git a/scripts/__tests__/repo-invariants.test.mjs b/scripts/__tests__/repo-invariants.test.mjs
index d8a8dc1..85c9de0 100644
--- a/scripts/__tests__/repo-invariants.test.mjs
+++ b/scripts/__tests__/repo-invariants.test.mjs
@@ -1598,3 +1598,22 @@ describe("the docs index", () => {
     ]);
   });
 });
+
+// Rollback restores code, never the schema, so a pull request that changes the
+// migrations runs the live release's tests against them.
+describe("CI checks that a migration can be rolled back past", () => {
+  const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
+  const job = ci.split(/^ {2}test:\r?$/m)[1]?.split(/^ {2}[\w-]+:\r?$/m)[0] ?? "";
+  const steps = job.split(/^ {6}- name: /m).slice(1);
+  const check = steps.find((step) => step.includes("check-rollback-safety.mjs")) ?? "";
+
+  test("in a required test job, for a pull request, on one Node version", () => {
+    expect(check).toContain("if: matrix.node == '24' && github.event_name == 'pull_request'");
+    expect(check).toContain("run: node scripts/check-rollback-safety.mjs HEAD^1");
+    expect(check).not.toContain("continue-on-error");
+  });
+
+  test("with the base the merge is compared with checked out", () => {
+    expect(steps[0]).toContain("fetch-depth: 2");
+  });
+});
```

- [ ] **Step 3: See them fail**

Run: `npx vitest run scripts/__tests__/check-rollback-safety.test.mjs scripts/__tests__/repo-invariants.test.mjs`

Expected: 2 failed, 124 passed, and `check-rollback-safety.test.mjs` fails to import
`../check-rollback-safety.mjs`.

- [ ] **Step 4: Write the check, and run it in the Node 24 test job**

Create `scripts/check-rollback-safety.mjs`:

```js
#!/usr/bin/env node
/*
 * CI's check that a rollback stays possible: when a pull request changes the
 * migrations, the server tests of the release production is running must pass
 * with them. Usage: node scripts/check-rollback-safety.mjs <base>
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRegistry } from "./release.mjs";

const MIGRATIONS = "server/db/postgres";

/** Whether anything under the migrations differs between `base` and HEAD. */
export const migrationsChanged = (base, cwd) => {
  const args = ["diff", "--quiet", base, "HEAD", "--", MIGRATIONS];
  const { status, stderr } = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (status === 0) return false;
  if (status === 1) return true;
  // Not knowing must not read as "nothing changed".
  throw new Error(`git diff ${base} HEAD failed: ${stderr?.trim()}`);
};

/**
 * Copies into `to` the migrations in `from` that it does not have, and names
 * them. One it already has is left alone: that file ran as it was.
 */
export const addNewMigrations = (from, to) => {
  const added = readdirSync(from)
    .filter((file) => file.endsWith(".sql") && !existsSync(path.join(to, file)))
    .sort();
  for (const file of added) copyFileSync(path.join(from, file), path.join(to, file));
  return added;
};

/**
 * The database URL for the live release's tests: a name of their own, so that
 * rows the current suite left behind cannot fail them.
 */
export const rollbackDatabaseUrl = (url) => {
  if (!url) throw new Error("DATABASE_URL is not set.");
  const next = new URL(url);
  const name = next.pathname.slice(1).replace(/_test$/, "") || "postgres";
  next.pathname = `/${name}_rollback`;
  return next.href;
};

/**
 * Runs `testRelease` on the commit production is running, when the migrations
 * changed and there is such a release.
 */
export const checkRollbackSafety = async ({
  changed,
  registry,
  testRelease,
  log = console.log
}) => {
  if (!changed) {
    log("The migrations are unchanged.");
    return;
  }
  const live = await registry.digestOf("production");
  if (!live) {
    log("Nothing has been released to production, so there is nothing to roll back to.");
    return;
  }
  const commit = await registry.commitOf(live);
  if (!commit) throw new Error("The production image names no commit, so its tests cannot run.");
  try {
    await testRelease(commit);
  } catch (error) {
    throw new Error(
      `The release in production (${commit}) fails with these migrations, so a rollback to it ` +
        "would break. Drop or rename only what the live release has stopped using.",
      { cause: error }
    );
  }
};

// A command line, because npm is a .cmd on Windows. Every part of one is a
// constant, a commit hash or a directory this file made.
const run = (command, options) => {
  const { status } = spawnSync(command, { stdio: "inherit", shell: true, ...options });
  if (status !== 0) throw new Error(`${command} exited ${status}.`);
};

/** The server tests of `commit`, with this checkout's new migrations added. */
const testRelease = async (commit) => {
  run(`git fetch origin ${commit}`);
  const dir = mkdtempSync(path.join(tmpdir(), "live-release-"));
  try {
    run(`git worktree add --detach "${dir}" ${commit}`);
    const added = addNewMigrations(MIGRATIONS, path.join(dir, MIGRATIONS));
    console.log(`Testing ${commit} with ${added.join(", ") || "no new migration file"}.`);
    const env = { ...process.env, DATABASE_URL: rollbackDatabaseUrl(process.env.DATABASE_URL) };
    run("npm ci", { cwd: dir, env });
    run("npm run prisma:generate -w server", { cwd: dir, env });
    run("npm test -w server", { cwd: dir, env });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    run("git worktree prune");
  }
};

const main = async () => {
  const [base] = process.argv.slice(2);
  if (!base) throw new Error("Usage: node scripts/check-rollback-safety.mjs <base>");
  await checkRollbackSafety({
    changed: migrationsChanged(base, process.cwd()),
    registry: createRegistry(),
    testRelease
  });
};

// Only when run directly, so that importing it runs nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  await main().catch((error) => {
    console.error(`FAILED: ${error.message}`);
    process.exitCode = 1;
  });
}
```

Change `.github/workflows/ci.yml`:

```diff
diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml
index a3a1eb3..ff3c436 100644
--- a/.github/workflows/ci.yml
+++ b/.github/workflows/ci.yml
@@ -133,8 +133,12 @@ jobs:
       DATABASE_URL: postgres://postgres:postgres@localhost:5432/ai_workout_test

     steps:
+      # Two commits: a pull request's merge, and the base the rollback check at
+      # the end compares it with.
       - name: Checkout
         uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
+        with:
+          fetch-depth: 2

       - name: Setup Node
         uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
@@ -159,6 +163,13 @@ jobs:
       - name: Server Tests + Coverage
         run: npm -w server run test:coverage

+      # A rollback restores code, never the schema. When a pull request changes
+      # the migrations, the tests of the release production is running must
+      # still pass with them.
+      - name: Check The Live Release Survives The Migrations
+        if: matrix.node == '24' && github.event_name == 'pull_request'
+        run: node scripts/check-rollback-safety.mjs HEAD^1
+
   build:
     name: Build client
     runs-on: ubuntu-latest
```

Change `docs/deploy-runbook.md`:

````diff
diff --git a/docs/deploy-runbook.md b/docs/deploy-runbook.md
index b621e24..0f89509 100644
--- a/docs/deploy-runbook.md
+++ b/docs/deploy-runbook.md
@@ -517,6 +517,16 @@ So before writing any migration that is not purely additive, work out what
 rolling back would do. The safe pattern is two deploys: add the new shape, ship
 code using it, and only remove the old shape once nothing reads it.

+CI holds the first half of that. A pull request that changes
+`server/db/postgres` runs the server tests of the release in production with the
+new files added, in the `Tests (Node 24)` job, and fails if that release cannot
+work with them. It tries one release back only, against an empty database. To run
+it by hand, with a local Postgres:
+
+```bash
+DATABASE_URL=postgres://... node scripts/check-rollback-safety.mjs origin/main
+```
+
 ### Restoring data

 Neon free includes **6 hours** of point-in-time restore history, or 1 GB of
````

Change `scripts/README.md`:

```diff
diff --git a/scripts/README.md b/scripts/README.md
index f080e1b..fa9e2ab 100644
--- a/scripts/README.md
+++ b/scripts/README.md
@@ -8,6 +8,7 @@ Repo-level tooling. Everything here runs under Node and is linted. The tests are
 | `manual-deploy.mjs`              | Releases the checked-out commit to production by hand: checks the inputs and the commit, then runs the same release as the Deploy workflow's production job                                                                                              | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `release.mjs`, which imports its helpers |
 | `release.mjs`                    | Releases the image CI published for a commit to staging or production, and rolls production back: migrate, deploy hook, wait, check, tag; the last release again if the new one does not come up or fails its check                                      | `deploy.yml`                                                                                                                       |
 | `smoke-check.mjs`                | Checks a running deployment over HTTP. `journey` signs up, logs a workout, reads it back and deletes the account; `readonly` changes nothing                                                                                                             | CI, against the image it built                                                                                                     |
+| `check-rollback-safety.mjs`      | When a pull request changes the migrations, runs the server tests of the release in production with the new files added, so a rollback stays possible                                                                                                    | CI, on pull requests                                                                                                               |
 | `setup-git-config.mjs`           | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                        |
 | `skill-router.mjs`               | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                                |
 | `scrub-junk-files.cjs`           | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                        |
```

- [ ] **Step 5: See them pass**

Run: `npx vitest run scripts/`

Expected: 365 passed.

- [ ] **Step 6: Gates, commit, PR**

**Gates** (from the repository root; every one must pass):

```bash
npm run lint && npm run typecheck && npm run format:check && npm run knip
npm run test:coverage && npm run test:scripts && npm run build
```

```bash
git add .github docs/deploy-runbook.md scripts
git commit -m "ci: fail a migration the live release cannot survive"
```

This PR changes no migration, so its **Tests (Node 24)** check should print
`The migrations are unchanged.`

## Task 10 (owner): prove it

- [ ] **Step 1:** Change the `STAGING_DATABASE_URL` secret to a wrong password, then
      Actions → Deploy → Run workflow. Expected: staging fails at the migrations, the
      production job does not run, and production's `/api/health` is unchanged. Restore the
      secret.
- [ ] **Step 2:** Set `AUTO_DEPLOY` to `false`. Actions → Rollback → Run workflow with no
      commit: production's `/api/health` reports the previous release. Then Actions →
      Deploy → Run workflow to roll forward, and set `AUTO_DEPLOY` back to `true`.
- [ ] **Step 3:** Open a draft PR that adds the next migration number with
      `create table rollback_probe (id integer primary key);`. Expected: **Tests (Node 24)**
      prints `Testing <live commit> with ...` and passes. Close it without merging.
- [ ] **Step 4:** In a docs PR, set the spec's status to built.
