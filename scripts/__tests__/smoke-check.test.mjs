/**
 * Pins what the deployment checks call and refuse, against a stand-in server:
 * which accounts are cleaned up or reported as left behind, which requests are
 * tried again, and what the command line turns away.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test, vi } from "vitest";
import { journeyCheck, readonlyCheck } from "../smoke-check.mjs";

const COMMIT = "a".repeat(40);
const APP = '<!doctype html><div id="root"></div>';
const SCRIPT = fileURLToPath(new URL("../smoke-check.mjs", import.meta.url));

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
afterEach(() => server && new Promise((resolve) => server.close(resolve)));

/**
 * A stand-in for a deployment: the routes the checks call, with the app's
 * cookies. Sign-up replaces the CSRF token, and a write that does not send the
 * current one is refused. `faults` lists, per "METHOD /path", what the next
 * requests get instead: a status, or "drop" for a closed connection.
 */
const startFake = async ({
  ready = true,
  loseWorkouts = false,
  unknownServesApp = false,
  faults = {}
} = {}) => {
  const state = { csrf: "first", email: "", password: "", workouts: [], accounts: 0, hits: {} };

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
    const route = `${request.method} ${pathname}`;
    state.hits[route] = (state.hits[route] ?? 0) + 1;
    if (pathname === "/api/auth/signup") {
      state.email = body.email;
      state.password = body.password;
    }
    const fault = faults[route]?.shift();
    if (fault === "drop") return request.socket.destroy();
    if (fault) return json(fault, { error: "fault" });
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

/** The options that keep a test fast and hold what the check logged. */
const quiet = () => ({ retryDelayMs: 0, log: vi.fn() });

const run = (args, script = SCRIPT) =>
  new Promise((resolve) => {
    execFile(process.execPath, [script, ...args], (error, stdout, stderr) =>
      resolve({ code: error?.code ?? 0, stdout, stderr })
    );
  });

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

describe("cleaning up", () => {
  test.each([500, "drop"])("reports the account when deleting it gets %s", async (fault) => {
    const { baseUrl, state } = await startFake({ faults: { "DELETE /api/auth/me": [fault] } });
    const options = quiet();

    await expect(journeyCheck({ baseUrl, ...options })).rejects.toThrow("/api/auth/me");

    expect(state.email).toMatch(/^smoke-[0-9a-f-]{36}@example\.com$/);
    const logged = options.log.mock.calls.join("\n");
    expect(logged).toContain(state.email);
    expect(logged).not.toContain(state.password);
    expect(logged).not.toContain("second");
    expect(state.hits["DELETE /api/auth/me"]).toBe(1);
  });

  test.each([500, "drop"])("keeps the first failure when deleting gets %s", async (fault) => {
    const faults = { "DELETE /api/auth/me": [fault] };
    const { baseUrl, state } = await startFake({ loseWorkouts: true, faults });
    const options = quiet();

    await expect(journeyCheck({ baseUrl, ...options })).rejects.toThrow(
      "the saved workout was not read back"
    );

    expect(options.log.mock.calls.join("\n")).toContain(state.email);
  });

  test.each([500, 503, "drop"])("reports the account when sign-up gets %s", async (fault) => {
    const { baseUrl, state } = await startFake({ faults: { "POST /api/auth/signup": [fault] } });
    const options = quiet();

    await expect(journeyCheck({ baseUrl, ...options })).rejects.toThrow("/api/auth/signup");

    expect(options.log.mock.calls.join("\n")).toContain(state.email);
    expect(state.hits["POST /api/auth/signup"]).toBe(1);
  });

  test("reports nothing when sign-up is refused", async () => {
    const { baseUrl } = await startFake({ faults: { "POST /api/auth/signup": [400] } });
    const options = quiet();

    await expect(journeyCheck({ baseUrl, ...options })).rejects.toThrow("got 400");

    expect(options.log).not.toHaveBeenCalled();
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

    await expect(readonlyCheck({ baseUrl, ...quiet() })).rejects.toThrow(
      "/api/ready: expected HTTP 200"
    );
  });

  test("fails when an unknown /api path serves the app", async () => {
    const { baseUrl } = await startFake({ unknownServesApp: true });

    await expect(readonlyCheck({ baseUrl })).rejects.toThrow("/api/nope: expected HTTP 404");
  });
});

describe("trying again", () => {
  test.each([502, 503, 504, "drop"])("repeats a GET that got %s", async (fault) => {
    const faults = { "GET /api/health": [fault, fault] };
    const { baseUrl, state } = await startFake({ faults });

    await readonlyCheck({ baseUrl, commit: COMMIT, ...quiet() });

    expect(state.hits["GET /api/health"]).toBe(3);
  });

  test("covers the journey's reads too", async () => {
    const faults = {
      "GET /api/csrf-token": [502],
      "GET /api/dashboard/workout-sessions": ["drop"]
    };
    const { baseUrl, state } = await startFake({ faults });

    await journeyCheck({ baseUrl, ...quiet() });

    expect(state.accounts).toBe(0);
  });

  test("gives up after three attempts", async () => {
    const faults = { "GET /api/health": [503, 503, 503, 503] };
    const { baseUrl, state } = await startFake({ faults });

    await expect(readonlyCheck({ baseUrl, ...quiet() })).rejects.toThrow("got 503");

    expect(state.hits["GET /api/health"]).toBe(3);
  });

  test("never covers a write", async () => {
    const faults = { "POST /api/dashboard/workout-sessions": [503] };
    const { baseUrl, state } = await startFake({ faults });

    await expect(journeyCheck({ baseUrl, ...quiet() })).rejects.toThrow("got 503");

    expect(state.hits["POST /api/dashboard/workout-sessions"]).toBe(1);
  });

  test("never covers a wrong commit or a wrong status", async () => {
    const { baseUrl, state } = await startFake({ unknownServesApp: true });

    await expect(readonlyCheck({ baseUrl, commit: "b".repeat(40), ...quiet() })).rejects.toThrow(
      "health reports commit"
    );
    await expect(readonlyCheck({ baseUrl, ...quiet() })).rejects.toThrow("expected HTTP 404");

    expect(state.hits["GET /api/health"]).toBe(2);
    expect(state.hits["GET /api/nope"]).toBe(1);
  });
});

describe("a request that gets no answer", () => {
  test("is named by method, path and cause", async () => {
    const { baseUrl } = await startFake();
    await new Promise((resolve) => server.close(resolve));

    await expect(readonlyCheck({ baseUrl, ...quiet() })).rejects.toThrow(
      /^GET \/api\/health: fetch failed \(.*ECONNREFUSED/
    );
  });
});

describe("the command line", () => {
  test("passes with a commit and with none", async () => {
    const { baseUrl } = await startFake();

    expect((await run(["readonly", baseUrl, COMMIT])).code).toBe(0);
    expect((await run(["readonly", baseUrl])).stdout).toContain("readonly check passed");
  });

  test.each(["readonly", "journey"])("refuses an empty commit for %s", async (mode) => {
    const { baseUrl, state } = await startFake();

    const { code, stderr } = await run([mode, baseUrl, ""]);

    expect(stderr).toContain("the commit is empty");
    expect(code).toBe(1);
    expect(state.hits).toEqual({});
  });

  test("refuses a mode that only an object's prototype has", async () => {
    const { code, stderr } = await run(["toString", "http://127.0.0.1:1"]);

    expect(stderr).toContain("Usage:");
    expect(code).toBe(1);
  });

  test("runs when reached through a linked directory", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "smoke-link-"));
    const link = path.join(dir, "scripts");
    symlinkSync(path.dirname(SCRIPT), link, "junction");
    try {
      const { code, stderr } = await run([], path.join(link, "smoke-check.mjs"));

      expect(stderr).toContain("Usage:");
      expect(code).toBe(1);
    } finally {
      // The link first, so that removing the folder cannot follow it.
      unlinkSync(link);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
