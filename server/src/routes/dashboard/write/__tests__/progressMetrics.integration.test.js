import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import request from "supertest";
import { app } from "../../../../index.js";
import { prisma } from "../../../../db/prisma.js";
import { getCsrf } from "../../../../__tests__/csrf.js";
import { signUp } from "../../../../__tests__/signUp.js";

// Pins POST /api/dashboard/progress-metrics against real Postgres: the
// response and what ends up in the database, an update in place for a resent
// id, the validation, and that each user sees only their own metrics. It
// asserts observable behaviour only, not how the repository writes the row.

// The profile this file's accounts sign up with; its assertions are written against it.
const PROFILE = {
  firstName: "Sam",
  lastName: "Rivera",
  age: 31,
  heightCm: 175,
  weightKg: 72,
  sex: "Female",
  activity: "Moderate"
};

/**
 * @param {ReturnType<typeof request.agent>} agent
 * @param {string} csrfToken
 * @param {object} body
 */
const postMetric = (agent, csrfToken, body) =>
  agent.post("/api/dashboard/progress-metrics").set("X-CSRF-Token", csrfToken).send(body);

describe("POST /api/dashboard/progress-metrics", () => {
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
    csrfToken = await signUp(agent, "progress-metrics@example.com", PROFILE);
  });

  test("stores a metric and echoes it back alongside the dashboard", async () => {
    const response = await postMetric(agent, csrfToken, {
      date: "2026-04-01",
      weightLb: 168.5,
      bodyFatPct: 19.2,
      waistCm: 81,
      restingHr: 54,
      notes: "morning"
    });

    expect(response.status).toBe(200);
    expect(response.body.progressMetric).toMatchObject({
      date: "2026-04-01",
      weightLb: 168.5,
      bodyFatPct: 19.2,
      waistCm: 81,
      restingHr: 54,
      notes: "morning"
    });
    expect(response.body.dashboard).toBeTruthy();

    const rows = await prisma.progressMetric.findMany();
    expect(rows).toHaveLength(1);
    // Decimal columns must come back as numbers, not Prisma Decimal objects.
    expect(Number(rows[0].weightLb)).toBe(168.5);
  });

  test("returns the new metric in the dashboard payload", async () => {
    const response = await postMetric(agent, csrfToken, {
      date: "2026-04-02",
      weightLb: 170
    });

    const metrics = response.body.dashboard?.progressMetrics || [];
    expect(metrics.some((/** @type {{ date: string }} */ m) => m.date === "2026-04-02")).toBe(true);
  });

  test("updates in place when the same id is sent twice", async () => {
    const first = await postMetric(agent, csrfToken, {
      id: "metric-fixed-1",
      date: "2026-04-03",
      weightLb: 180
    });
    expect(first.status).toBe(200);

    const second = await postMetric(agent, csrfToken, {
      id: "metric-fixed-1",
      date: "2026-04-03",
      weightLb: 175
    });
    expect(second.status).toBe(200);

    const rows = await prisma.progressMetric.findMany();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].weightLb)).toBe(175);
  });

  // A resent id keeps the time it was first logged, as a workout keeps its
  // createdAt, so a retry does not move it to the top of the list.
  test("keeps the first logged time when the same id is sent again", async () => {
    const metric = { id: "metric-replayed", date: "2026-04-03", weightLb: 180 };
    await postMetric(agent, csrfToken, metric);
    const firstLogged = new Date("2026-04-03T08:00:00.000Z");
    await prisma.progressMetric.updateMany({ data: { loggedAt: firstLogged } });

    const replay = await postMetric(agent, csrfToken, metric);

    expect(replay.status).toBe(200);
    const rows = await prisma.progressMetric.findMany();
    expect(rows.map((row) => row.loggedAt.toISOString())).toEqual([firstLogged.toISOString()]);
  });

  test("creates separate rows for distinct ids", async () => {
    await postMetric(agent, csrfToken, { id: "m-a", date: "2026-04-04", weightLb: 180 });
    await postMetric(agent, csrfToken, { id: "m-b", date: "2026-04-05", weightLb: 181 });

    expect(await prisma.progressMetric.count()).toBe(2);
  });

  test("rejects a request with no date", async () => {
    const response = await postMetric(agent, csrfToken, { weightLb: 170 });

    expect(response.status).toBe(400);
    expect(await prisma.progressMetric.count()).toBe(0);
  });

  // A malformed date once reached the insert as an Invalid Date and answered
  // 500, with the metric's values in the error's message.
  test.each(["hello", "2026-02-30", "0000-01-01"])(
    "rejects the date %j with a 400 and saves nothing",
    async (date) => {
      const response = await postMetric(agent, csrfToken, { date, weightLb: 181.4 });

      expect(response.status).toBe(400);
      expect(response.body.error).toMatch(/^date: /);
      expect(await prisma.progressMetric.count()).toBe(0);
    }
  );

  test("rejects a request carrying a date but no actual metric", async () => {
    const response = await postMetric(agent, csrfToken, { date: "2026-04-06" });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/at least one metric/i);
    expect(await prisma.progressMetric.count()).toBe(0);
  });

  test("stores partial submissions, leaving absent fields null", async () => {
    const response = await postMetric(agent, csrfToken, {
      date: "2026-04-07",
      restingHr: 58
    });

    expect(response.status).toBe(200);
    const [row] = await prisma.progressMetric.findMany();
    expect(row.restingHr).toBe(58);
    expect(row.weightLb).toBeNull();
    expect(row.bodyFatPct).toBeNull();
    expect(row.waistCm).toBeNull();
  });

  test("requires authentication", async () => {
    const anon = request.agent(app);
    const anonCsrf = await getCsrf(anon);

    const response = await anon
      .post("/api/dashboard/progress-metrics")
      .set("X-CSRF-Token", anonCsrf)
      .send({ date: "2026-04-08", weightLb: 170 });

    expect(response.status).toBe(401);
  });

  test("scopes metrics to the signed-in user", async () => {
    await postMetric(agent, csrfToken, { date: "2026-04-09", weightLb: 170 });

    const other = request.agent(app);
    const otherCsrf = await signUp(other, "progress-other@example.com", PROFILE);
    const response = await other
      .get("/api/dashboard/progress-metrics")
      .set("X-CSRF-Token", otherCsrf);

    expect(response.status).toBe(200);
    expect(response.body.progressMetrics).toEqual([]);
  });
});
