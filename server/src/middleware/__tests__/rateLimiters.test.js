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
