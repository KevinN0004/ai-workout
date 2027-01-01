// The limiters read their settings from the env object they are handed, and need
// no booted app: each refuses with its own message and counts the refusal.
import express from "express";
import { MemoryStore } from "express-rate-limit";
import request from "supertest";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createRateLimiters } from "../rateLimiters.js";

/** @typedef {import("../../services/auth/authUserService.js").AuthUser} AuthUser */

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

/** @type {["writeAccountLimiter" | "writeIpLimiter", string][]} */
const DAILY_LIMITERS = [
  ["writeAccountLimiter", "WRITE_ACCOUNT_RATE_LIMIT_MAX"],
  ["writeIpLimiter", "WRITE_IP_RATE_LIMIT_MAX"]
];

describe("createRateLimiters", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Only Date is faked: it moves the store's expiry and leaves the server's
  // own timers alone.
  test.each(DAILY_LIMITERS)("%s counts a save for a whole day", async (name, setting) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-01T09:00:00Z"));
    const { limiters } = build({ [setting]: "1" });
    const app = express();
    app.use((req, _res, next) => {
      req.user = /** @type {AuthUser} */ (/** @type {unknown} */ ({ id: "u-1" }));
      next();
    });
    app.use(limiters[name]);
    app.post("/save", (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).post("/save").expect(200);
    vi.setSystemTime(new Date("2026-05-02T08:59:00Z"));
    await request(app).post("/save").expect(429);
    vi.setSystemTime(new Date("2026-05-02T09:01:00Z"));
    await request(app).post("/save").expect(200);
  });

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
