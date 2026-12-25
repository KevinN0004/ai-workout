import crypto from "crypto";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";

// The Gemini client index.js builds when a key is set at import. Only the daily
// cap's test sets one; every other case imports with no key, so no client.
const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  }
}));

// The metric save, which one test holds open so the caller can hang up while it
// runs. Unset, each save runs as it is.
const metricSave = vi.hoisted(() => ({
  /** @type {((save: () => Promise<unknown>) => Promise<unknown>) | null} */
  hold: null
}));
vi.mock("../repositories/progressMetricRepository.js", async (importOriginal) => {
  const original = /** @type {typeof import("../repositories/progressMetricRepository.js")} */ (
    await importOriginal()
  );
  return {
    ...original,
    createProgressMetricRepository: (
      /** @type {Parameters<typeof original.createProgressMetricRepository>[0]} */ deps
    ) => {
      const { saveProgressMetric } = original.createProgressMetricRepository(deps);
      return {
        saveProgressMetric: (/** @type {Parameters<typeof saveProgressMetric>[0]} */ args) =>
          metricSave.hold
            ? metricSave.hold(() => saveProgressMetric(args))
            : saveProgressMetric(args)
      };
    }
  };
});

// Each response read is cast to what the route answers: an error body, or the
// one counter of /api/metrics these tests compare.
/** @typedef {import("../services/http/errorResponseService.js").ErrorBody} ErrorBody */
/** @typedef {Pick<import("../services/platform/metricsService.js").Metrics, "rateLimited">} MetricsRead */

// The /api limiters are the app's only defence against credential stuffing,
// against callers burning the Gemini quota or the outside services' quotas and
// against one caller filling the database, and one more bounds the SPA shell's
// file read. index.test.js loops until it sees *a* 429 on /api/generate but
// never asserts which limiter answered, so this file does:
// each limiter has a case that expects its own 429 body, and one case checks
// the metrics counter a limited request moves.
//
// Every limit is read from the environment once at import, so each case gets a
// freshly imported app with the one limit under test set to 1 and the rest set
// far out of the way. That isolates which limiter answers: the limiters are
// layered (/api global, then the per-route one), so leaving the others at their
// defaults would let the global one answer first.
//
// Re-importing is safe for the reason index.cors.test.js gives: index.js
// exports startServer rather than calling it, and prisma.js caches its client
// on globalThis outside production, so no second database client is created.

const LIMIT_KEYS = [
  "API_RATE_LIMIT_MAX",
  "AUTH_RATE_LIMIT_MAX",
  "LOGIN_EMAIL_RATE_LIMIT_MAX",
  "SIGNUP_EXISTING_RATE_LIMIT_MAX",
  "CREDENTIAL_RATE_LIMIT_MAX",
  "CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX",
  "GENERATE_RATE_LIMIT_MAX",
  "ANON_GENERATE_RATE_LIMIT_MAX",
  "GENERATE_DAILY_LIMIT",
  "WRITE_ACCOUNT_RATE_LIMIT_MAX",
  "WRITE_IP_RATE_LIMIT_MAX",
  "UPSTREAM_IP_RATE_LIMIT_MAX",
  "SPA_RATE_LIMIT_MAX"
];

// The shell's limiter is mounted only when there is a bundle to serve, so every
// app here is pointed at a real one in a temporary folder. With client/dist
// built, index.js would otherwise serve that, and without it mount nothing.
const SHELL = "<!doctype html><html><body><div id=root>SPA_SHELL_MARKER</div></body></html>";
/** @type {string} */
let distPath;

// Every process warning raised while this file runs, recorded from before the
// first import, so the check below sees a warning that Node raises only once.
/** @type {Error[]} */
const warnings = [];
/** @param {Error} warning */
const recordWarning = (warning) => warnings.push(warning);

beforeAll(() => {
  process.on("warning", recordWarning);
  distPath = fs.mkdtempSync(path.join(os.tmpdir(), "ai-workout-dist-"));
  fs.writeFileSync(path.join(distPath, "index.html"), SHELL);
});

afterAll(() => {
  process.off("warning", recordWarning);
  fs.rmSync(distPath, { recursive: true, force: true });
});

// Well above any single test's request count, so a limiter that is not under
// test cannot answer first.
const OUT_OF_THE_WAY = "1000";

/** @type {import("node:http").Server[]} */
let running = [];

// Each key is always assigned, never deleted, before the import. index.js calls
// dotenv.config() at module scope and dotenv fills in keys that are absent, so
// deleting one would hand the app whatever server/.env says rather than the
// value the test asked for.
// With `production`, the app is imported as it runs on Render, where index.js
// trusts one proxy; under Vitest that skips the env check and the startup.
// With `geminiKey`, the app is imported with that key, so it builds the mocked
// Gemini client above.
/**
 * @param {string} limited
 * @param {{ production?: boolean, geminiKey?: string }} [options]
 */
const startApp = async (limited, { production = false, geminiKey = "" } = {}) => {
  vi.resetModules();
  const keys = [...LIMIT_KEYS, "CLIENT_DIST_PATH", "GEMINI_API_KEY", "NODE_ENV"];
  const previous = keys.map((key) => process.env[key]);
  LIMIT_KEYS.forEach((key) => {
    process.env[key] = key === limited ? "1" : OUT_OF_THE_WAY;
  });
  process.env.CLIENT_DIST_PATH = distPath;
  // Empty rather than deleted, for the dotenv reason above. With no key at
  // import the app builds no Gemini client, so a generate request that passes
  // every limiter answers 500 instead of calling the real API.
  process.env.GEMINI_API_KEY = geminiKey;
  if (production) process.env.NODE_ENV = "production";

  /** @type {import("express").Express} */
  let app;
  try {
    ({ app } = await import("../index.js"));
  } finally {
    // Assigning undefined to process.env stores the string "undefined", so a
    // variable that was absent has to be deleted rather than assigned back.
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  running.push(server);
  // A server listening on a port reports its address as an AddressInfo.
  return `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
};

// The limiters are registered before the CSRF middleware, so an unauthenticated
// POST with no token still reaches them. Under the limit these answer 403; over
// it they answer 429, which is the only part these tests assert on.
/**
 * @param {string} baseUrl
 * @param {string} path
 */
const post = (baseUrl, path) =>
  fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });

// A generate request that passes the CSRF check, sent from `localAddress` so a
// test can play two callers at different IPs. The check only compares the
// cookie with the header, so any matching pair passes. fetch cannot choose
// its source address, hence http.request.
const CSRF = "rate-limit-test-token";
/**
 * @param {string} baseUrl
 * @param {{ localAddress?: string, csrf?: boolean }} [options]
 */
const postGenerate = (baseUrl, { localAddress = "127.0.0.1", csrf = true } = {}) =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({});
    const req = http.request(
      {
        host: "127.0.0.1",
        port: new URL(baseUrl).port,
        path: "/api/generate",
        method: "POST",
        localAddress,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          ...(csrf ? { Cookie: `csrfToken=${CSRF}`, "x-csrf-token": CSRF } : {})
        }
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) })
        );
      }
    );
    req.on("error", reject);
    req.end(body);
  });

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

// Each case uses its own address, so no count is carried over from another case
// or another run, even with a Redis store.
const freshEmail = () => `login-limit-${crypto.randomUUID()}@example.com`;

/**
 * @param {string} baseUrl
 * @param {string} path
 */
const del = (baseUrl, path) =>
  fetch(`${baseUrl}${path}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({})
  });

afterEach(async () => {
  vi.unstubAllEnvs();
  metricSave.hold = null;
  await Promise.all(
    // A server's close answers with no value.
    running.map(
      (server) =>
        /** @type {Promise<void>} */ (new Promise((resolve) => server.close(() => resolve())))
    )
  );
  running = [];
});

describe("rate limiters", () => {
  // The library's default export is a deprecated wrapper that warns on its
  // first call and goes away in its next major version; the named export is
  // the same function without the wrapper.
  test("are built without the library's deprecated default export", async () => {
    await startApp("SPA_RATE_LIMIT_MAX");
    // Node emits a process warning on the tick after it is raised.
    await new Promise((resolve) => setImmediate(resolve));

    const codes = warnings.map((warning) => /** @type {{ code?: string }} */ (warning).code);
    expect(codes).not.toContain("WRN_ERL_DEPRECATED_DEFAULT_EXPORT");
  });

  test("the global /api limiter answers with its own message", async () => {
    const baseUrl = await startApp("API_RATE_LIMIT_MAX");

    const first = await fetch(`${baseUrl}/api/health`);
    const second = await fetch(`${baseUrl}/api/health`);

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({
      error: "Too many requests. Please try again shortly."
    });
  });

  // Behind Render every request arrives from the proxy's socket with one
  // X-Forwarded-For entry. Trusting exactly one hop gives each client its own
  // budget, and an address a caller puts on the left changes nothing: trusting
  // none would key everyone on the socket, and trusting two would key on the
  // caller's own entry.
  test("in production, keys the per-IP limits on the one entry Render's proxy adds", async () => {
    const baseUrl = await startApp("API_RATE_LIMIT_MAX", { production: true });
    /** @param {string} forwardedFor */
    const health = (forwardedFor) =>
      fetch(`${baseUrl}/api/health`, { headers: { "X-Forwarded-For": forwardedFor } });

    const client = await health("203.0.113.7");
    const otherClient = await health("198.51.100.2");
    const forgedLeft = await health("192.0.2.99, 203.0.113.7");

    expect(client.status).toBe(200);
    expect(otherClient.status).toBe(200);
    expect(forgedLeft.status).toBe(429);
  });

  test("the auth limiter answers sign-in attempts with its own message", async () => {
    const baseUrl = await startApp("AUTH_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/auth/login");
    const limited = await post(baseUrl, "/api/auth/login");

    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Too many sign-in attempts. Please try again later."
    });
  });

  // Registered on both /api/auth/login and /api/auth/signup, and the limiter is
  // shared, so exhausting it on one must limit the other. A per-route limiter
  // would let an attacker double their budget by alternating the two.
  test("the auth limiter budget is shared between login and signup", async () => {
    const baseUrl = await startApp("AUTH_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/auth/login");
    const limited = await post(baseUrl, "/api/auth/signup");

    expect(limited.status).toBe(429);
    expect(/** @type {ErrorBody} */ (await limited.json()).error).toBe(
      "Too many sign-in attempts. Please try again later."
    );
  });

  // Without the credential limiter, the password-change and account-deletion
  // routes would have only the global /api budget behind them: at the defaults,
  // about eight times looser than login's for a guess that costs the same
  // argon2id verify.
  test("the credential limiter answers repeated password-verification attempts with 429", async () => {
    const baseUrl = await startApp("CREDENTIAL_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/auth/password");
    const limited = await post(baseUrl, "/api/auth/password");

    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Too many attempts. Please try again later."
    });
  });

  // Registered on both POST /api/auth/password and DELETE /api/auth/me with
  // the same limiter instance, so exhausting it on one must limit the other --
  // otherwise an attacker holding a stolen session could double their guess
  // budget by alternating the two credential checks.
  test("the credential limiter budget is shared between password change and account deletion", async () => {
    const baseUrl = await startApp("CREDENTIAL_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/auth/password");
    const limited = await del(baseUrl, "/api/auth/me");

    expect(limited.status).toBe(429);
    expect(/** @type {ErrorBody} */ (await limited.json()).error).toBe(
      "Too many attempts. Please try again later."
    );
  });

  // The regression to guard against here: binding the credential limiter to
  // the whole /api/auth/me path (app.use) rather than to DELETE alone would
  // also throttle this GET, which the client calls on every page load to check
  // the session.
  test("GET /api/auth/me is not subject to the credential limiter", async () => {
    const baseUrl = await startApp("CREDENTIAL_RATE_LIMIT_MAX");

    const responses = [];
    for (let i = 0; i < 5; i += 1) {
      responses.push(await fetch(`${baseUrl}/api/auth/me`));
    }

    expect(responses.some((res) => res.status === 429)).toBe(false);
    expect(responses.every((res) => res.status === 401)).toBe(true);
  });

  test("the generate limiter answers with its own message", async () => {
    const baseUrl = await startApp("GENERATE_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/generate");
    const limited = await post(baseUrl, "/api/generate");

    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Workout generation rate limit reached. Please wait and retry."
    });
  });

  // The anonymous quota is the one a signed-out visitor meets first, and it is
  // the only handler that answers with requiresAuth so the client knows to show
  // the sign-in prompt rather than a generic retry message.
  test("the anonymous generate quota asks the caller to sign in", async () => {
    const baseUrl = await startApp("ANON_GENERATE_RATE_LIMIT_MAX");

    await post(baseUrl, "/api/generate");
    const limited = await post(baseUrl, "/api/generate");

    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Free plan limit reached. Sign in to keep generating workout plans.",
      requiresAuth: true
    });
  });

  // The per-IP limits above give every address its own budget, so free sign-ups
  // from many addresses would multiply them. The daily cap is one budget for all
  // callers, and so bounds the Gemini bill. It bounds only that: plans are built
  // by rule at no cost, so past the cap they are still answered, with the
  // rule-written notes, and Gemini is not asked. A cap that refused the plan
  // would let one caller switch plan generation off for everyone for a day.
  test("past the daily cap, every caller still gets a plan, without Gemini", async () => {
    const baseUrl = await startApp("GENERATE_DAILY_LIMIT", { geminiKey: "test-key" });
    // The route reads the key again per request, after startApp has put the
    // environment back.
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    generateContent.mockReset();
    generateContent.mockResolvedValue({
      text: "A note from Gemini.",
      candidates: [{ finishReason: "STOP" }]
    });

    const first = await postGenerate(baseUrl, { localAddress: "127.0.0.1" });
    const fromElsewhere = await postGenerate(baseUrl, { localAddress: "127.0.0.2" });

    expect(first.status).toBe(200);
    expect(first.body.plan).toContain("A note from Gemini.");
    expect(fromElsewhere.status).toBe(200);
    expect(fromElsewhere.body.plan).toContain("Coach Notes:");
    expect(fromElsewhere.body.plan).not.toContain("A note from Gemini.");
    expect(generateContent).toHaveBeenCalledTimes(1);
    // The per-IP limiter's headers, not the cap's: a caller is not told how
    // much of the shared budget is left.
    expect(first.headers["ratelimit-limit"]).toBe(OUT_OF_THE_WAY);
    expect(fromElsewhere.headers["ratelimit-limit"]).toBe(OUT_OF_THE_WAY);
  });

  // Only a request the route will run may spend the shared budget. Otherwise
  // anyone could exhaust it with requests that cost nothing, a POST without a
  // CSRF token or a GET, and leave everyone with the rule-written notes.
  test("requests the generate route never runs do not spend the daily cap", async () => {
    const baseUrl = await startApp("GENERATE_DAILY_LIMIT", { geminiKey: "test-key" });
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    generateContent.mockReset();
    generateContent.mockResolvedValue({
      text: "A note from Gemini.",
      candidates: [{ finishReason: "STOP" }]
    });

    const rejected = [
      await postGenerate(baseUrl, { csrf: false }),
      await postGenerate(baseUrl, { csrf: false }),
      await fetch(`${baseUrl}/api/generate`),
      await fetch(`${baseUrl}/api/generate`)
    ];
    const allowed = await postGenerate(baseUrl);
    const pastTheCap = await postGenerate(baseUrl);

    expect(rejected.map((res) => res.status)).toEqual([403, 403, 404, 404]);
    expect(allowed.body.plan).toContain("A note from Gemini.");
    expect(pastTheCap.status).toBe(200);
    expect(pastTheCap.body.plan).not.toContain("A note from Gemini.");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  // The SPA fallback reads index.html from disk on every page request, so it
  // has a limiter of its own. This pins that index.js hands it the configured
  // limit; staticClient.test.js covers what the limiter does.
  test("the shell's limiter answers page requests with its own message", async () => {
    const baseUrl = await startApp("SPA_RATE_LIMIT_MAX");

    const first = await fetch(`${baseUrl}/dashboard`);
    const limited = await fetch(`${baseUrl}/dashboard`);

    expect(first.status).toBe(200);
    expect(await first.text()).toContain("SPA_SHELL_MARKER");
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "Too many page requests. Please try again shortly."
    });
  });

  // One budget per process, separate from the /api one: exhausting the shell's
  // must leave the API answering.
  test("a limited page request leaves /api alone and is counted", async () => {
    const baseUrl = await startApp("SPA_RATE_LIMIT_MAX");

    const before = /** @type {MetricsRead} */ (
      await (await fetch(`${baseUrl}/api/metrics`)).json()
    );
    await fetch(`${baseUrl}/`);
    const limited = await fetch(`${baseUrl}/`);
    const health = await fetch(`${baseUrl}/api/health`);
    const after = /** @type {MetricsRead} */ (await (await fetch(`${baseUrl}/api/metrics`)).json());

    expect(limited.status).toBe(429);
    expect(health.status).toBe(200);
    expect(after.rateLimited).toBe(before.rateLimited + 1);
  });

  test("a limited request is counted in the metrics the operator reads", async () => {
    const baseUrl = await startApp("AUTH_RATE_LIMIT_MAX");

    const before = /** @type {MetricsRead} */ (
      await (await fetch(`${baseUrl}/api/metrics`)).json()
    );
    await post(baseUrl, "/api/auth/login");
    await post(baseUrl, "/api/auth/login");
    const after = /** @type {MetricsRead} */ (await (await fetch(`${baseUrl}/api/metrics`)).json());

    expect(after.rateLimited).toBe(before.rateLimited + 1);
  });

  test("a request under the limit is not counted or rejected", async () => {
    const baseUrl = await startApp("AUTH_RATE_LIMIT_MAX");

    const before = /** @type {MetricsRead} */ (
      await (await fetch(`${baseUrl}/api/metrics`)).json()
    );
    const allowed = await post(baseUrl, "/api/auth/login");
    const after = /** @type {MetricsRead} */ (await (await fetch(`${baseUrl}/api/metrics`)).json());

    expect(allowed.status).not.toBe(429);
    expect(after.rateLimited).toBe(before.rateLimited);
  });
});

// The per-IP auth limit cannot stop guesses at one account spread across many
// addresses, so failed logins are also counted per email.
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

const SIGNUP_PASSWORD = "StrongPass123!";
const SIGNUP_PROFILE = {
  firstName: "Limit",
  lastName: "Test",
  age: 30,
  heightCm: 172,
  weightKg: 70,
  sex: "Male",
  activity: "Moderate"
};

// A sign-up past the CSRF check, sent from `localAddress`, with the session
// cookie it set, if any, so the test can delete the account afterwards.
/**
 * @param {string} baseUrl
 * @param {{ email: string, password?: string, profile?: object, localAddress: string }} attempt
 * @returns {Promise<{ status: number | undefined, body: ErrorBody, sid: string }>}
 */
const postSignup = (
  baseUrl,
  { email, password = SIGNUP_PASSWORD, profile = SIGNUP_PROFILE, localAddress }
) =>
  new Promise((resolve, reject) => {
    const body = JSON.stringify({ email, password, profile });
    const req = http.request(
      {
        host: "127.0.0.1",
        port: new URL(baseUrl).port,
        path: "/api/auth/signup",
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
        res.on("end", () => {
          const sid = (res.headers["set-cookie"] || []).join(";").match(/sid=[^;]+/)?.[0] || "";
          resolve({ status: res.statusCode, body: JSON.parse(data), sid });
        });
      }
    );
    req.on("error", reject);
    req.end(body);
  });

/**
 * Deletes the accounts the sign-ups in `sids` created.
 * @param {string} baseUrl
 * @param {string[]} sids
 */
const deleteAccounts = (baseUrl, sids) =>
  Promise.all(
    sids.filter(Boolean).map((sid) =>
      fetch(`${baseUrl}/api/auth/me`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Cookie: `${sid}; csrfToken=${CSRF}`,
          "x-csrf-token": CSRF
        },
        body: JSON.stringify({ password: SIGNUP_PASSWORD })
      })
    )
  );

const freshSignupEmail = () => `signup-limit-${crypto.randomUUID()}@example.com`;

// A sign-up for an email that already has an account answers 409, which tells
// the caller that the account exists. Those answers are counted per IP, so one
// address cannot check many emails; every other sign-up is left uncounted.
// Each case uses its own source address.
describe("the per-IP limit on sign-ups for an existing email", () => {
  const SIGN_IN_LIMITED = { error: "Too many sign-in attempts. Please try again later." };

  test("refuses any sign-up from an IP once it has been told an email exists", async () => {
    const baseUrl = await startApp("SIGNUP_EXISTING_RATE_LIMIT_MAX");
    const localAddress = "127.0.0.3";
    const email = freshSignupEmail();
    const sids = [];

    try {
      const created = await postSignup(baseUrl, { email, localAddress });
      sids.push(created.sid);
      const taken = await postSignup(baseUrl, { email, localAddress });
      const before = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );
      const limited = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
      sids.push(limited.sid);
      const after = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );

      expect(created.status).toBe(200);
      expect(taken.status).toBe(409);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual(SIGN_IN_LIMITED);
      expect(after.rateLimited).toBe(before.rateLimited + 1);
    } finally {
      await deleteAccounts(baseUrl, sids);
    }
  });

  test("does not count a sign-up that creates an account", async () => {
    const baseUrl = await startApp("SIGNUP_EXISTING_RATE_LIMIT_MAX");
    const localAddress = "127.0.0.4";
    const sids = [];

    try {
      const first = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
      sids.push(first.sid);
      const second = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
      sids.push(second.sid);

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, sids);
    }
  });

  test("does not count a sign-up refused for its password or its profile", async () => {
    const baseUrl = await startApp("SIGNUP_EXISTING_RATE_LIMIT_MAX");
    const localAddress = "127.0.0.5";

    const weak = await postSignup(baseUrl, {
      email: freshSignupEmail(),
      password: "short",
      localAddress
    });
    const weakAgain = await postSignup(baseUrl, {
      email: freshSignupEmail(),
      password: "short",
      localAddress
    });
    const incomplete = await postSignup(baseUrl, {
      email: freshSignupEmail(),
      profile: {},
      localAddress
    });

    expect(weak.status).toBe(400);
    expect(weakAgain.status).toBe(400);
    expect(incomplete.status).toBe(400);
  });

  test("leaves another IP alone", async () => {
    const baseUrl = await startApp("SIGNUP_EXISTING_RATE_LIMIT_MAX");
    const email = freshSignupEmail();
    const sids = [];

    try {
      const created = await postSignup(baseUrl, { email, localAddress: "127.0.0.6" });
      sids.push(created.sid);
      const taken = await postSignup(baseUrl, { email, localAddress: "127.0.0.6" });
      const elsewhere = await postSignup(baseUrl, {
        email: freshSignupEmail(),
        localAddress: "127.0.0.7"
      });
      sids.push(elsewhere.sid);

      expect(taken.status).toBe(409);
      expect(elsewhere.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, sids);
    }
  });
});

const CHANGED_PASSWORD = "ChangedPass456!x";
const WRONG_PASSWORD = "NotThePassword789!";

// A password check past the CSRF check, on the session `sid`, sent from
// `localAddress`: a password change or an account deletion. Answers with the
// session a successful password change sets, or `sid` when it sets none.
/**
 * @param {string} baseUrl
 * @param {{ method: "POST" | "DELETE", path: string, sid?: string, body: object, localAddress: string }} attempt
 * @returns {Promise<{ status: number | undefined, body: ErrorBody, sid: string }>}
 */
const sendCredential = (baseUrl, { method, path, sid = "", body, localAddress }) =>
  new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port: new URL(baseUrl).port,
        path,
        method,
        localAddress,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          Cookie: `${sid ? `${sid}; ` : ""}csrfToken=${CSRF}`,
          "x-csrf-token": CSRF
        }
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          const set = (res.headers["set-cookie"] || []).join(";").match(/sid=[^;]+/)?.[0] || "";
          resolve({ status: res.statusCode, body: JSON.parse(data), sid: set || sid });
        });
      }
    );
    req.on("error", reject);
    req.end(payload);
  });

/**
 * A wrong-password change on `sid`, with a new password the policy accepts, so
 * the route answers 401.
 * @param {string} baseUrl
 * @param {string} sid
 * @param {string} localAddress
 */
const wrongPasswordChange = (baseUrl, sid, localAddress) =>
  sendCredential(baseUrl, {
    method: "POST",
    path: "/api/auth/password",
    sid,
    body: { currentPassword: WRONG_PASSWORD, newPassword: CHANGED_PASSWORD },
    localAddress
  });

/**
 * Deletes an account through a fresh app whose limits are all out of the way:
 * the app under test may have spent this account's limit, and each app keeps
 * its own sessions, so this one signs in first.
 * @param {string} email
 * @param {string} password
 */
const deleteAccountElsewhere = async (email, password) => {
  const baseUrl = await startApp("");
  const headers = {
    "Content-Type": "application/json",
    Cookie: `csrfToken=${CSRF}`,
    "x-csrf-token": CSRF
  };
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email, password })
  });
  const sid = (login.headers.get("set-cookie") || "").match(/sid=[^;]+/)?.[0] || "";
  const deleted = await fetch(`${baseUrl}/api/auth/me`, {
    method: "DELETE",
    headers: { ...headers, Cookie: `${sid}; csrfToken=${CSRF}` },
    body: JSON.stringify({ password })
  });
  // A failure here would leave the account in the database, so it fails the case.
  expect(deleted.status).toBe(200);
};

// Password change and account deletion check the caller's current password.
// The per-IP limit cannot stop a stolen session guessing from many addresses,
// so wrong passwords are also counted per account, on one budget for both
// routes. Each case signs up its own accounts and uses its own addresses.
describe("the per-account limit on password checks", () => {
  test("refuses a second wrong password for one account, from any IP or either route", async () => {
    const baseUrl = await startApp("CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX");
    const email = freshSignupEmail();
    const created = await postSignup(baseUrl, { email, localAddress: "127.0.0.8" });

    try {
      const wrong = await wrongPasswordChange(baseUrl, created.sid, "127.0.0.8");
      const before = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );
      const limited = await sendCredential(baseUrl, {
        method: "DELETE",
        path: "/api/auth/me",
        sid: created.sid,
        body: { password: WRONG_PASSWORD },
        localAddress: "127.0.0.9"
      });
      const after = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );

      expect(created.status).toBe(200);
      expect(wrong.status).toBe(401);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual({ error: "Too many attempts. Please try again later." });
      expect(after.rateLimited).toBe(before.rateLimited + 1);
    } finally {
      await deleteAccountElsewhere(email, SIGNUP_PASSWORD);
    }
  });

  test("does not count a password change that succeeds or a new password the policy refuses", async () => {
    const baseUrl = await startApp("CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = "127.0.0.10";
    const email = freshSignupEmail();
    const created = await postSignup(baseUrl, { email, localAddress });
    let password = SIGNUP_PASSWORD;

    try {
      const refused = await sendCredential(baseUrl, {
        method: "POST",
        path: "/api/auth/password",
        sid: created.sid,
        body: { currentPassword: SIGNUP_PASSWORD, newPassword: "short" },
        localAddress
      });
      const changed = await sendCredential(baseUrl, {
        method: "POST",
        path: "/api/auth/password",
        sid: created.sid,
        body: { currentPassword: SIGNUP_PASSWORD, newPassword: CHANGED_PASSWORD },
        localAddress
      });
      if (changed.status === 200) password = CHANGED_PASSWORD;
      // Had either counted, with the limit at 1, this would be 429.
      const wrong = await wrongPasswordChange(baseUrl, changed.sid, localAddress);

      expect(refused.status).toBe(400);
      expect(changed.status).toBe(200);
      expect(wrong.status).toBe(401);
    } finally {
      await deleteAccountElsewhere(email, password);
    }
  });

  test("leaves another account alone", async () => {
    const baseUrl = await startApp("CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = "127.0.0.11";
    const emails = [freshSignupEmail(), freshSignupEmail()];
    const [first, second] = [
      await postSignup(baseUrl, { email: emails[0], localAddress }),
      await postSignup(baseUrl, { email: emails[1], localAddress })
    ];

    try {
      await wrongPasswordChange(baseUrl, first.sid, localAddress);
      const firstAgain = await wrongPasswordChange(baseUrl, first.sid, localAddress);
      const other = await wrongPasswordChange(baseUrl, second.sid, localAddress);

      expect(firstAgain.status).toBe(429);
      expect(other.status).toBe(401);
    } finally {
      await Promise.all(emails.map((email) => deleteAccountElsewhere(email, SIGNUP_PASSWORD)));
    }
  });

  test("leaves a request with no session to the route, which answers 401", async () => {
    const baseUrl = await startApp("CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX");

    const first = await wrongPasswordChange(baseUrl, "", "127.0.0.12");
    const second = await wrongPasswordChange(baseUrl, "", "127.0.0.12");

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(second.body).toEqual({ error: "Not signed in." });
  });
});

// The routes that add a row (a workout, a calorie entry, a meal, a metric or a
// saved exercise) are capped per day, per account and per IP, so one caller
// cannot fill the database. A save the route refuses adds nothing and is not
// counted. These counts last a day, so each case sends from addresses of its
// own, picked at random, and a Redis store cannot carry a count into a rerun.
const freshAddress = () =>
  `127.${crypto.randomInt(1, 255)}.${crypto.randomInt(0, 256)}.${crypto.randomInt(1, 255)}`;

const SAVE_LIMITED = { error: "Too many saves today. Please try again tomorrow." };

/**
 * A progress metric saved on `sid` from `localAddress`, past the CSRF check.
 * @param {string} baseUrl
 * @param {string} sid
 * @param {string} localAddress
 * @param {object} [body]
 */
const saveMetric = (baseUrl, sid, localAddress, body = { date: "2026-12-21", weightLb: 180 }) =>
  sendCredential(baseUrl, {
    method: "POST",
    path: "/api/dashboard/progress-metrics",
    sid,
    body,
    localAddress
  });

/**
 * Sends a metric save and hangs up while it runs, then lets the save finish.
 * Answers with the row stored, once the server has seen the hang-up.
 * @param {string} baseUrl
 * @param {string} sid
 * @param {string} localAddress
 */
const hangUpMidSave = async (baseUrl, sid, localAddress) => {
  /** @type {PromiseWithResolvers<void>} */
  const started = Promise.withResolvers();
  /** @type {PromiseWithResolvers<void>} */
  const released = Promise.withResolvers();
  /** @type {PromiseWithResolvers<unknown>} */
  const stored = Promise.withResolvers();
  metricSave.hold = async (save) => {
    started.resolve();
    await released.promise;
    const row = save();
    stored.resolve(row);
    return row;
  };
  const hungUp = new Promise((resolve) =>
    running[running.length - 1].once("request", (_req, res) => res.once("close", resolve))
  );

  const body = JSON.stringify({ date: "2026-12-21", weightLb: 180 });
  const req = http.request({
    host: "127.0.0.1",
    port: new URL(baseUrl).port,
    path: "/api/dashboard/progress-metrics",
    method: "POST",
    localAddress,
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      Cookie: `${sid}; csrfToken=${CSRF}`,
      "x-csrf-token": CSRF
    }
  });
  // Destroying the request raises a socket error here, which is the hang-up.
  req.on("error", () => {});
  req.end(body);

  await started.promise;
  req.destroy();
  await hungUp;
  metricSave.hold = null;
  released.resolve();
  return stored.promise;
};

// A save goes on after its caller hangs up and still adds its row, so giving
// its count back would let one caller store rows without end.
describe("a save whose caller hangs up before the answer", () => {
  test.each(["WRITE_ACCOUNT_RATE_LIMIT_MAX", "WRITE_IP_RATE_LIMIT_MAX"])(
    "still counts against %s",
    async (limit) => {
      const baseUrl = await startApp(limit);
      const localAddress = freshAddress();
      const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

      try {
        const row = await hangUpMidSave(baseUrl, created.sid, localAddress);
        const next = await saveMetric(baseUrl, created.sid, localAddress);

        expect(row).toMatchObject({ date: "2026-12-21", weightLb: 180 });
        expect(next.status).toBe(429);
        expect(next.body).toEqual(SAVE_LIMITED);
      } finally {
        await deleteAccounts(baseUrl, [created.sid]);
      }
    }
  );
});

describe("the daily limit on saves per account", () => {
  test("refuses a second save for one account, from any IP or another save route", async () => {
    const baseUrl = await startApp("WRITE_ACCOUNT_RATE_LIMIT_MAX");
    const created = await postSignup(baseUrl, {
      email: freshSignupEmail(),
      localAddress: freshAddress()
    });

    try {
      const first = await saveMetric(baseUrl, created.sid, freshAddress());
      const before = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );
      const limited = await sendCredential(baseUrl, {
        method: "POST",
        path: "/api/dashboard/meal-logs",
        sid: created.sid,
        body: { date: "2026-12-21", name: "Oats", calories: 300 },
        localAddress: freshAddress()
      });
      const after = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );

      expect(created.status).toBe(200);
      expect(first.status).toBe(200);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual(SAVE_LIMITED);
      expect(after.rateLimited).toBe(before.rateLimited + 1);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test.each([
    "/api/dashboard/workouts",
    "/api/dashboard/workout-sessions",
    "/api/dashboard/calories",
    "/api/dashboard/meal-logs",
    "/api/dashboard/progress-metrics",
    "/api/dashboard/saved-exercises"
  ])("counts %s", async (path) => {
    const baseUrl = await startApp("WRITE_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      // An empty body: the route refuses it, so only the limit can answer 429.
      const first = await sendCredential(baseUrl, {
        method: "POST",
        path,
        sid: created.sid,
        body: {},
        localAddress
      });
      await saveMetric(baseUrl, created.sid, localAddress);
      const limited = await sendCredential(baseUrl, {
        method: "POST",
        path,
        sid: created.sid,
        body: {},
        localAddress
      });

      expect(first.status).toBe(400);
      expect(limited.status).toBe(429);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test("does not count a save the route refuses", async () => {
    const baseUrl = await startApp("WRITE_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const refused = await saveMetric(baseUrl, created.sid, localAddress, { date: "2026-12-21" });
      const saved = await saveMetric(baseUrl, created.sid, localAddress);

      expect(refused.status).toBe(400);
      expect(saved.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test("leaves another account alone", async () => {
    const baseUrl = await startApp("WRITE_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const first = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
    const second = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      await saveMetric(baseUrl, first.sid, localAddress);
      const firstAgain = await saveMetric(baseUrl, first.sid, localAddress);
      const other = await saveMetric(baseUrl, second.sid, localAddress);

      expect(firstAgain.status).toBe(429);
      expect(other.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, [first.sid, second.sid]);
    }
  });

  test("leaves a request with no session to the route, which answers 401", async () => {
    const baseUrl = await startApp("WRITE_ACCOUNT_RATE_LIMIT_MAX");
    const localAddress = freshAddress();

    const first = await saveMetric(baseUrl, "", localAddress);
    const second = await saveMetric(baseUrl, "", localAddress);

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(second.body).toEqual({ error: "Not signed in." });
  });
});

describe("the daily limit on saves per IP", () => {
  test("refuses a second save from one IP, for any account", async () => {
    const baseUrl = await startApp("WRITE_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const first = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
    const second = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const saved = await saveMetric(baseUrl, first.sid, localAddress);
      const limited = await saveMetric(baseUrl, second.sid, localAddress);

      expect(saved.status).toBe(200);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual(SAVE_LIMITED);
    } finally {
      await deleteAccounts(baseUrl, [first.sid, second.sid]);
    }
  });

  test("does not count a save the route refuses", async () => {
    const baseUrl = await startApp("WRITE_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const refused = await saveMetric(baseUrl, created.sid, localAddress, { date: "2026-12-21" });
      const saved = await saveMetric(baseUrl, created.sid, localAddress);

      expect(refused.status).toBe(400);
      expect(saved.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test("leaves another IP alone", async () => {
    const baseUrl = await startApp("WRITE_IP_RATE_LIMIT_MAX");
    const [here, there] = [freshAddress(), freshAddress()];
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress: here });

    try {
      await saveMetric(baseUrl, created.sid, here);
      const elsewhere = await saveMetric(baseUrl, created.sid, there);

      expect(elsewhere.status).toBe(200);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });
});

// The routes that call an outside service (Open-Meteo, OpenAQ, wger and
// TheMealDB) spend quotas the whole app shares, so they need a session and are
// capped per IP each hour. A count lasts the hour, so each case sends from
// addresses of its own. Every request below is refused before any upstream is
// asked: for no session, by the limit, or by the route for its query.
const UPSTREAM_PATHS = [
  "/api/weather/current?latitude=40.1&longitude=-75.2",
  "/api/weather/recommendation?latitude=40.1&longitude=-75.2",
  "/api/air-quality/current?latitude=40.1&longitude=-75.2",
  "/api/wger/meta",
  "/api/wger/exercises",
  "/api/wger/exercises/1",
  "/api/mealdb/search?query=penne"
];

const UPSTREAM_LIMITED = { error: "Too many requests. Please try again later." };

/**
 * A GET on the session `sid` from `localAddress`.
 * @param {string} baseUrl
 * @param {string} path
 * @param {string} sid
 * @param {string} localAddress
 * @returns {Promise<{ status: number | undefined, headers: import("node:http").IncomingHttpHeaders, body: ErrorBody }>}
 */
const getAs = (baseUrl, path, sid, localAddress) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: new URL(baseUrl).port,
        path,
        method: "GET",
        localAddress,
        headers: sid ? { Cookie: sid } : {}
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () =>
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(data) })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });

// No coordinates, so the route answers 400 without asking Open-Meteo.
const REFUSED_WEATHER = "/api/weather/current";

describe("the routes that call an outside service", () => {
  test.each(UPSTREAM_PATHS)("ask a caller with no session to sign in: %s", async (path) => {
    const baseUrl = await startApp("");

    const response = await getAs(baseUrl, path, "", freshAddress());

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: "Not signed in." });
  });
});

describe("the hourly limit per IP on the routes that call an outside service", () => {
  test("refuses a second request from one IP, for any account or route", async () => {
    const baseUrl = await startApp("UPSTREAM_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const first = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });
    const second = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const refused = await getAs(baseUrl, REFUSED_WEATHER, first.sid, localAddress);
      const before = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );
      const limited = await getAs(baseUrl, "/api/mealdb/search", second.sid, localAddress);
      const after = /** @type {MetricsRead} */ (
        await (await fetch(`${baseUrl}/api/metrics`)).json()
      );

      expect(refused.status).toBe(400);
      expect(limited.status).toBe(429);
      expect(limited.body).toEqual(UPSTREAM_LIMITED);
      expect(after.rateLimited).toBe(before.rateLimited + 1);
    } finally {
      await deleteAccounts(baseUrl, [first.sid, second.sid]);
    }
  });

  test.each(UPSTREAM_PATHS)("covers %s", async (path) => {
    const baseUrl = await startApp("UPSTREAM_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      await getAs(baseUrl, REFUSED_WEATHER, created.sid, localAddress);
      const limited = await getAs(baseUrl, path, created.sid, localAddress);

      expect(limited.status).toBe(429);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  // The caller reads the /api limit's RateLimit headers, which this limit
  // would otherwise overwrite.
  test("leaves the /api limit's RateLimit headers alone", async () => {
    const baseUrl = await startApp("UPSTREAM_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const refused = await getAs(baseUrl, REFUSED_WEATHER, created.sid, localAddress);

      expect(refused.headers["ratelimit-limit"]).toBe(OUT_OF_THE_WAY);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test("does not count a request with no session", async () => {
    const baseUrl = await startApp("UPSTREAM_IP_RATE_LIMIT_MAX");
    const localAddress = freshAddress();
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress });

    try {
      const anonymous = await getAs(baseUrl, REFUSED_WEATHER, "", localAddress);
      const signedIn = await getAs(baseUrl, REFUSED_WEATHER, created.sid, localAddress);

      expect(anonymous.status).toBe(401);
      expect(signedIn.status).toBe(400);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });

  test("leaves another IP alone", async () => {
    const baseUrl = await startApp("UPSTREAM_IP_RATE_LIMIT_MAX");
    const [here, there] = [freshAddress(), freshAddress()];
    const created = await postSignup(baseUrl, { email: freshSignupEmail(), localAddress: here });

    try {
      await getAs(baseUrl, REFUSED_WEATHER, created.sid, here);
      const elsewhere = await getAs(baseUrl, REFUSED_WEATHER, created.sid, there);

      expect(elsewhere.status).toBe(400);
    } finally {
      await deleteAccounts(baseUrl, [created.sid]);
    }
  });
});
