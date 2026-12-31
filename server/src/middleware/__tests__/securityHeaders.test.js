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
