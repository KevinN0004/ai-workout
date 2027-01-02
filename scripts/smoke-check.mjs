#!/usr/bin/env node
/*
 * Checks a running deployment over HTTP. `journey` signs up, logs a workout,
 * reads it back and deletes the account (CI and staging); `readonly` changes
 * nothing (production). node scripts/smoke-check.mjs <mode> <url> [commit]
 */
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 30_000;
const GET_ATTEMPTS = 3;
const RETRY_DELAY_MS = 2_000;
// What a proxy answers while there is briefly no instance behind it.
const PASSING_STATUSES = [502, 503, 504];
const PROFILE = {
  firstName: "Smoke",
  lastName: "Check",
  age: 30,
  heightCm: 170,
  weightKg: 70,
  sex: "Female",
  activity: "Moderate"
};

/**
 * A fetch against one origin that keeps cookies and sends the CSRF token, as the
 * app's client does. A GET that gets no answer, or a passing status, is tried
 * again; a write is sent once.
 */
const createClient = (baseUrl, retryDelayMs) => {
  const jar = new Map();

  const send = async (path, method, body) => {
    const headers = { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") };
    if (method !== "GET") headers["x-csrf-token"] = jar.get("csrfToken") ?? "";
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(new URL(path, baseUrl), {
      method,
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const at = pair.indexOf("=");
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { path, status: response.status, text, json };
  };

  return async (path, { method = "GET", body } = {}) => {
    const attempts = method === "GET" ? GET_ATTEMPTS : 1;
    for (let attempt = 1; ; attempt += 1) {
      const last = attempt === attempts;
      try {
        const response = await send(path, method, body);
        if (last || !PASSING_STATUSES.includes(response.status)) return response;
      } catch (error) {
        if (last) {
          const cause = error.cause?.message || error.cause?.code;
          const why = cause ? `${error.message} (${cause})` : error.message;
          throw new Error(`${method} ${path}: ${why}`, { cause: error });
        }
      }
      await sleep(retryDelayMs);
    }
  };
};

const expectStatus = (response, status) => {
  if (response.status === status) return;
  throw new Error(
    `${response.path}: expected HTTP ${status}, got ${response.status} ${response.text.slice(0, 200)}`
  );
};

/**
 * Uses the app as a person would, on an account it creates and deletes again.
 * An account that may still be there afterwards is named through `log`.
 */
export const journeyCheck = async ({
  baseUrl,
  retryDelayMs = RETRY_DELAY_MS,
  log = console.error
}) => {
  const request = createClient(baseUrl, retryDelayMs);
  const email = `smoke-${randomUUID()}@example.com`;
  const password = `Pw-${randomUUID()}`;
  const leftBehind = (reason) =>
    log(`The account ${email} may be left behind; delete it by hand. ${reason}`);

  expectStatus(await request("/api/csrf-token"), 200);
  const account = { email, password, profile: PROFILE };
  let signedUp;
  try {
    signedUp = await request("/api/auth/signup", { method: "POST", body: account });
  } catch (error) {
    // The request may have arrived even though the answer did not.
    leftBehind(error.message);
    throw error;
  }
  if (signedUp.status >= 500) leftBehind(`Sign-up answered HTTP ${signedUp.status}.`);
  expectStatus(signedUp, 200);

  let failure;
  try {
    const workout = {
      date: new Date().toISOString().slice(0, 10),
      focus: "Smoke check",
      duration: 30,
      exercises: ["Squat"],
      sets: 1,
      reps: 5
    };
    const saved = await request("/api/dashboard/workout-sessions", {
      method: "POST",
      body: workout
    });
    expectStatus(saved, 200);
    const listed = await request("/api/dashboard/workout-sessions?limit=1&offset=0");
    expectStatus(listed, 200);
    if (listed.json?.workoutSessions?.[0]?.focus !== workout.focus) {
      throw new Error("the saved workout was not read back");
    }
  } catch (error) {
    failure = error;
  }

  // Deleted whatever happened, so a failing check does not leave accounts behind.
  try {
    expectStatus(await request("/api/auth/me", { method: "DELETE", body: { password } }), 200);
  } catch (error) {
    leftBehind(error.message);
    failure ??= error;
  }
  if (failure) throw failure;
};

/**
 * Looks without changing anything. With a `commit`, the instance must also
 * report it, so the instance being replaced cannot pass.
 */
export const readonlyCheck = async ({ baseUrl, commit = "", retryDelayMs = RETRY_DELAY_MS }) => {
  const request = createClient(baseUrl, retryDelayMs);

  const health = await request("/api/health");
  expectStatus(health, 200);
  if (commit && health.json?.commit !== commit) {
    throw new Error(`health reports commit "${health.json?.commit ?? ""}", not ${commit}`);
  }
  expectStatus(await request("/api/ready"), 200);
  for (const path of ["/", "/dashboard/settings"]) {
    const page = await request(path);
    expectStatus(page, 200);
    if (!page.text.includes('id="root"')) throw new Error(`${path} did not serve the app`);
  }
  expectStatus(await request("/api/nope"), 404);
};

const main = async () => {
  const [mode, baseUrl, commit] = process.argv.slice(2);
  const checks = { journey: journeyCheck, readonly: readonlyCheck };
  if (!Object.hasOwn(checks, mode ?? "") || !baseUrl) {
    throw new Error("Usage: node scripts/smoke-check.mjs <journey|readonly> <url> [commit]");
  }
  // An unset variable in a workflow, not a wish to skip the commit check.
  if (commit === "") throw new Error("the commit is empty; leave it out to check none");
  await checks[mode]({ baseUrl, commit });
  console.log(`${mode} check passed: ${baseUrl}`);
};

// Compared as real paths: reached through a link, the two are spelled differently.
const isMain = () =>
  Boolean(process.argv[1]) &&
  existsSync(process.argv[1]) &&
  realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url));

// Only when run directly. Importing it must not call anything.
if (isMain()) {
  await main().catch((error) => {
    console.error(`Check failed: ${error.message}`);
    process.exitCode = 1;
  });
}
