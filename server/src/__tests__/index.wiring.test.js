import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// /api/generate needs a Gemini client to get past its first check, and index.js
// builds that client when it is imported, so the client is replaced and a key
// set before the import below runs.
const { generateContent } = vi.hoisted(() => {
  process.env.GEMINI_API_KEY ||= "wiring-test-key";
  return { generateContent: vi.fn(async () => ({ text: "Monday - Push\nBench press" })) };
});
vi.mock("@google/genai", () => ({
  GoogleGenAI: function GoogleGenAI() {
    return { models: { generateContent } };
  }
}));
import { app } from "../index.js";
import { prisma } from "../db/prisma.js";
import { GENERATED_PLAN_LIMIT } from "../repositories/generatedPlanRepository.js";

// Each response read is cast to what its route answers, and each read of a row
// follows the sign-up that creates it.
/** @typedef {import("../services/http/errorResponseService.js").ErrorBody} ErrorBody */

// authRoutes.test.js and generateRoutes.equipment.test.js build their routes
// from dependencies passed by hand, which proves nothing about the real app:
// index.js injects the actual dependency object into registerApiRoutes, and a
// missing key there is invisible until someone calls the route at runtime -- a
// route destructures an absent key as undefined with no error at import time.
//
// This file pins that wiring against the real `app`.
//
// Two different mutations need two different kinds of request to catch them:
//   - Dropping a route registration entirely (or the whole deps object) shows
//     up as 404 even for an unauthenticated caller, because requireAuth never
//     runs. The "no session" tests below catch that.
//   - Dropping just passwordChangeBodySchema, accountDeleteBodySchema,
//     updatePasswordHash or deleteUser from the deps object does NOT show up
//     on an unauthenticated request: requireAuth rejects with 401 before the
//     handler ever reaches the line that uses those deps, so an unauthenticated
//     request cannot tell a present dep from a missing one. Reaching them
//     requires a request that gets past requireAuth (a real session) and past
//     verifyPassword (the correct current password), which is what the
//     authenticated round-trip tests below are for: a missing schema throws in
//     validateBody, and a missing updatePasswordHash/deleteUser throws calling
//     undefined as a function -- both land in the route's catch as a 500
//     instead of the 200 these tests assert.
//
// CSRF is registered ahead of these routes (app.use("/api", requireCsrfToken)
// runs before registerApiRoutes in index.js), so every unsafe-method call below
// first fetches /api/csrf-token and echoes the pair back, exactly as
// index.test.js does for /api/auth/logout, signup and the dashboard mutation.

/** @type {import("node:http").Server} */
let server;
let baseUrl = "";

const WIRING_TEST_EMAILS = [
  "wiring-password-change@example.test",
  "wiring-account-delete@example.test",
  "wiring-other-sessions@example.test",
  "wiring-session-lifetime@example.test",
  "wiring-plan-prune@example.test"
];

/**
 * @param {string | null} headerValue
 * @param {string} cookieName
 */
const extractCookieFromHeader = (headerValue, cookieName) => {
  const raw = String(headerValue || "");
  const match = raw.match(new RegExp(`${cookieName}=([^;,\\s]+)`));
  if (!match) return "";
  return `${cookieName}=${match[1]}`;
};

/**
 * @param {string} [sidCookie]
 */
const fetchCsrf = async (sidCookie) => {
  const response = await fetch(`${baseUrl}/api/csrf-token`, {
    headers: sidCookie ? { Cookie: sidCookie } : {}
  });
  const payload = /** @type {import("../routes/systemRoutes.js").CsrfTokenResponse} */ (
    await response.json()
  );
  const csrfToken = String(payload?.csrfToken || "");
  const csrfCookie = extractCookieFromHeader(response.headers.get("set-cookie"), "csrfToken");
  return { csrfToken, csrfCookie };
};

/**
 * @param {string} path
 * @param {string} method
 * @param {{ sidCookie?: string, body?: object }} [options]
 */
const withCsrf = async (path, method, { sidCookie, body } = {}) => {
  const { csrfToken, csrfCookie } = await fetchCsrf(sidCookie);
  const cookie = [sidCookie, csrfCookie].filter(Boolean).join("; ");

  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Cookie: cookie
    },
    body: JSON.stringify(body ?? {})
  });
};

/**
 * @param {string} email
 * @param {string} password
 * @param {{ rememberMe?: boolean }} [options]
 */
const signUp = async (email, password, { rememberMe } = {}) => {
  const response = await withCsrf("/api/auth/signup", "POST", {
    body: {
      email,
      password,
      ...(rememberMe === undefined ? {} : { rememberMe }),
      profile: {
        firstName: "Wiring",
        lastName: "Test",
        age: 30,
        heightCm: 175,
        weightKg: 72,
        sex: "Male",
        activity: "Moderate"
      }
    }
  });
  expect(response.status).toBe(200);
  const sidCookie = extractCookieFromHeader(response.headers.get("set-cookie"), "sid");
  expect(sidCookie).toMatch(/^sid=/);
  return sidCookie;
};

beforeAll(async () => {
  await prisma.appUser.deleteMany({ where: { email: { in: WIRING_TEST_EMAILS } } });
  server = app.listen(0);
  await new Promise((resolve) => {
    server.once("listening", resolve);
  });
  // A server listening on a port reports its address as an AddressInfo.
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await prisma.appUser.deleteMany({ where: { email: { in: WIRING_TEST_EMAILS } } });
  if (!server) return;
  // A server's close answers with no value.
  await /** @type {Promise<void>} */ (
    new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    })
  );
});

describe("account management routes are wired into the real app", () => {
  test("POST /api/auth/password is registered and requires auth", async () => {
    const response = await withCsrf("/api/auth/password", "POST");

    // A 404 means registerAuthRoutes never received the route registration at
    // all. This alone cannot tell a present passwordChangeBodySchema /
    // updatePasswordHash from a missing one -- see the authenticated test below
    // for that.
    expect(response.status).not.toBe(404);
    expect(response.status).toBe(401);
    const body = /** @type {ErrorBody} */ (await response.json());
    expect(body.error).toMatch(/not signed in/i);
  });

  test("DELETE /api/auth/me is registered and requires auth", async () => {
    const response = await withCsrf("/api/auth/me", "DELETE");

    // A 404 means registerAuthRoutes never received the route registration at
    // all. This alone cannot tell a present accountDeleteBodySchema /
    // deleteUser from a missing one -- see the authenticated test below for
    // that.
    expect(response.status).not.toBe(404);
    expect(response.status).toBe(401);
    const body = /** @type {ErrorBody} */ (await response.json());
    expect(body.error).toMatch(/not signed in/i);
  });

  test("POST /api/auth/password actually changes the password for a signed-in user", async () => {
    const email = "wiring-password-change@example.test";
    const sidCookie = await signUp(email, "OriginalPass123!");

    const response = await withCsrf("/api/auth/password", "POST", {
      sidCookie,
      body: { currentPassword: "OriginalPass123!", newPassword: "RotatedPass456!" }
    });
    const body = await response.json();

    // A 500 here means passwordChangeBodySchema or updatePasswordHash is
    // missing from the deps object: validateBody(req, res, undefined) throws,
    // or updatePasswordHash() throws as "not a function".
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true });

    const loginResponse = await withCsrf("/api/auth/login", "POST", {
      body: { email, password: "RotatedPass456!" }
    });
    expect(loginResponse.status).toBe(200);
  });

  test("DELETE /api/auth/me actually deletes the account for a signed-in user", async () => {
    const email = "wiring-account-delete@example.test";
    const sidCookie = await signUp(email, "DeleteMePass123!");

    const response = await withCsrf("/api/auth/me", "DELETE", {
      sidCookie,
      body: { password: "DeleteMePass123!" }
    });
    const body = await response.json();

    // A 500 here means accountDeleteBodySchema or deleteUser is missing from
    // the deps object: validateBody(req, res, undefined) throws, or
    // deleteUser() throws as "not a function".
    expect(response.status).toBe(200);
    expect(body).toEqual({ ok: true });

    const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sidCookie }
    });
    expect(meResponse.status).toBe(401);
  });

  // The reason this feature exists, and the only test in the repository that
  // can fail when it breaks.
  //
  // Every other test covers one seam and stubs its neighbour, so the
  // composition is untested three times over: sessionService.test.js stubs
  // findUserById and hand-builds passwordChangedAt, so it never traverses
  // mapDbDocToUser; userReadRepository.test.js tests mapUser directly rather
  // than mapDbDocToUser; and authRoutes.test.js's realRequireAuth is a
  // hand-rolled lookup over the `rows` fixture that never reads
  // passwordChangedAt at all, so that harness structurally cannot see the rule.
  // The two authenticated tests above, and the E2E suite, only assert that
  // *this* device survives -- which is the half that still passes with the rule
  // switched off entirely.
  //
  // Measured: deleting `passwordChangedAt` from mapDbDocToUser's returned object
  // (authUserService.js) leaves every one of the 999 server tests green while
  // the feature is completely dead. user.passwordChangedAt becomes undefined,
  // Date.parse(undefined ?? "") is NaN, Number.isFinite rejects it, and
  // getSessionUser skips the comparison on every request forever. The guard
  // fails OPEN, so nothing throws and nothing goes red.
  //
  // This test discriminates: 200 under that mutation, 401 without it.
  test("changing the password invalidates the account's other sessions", async () => {
    const email = "wiring-other-sessions@example.test";
    const firstSession = await signUp(email, "FirstPass123!");

    const loginResponse = await withCsrf("/api/auth/login", "POST", {
      body: { email, password: "FirstPass123!" }
    });
    expect(loginResponse.status).toBe(200);
    const secondSession = extractCookieFromHeader(loginResponse.headers.get("set-cookie"), "sid");
    expect(secondSession).toMatch(/^sid=/);
    // Two genuinely distinct tokens, or the rest of this test proves nothing.
    expect(secondSession).not.toBe(firstSession);

    /**
     * @param {string} cookie
     */
    const meWith = async (cookie) =>
      (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })).status;

    expect(await meWith(firstSession)).toBe(200);
    expect(await meWith(secondSession)).toBe(200);

    const changeResponse = await withCsrf("/api/auth/password", "POST", {
      sidCookie: secondSession,
      body: { currentPassword: "FirstPass123!", newPassword: "SecondPass456!" }
    });
    expect(changeResponse.status).toBe(200);

    // The session that did not initiate the change is now older than
    // passwordChangedAt and must be rejected.
    expect(await meWith(firstSession)).toBe(401);

    // The initiating device keeps working, via the replacement token the route
    // mints after stamping. Reusing the pre-change cookie would fail here,
    // which is what makes the re-issue load-bearing rather than cosmetic.
    const replacement = extractCookieFromHeader(changeResponse.headers.get("set-cookie"), "sid");
    expect(replacement).toMatch(/^sid=/);
    expect(replacement).not.toBe(secondSession);
    expect(await meWith(replacement)).toBe(200);
  });
});

// index.js hands the session service both lifetimes. Only Date is faked, so the
// requests still run; the session check reads Date.now().
describe("session lifetimes are wired into the real app", () => {
  test("a session without Remember me ends after 12 hours, a remembered one does not", async () => {
    const email = "wiring-session-lifetime@example.test";
    const forgotten = await signUp(email, "LifetimePass123!", { rememberMe: false });
    const loginResponse = await withCsrf("/api/auth/login", "POST", {
      body: { email, password: "LifetimePass123!" }
    });
    expect(loginResponse.status).toBe(200);
    const remembered = extractCookieFromHeader(loginResponse.headers.get("set-cookie"), "sid");
    /** @param {string} cookie */
    const meWith = async (cookie) =>
      (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })).status;
    const hour = 60 * 60 * 1000;
    const start = Date.now();

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(start + 12 * hour - 60_000);
      expect(await meWith(forgotten)).toBe(200);

      vi.setSystemTime(start + 12 * hour + 60_000);
      expect(await meWith(forgotten)).toBe(401);
      expect(await meWith(remembered)).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});

// The route reads its GEMINI_* limits through the toPositiveInt index.js puts in
// the deps object. Without it the call throws inside the route's try, and the
// caller gets a 500 instead of a plan.
describe("plan generation is wired into the real app", () => {
  test("POST /api/generate reads its limits through the injected toPositiveInt", async () => {
    vi.stubEnv("GEMINI_MAX_OUTPUT_TOKENS", "1234");
    try {
      const response = await withCsrf("/api/generate", "POST", {
        body: { goal: "Build strength", days: 3 }
      });

      expect(response.status).toBe(200);
      expect(generateContent).toHaveBeenCalledWith(
        expect.objectContaining({ config: expect.objectContaining({ maxOutputTokens: 1234 }) })
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  // The prune runs in a try that only logs a failure, so a missing
  // pruneGeneratedPlans would show nowhere a response can see: the plan still
  // comes back, and the account keeps one more row per save. Only a count does.
  test("POST /api/generate prunes the signed-in user's plans to the read cap", async () => {
    const email = "wiring-plan-prune@example.test";
    const sidCookie = await signUp(email, "PrunePlans123!");
    const owner = /** @type {import("@prisma/client").AppUser} */ (
      await prisma.appUser.findFirst({ where: { email } })
    );
    await prisma.generatedPlan.createMany({
      data: Array.from({ length: GENERATED_PLAN_LIMIT }, (_, index) => ({
        userId: owner.id,
        planText: `old ${index}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index))
      }))
    });

    const response = await withCsrf("/api/generate", "POST", {
      sidCookie,
      body: { goal: "Build strength", days: 3 }
    });

    expect(response.status).toBe(200);
    const plans = { userId: owner.id };
    expect(await prisma.generatedPlan.count({ where: plans })).toBe(GENERATED_PLAN_LIMIT);
    expect(await prisma.generatedPlan.count({ where: { ...plans, planText: "old 0" } })).toBe(0);
  });
});
