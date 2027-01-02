/**
 * Pins what the deployment checks call and refuse, against a stand-in server:
 * the journey deletes its account even when it fails, and the read-only check
 * turns away the wrong commit, an unready instance and an API 404 serving HTML.
 */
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
