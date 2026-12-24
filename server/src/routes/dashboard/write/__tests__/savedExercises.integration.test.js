import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import request from "supertest";
import { app } from "../../../../index.js";
import { prisma } from "../../../../db/prisma.js";
import { getCsrf } from "../../../../__tests__/csrf.js";
import { signUp } from "../../../../__tests__/signUp.js";

// Pins the saved-exercise routes against real Postgres: saving, the two-way
// deduplication savedExerciseRepository does (by external exercise id, or by
// name compared case-insensitively), removal by id, and that one user cannot
// remove another's.

// The profile this file's accounts sign up with; its assertions are written against it.
const PROFILE = {
  firstName: "Kit",
  lastName: "Moore",
  age: 27,
  heightCm: 168,
  weightKg: 62,
  sex: "Prefer not to say",
  activity: "High"
};

/**
 * @param {ReturnType<typeof request.agent>} agent
 * @param {string} csrfToken
 * @param {object} body
 */
const save = (agent, csrfToken, body) =>
  agent.post("/api/dashboard/saved-exercises").set("X-CSRF-Token", csrfToken).send(body);

/**
 * @param {ReturnType<typeof request.agent>} agent
 * @param {string} csrfToken
 * @param {string} id
 */
const remove = (agent, csrfToken, id) =>
  agent.delete(`/api/dashboard/saved-exercises/${id}`).set("X-CSRF-Token", csrfToken);

describe("saved exercise routes", () => {
  /** @type {ReturnType<typeof request.agent>} */
  let agent;
  /** @type {string} */
  let csrfToken;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.appUser.deleteMany({});
    agent = request.agent(app);
    csrfToken = await signUp(agent, "saved-exercises@example.com", PROFILE);
  });

  test("stores an exercise and echoes it back with the dashboard", async () => {
    const response = await save(agent, csrfToken, {
      exerciseId: 345,
      name: "Barbell Squat",
      category: "Legs",
      muscles: ["quads"],
      equipment: ["barbell"],
      reason: "compound"
    });

    expect(response.status).toBe(200);
    expect(response.body.savedExercise).toMatchObject({ name: "Barbell Squat" });

    const rows = await prisma.savedExercise.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].externalExerciseId).toBe(345);
    expect(rows[0].muscles).toEqual(["quads"]);
  });

  test("surfaces the exercise in the dashboard payload", async () => {
    const response = await save(agent, csrfToken, { name: "Deadlift" });
    const saved = response.body.dashboard?.savedExercises || [];
    expect(saved.some((/** @type {{ name: string }} */ row) => row.name === "Deadlift")).toBe(true);
  });

  test("deduplicates by external exercise id rather than inserting again", async () => {
    await save(agent, csrfToken, { exerciseId: 99, name: "Row", reason: "first" });
    await save(agent, csrfToken, { exerciseId: 99, name: "Row Variation", reason: "second" });

    const rows = await prisma.savedExercise.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].reason).toBe("second");
  });

  test("deduplicates by name regardless of case", async () => {
    await save(agent, csrfToken, { name: "Bench Press", reason: "first" });
    await save(agent, csrfToken, { name: "bench press", reason: "second" });

    const rows = await prisma.savedExercise.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].reason).toBe("second");
  });

  test("keeps genuinely distinct exercises apart", async () => {
    await save(agent, csrfToken, { exerciseId: 1, name: "Squat" });
    await save(agent, csrfToken, { exerciseId: 2, name: "Lunge" });

    expect(await prisma.savedExercise.count()).toBe(2);
  });

  // An id that matches one saved exercise and a name that matches another: the
  // one with the id is kept and takes the name, and the other is removed, so
  // the save neither collides with the name's row nor adds a second copy.
  test("merges an exercise whose id is one entry's and whose name is another's", async () => {
    await save(agent, csrfToken, { id: "s-squats", exerciseId: 111, name: "Squats" });
    await save(agent, csrfToken, { id: "s-front", exerciseId: 222, name: "Front squat" });

    const response = await save(agent, csrfToken, { id: "s-new", exerciseId: 222, name: "squats" });

    expect(response.status).toBe(200);
    expect(response.body.savedExercise).toMatchObject({
      id: "s-new",
      exerciseId: 222,
      name: "squats"
    });
    const rows = await prisma.savedExercise.findMany();
    expect(rows.map((row) => [row.legacyId, row.externalExerciseId, row.name])).toEqual([
      ["s-new", 222, "squats"]
    ]);
  });

  test("answers the same crossed save again", async () => {
    await save(agent, csrfToken, { exerciseId: 111, name: "Squats" });
    await save(agent, csrfToken, { exerciseId: 222, name: "Front squat" });
    await save(agent, csrfToken, { exerciseId: 222, name: "squats" });

    const response = await save(agent, csrfToken, { exerciseId: 222, name: "squats" });

    expect(response.status).toBe(200);
    expect(await prisma.savedExercise.count()).toBe(1);
  });

  test.each([1.5, 0, 10000001])("refuses the exercise id %s with a 400", async (exerciseId) => {
    const response = await save(agent, csrfToken, { exerciseId, name: "Plank" });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/^exerciseId: /);
    expect(await prisma.savedExercise.count()).toBe(0);
  });

  test("rejects an exercise with no name", async () => {
    const response = await save(agent, csrfToken, { exerciseId: 7 });

    expect(response.status).toBe(400);
    expect(await prisma.savedExercise.count()).toBe(0);
  });

  test("removes a saved exercise by id", async () => {
    const saved = await save(agent, csrfToken, { name: "Pull Up" });
    const id = saved.body.savedExercise.id;

    const response = await remove(agent, csrfToken, id);

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(await prisma.savedExercise.count()).toBe(0);
  });

  test("removing an unknown id succeeds without deleting anything", async () => {
    await save(agent, csrfToken, { name: "Plank" });

    const response = await remove(agent, csrfToken, "does-not-exist");

    expect(response.status).toBe(200);
    expect(await prisma.savedExercise.count()).toBe(1);
  });

  test("both routes require authentication", async () => {
    const anon = request.agent(app);
    const anonCsrf = await getCsrf(anon);

    const post = await anon
      .post("/api/dashboard/saved-exercises")
      .set("X-CSRF-Token", anonCsrf)
      .send({ name: "Squat" });
    const del = await anon
      .delete("/api/dashboard/saved-exercises/whatever")
      .set("X-CSRF-Token", anonCsrf);

    expect(post.status).toBe(401);
    expect(del.status).toBe(401);
  });

  test("one user cannot delete another user's saved exercise", async () => {
    const saved = await save(agent, csrfToken, { name: "Hip Thrust" });
    const id = saved.body.savedExercise.id;

    const other = request.agent(app);
    const otherCsrf = await signUp(other, "saved-other@example.com", PROFILE);
    const response = await remove(other, otherCsrf, id);

    expect(response.status).toBe(200);
    // The owner's row survives: the delete is scoped to the caller.
    expect(await prisma.savedExercise.count()).toBe(1);
  });
});
