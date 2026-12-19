# Pen-test hardening, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: done, 2026-12-15.**

- **Tasks:** 0 is #553 (`1fb2d6b`), 1 #554 (`9b86b70`), 2 #555 (`ea640bf`) and 3 #556
  (`cd83689`); `main` is `cd83689`. Task 4 is this close-out. Merge commits are from
  `gh pr view N --json mergeCommit`.
- **Order and branching:** the tasks ran in order, inline, as the owner chose. Each branched from
  `origin/main` after the one before it had merged, so none was stacked. Task 0 branched from local
  `main` at `2a6d521`, which was `origin/main`.
- **Merging:** each on the owner's word, with `gh pr merge N --merge`, once CI was green. `main`'s
  CI and Deploy were green after each of the four merges (`gh run list`, checked for this
  close-out; Deploy on `cd83689` finished green after #556).
- **Commits:** Task 0 `d47c89a`; Task 1 `3be799e`; Task 2 `c5a87e4` (server) and `fce360d`
  (client); Task 3 `722195a` and `941d8ac` (the departure below).

Departures and results:

- **Conventions, the coverage command.** `npm run test:coverage -- --coverage.reporter=json-summary`
  does not reach the workspaces: the root script runs `npm run test:coverage -w client && ...`,
  so the flag is dropped and no `coverage-summary.json` is written. Each side was run directly,
  `npm run test:coverage -w <side> -- --coverage.reporter=json-summary --coverage.reporter=text`,
  the server with `client/dist` present. No floor changed. Server function slack stayed under
  one throughout (0.60, 0.62, 0.64), so a single uncovered server function fails CI.
- **Task 0.** `npm run test:scripts` first failed: the living-docs link check resolves links
  against tracked files, and the new spec and plan were not yet staged. Staged, it passed (263).
- **Task 1.**
  - Step 3 said the successful-login case would fail first. It cannot: with no per-email
    limiter there is nothing to count a success. It was proved instead by mutation: with
    `skipSuccessfulRequests: false` it failed (429 on the second correct login), and passed once
    restored. The two cases that did fail first failed as planned, 401 where 429 was expected.
  - Step 7's answer: no test lists every rate-limit variable. `envValidationService.test.js` has
    rows for each newer limiter, so four were added for the new pair (a file the task did not
    name); they fail with the `NUMERIC_VARS` entries removed.
  - Gates: all exit 0; `npm test` 263 / 3753 / 3155.
- **Task 2.** As planned. The `safeHref` table gained a blank-string row, and the MealView "none
  is safe" case also asserts the bad label is absent. Gates: all exit 0; `npm test`
  263 / 3773 / 3172; E2E 52 passed.
- **Task 3.**
  - Locally, on Chromium for Windows, the deployable spec passed with all ten features, and a
    mutation (an added `not-a-real-feature=()`) failed it on "Unrecognized feature", so the
    console check works.
  - The first full local E2E run failed 7 tests on the rate limiters (429s at sign-up and on
    `/api`), straight after two runs of the deployable spec. A rerun 16 minutes later passed, 52.
  - **CI's E2E failed on #556's first push:** Chromium on Linux logged "Unrecognized feature:
    'bluetooth'." Following Step 6, `bluetooth=()` was removed in `941d8ac`, with a server test,
    seen failing first, that pins it absent, and a comment on the constant that every name must
    be one Chromium knows on every platform. CI then passed in full and #556 was merged. The
    header ships with nine features.
  - Gates after the fix: all exit 0; `npm test` 263 / 3773 / 3180; the deployable spec 9 passed.

**Goal:** Fix findings #1, #4 and #5 of the 2026-12-14 penetration test: a per-email login
limit, http and https only links, and a Permissions-Policy header.

**Architecture:** #1 is one more `express-rate-limit` limiter in `server/src/index.js`, keyed on
a hash of the email and mounted after the CSRF check. #4 is a URL check on the server
(`cleanHttpUrl`, beside `cleanText`) where the links are stored, and on the client (`safeHref`,
in the dashboard's `lib/`) where they are rendered. #5 is a small middleware after helmet.

**Tech Stack:** Express 5, express-rate-limit 8, Vitest, supertest, React 19 with Testing
Library, Playwright.

Spec: `docs/specs/2026-12-15-pen-test-hardening-design.md`. Every file, line and figure below was
read on `2a6d521`, where CI and Deploy were green.

---

## Conventions for every task

- **Start each shell command with `cd "D:/ai-workout"`**, with the uppercase drive. A lowercase
  `d:` loads modules twice under Vitest.
- **Branch from `origin/main`**: `git fetch origin && git switch -c <branch> origin/main`.
- **Every commit message ends with** a blank line and `Co-Authored-By: claude-flow <ruv@ruv.net>`.
- **Every PR body ends with** `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Run one server test file from the workspace:** `npm run test -w server -- <path>`, never
  `--root server`. Server tests need the local Postgres on 55432
  (`npm run postgres:local:start -w server`, which does not return when piped: check the port is
  listening and move on).
- **The gates, before every push**, each as its own command with its exit code read directly,
  not through a pipe:
  - `npm run format:check`
  - `npm run lint`
  - `npm run knip`
  - `npm run typecheck`
  - `npm run build`
  - `npm test`
  - `npm run test:coverage -- --coverage.reporter=json-summary`, with `client/dist` present.
    Read `client/coverage/coverage-summary.json` and `server/coverage/coverage-summary.json`
    and report each metric's covered count, total and slack against its floor. No floor
    changes in this effort.
  - For Tasks 2 and 3: `npm run test:e2e`. Back-to-back local runs can hit the sign-up limiter
    (429s, 17 skipped); wait about 16 minutes and rerun before debugging.
- **After each PR is open, stop and report**: the PR number, its commits, each gate's result and
  the coverage slack. Wait for the owner's go-ahead. Merge only when the owner names the PR, with
  `gh pr merge N --merge`.
- New source files carry a header of at most four lines and a prose `/** */` summary on every
  export (`docs/code-readability-sop.md`). Every parameter the checker cannot infer gets a
  `@param {Type}`.

---

### Task 0: The spec and this plan (docs PR)

**Files:**

- Create: `docs/specs/2026-12-15-pen-test-hardening-design.md` (written)
- Create: `docs/plans/2026-12-15-pen-test-hardening.md` (this file)
- Modify: `docs/README.md` (the Plans list ends at `:62`, the Specs list at `:101`)

- [ ] **Step 1: Branch**

```bash
cd "D:/ai-workout" && git fetch origin && git switch -c docs/pen-test-hardening-plan origin/main
```

- [ ] **Step 2: Add the index entries**

After `- [2026-12-14 — Organising the client's files](plans/2026-12-14-client-file-organisation.md)`:

```markdown
- [2026-12-15 — Pen-test hardening](plans/2026-12-15-pen-test-hardening.md)
```

After `- [2026-12-14 — Organising the client's files](specs/2026-12-14-client-file-organisation-design.md)`:

```markdown
- [2026-12-15 — Pen-test hardening](specs/2026-12-15-pen-test-hardening-design.md)
```

- [ ] **Step 3: Check**

Run: `npm run format:check` and `npm run test:scripts`. Expected: both exit 0. The scripts
suite fails when a plan or spec is missing from the index, and when a record path named in the
repository does not exist.

- [ ] **Step 4: Commit, push and open the PR**

```bash
cd "D:/ai-workout" && git add docs/README.md docs/specs/2026-12-15-pen-test-hardening-design.md docs/plans/2026-12-15-pen-test-hardening.md && git commit -m "docs: the pen-test hardening spec and plan

Co-Authored-By: claude-flow <ruv@ruv.net>" && git push -u origin docs/pen-test-hardening-plan
```

Open the PR with `gh pr create`, title `docs: the pen-test hardening spec and plan`. Report and
wait.

---

### Task 1: A per-email login limit (#1)

**Files:**

- Modify: `server/src/index.js` (an import at the top; the settings at `:280-314`; the limiter
  beside the others at `:550-715`; the mount at `:739`)
- Modify: `server/src/services/platform/envValidationService.js:26-38`
- Modify: `env.example:112-133`
- Modify: `README.md:207-214`
- Test: `server/src/__tests__/index.rateLimit.test.js`

- [ ] **Step 1: Branch**

```bash
cd "D:/ai-workout" && git fetch origin && git switch -c fix/login-email-limit origin/main
```

- [ ] **Step 2: Write the failing tests**

In `server/src/__tests__/index.rateLimit.test.js`:

1. Add `"LOGIN_EMAIL_RATE_LIMIT_MAX"` to `LIMIT_KEYS`, after `"AUTH_RATE_LIMIT_MAX"`. Every
   other case then runs with it at 1000, out of the way.
2. Add `import crypto from "crypto";` beside the other imports.
3. Below `postGenerate`, add a sender that passes the CSRF check and picks its source address:

```js
// A login past the CSRF check, sent from `localAddress`. The per-email limiter
// is mounted after that check, so a request without the pair never reaches it.
/**
 * @param {string} baseUrl
 * @param {{ email: string, password?: string, localAddress?: string }} attempt
 * @returns {Promise<{ status: number | undefined, body: ErrorBody }>}
 */
const postLogin = (baseUrl, { email, password = "WrongPass123!", localAddress = "127.0.0.1" }) =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ email, password });
    const req = http.request(
      {
        host: "127.0.0.1",
        port: new URL(baseUrl).port,
        path: "/api/auth/login",
        method: "POST",
        localAddress,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          Cookie: `csrfToken=${CSRF}`,
          "x-csrf-token": CSRF
        }
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
      }
    );
    req.on("error", reject);
    req.end(body);
  });

// Each case uses its own address, so no count is carried from another case
// or another run, even with a Redis store.
const freshEmail = () => `login-limit-${crypto.randomUUID()}@example.com`;
```

4. Add a `describe` block after `describe("rate limiters", ...)`:

```js
describe("the per-email login limit", () => {
  const SIGN_IN_LIMITED = { error: "Too many sign-in attempts. Please try again later." };

  test("refuses a second failed login for one email, whatever IP it comes from", async () => {
    const baseUrl = await startApp("LOGIN_EMAIL_RATE_LIMIT_MAX");
    const email = freshEmail();

    const before = /** @type {MetricsRead} */ (
      await (await fetch(`${baseUrl}/api/metrics`)).json()
    );
    const first = await postLogin(baseUrl, { email });
    // A second local address: the per-IP limit would treat it as a new caller.
    const second = await postLogin(baseUrl, { email, localAddress: "127.0.0.2" });
    const after = /** @type {MetricsRead} */ (await (await fetch(`${baseUrl}/api/metrics`)).json());

    expect(first.status).toBe(401);
    expect(second.status).toBe(429);
    expect(second.body).toEqual(SIGN_IN_LIMITED);
    expect(after.rateLimited).toBe(before.rateLimited + 1);
  });

  test("counts the same email in any case as one", async () => {
    const baseUrl = await startApp("LOGIN_EMAIL_RATE_LIMIT_MAX");
    const email = freshEmail();

    await postLogin(baseUrl, { email });
    const limited = await postLogin(baseUrl, { email: email.toUpperCase() });

    expect(limited.status).toBe(429);
  });

  test("leaves a different email alone", async () => {
    const baseUrl = await startApp("LOGIN_EMAIL_RATE_LIMIT_MAX");

    await postLogin(baseUrl, { email: freshEmail() });
    const other = await postLogin(baseUrl, { email: freshEmail() });

    expect(other.status).toBe(401);
  });

  test("does not count a successful login", async () => {
    const baseUrl = await startApp("LOGIN_EMAIL_RATE_LIMIT_MAX");
    const email = freshEmail();
    const password = "StrongPass123!";
    const csrfHeaders = {
      "Content-Type": "application/json",
      Cookie: `csrfToken=${CSRF}`,
      "x-csrf-token": CSRF
    };
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: csrfHeaders,
      body: JSON.stringify({
        email,
        password,
        profile: {
          firstName: "Limit",
          lastName: "Test",
          age: 30,
          heightCm: 172,
          weightKg: 70,
          sex: "Male",
          activity: "Moderate"
        }
      })
    });
    expect(signup.status).toBe(200);

    try {
      const firstSuccess = await postLogin(baseUrl, { email, password });
      const secondSuccess = await postLogin(baseUrl, { email, password });
      // Two successes with the limit at 1: had they counted, this would be 429.
      const failure = await postLogin(baseUrl, { email });

      expect(firstSuccess.status).toBe(200);
      expect(secondSuccess.status).toBe(200);
      expect(failure.status).toBe(401);
    } finally {
      const sid = (signup.headers.get("set-cookie") || "").match(/sid=[^;]+/)?.[0] || "";
      await fetch(`${baseUrl}/api/auth/me`, {
        method: "DELETE",
        headers: { ...csrfHeaders, Cookie: `${sid}; csrfToken=${CSRF}` },
        body: JSON.stringify({ password })
      });
    }
  });

  test("skips a body with no email, which the route answers 400", async () => {
    const baseUrl = await startApp("LOGIN_EMAIL_RATE_LIMIT_MAX");

    const first = await postLogin(baseUrl, { email: "" });
    const second = await postLogin(baseUrl, { email: "" });

    expect(first.status).toBe(400);
    expect(second.status).toBe(400);
  });
});
```

- [ ] **Step 3: Run them and see them fail**

Run: `cd "D:/ai-workout" && npm run test -w server -- src/__tests__/index.rateLimit.test.js`

Expected: the first, second and fourth new cases fail, the 429s arriving as 401s, because no
limiter is keyed on the email yet. The "different email" and "no email" cases pass already;
they guard the new limiter's scope. Every older case passes.

- [ ] **Step 4: Write the limiter**

In `server/src/index.js`:

1. After `import rateLimit from "express-rate-limit";` (`:12`), add:

```js
import { createHash } from "crypto";
```

2. After `const authRateLimitMax = ...` (`:283`), add:

```js
// Failed logins for one email, from any IP. The per-IP limit above cannot stop
// guesses at one account spread across many addresses; this can.
const loginEmailRateLimitWindowMs = toPositiveInt(
  process.env.LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS,
  15 * 60 * 1000
);
const loginEmailRateLimitMax = toPositiveInt(process.env.LOGIN_EMAIL_RATE_LIMIT_MAX, 10);
```

3. After the `authLimiter` definition (it ends at `:592`), add:

```js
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

const loginEmailLimiter = rateLimit({
  windowMs: loginEmailRateLimitWindowMs,
  limit: loginEmailRateLimitMax,
  store: rateLimitStore("login_email"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  // No usable email: the route answers 400, and there is nothing to key on.
  skip: (req) => !loginEmailKey(req),
  keyGenerator: loginEmailKey,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    // The email is left out of the log, and so is its hash.
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "login_email",
        method: req.method,
        path: requestLogPath(req)
      },
      "Login rate limited for one email."
    );
    res.status(429).json({ error: "Too many sign-in attempts. Please try again later." });
  }
});
```

4. After `app.post("/api/generate", generateDailyLimiter);` (`:739`), add:

```js
// After the CSRF check, so only a login the route will run is counted, and a
// forged cross-site post cannot spend a victim's allowance.
app.post("/api/auth/login", loginEmailLimiter);
```

`cleanText` is already imported in `index.js` (`:70`). `req.body` is parsed by
`express.json`, mounted at `:262`, before every limiter.

- [ ] **Step 5: Run the tests and see them pass**

Run: `cd "D:/ai-workout" && npm run test -w server -- src/__tests__/index.rateLimit.test.js`

Expected: every case passes. If express-rate-limit logs a validation warning (`ERR_ERL_*`) for
the key generator, read it before going on: the key does not use the IP, so the IP-fallback
check does not apply, and any other warning is a defect.

- [ ] **Step 6: The settings**

`server/src/services/platform/envValidationService.js`, after `{ name: "AUTH_RATE_LIMIT_MAX", min: 1 },` (`:29`):

```js
  { name: "LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "LOGIN_EMAIL_RATE_LIMIT_MAX", min: 1 },
```

`env.example`, after `AUTH_RATE_LIMIT_MAX=25` (`:116`):

```ini
# Failed logins for one email, from any IP. Successful logins are not counted.
LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS=900000
LOGIN_EMAIL_RATE_LIMIT_MAX=10
```

`README.md`, a row after the `AUTH_RATE_LIMIT_WINDOW_MS` row (`:210`); Prettier realigns the
table:

```markdown
| `LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS` / `LOGIN_EMAIL_RATE_LIMIT_MAX` | Failed logins for one email, from any IP; successful logins are not counted. Answered like the signup and login limit, so it does not reveal whether an account exists | `900000` (15m) / `10` |
```

Then run `npm run format` and check `git diff --stat` touches only the files this task names.

- [ ] **Step 7: Check whether a test lists the settings**

Run: `cd "D:/ai-workout" && npm run test -w server -- src/services/platform/__tests__/envValidationService.test.js`

Expected: passes. If a case enumerates every rate-limit variable and now fails, add the two names
there. Record the answer in the PR body: the spec lists this as not checked.

- [ ] **Step 8: Commit**

```bash
cd "D:/ai-workout" && git add server/src/index.js server/src/__tests__/index.rateLimit.test.js server/src/services/platform/envValidationService.js env.example README.md && git commit -m "fix(auth): limit failed logins per email, from any IP

Co-Authored-By: claude-flow <ruv@ruv.net>"
```

- [ ] **Step 9: Gates, push, PR, report**

Run every gate in the conventions. Push, open the PR titled
`fix(auth): limit failed logins per email, from any IP`, with a body that says what the limit
does, the lockout trade-off from the spec, and the Step 7 answer. Report and wait.

---

### Task 2: http and https only links (#4)

**Files:**

- Modify: `server/src/services/dashboard/dashboardDataBuildersService.js` (`cleanHttpUrl` after
  `cleanText` at `:31-32`; `buildSavedExerciseEntry` at `:361`)
- Modify: `server/src/services/external/externalDataService.js` (an import; `mapMealDbMeal` at
  `:1265-1266`)
- Create: `client/src/pages/dashboard/lib/safeHref.js`
- Modify: `client/src/pages/dashboard/views/PlansView.jsx:398-402`
- Modify: `client/src/pages/dashboard/meal/MealDetailsModal.jsx:80-87`
- Modify: `client/src/pages/dashboard/tips/ExerciseDetailsModal.jsx:118-134`
- Test: `server/src/services/dashboard/__tests__/dashboardDataBuildersService.test.js`
- Test: `server/src/services/external/__tests__/externalMappers.test.js`
- Test: `client/src/pages/dashboard/lib/__tests__/safeHref.test.js` (new)
- Test: `client/src/pages/dashboard/views/__tests__/PlansView.test.jsx`
- Test: `client/src/pages/dashboard/views/__tests__/MealView.test.jsx`
- Test: `client/src/pages/dashboard/tips/__tests__/ExerciseDetailsModal.test.jsx`

- [ ] **Step 1: Branch**

```bash
cd "D:/ai-workout" && git fetch origin && git switch -c fix/http-only-links origin/main
```

- [ ] **Step 2: Write the failing server tests**

In `dashboardDataBuildersService.test.js`, add `buildSavedExerciseEntry` and `cleanHttpUrl` to
the import list, and append:

```js
// The links the app renders as <a href>: only http and https survive, so a
// stored javascript: or data: URL never reaches a page.
describe("cleanHttpUrl", () => {
  test.each([
    ["https://wger.de/media/video.mp4", "https://wger.de/media/video.mp4"],
    ["http://example.com/a", "http://example.com/a"],
    ["  https://example.com/a  ", "https://example.com/a"],
    ["HTTPS://EXAMPLE.COM/A", "HTTPS://EXAMPLE.COM/A"],
    ["javascript:alert(1)", ""],
    ["JavaScript:alert(1)", ""],
    ["java\tscript:alert(1)", ""],
    ["data:text/html,<script>alert(1)</script>", ""],
    ["/media/video.mp4", ""],
    ["not a url", ""],
    ["", ""],
    [null, ""],
    [42, ""]
  ])("%j becomes %j", (value, expected) => {
    expect(cleanHttpUrl(value, 320)).toBe(expected);
  });

  test("cuts to the length before it checks", () => {
    const long = `https://example.com/${"a".repeat(400)}`;

    expect(cleanHttpUrl(long, 320)).toBe(long.slice(0, 320));
  });
});

describe("buildSavedExerciseEntry's video link", () => {
  test("keeps an https link", () => {
    expect(buildSavedExerciseEntry({ videoUrl: "https://wger.de/v.mp4" }).videoUrl).toBe(
      "https://wger.de/v.mp4"
    );
  });

  test("stores an empty link in place of a javascript: one", () => {
    expect(buildSavedExerciseEntry({ videoUrl: "javascript:alert(1)" }).videoUrl).toBe("");
  });
});
```

In `externalMappers.test.js`, inside `describe("recipe links", ...)`, after "offers none when
there are none":

```js
test("drops a link that is not http or https", () => {
  const result = mapMealDbMeal(
    meal({ strSource: "javascript:alert(1)", strYoutube: "https://youtube.com/watch?v=1" })
  );

  expect(result.recipes).toEqual([{ label: "YouTube", url: "https://youtube.com/watch?v=1" }]);
});
```

- [ ] **Step 3: Run them and see them fail**

Run: `cd "D:/ai-workout" && npm run test -w server -- src/services/dashboard/__tests__/dashboardDataBuildersService.test.js src/services/external/__tests__/externalMappers.test.js`

Expected: the builders file fails to import `cleanHttpUrl`, and the mapper case fails, with a
`javascript:` Source in `recipes`.

- [ ] **Step 4: Write the server code**

In `dashboardDataBuildersService.js`, after `cleanText`:

```js
/**
 * `cleanText` of `value`, kept only when it parses as an http or https URL;
 * anything else, a javascript: or data: URL or a relative path among them, is
 * "". For a link the app renders as an `<a href>`.
 * @param {unknown} value
 * @param {number} [maxLen]
 */
export const cleanHttpUrl = (value, maxLen = 320) => {
  const text = cleanText(value, maxLen);
  if (!text) return "";
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:" ? text : "";
  } catch {
    return "";
  }
};
```

In `buildSavedExerciseEntry`, replace `videoUrl: cleanText(input.videoUrl, 320),` with:

```js
  videoUrl: cleanHttpUrl(input.videoUrl, 320),
```

In `externalDataService.js`, add after the file header:

```js
import { cleanHttpUrl } from "../dashboard/dashboardDataBuildersService.js";
```

and in `mapMealDbMeal` replace the two lines at `:1265-1266` with:

```js
// Rendered as links, so only http and https are kept.
const source = cleanHttpUrl(meal?.strSource, 320);
const youtube = cleanHttpUrl(meal?.strYoutube, 320);
```

- [ ] **Step 5: Run the server tests and see them pass**

Run the Step 3 command. Expected: all pass. Then
`npm run test -w server -- src/routes/external` to confirm the route tests that build the
service with their own dependencies are untouched.

- [ ] **Step 6: Commit the server half**

```bash
cd "D:/ai-workout" && git add server/src/services/dashboard server/src/services/external && git commit -m "fix(server): keep only http and https links for saved videos and recipes

Co-Authored-By: claude-flow <ruv@ruv.net>"
```

- [ ] **Step 7: Write the failing client tests**

Create `client/src/pages/dashboard/lib/__tests__/safeHref.test.js`:

```js
import { describe, expect, test } from "vitest";
import { safeHref } from "../safeHref";

describe("safeHref", () => {
  test.each([
    ["https://wger.de/media/video.mp4", "https://wger.de/media/video.mp4"],
    ["http://example.com/a", "http://example.com/a"],
    ["  https://example.com/a  ", "https://example.com/a"],
    ["HTTPS://EXAMPLE.COM/A", "HTTPS://EXAMPLE.COM/A"],
    ["javascript:alert(1)", ""],
    ["JavaScript:alert(1)", ""],
    ["java\tscript:alert(1)", ""],
    ["data:text/html,<script>alert(1)</script>", ""],
    ["/media/video.mp4", ""],
    ["not a url", ""],
    ["", ""],
    [undefined, ""],
    [null, ""]
  ])("%j becomes %j", (value, expected) => {
    expect(safeHref(value)).toBe(expected);
  });
});
```

In `PlansView.test.jsx`, a new `describe` inside `describe("PlansView", ...)`, after
`describe("the handlers the dashboard passes in", ...)`:

```js
describe("the saved exercise's video link", () => {
  /** @param {string} videoUrl */
  const withVideo = (videoUrl) =>
    /** @type {RenderProps & Pick<PlansViewProps, "dashboard">} */ (
      /** @type {unknown} */ ({
        dashboard: {
          plans: [],
          goals: {},
          savedExercises: [{ ...savedExercise("1"), videoUrl }]
        }
      })
    );

  test("links to an https video", () => {
    renderView(withVideo("https://wger.de/v.mp4"));

    expect(screen.getByRole("link", { name: "Video" })).toHaveAttribute(
      "href",
      "https://wger.de/v.mp4"
    );
  });

  test("shows no link for a javascript: URL", () => {
    renderView(withVideo("javascript:alert(1)"));

    expect(screen.queryByRole("link", { name: "Video" })).toBeNull();
  });
});
```

In `MealView.test.jsx`, inside `describe("the details modal", ...)`, after "says so when a
recipe carries neither":

```js
test("leaves out a recipe link that is not http or https", async () => {
  stubFetch({
    fallback: () => ({
      meals: [
        mealPayload("m1", {
          recipes: [
            { label: "Bad link", url: "javascript:alert(1)" },
            { label: "Full recipe", url: "https://example.com/r" }
          ]
        })
      ]
    })
  });
  renderView();
  const dialog = await openMeal();

  expect(within(dialog).queryByText("Bad link")).toBeNull();
  expect(within(dialog).getByText("Full recipe")).toHaveAttribute("href", "https://example.com/r");
});

test("says there are no links when none is safe", async () => {
  stubFetch({
    fallback: () => ({
      meals: [mealPayload("m1", { recipes: [{ label: "Bad link", url: "javascript:alert(1)" }] })]
    })
  });
  renderView();
  const dialog = await openMeal();

  expect(within(dialog).getByText("No recipe links available.")).toBeInTheDocument();
});
```

In `ExerciseDetailsModal.test.jsx`, inside `describe("video links", ...)`, after "shows at most
two, however many the entry carries":

```js
test("skips a video that is not http or https and still shows two", () => {
  renderModal({
    selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
      /** @type {unknown} */ ({
        ...exercise,
        videos: [
          { id: "v1", url: "javascript:alert(1)" },
          { id: "v2", url: "https://example.test/b.mp4" },
          { id: "v3", url: "/media/c.mp4" }
        ]
      })
    )
  });

  const links = screen.getAllByRole("link", { name: "Watch reference video" });
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://example.test/b.mp4",
    "https://wger.de/media/c.mp4"
  ]);
});

test("says there are none when no video is safe", () => {
  renderModal({
    selectedExercise: /** @type {ModalProps["selectedExercise"]} */ (
      /** @type {unknown} */ ({ ...exercise, videos: [{ id: "v1", url: "javascript:alert(1)" }] })
    )
  });

  expect(screen.queryByRole("link", { name: "Watch reference video" })).toBeNull();
  expect(screen.getByText("No video links available for this exercise.")).toBeInTheDocument();
});
```

- [ ] **Step 8: Run them and see them fail**

Run: `cd "D:/ai-workout" && npx vitest run --root client src/pages/dashboard/lib/__tests__/safeHref.test.js src/pages/dashboard/views/__tests__/PlansView.test.jsx src/pages/dashboard/views/__tests__/MealView.test.jsx src/pages/dashboard/tips/__tests__/ExerciseDetailsModal.test.jsx`

Expected: `safeHref.test.js` fails to import; the `javascript:` cases in the three component
files fail, each finding the link it should not; the https cases pass.

- [ ] **Step 9: Write the client code**

Create `client/src/pages/dashboard/lib/safeHref.js`:

```js
/**
 * The check on a link before the dashboard renders it as an `<a href>`: saved
 * exercise videos, recipe links and wger reference videos.
 */

/**
 * `url`, trimmed, when it parses as an http or https URL, else "". A
 * javascript: or data: URL, a relative path and anything that is not a string
 * all give "", so a caller renders no link.
 * @param {unknown} url
 */
export const safeHref = (url) => {
  if (typeof url !== "string") return "";
  const text = url.trim();
  if (!text) return "";
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:" ? text : "";
  } catch {
    return "";
  }
};
```

In `PlansView.jsx`, add `import { safeHref } from "../lib/safeHref";` after the
`../lib/planWeek` import, and replace `:398-402`:

```jsx
{
  safeHref(item.videoUrl) ? (
    <a href={safeHref(item.videoUrl)} target="_blank" rel="noreferrer" className="ghost">
      Video
    </a>
  ) : null;
}
```

In `MealDetailsModal.jsx`, add `import { safeHref } from "../lib/safeHref";` after the
`ModalPortal` import. After `if (!activeMeal) return null;` add:

```jsx
// Only http and https links are rendered; a recipe saved or cached with any
// other scheme is left out.
const recipes = activeMealRecipes.filter((recipe) => safeHref(recipe.url));
```

and in the list at `:80-87` use `recipes` in place of `activeMealRecipes` in both the `.map`
and the `!...length` check.

In `ExerciseDetailsModal.jsx`, add `import { safeHref } from "../lib/safeHref";` after the
`recommendationUtils` import. Between `if (!selectedExercise) return null;` (`:31`) and
`return (` (`:33`), add:

```jsx
// Each video made absolute, then kept only when it is http or https.
const videoLinks = (selectedExercise.videos || [])
  .map((item) => ({ ...item, href: safeHref(resolveMediaUrl(item.url)) }))
  .filter((item) => item.href);
```

and replace `:118-134` so the block reads from `videoLinks`:

```jsx
{
  videoLinks.length ? (
    <div className="video-links">
      {videoLinks.slice(0, 2).map((item) => (
        <a
          key={`${selectedExercise.id}-video-${item.id || item.url}`}
          href={item.href}
          target="_blank"
          rel="noreferrer"
          className="video-link"
        >
          Watch reference video
        </a>
      ))}
    </div>
  ) : (
    <p className="muted">No video links available for this exercise.</p>
  );
}
```

- [ ] **Step 10: Run the client tests and see them pass**

Run the Step 8 command. Expected: all pass. Then run the whole client suite,
`npm run test -w client`, since `resolveMediaUrl` and the three components have other tests.

- [ ] **Step 11: Commit the client half**

```bash
cd "D:/ai-workout" && git add client/src/pages/dashboard && git commit -m "fix(client): render only http and https links on the dashboard

Co-Authored-By: claude-flow <ruv@ruv.net>"
```

- [ ] **Step 12: Gates, push, PR, report**

Run every gate in the conventions, the E2E suite included. Push, open the PR titled
`fix: http and https only links for saved videos and recipes`. Report and wait.

---

### Task 3: A Permissions-Policy header (#5)

**Files:**

- Modify: `server/src/index.js` (after the helmet block, which ends at `:259`)
- Test: `server/src/__tests__/index.securityHeaders.test.js`
- Test: `e2e/deployable.spec.js:43-57`

- [ ] **Step 1: Branch**

```bash
cd "D:/ai-workout" && git fetch origin && git switch -c fix/permissions-policy origin/main
```

- [ ] **Step 2: Write the failing server test**

In `index.securityHeaders.test.js`, after `describe("the content security policy", ...)`:

```js
describe("the permissions policy", () => {
  const getPolicy = async () => {
    const response = await request(app).get("/api/health");
    return String(response.headers["permissions-policy"] || "");
  };

  /**
   * One feature's allowlist, as written in the header.
   * @param {string} policy
   * @param {string} feature
   */
  const allowlist = (policy, feature) =>
    policy
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${feature}=`))
      ?.slice(feature.length + 1) ?? null;

  test("is sent", async () => {
    expect(await getPolicy()).not.toBe("");
  });

  test("keeps the two features the app uses for its own origin", async () => {
    const policy = await getPolicy();

    // The dashboard's weather reads the location; in-gym mode keeps the screen on.
    expect(allowlist(policy, "geolocation")).toBe("(self)");
    expect(allowlist(policy, "screen-wake-lock")).toBe("(self)");
  });

  test.each(["camera", "microphone", "payment", "usb", "display-capture"])(
    "switches %s off",
    async (feature) => {
      expect(allowlist(await getPolicy(), feature)).toBe("()");
    }
  );
});
```

- [ ] **Step 3: Run it and see it fail**

Run: `cd "D:/ai-workout" && npm run test -w server -- src/__tests__/index.securityHeaders.test.js`

Expected: the new cases fail, with an empty header.

- [ ] **Step 4: Write the middleware**

In `server/src/index.js`, before the `helmet(` call (`:216`), add:

```js
// helmet does not set a Permissions-Policy. The app uses two of these
// features, the location for the dashboard's weather and the screen wake lock
// for in-gym mode, both for its own origin only; the rest are off.
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=(self)",
  "screen-wake-lock=(self)",
  "payment=()",
  "usb=()",
  "serial=()",
  "bluetooth=()",
  "hid=()",
  "display-capture=()"
].join(", ");
```

and after the helmet `app.use(...)` that ends at `:259`, before `app.use(cors(...))`:

```js
// Sets the permissions policy on every response, the SPA's pages included.
app.use((req, res, next) => {
  res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
  next();
});
```

- [ ] **Step 5: Run the server test and see it pass**

Run the Step 3 command. Expected: all pass.

- [ ] **Step 6: The E2E check**

In `e2e/deployable.spec.js`, change the first test, "renders the app, with no CSP violations":

```js
test("renders the app, with no CSP violations", async ({ page }) => {
  const { consoleViolations, blockedRequests } = watchForCspViolations(page);
  // Chromium reports a feature it does not know as an error with the header.
  /** @type {string[]} */
  const policyWarnings = [];
  page.on("console", (message) => {
    if (/Permissions-Policy|Unrecognized feature/i.test(message.text())) {
      policyWarnings.push(message.text());
    }
  });

  const response = await page.goto("/", { waitUntil: "networkidle" });

  // Assert on the violations before the render, so a failure names the
  // directive that broke rather than only reporting an empty page.
  expect(consoleViolations).toEqual([]);
  expect(blockedRequests).toEqual([]);
  // Only this project sees the headers express sets.
  expect(response?.headers()["permissions-policy"]).toContain("geolocation=(self)");
  expect(policyWarnings).toEqual([]);

  // The bundle executed. An empty #root is exactly what the CSP defect
  // produced, and it is indistinguishable from a served shell by curl.
  const rootContent = await page.locator("#root").innerHTML();
  expect(rootContent.length).toBeGreaterThan(0);
  await expect(page.locator("#root")).toContainText(/\S/);
});
```

Run: `cd "D:/ai-workout" && npm -w client run build && npx playwright test e2e/deployable.spec.js --project=deployable`

Expected: passes. If `policyWarnings` holds an "Unrecognized feature" message, remove that
feature from `PERMISSIONS_POLICY` (and from the server test if it names it), and record which
in the PR body: the spec lists this as not checked.

- [ ] **Step 7: Commit**

```bash
cd "D:/ai-workout" && git add server/src/index.js server/src/__tests__/index.securityHeaders.test.js e2e/deployable.spec.js && git commit -m "fix(server): send a Permissions-Policy header

Co-Authored-By: claude-flow <ruv@ruv.net>"
```

- [ ] **Step 8: Gates, push, PR, report**

Run every gate in the conventions, the whole E2E suite included: the in-gym spec uses the wake
lock under the new policy. Push, open the PR titled `fix(server): send a Permissions-Policy header`,
with the Step 6 answer in the body. Report and wait.

---

### Task 4: Close-out (docs PR)

**Files:**

- Modify: `docs/plans/2026-12-15-pen-test-hardening.md` (a status block under the header)
- Modify: `docs/specs/2026-12-15-pen-test-hardening-design.md` (Status line; "Not checked"
  answered)

- [ ] **Step 1: Branch** from `origin/main` once Tasks 1-3 are merged:
      `git switch -c docs/pen-test-hardening-close-out origin/main`.

- [ ] **Step 2: Write the status.** In the plan, under the header: `**Status: done, <date>.**`,
      each task's PR number and merge commit (`gh pr view N --json mergeCommit`), `main`'s
      commit, and every departure from the steps above with its reason. In the spec, set the
      Status line to applied, with the PRs, and answer both items under "Not checked when this
      was written". Check every number against `gh` and `git`, not memory.

- [ ] **Step 3: List what is left for the owner,** at the end of the plan: #2 (signup
      enumeration, which needs email verification), #3 (the `__Host-` names, before D4), and
      #6 to #9 from the spec's findings table, each in one line.

- [ ] **Step 4: Check, commit, push, PR, report.** `npm run format:check` and
      `npm run test:scripts`; commit `docs: the pen-test hardening close-out`; open the PR;
      report and wait.

---

## Left for the owner

Still open:

- **#2, signup enumeration (medium-low).** Signup answers 409 for an existing email. Since
  2026-12-17 those answers are limited per IP (`SIGNUP_EXISTING_RATE_LIMIT_*`, 5 an hour, #563,
  `0fc92df`), which slows checking from one address but leaves the 409. Closing it means
  answering a new and an existing email alike, which needs email verification and so a sending
  domain: part of D4.
- **#3, `__Host-` cookie names (low).** A prerequisite for D4: rename `sid` and `csrfToken` in
  production before a custom domain ships. The spec's section 4 lists what changes; every user
  is signed out once.

Fixed after the close-out, each on the owner's word (merge commits from
`gh pr view N --json mergeCommit`):

- **#6, GCM tag length:** #559 (`c48eb51`, 2026-12-15). Sealed Strava tokens open only with the
  full 16-byte tag; a cut tag had opened before.
- **#7, session keys:** #560 (`6a608e3`, 2026-12-16). Redis keys sessions by a hash of the token.
  Everyone signed in was signed out once, as the owner chose over a fallback.
- **#8, unknown `/api` paths:** #558 (`0431f37`, 2026-12-15). They answer with a JSON 404.
- **#9, password policy:** #561 (`0844663`, 2026-12-16). A new password needs 12 characters and
  must not be on a bundled list of 1,197 common passwords; existing accounts still sign in.
- **A vite dev-server advisory:** #564 (`c66a0e9`, 2026-12-17), not one of the findings.

A second round of local checks on 2026-12-17 found three more, all fixed:

- **Sign-out kept the local caches.** The dashboard, weather and air-quality caches stayed,
  keyed by email, showing a later visitor the account's workouts and a location within about
  200 m. Sign-out now removes them for every account, and an answer still out at sign-out no
  longer writes them back: #565 (`ed143c4`, 2026-12-18).
- **Password checks were limited per IP only.** Wrong passwords at a password change or an
  account deletion are now also limited per account (`CREDENTIAL_ACCOUNT_RATE_LIMIT_*`, 10 in 15
  minutes, one budget for both): #566 (`6282ba6`, 2026-12-18).
- **`trust proxy` was unchecked against Render.** A temporary count-only log line (#567,
  `8811b13`) showed requests reaching the live service with one `X-Forwarded-For` entry, so
  trusting one proxy is right. #568 (`f1c0775`, 2026-12-18) removed the line and added a test in
  `index.rateLimit.test.js` that holds `trust proxy` at 1.

The rest of that round came back clean: prompt injection into the Gemini notes (the client
data is fenced and the notes render as text only), client rendering, the service worker, Strava's
OAuth state and webhook, error masking and logs, SSRF, ReDoS, profile fields passed through, and
the production dependencies (no advisories).

The live site's HSTS header and TLS setup, which a local server cannot show, were checked against
the live service on 2026-12-19 and need no change:

- **HSTS:** `max-age=31536000; includeSubDomains` on the shell and on `/api/health`, the header
  #570 (`6dbd32f`) holds in a test. A plain `http://` request answers 301 to `https://`.
- **TLS:** TLS 1.0 and 1.1 are refused by the server, TLS 1.2 offers only forward-secret AEAD
  ciphers (AES-GCM and ChaCha20, no CBC, SHA-1 or 3DES), and TLS 1.3 is on.
- **Certificate:** Render's `*.onrender.com` certificate from Google Trust Services; the chain
  verifies, and Render renews it. Requests reach the app through Cloudflare and Render, so TLS is
  their setting, with nothing in this repository to change.
