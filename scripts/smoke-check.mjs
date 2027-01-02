#!/usr/bin/env node
/*
 * Checks a running deployment over HTTP. `journey` signs up, logs a workout,
 * reads it back and deletes the account (CI and staging); `readonly` changes
 * nothing (production). node scripts/smoke-check.mjs <mode> <url> [commit]
 */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 30_000;
const PROFILE = {
  firstName: "Smoke",
  lastName: "Check",
  age: 30,
  heightCm: 170,
  weightKg: 70,
  sex: "Female",
  activity: "Moderate"
};

/** A fetch against one origin that keeps cookies and sends the CSRF token, as the app's client does. */
const createClient = (baseUrl) => {
  const jar = new Map();

  return async (path, { method = "GET", body } = {}) => {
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
};

const expectStatus = (response, status) => {
  if (response.status === status) return;
  throw new Error(
    `${response.path}: expected HTTP ${status}, got ${response.status} ${response.text.slice(0, 200)}`
  );
};

/** Uses the app as a person would, on an account it creates and deletes again. */
export const journeyCheck = async ({ baseUrl }) => {
  const request = createClient(baseUrl);
  const email = `smoke-${randomUUID()}@example.com`;
  const password = `Pw-${randomUUID()}`;

  expectStatus(await request("/api/csrf-token"), 200);
  const account = { email, password, profile: PROFILE };
  expectStatus(await request("/api/auth/signup", { method: "POST", body: account }), 200);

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
  const removed = await request("/api/auth/me", { method: "DELETE", body: { password } });
  if (failure) throw failure;
  expectStatus(removed, 200);
};

/**
 * Looks without changing anything. With a `commit`, the instance must also
 * report it, so the instance being replaced cannot pass.
 */
export const readonlyCheck = async ({ baseUrl, commit = "" }) => {
  const request = createClient(baseUrl);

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
  if (!checks[mode] || !baseUrl) {
    throw new Error("Usage: node scripts/smoke-check.mjs <journey|readonly> <url> [commit]");
  }
  await checks[mode]({ baseUrl, commit });
  console.log(`${mode} check passed: ${baseUrl}`);
};

// Only when run directly. Importing it must not call anything.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(`Check failed: ${error.message}`);
    process.exitCode = 1;
  });
}
