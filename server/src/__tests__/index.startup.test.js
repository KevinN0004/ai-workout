/**
 * Pins what only a real start shows: the preflight names a setting it cannot use
 * and exits, and a good start listens on PORT and reports APP_COMMIT. A test run
 * skips the preflight and the listen, so each test starts its own process.
 */
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";

const entry = fileURLToPath(new URL("../index.js", import.meta.url));

// Only what a process needs, plus the settings under test, so neither this run's
// variables nor a server/.env reaches it. Nothing listens on the database
// address and the database is required, so a server that got past the preflight
// could not start and stay running.
const ENV = {
  PATH: process.env.PATH,
  SystemRoot: process.env.SystemRoot,
  DATABASE_URL: "postgres://postgres@127.0.0.1:1/none",
  POSTGRES_STARTUP_REQUIRED: "true",
  API_RATE_LIMIT_MAX: "0"
};

/** @returns {Promise<{ code: unknown, stderr: string }>} */
const startServer = () =>
  new Promise((resolve) => {
    execFile(
      process.execPath,
      [entry],
      { cwd: new URL(".", import.meta.url), env: ENV, timeout: 20_000 },
      (error, _stdout, stderr) => resolve({ code: error?.code, stderr })
    );
  });

describe("the startup preflight", () => {
  test("names the one bad setting and exits", async () => {
    const { code, stderr } = await startServer();

    expect(stderr).toContain(
      "Environment validation failed:\n  - API_RATE_LIMIT_MAX must be >= 1 (received 0).\n"
    );
    expect(code).toBe(1);
  }, 30_000);
});

// A port nothing is listening on: asked for, then let go.
/** @returns {Promise<number>} */
const freePort = () =>
  new Promise((resolve) => {
    const holder = createServer().listen(0, () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (holder.address());
      holder.close(() => resolve(port));
    });
  });

/**
 * Starts a server on a free port with `settings`, and stops it once its health
 * check has answered.
 *
 * @param {Record<string, string>} [settings]
 * @returns {Promise<unknown>} The health check's answer.
 */
const healthOfStartedServer = async (settings = {}) => {
  const port = await freePort();
  // The database is not required, so the server starts without one.
  const env = {
    ...ENV,
    POSTGRES_STARTUP_REQUIRED: "false",
    API_RATE_LIMIT_MAX: "1000",
    PORT: String(port),
    ...settings
  };
  const server = spawn(process.execPath, [entry], {
    cwd: new URL(".", import.meta.url),
    env,
    stdio: "ignore"
  });
  const exited = new Promise((resolve) => server.once("exit", resolve));
  try {
    const response = await vi.waitFor(
      async () => {
        const answer = await fetch(`http://127.0.0.1:${port}/api/health`);
        expect(answer.ok).toBe(true);
        return answer;
      },
      { timeout: 20_000, interval: 200 }
    );
    return await response.json();
  } finally {
    server.kill();
    await exited;
  }
};

describe("a server that starts", () => {
  test("listens on the PORT it is given", async () => {
    expect(await healthOfStartedServer()).toMatchObject({ status: "ok" });
  }, 30_000);

  test("reports the commit its image was built from", async () => {
    const commit = "c".repeat(40);
    expect(await healthOfStartedServer({ APP_COMMIT: commit })).toMatchObject({ commit });
  }, 30_000);
});
