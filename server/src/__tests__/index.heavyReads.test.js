import crypto from "crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

// Every read that loads workouts with their sets goes through one gate, so the
// server never holds more than a few of them in memory. Each such repository
// read is slowed here and counted while it runs.
const load = vi.hoisted(() => {
  const counts = { active: 0, most: 0, calls: 0 };
  /**
   * @template {(...args: any[]) => Promise<any>} T
   * @param {T} read
   */
  const slowed = (read) =>
    /** @type {T} */ (
      async (...args) => {
        counts.calls += 1;
        counts.active += 1;
        counts.most = Math.max(counts.most, counts.active);
        try {
          await new Promise((resolve) => setTimeout(resolve, 20));
          return await read(...args);
        } finally {
          counts.active -= 1;
        }
      }
    );
  return { counts, slowed };
});

vi.mock("../repositories/userReadRepository.js", async (importOriginal) => {
  const original = /** @type {typeof import("../repositories/userReadRepository.js")} */ (
    await importOriginal()
  );
  return {
    ...original,
    createUserReadRepository: (
      /** @type {Parameters<typeof original.createUserReadRepository>[0]} */ deps
    ) => {
      const reads = original.createUserReadRepository(deps);
      return { ...reads, findUserWithDashboard: load.slowed(reads.findUserWithDashboard) };
    }
  };
});
vi.mock("../repositories/dashboardCollectionRepository.js", async (importOriginal) => {
  const original =
    /** @type {typeof import("../repositories/dashboardCollectionRepository.js")} */ (
      await importOriginal()
    );
  return {
    createDashboardCollectionRepository: (
      /** @type {Parameters<typeof original.createDashboardCollectionRepository>[0]} */ deps
    ) => ({
      loadCollectionPage: load.slowed(
        original.createDashboardCollectionRepository(deps).loadCollectionPage
      )
    })
  };
});
vi.mock("../repositories/workoutSessionRepository.js", async (importOriginal) => {
  const original = /** @type {typeof import("../repositories/workoutSessionRepository.js")} */ (
    await importOriginal()
  );
  return {
    ...original,
    createWorkoutSessionRepository: (
      /** @type {Parameters<typeof original.createWorkoutSessionRepository>[0]} */ deps
    ) => {
      const sessions = original.createWorkoutSessionRepository(deps);
      return { ...sessions, listProgressionHistory: load.slowed(sessions.listProgressionHistory) };
    }
  };
});

const { app } = await import("../index.js");

const PASSWORD = "StrongPass123!";
const CSRF = "heavy-reads-test-token";
/** @type {import("node:http").Server} */
let server;
/** @type {string} */
let baseUrl;
/** @type {string[]} */
const sids = [];

/** @param {string} [sid] */
const headers = (sid) => ({
  "Content-Type": "application/json",
  Cookie: `${sid ? `${sid}; ` : ""}csrfToken=${CSRF}`,
  "x-csrf-token": CSRF
});

const signUp = async () => {
  const response = await fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      email: `heavy-reads-${crypto.randomUUID()}@example.com`,
      password: PASSWORD,
      profile: {
        firstName: "Heavy",
        lastName: "Reads",
        age: 30,
        heightCm: 172,
        weightKg: 70,
        sex: "Male",
        activity: "Moderate"
      }
    })
  });
  expect(response.status).toBe(200);
  const sid = (response.headers.get("set-cookie") || "").match(/sid=[^;]+/)?.[0] || "";
  sids.push(sid);
  return sid;
};

/**
 * @param {string} sid
 * @param {string} path
 */
const get = async (sid, path) =>
  (await fetch(`${baseUrl}${path}`, { headers: headers(sid) })).status;

const reset = () => Object.assign(load.counts, { active: 0, most: 0, calls: 0 });

beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${/** @type {import("node:net").AddressInfo} */ (server.address()).port}`;
  for (let count = 0; count < 5; count += 1) await signUp();
});

afterAll(async () => {
  await Promise.all(
    sids.map((sid) =>
      fetch(`${baseUrl}/api/auth/me`, {
        method: "DELETE",
        headers: headers(sid),
        body: JSON.stringify({ password: PASSWORD })
      })
    )
  );
  await new Promise((resolve) => server.close(resolve));
});

describe("reads of workouts with their sets", () => {
  test("run one at a time for one account, whichever route asks", async () => {
    reset();
    const paths = [
      "/api/dashboard",
      "/api/dashboard/workout-sessions?limit=200",
      "/api/dashboard/progression"
    ];

    const statuses = await Promise.all([...paths, ...paths].map((path) => get(sids[0], path)));

    expect(statuses).toEqual([200, 200, 200, 200, 200, 200]);
    // Four a dashboard, the load and its three pages, and one for each other route.
    expect(load.counts.calls).toBe(12);
    expect(load.counts.most).toBe(1);
  });

  test("run three at a time across accounts", async () => {
    reset();

    const statuses = await Promise.all(sids.map((sid) => get(sid, "/api/dashboard")));

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(load.counts.most).toBe(3);
  });
});
