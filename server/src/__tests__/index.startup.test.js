/**
 * Pins the startup preflight: a server handed one setting it cannot use names it
 * and exits, before it connects to anything. The preflight is skipped inside a
 * test run, so this starts the server as a process of its own.
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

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
