import crypto from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import request from "supertest";
import { app } from "../index.js";
import { prisma } from "../db/prisma.js";
import { getCsrf } from "./csrf.js";

/**
 * A supertest agent signed up as a fresh account, which keeps the session
 * cookie for the requests after.
 * @param {string} email
 */
const signedInAgent = async (email) => {
  const agent = request.agent(app);
  const csrfToken = await getCsrf(agent);
  const signupResponse = await agent
    .post("/api/auth/signup")
    .set("X-CSRF-Token", csrfToken)
    .send({
      email,
      password: "StrongPass123!",
      profile: {
        firstName: "A",
        lastName: "B",
        age: 24,
        heightCm: 168,
        weightKg: 63,
        sex: "Female",
        activity: "Light"
      }
    });
  expect(signupResponse.status).toBe(200);
  return agent;
};

describe("api integration", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.appUser.deleteMany({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("signup -> auth/me -> dashboard mutation works with real postgres", async () => {
    const agent = request.agent(app);
    const csrfToken = await getCsrf(agent);

    const signupResponse = await agent
      .post("/api/auth/signup")
      .set("X-CSRF-Token", csrfToken)
      .send({
        email: "integration-realdb@example.com",
        password: "StrongPass123!",
        profile: {
          firstName: "Jordan",
          lastName: "Kim",
          age: 29,
          heightCm: 178,
          weightKg: 76,
          sex: "Male",
          activity: "Moderate"
        }
      });
    expect(signupResponse.status).toBe(200);

    const meResponse = await agent.get("/api/auth/me");
    expect(meResponse.status).toBe(200);
    expect(meResponse.body?.user?.email).toBe("integration-realdb@example.com");

    const authedCsrf = await getCsrf(agent);
    const workoutResponse = await agent
      .post("/api/dashboard/workout-sessions")
      .set("X-CSRF-Token", authedCsrf)
      .send({
        date: "2026-03-02",
        focus: "Push Day",
        duration: 48,
        exercises: ["Bench Press", "Overhead Press"],
        sets: 4,
        reps: 6
      });
    expect(workoutResponse.status).toBe(200);
    expect(workoutResponse.body?.workoutSession?.focus).toBe("Push Day");

    const listResponse = await agent.get("/api/dashboard/workout-sessions?limit=1&offset=0");
    expect(listResponse.status).toBe(200);
    expect(Array.isArray(listResponse.body?.workoutSessions)).toBe(true);
    expect(listResponse.body?.pagination?.limit).toBe(1);
  });

  // Accounts made before argon2 hold a PBKDF2 hash and its salt, and sign-in
  // reads both, and the format, from the row.
  test("an account with a PBKDF2 password can still sign in", async () => {
    const email = "pbkdf2-account@example.com";
    await signedInAgent(email);
    const salt = "0123456789abcdef0123456789abcdef";
    await prisma.appUser.updateMany({
      where: { email },
      data: {
        passwordAlgo: "pbkdf2",
        passwordSalt: salt,
        passwordHash: crypto
          .pbkdf2Sync("StrongPass123!", salt, 120000, 64, "sha512")
          .toString("hex")
      }
    });

    const agent = request.agent(app);
    const csrfToken = await getCsrf(agent);
    const response = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrfToken)
      .send({ email, password: "StrongPass123!" });

    expect(response.status).toBe(200);
  });

  test("query/path schema validation rejects invalid values", async () => {
    const agent = await signedInAgent("validation-check@example.com");

    const airBad = await agent.get("/api/air-quality/current?latitude=200&longitude=10");
    expect(airBad.status).toBe(400);
    expect(String(airBad.body?.error || "")).toMatch(/latitude and longitude/i);

    const wgerBadId = await agent.get("/api/wger/exercises/not-a-number");
    expect(wgerBadId.status).toBe(400);
    expect(String(wgerBadId.body?.error || "")).toMatch(/exercise id/i);

    const invalidPagination = await agent.get("/api/dashboard/workout-sessions?limit=100000");
    expect(invalidPagination.status).toBe(400);
    expect(String(invalidPagination.body?.error || "")).toMatch(/limit/i);
  });
});
