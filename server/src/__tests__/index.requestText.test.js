import request from "supertest";
import { describe, expect, test } from "vitest";
import { app } from "../index.js";
import { NUL_REFUSED_MESSAGE } from "../middleware/requestText.js";

// Postgres cannot store a NUL character, nor a lone surrogate in a json column,
// so either one that reached a query answered 500 and was reported as a server
// error, from sign-up without a session. index.js deals with both first, before
// any route, session check or CSRF check runs: NUL is a 400, a lone half U+FFFD.

const NUL = String.fromCharCode(0);
const HIGH = String.fromCharCode(0xd83e);
const REPLACEMENT = String.fromCharCode(0xfffd);
// Any matching pair passes the CSRF check, which compares the cookie with the
// header and nothing else.
const CSRF = "nul-test-token";
const PROFILE = {
  firstName: "Jo",
  lastName: "Vance",
  age: 30,
  heightCm: 170,
  weightKg: 70,
  sex: "Female",
  activity: "Moderate"
};

/**
 * @param {string} path
 * @param {unknown} body
 */
const post = (path, body) =>
  request(app)
    .post(path)
    .set("Cookie", `csrfToken=${CSRF}`)
    .set("x-csrf-token", CSRF)
    .send(/** @type {object} */ (body));

describe("a NUL character in a JSON body", () => {
  test.each([
    ["a login email", "/api/auth/login", { email: `a${NUL}@example.com`, password: "pw" }],
    [
      "a sign-up name",
      "/api/auth/signup",
      {
        email: "nul-signup@example.com",
        password: "Zq8!vLm#2pRt7wXy",
        profile: { ...PROFILE, firstName: `J${NUL}o` }
      }
    ],
    ["a key", "/api/auth/login", { [`em${NUL}ail`]: "a@example.com", password: "pw" }],
    [
      "a workout's notes",
      "/api/dashboard/workout-sessions",
      { date: "2026-12-20", duration: 30, notes: `n${NUL}` }
    ]
  ])("in %s answers 400 before the route", async (_label, path, body) => {
    const response = await post(path, body);

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(NUL_REFUSED_MESSAGE);
  });

  test("is refused ahead of the CSRF check", async () => {
    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: `a${NUL}@example.com`, password: "pw" });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe(NUL_REFUSED_MESSAGE);
  });
});

describe("an encoded NUL in the URL", () => {
  test.each([
    ["a workout id, without a session", "delete", "/api/dashboard/workouts/%00"],
    ["a plan id", "get", "/api/dashboard/plans/%00/swaps?exercise=Squat"],
    ["a query value", "get", "/api/mealdb/search?q=a%00"],
    ["a page path", "get", "/workout%00"]
  ])("in %s answers 400", async (_label, method, path) => {
    const response = await request(app)[/** @type {"get" | "delete"} */ (method)](path);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: NUL_REFUSED_MESSAGE });
  });
});

describe("a lone surrogate in a JSON body", () => {
  // Postgres refuses a lone surrogate's escape in a json column, so one that
  // reached a profile answered 500. The parsed body holds U+FFFD in its place;
  // sign-up's refusal of an unknown day quotes the day it received, before
  // any query runs.
  test("reaches the route as U+FFFD", async () => {
    const response = await post("/api/auth/signup", {
      email: "surrogate-signup@example.com",
      password: "Zq8!vLm#2pRt7wXy",
      profile: { ...PROFILE, trainingDays: [`Monday${HIGH}`] }
    });

    expect(response.status).toBe(400);
    expect(response.body.error).toContain(`received 'Monday${REPLACEMENT}'`);
  });
});

describe("a request without NUL", () => {
  test("still reaches routing", async () => {
    const response = await post("/api/does-not-exist", { notes: "\\u0000 written as text" });

    expect(response.status).toBe(404);
  });

  test("with an encoded percent sign before 00 still reaches routing", async () => {
    const response = await request(app).get("/api/does-not-exist?q=%2500");

    expect(response.status).toBe(404);
  });
});
