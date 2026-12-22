import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { app, __testables } from "../index.js";
import { prisma } from "../db/prisma.js";

// Each response read is cast to what its route answers: the named response type
// where the route declares one, else the fields the test reads.
/** @typedef {import("../services/http/errorResponseService.js").ErrorBody} ErrorBody */
/** @typedef {import("../routes/systemRoutes.js").CsrfTokenResponse} CsrfTokenResponse */
/** @typedef {import("../routes/generateRoutes.js").GenerateResponse} GenerateResponse */
/** @typedef {import("../routes/authRoutes.js").AuthMeResponse} AuthMeResponse */
/** @typedef {import("../routes/dashboard/write/registerWorkoutAndGoalRoutes.js").WorkoutSessionSavedResponse} WorkoutSessionSavedResponse */
/** @typedef {{ fallback?: boolean, service: string, cache: string }} CurrentWeatherBody */

const {
  buildDashboard,
  buildMealLogEntry,
  buildProfile,
  buildWorkoutSessionEntry,
  buildExternalCacheKey,
  cleanText,
  isCompleteSignupProfile,
  mergeCacheStatuses,
  parseCookies,
  parseEnvBoolean,
  parseRedisPort,
  serializeCacheKeyPart,
  toNullableNumber,
  weatherCodeToText
} = __testables;

/** @type {import("node:http").Server} */
let server;
let baseUrl = "";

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
 * @param {string | URL | Request} input
 */
const toRequestUrl = (input) => {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return String(input?.url || "");
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/**
 * Signs up a fresh account and answers with its session cookie, which the
 * routes that call an outside service require.
 */
const signUpForSession = async () => {
  const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
  const csrfPayload = /** @type {CsrfTokenResponse} */ (await csrfResponse.json());
  const csrfCookie = extractCookieFromHeader(csrfResponse.headers.get("set-cookie"), "csrfToken");
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": String(csrfPayload?.csrfToken || ""),
      Cookie: csrfCookie
    },
    body: JSON.stringify({
      email: `session-${crypto.randomUUID()}@example.com`,
      password: "StrongPass123!",
      profile: {
        firstName: "Taylor",
        lastName: "Nguyen",
        age: 30,
        heightCm: 172,
        weightKg: 70,
        sex: "Male",
        activity: "Moderate"
      }
    })
  });
  expect(response.status).toBe(200);
  return extractCookieFromHeader(response.headers.get("set-cookie"), "sid");
};

const clearPostgresTestData = async () => {
  await prisma.appUser.deleteMany({});
};

beforeAll(async () => {
  await clearPostgresTestData();
  server = app.listen(0);
  await new Promise((resolve) => {
    server.once("listening", resolve);
  });
  // A server listening on a port reports its address as an AddressInfo.
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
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

describe("server utilities", () => {
  test("cleanText trims and enforces max length", () => {
    expect(cleanText("   hello  ", 10)).toBe("hello");
    expect(cleanText("abcdefghijk", 5)).toBe("abcde");
    expect(cleanText(null, 5)).toBe("");
  });

  test("toNullableNumber parses numbers and enforces range", () => {
    expect(toNullableNumber("42", 1, 100)).toBe(42);
    expect(toNullableNumber("", 1, 100)).toBeNull();
    expect(toNullableNumber("abc", 1, 100)).toBeNull();
    expect(toNullableNumber(200, 1, 100)).toBeNull();
  });

  test("buildWorkoutSessionEntry sanitizes input values", () => {
    const entry = buildWorkoutSessionEntry({
      date: "2026-03-02",
      focus: " Strength ",
      duration: "45",
      exercises: [" Squat ", "", " Bench "],
      sets: "5",
      reps: "5",
      intensityRpe: "8",
      notes: " good session "
    });

    expect(entry.id).toBeTruthy();
    expect(entry.date).toBe("2026-03-02");
    expect(entry.focus).toBe("Strength");
    expect(entry.duration).toBe(45);
    expect(entry.exercises).toEqual(["Squat", "Bench"]);
    expect(entry.sets).toBe(5);
    expect(entry.reps).toBe(5);
    expect(entry.intensityRpe).toBe(8);
    expect(entry.notes).toBe("good session");
  });

  test("buildMealLogEntry falls back invalid meal type to other", () => {
    const entry = buildMealLogEntry({
      date: "2026-03-02",
      mealType: "invalid",
      name: "Chicken bowl",
      calories: "650"
    });

    expect(entry.mealType).toBe("other");
    expect(entry.name).toBe("Chicken bowl");
    expect(entry.calories).toBe(650);
  });

  test("buildProfile and completion check enforce required profile details", () => {
    const complete = buildProfile({
      firstName: "Jordan",
      lastName: "Lee",
      age: 28,
      heightCm: 175,
      weightKg: 72,
      sex: "Male",
      activity: "High"
    });
    expect(isCompleteSignupProfile(complete)).toBe(true);
    expect(complete.name).toBe("Jordan Lee");

    const incomplete = buildProfile({
      firstName: "Jordan",
      lastName: "Lee"
    });
    expect(isCompleteSignupProfile(incomplete)).toBe(false);
  });

  test("buildDashboard keeps every workout it is given and normalizes goals", () => {
    // The dashboard only counts these, so each holds just an id.
    const workouts = /** @type {NonNullable<Parameters<typeof buildDashboard>[0]>["workouts"]} */ (
      Array.from({ length: 600 }, (_, index) => ({ id: String(index) }))
    );
    const dashboard = buildDashboard({
      workouts,
      goals: {
        targetWeight: "170",
        targetCalories: "2400",
        weeklyWorkouts: "4"
      }
    });

    // The read caps app workouts and imports apart, so a slice here would drop app
    // workouts behind newer imports.
    expect(dashboard.workouts).toHaveLength(600);
    expect(dashboard.goals.targetWeight).toBe(170);
    expect(dashboard.goals.targetCalories).toBe(2400);
    expect(dashboard.goals.weeklyWorkouts).toBe(4);
  });

  test("cookie and environment helpers parse values safely", () => {
    const cookies = parseCookies("sid=abc123; name=John%20Doe");
    expect(cookies.sid).toBe("abc123");
    expect(cookies.name).toBe("John Doe");

    expect(parseRedisPort("6379")).toBe(6379);
    expect(parseRedisPort("70000")).toBeNull();

    expect(parseEnvBoolean("true", false)).toBe(true);
    expect(parseEnvBoolean("off", true)).toBe(false);
    expect(parseEnvBoolean("unknown", true)).toBe(true);
  });

  test("cache key serializer is stable across object key order", () => {
    const keyA = buildExternalCacheKey("wger", {
      endpoint: "exerciseinfo/",
      query: { limit: 20, offset: 0, muscles: [4, 2] }
    });
    const keyB = buildExternalCacheKey("wger", {
      query: { muscles: [4, 2], offset: 0, limit: 20 },
      endpoint: "exerciseinfo/"
    });

    expect(keyA).toBe(keyB);
    expect(serializeCacheKeyPart({ b: 2, a: 1 })).toBe("{a:1,b:2}");
  });

  test("mergeCacheStatuses prioritizes stale over hit and miss", () => {
    expect(mergeCacheStatuses("hit", "hit")).toBe("hit");
    expect(mergeCacheStatuses("miss", "hit")).toBe("miss");
    expect(mergeCacheStatuses("hit", "stale", "miss")).toBe("stale");
  });

  test("weatherCodeToText maps known weather codes", () => {
    expect(weatherCodeToText(0)).toBe("Clear sky");
    expect(weatherCodeToText(63)).toBe("Rain");
    expect(weatherCodeToText(99)).toBe("Thunderstorm");
  });
});

describe("server routes", () => {
  test("GET /api/health returns ok", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = /** @type {{ status: string, requestId: string }} */ (await response.json());

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(typeof body.requestId).toBe("string");
    expect(body.requestId.length).toBeGreaterThan(10);
  });

  test("GET /api/dashboard returns 401 when unauthenticated", async () => {
    const response = await fetch(`${baseUrl}/api/dashboard`);
    const body = /** @type {ErrorBody} */ (await response.json());

    expect(response.status).toBe(401);
    expect(body.error).toMatch(/not signed in/i);
  });

  test("GET /api/weather/current validates coordinates", async () => {
    const sid = await signUpForSession();
    const response = await fetch(`${baseUrl}/api/weather/current?latitude=200&longitude=10`, {
      headers: { Cookie: sid }
    });
    const body = /** @type {ErrorBody} */ (await response.json());

    expect(response.status).toBe(400);
    expect(body.error).toMatch(/latitude and longitude/i);
  });

  test("POST /api/auth/logout rejects request with missing CSRF token", async () => {
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST"
    });
    const body = /** @type {ErrorBody} */ (await response.json());

    expect(response.status).toBe(403);
    expect(body.error).toMatch(/csrf/i);
  });

  test("GET /api/ready reports redis fallback mode", async () => {
    const response = await fetch(`${baseUrl}/api/ready`);
    const body =
      /** @type {{ dependencies: { redis: { mode: string, connected: boolean }, errorTracking: { provider: string } } }} */ (
        await response.json()
      );

    expect([200, 503]).toContain(response.status);
    expect(body.dependencies.redis.mode).toBe("in_memory_fallback");
    expect(body.dependencies.redis.connected).toBe(false);
    expect(typeof body.dependencies.errorTracking.provider).toBe("string");
  });

  // Anonymous access and the anonymous quota share one per-IP limiter bucket, so
  // they are asserted together rather than in two order-dependent tests.
  test("POST /api/generate serves anonymous callers until the free quota runs out", async () => {
    const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
    const csrfPayload = /** @type {CsrfTokenResponse} */ (await csrfResponse.json());
    const csrfToken = String(csrfPayload?.csrfToken || "");
    const csrfCookie = extractCookieFromHeader(csrfResponse.headers.get("set-cookie"), "csrfToken");

    const previousApiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "";

    const callGenerate = () =>
      fetch(`${baseUrl}/api/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
          Cookie: csrfCookie
        },
        body: JSON.stringify({})
      });

    try {
      // No session and no key: the request still reaches the handler, which
      // builds the plan by rule rather than rejecting the caller as unauthenticated.
      const firstResponse = await callGenerate();
      const firstBody = /** @type {GenerateResponse} */ (await firstResponse.json());
      expect(firstResponse.status).toBe(200);
      expect(firstBody.plan).toMatch(/^Monday - /);
      expect(firstBody.savedPlan).toBeNull();

      /** @type {Response | null} */
      let quotaResponse = null;
      for (let attempt = 0; attempt < 10 && !quotaResponse; attempt += 1) {
        const response = await callGenerate();
        if (response.status === 429) quotaResponse = response;
        else await response.json();
      }

      expect(quotaResponse).not.toBeNull();
      // The loop above stops on the 429, which the assertion above has seen.
      const quotaBody = /** @type {ErrorBody & { requiresAuth: boolean }} */ (
        await /** @type {Response} */ (quotaResponse).json()
      );
      expect(quotaBody.requiresAuth).toBe(true);
      expect(quotaBody.error).toMatch(/sign in/i);
    } finally {
      if (previousApiKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = previousApiKey;
      }
    }
  });

  test("auth flow supports signup -> session me -> logout", async () => {
    const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
    const csrfPayload = /** @type {CsrfTokenResponse} */ (await csrfResponse.json());
    const csrfToken = String(csrfPayload?.csrfToken || "");
    const csrfCookie = extractCookieFromHeader(csrfResponse.headers.get("set-cookie"), "csrfToken");

    const signupResponse = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        Cookie: csrfCookie
      },
      body: JSON.stringify({
        email: "integration-auth@example.com",
        password: "StrongPass123!",
        rememberMe: true,
        profile: {
          firstName: "Taylor",
          lastName: "Nguyen",
          age: 30,
          heightCm: 172,
          weightKg: 70,
          sex: "Male",
          activity: "Moderate"
        }
      })
    });
    expect(signupResponse.status).toBe(200);

    const signupSetCookie = signupResponse.headers.get("set-cookie") || "";
    const sidCookie = extractCookieFromHeader(signupSetCookie, "sid");
    expect(sidCookie).toMatch(/^sid=/);

    const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sidCookie }
    });
    const meBody = /** @type {AuthMeResponse} */ (await meResponse.json());
    expect(meResponse.status).toBe(200);
    expect(meBody.user.email).toBe("integration-auth@example.com");

    const logoutCsrfResponse = await fetch(`${baseUrl}/api/csrf-token`, {
      headers: { Cookie: sidCookie }
    });
    const logoutCsrfPayload = /** @type {CsrfTokenResponse} */ (await logoutCsrfResponse.json());
    const logoutCsrfToken = String(logoutCsrfPayload?.csrfToken || "");
    const logoutCsrfCookie = extractCookieFromHeader(
      logoutCsrfResponse.headers.get("set-cookie"),
      "csrfToken"
    );

    const logoutResponse = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: {
        "X-CSRF-Token": logoutCsrfToken,
        Cookie: [sidCookie, logoutCsrfCookie].filter(Boolean).join("; ")
      }
    });
    expect(logoutResponse.status).toBe(200);

    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sidCookie }
    });
    expect(afterLogout.status).toBe(401);
  });

  test("dashboard workout mutation returns updated payload for signed-in user", async () => {
    const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
    const csrfPayload = /** @type {CsrfTokenResponse} */ (await csrfResponse.json());
    const csrfToken = String(csrfPayload?.csrfToken || "");
    const csrfCookie = extractCookieFromHeader(csrfResponse.headers.get("set-cookie"), "csrfToken");

    const signupResponse = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfToken,
        Cookie: csrfCookie
      },
      body: JSON.stringify({
        email: "integration-workout@example.com",
        password: "StrongPass123!",
        profile: {
          firstName: "Casey",
          lastName: "Tran",
          age: 31,
          heightCm: 176,
          weightKg: 74,
          sex: "Female",
          activity: "High"
        }
      })
    });
    expect(signupResponse.status).toBe(200);

    const sidCookie = extractCookieFromHeader(signupResponse.headers.get("set-cookie"), "sid");
    expect(sidCookie).toMatch(/^sid=/);

    const csrfAuthedResponse = await fetch(`${baseUrl}/api/csrf-token`, {
      headers: { Cookie: sidCookie }
    });
    const csrfAuthedPayload = /** @type {CsrfTokenResponse} */ (await csrfAuthedResponse.json());
    const csrfAuthedToken = String(csrfAuthedPayload?.csrfToken || "");
    const csrfAuthedCookie = extractCookieFromHeader(
      csrfAuthedResponse.headers.get("set-cookie"),
      "csrfToken"
    );
    const authCookie = [sidCookie, csrfAuthedCookie].filter(Boolean).join("; ");

    const workoutResponse = await fetch(`${baseUrl}/api/dashboard/workout-sessions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrfAuthedToken,
        Cookie: authCookie
      },
      body: JSON.stringify({
        date: "2026-03-02",
        focus: "Lower Body",
        duration: 52,
        exercises: ["Squat", "Lunge"],
        sets: 4,
        reps: 8,
        intensityRpe: 7
      })
    });
    const workoutBody = /** @type {WorkoutSessionSavedResponse} */ (await workoutResponse.json());

    expect(workoutResponse.status).toBe(200);
    expect(workoutBody.workoutSession.focus).toBe("Lower Body");
    expect(Array.isArray(workoutBody.dashboard.workoutSessions)).toBe(true);
    expect(workoutBody.dashboard.workoutSessions.length).toBeGreaterThan(0);
  });

  test("weather current returns fallback payload on upstream failure", async () => {
    const sid = await signUpForSession();
    const realFetch = global.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input, init) => {
        const url = toRequestUrl(input);
        if (url.startsWith(baseUrl)) {
          return realFetch(input, init);
        }
        return {
          ok: false,
          status: 503,
          json: async () => ({ reason: "simulated outage" })
        };
      })
    );

    const response = await fetch(
      `${baseUrl}/api/weather/current?latitude=38.1111&longitude=-122.5555`,
      { headers: { Cookie: sid } }
    );
    const body = /** @type {CurrentWeatherBody} */ (await response.json());

    expect(response.status).toBe(200);
    expect(body.fallback).toBe(true);
    expect(body.service).toBe("open-meteo");
  });

  test("weather current serves stale cached payload when upstream fails after cache expiry", async () => {
    const sid = await signUpForSession();
    const realFetch = global.fetch;
    let upstreamCallCount = 0;
    const initialNow = Date.now();
    let nowOffset = 0;
    vi.spyOn(Date, "now").mockImplementation(() => initialNow + nowOffset);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input, init) => {
        const url = toRequestUrl(input);
        if (url.startsWith(baseUrl)) {
          return realFetch(input, init);
        }

        upstreamCallCount += 1;
        if (upstreamCallCount === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              latitude: 37.7749,
              longitude: -122.4194,
              timezone: "UTC",
              current: {
                time: "2026-03-02T00:00",
                temperature_2m: 18,
                apparent_temperature: 18,
                precipitation: 0,
                weather_code: 1,
                wind_speed_10m: 8,
                relative_humidity_2m: 55,
                is_day: 1
              }
            })
          };
        }

        return {
          ok: false,
          status: 404,
          json: async () => ({ reason: "upstream unavailable" })
        };
      })
    );

    const firstResponse = await fetch(
      `${baseUrl}/api/weather/current?latitude=37.7749&longitude=-122.4194`,
      { headers: { Cookie: sid } }
    );
    const firstBody = /** @type {CurrentWeatherBody} */ (await firstResponse.json());
    expect(firstResponse.status).toBe(200);
    expect(firstBody.cache).toBe("miss");

    nowOffset = 301000;
    const staleResponse = await fetch(
      `${baseUrl}/api/weather/current?latitude=37.7749&longitude=-122.4194`,
      { headers: { Cookie: sid } }
    );
    const staleBody = /** @type {CurrentWeatherBody} */ (await staleResponse.json());
    expect(staleResponse.status).toBe(200);
    expect(staleBody.cache).toBe("stale");
    expect(staleBody.fallback).not.toBe(true);
  });

  test("generate endpoint is rate-limited after repeated requests", async () => {
    const previousApiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "";
    try {
      const csrfResponse = await fetch(`${baseUrl}/api/csrf-token`);
      const csrfPayload = /** @type {CsrfTokenResponse} */ (await csrfResponse.json());
      const csrfToken = String(csrfPayload?.csrfToken || "");
      const csrfCookie = extractCookieFromHeader(
        csrfResponse.headers.get("set-cookie"),
        "csrfToken"
      );

      let sawRateLimit = false;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const response = await fetch(`${baseUrl}/api/generate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-Token": csrfToken,
            Cookie: csrfCookie
          },
          body: JSON.stringify({})
        });
        if (response.status === 429) {
          sawRateLimit = true;
          break;
        }
      }

      expect(sawRateLimit).toBe(true);
    } finally {
      if (previousApiKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = previousApiKey;
      }
    }
  });

  test("GET /api/metrics exposes latency and cache ratio fields", async () => {
    const response = await fetch(`${baseUrl}/api/metrics`);
    const body =
      /** @type {{ requestLatencyMs: { avgMs: number, byRoute: object }, externalCache: object, externalApiLatencyMs: object }} */ (
        await response.json()
      );

    expect(response.status).toBe(200);
    expect(typeof body.requestLatencyMs.avgMs).toBe("number");
    expect(body.requestLatencyMs.byRoute).toBeTruthy();
    expect(body.externalCache).toHaveProperty("hitRatio");
    expect(body.externalApiLatencyMs).toBeTruthy();
    expect(body.externalApiLatencyMs).toHaveProperty("openMeteo");
  });
});
