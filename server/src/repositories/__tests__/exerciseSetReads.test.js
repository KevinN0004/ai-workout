import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { prisma } from "../../db/prisma.js";
import { createDashboardCollectionRepository } from "../dashboardCollectionRepository.js";
import { SET_READ_LIMIT } from "../exerciseSetReads.js";
import { createUserReadRepository } from "../userReadRepository.js";
import { createWorkoutSessionRepository } from "../workoutSessionRepository.js";

// One account may store far more sets than the server has memory to load at
// once, so each read of workouts with their sets stops at SET_READ_LIMIT. The
// account below holds a few full workouts more than that.

const { findUserWithDashboard } = createUserReadRepository({ prisma });
const { loadCollectionPage } = createDashboardCollectionRepository({ prisma });
const { listProgressionHistory } = createWorkoutSessionRepository({ prisma });

const FULL_WORKOUT = 18 * 20;
const WITH_SETS = Math.floor(SET_READ_LIMIT / FULL_WORKOUT);
const STORED = WITH_SETS + 3;

/** @typedef {{ exerciseSets: { name: string, sets: object[] }[] }} WithSets */

/** @type {string} */
let userId;

beforeAll(async () => {
  await prisma.appUser.deleteMany({});
  const user = await prisma.appUser.create({
    data: { email: "set-limit@example.com", passwordHash: "x", legacyUserId: "set-limit" }
  });
  userId = user.id;
  // Session 0 is the oldest.
  await prisma.workoutSession.createMany({
    data: Array.from({ length: STORED }, (_, index) => ({
      userId,
      focus: `Workout ${index}`,
      workoutDate: new Date("2026-12-01T00:00:00Z"),
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, index))
    }))
  });
  await prisma.$executeRaw`
    insert into exercise_sets (session_id, user_id, exercise_order, exercise_name, set_number, reps)
    select s.id, s.user_id, e, 'Exercise ' || e, n, 10
    from workout_sessions s, generate_series(0, 17) e, generate_series(1, 20) n
    where s.user_id = ${userId}::uuid`;
});

afterAll(async () => {
  await prisma.appUser.deleteMany({});
});

/** @param {WithSets} session */
const setCount = (session) =>
  session.exerciseSets.reduce((total, exercise) => total + exercise.sets.length, 0);

const READS = /** @type {[string, () => Promise<WithSets[]>][]} */ ([
  [
    "the full dashboard",
    async () => (await findUserWithDashboard(userId))?.dashboard.workoutSessions ?? []
  ],
  [
    "a page of workouts",
    async () =>
      (
        await loadCollectionPage({
          collection: "workoutSessions",
          userId,
          sortField: "createdAt",
          limit: 200,
          offset: 0
        })
      ).items
  ],
  ["progression's history", () => listProgressionHistory({ userId, since: "2026-11-01" })]
]);

describe("the limit on sets per read", () => {
  // A limit a regular lifter would meet is a bug: 500 workouts of 24 sets each.
  test("is above what 500 regular workouts hold", () => {
    expect(SET_READ_LIMIT).toBeGreaterThanOrEqual(500 * 24);
  });

  test.each(READS)(
    "%s lists every workout, with sets for the newest up to it",
    async (_name, read) => {
      const counts = (await read()).map(setCount);

      expect(counts).toEqual([
        ...Array.from({ length: WITH_SETS }, () => FULL_WORKOUT),
        ...Array.from({ length: STORED - WITH_SETS }, () => 0)
      ]);
    }
  );

  test("sets read back in exercise and set order", async () => {
    const [newest] = await READS[0][1]();

    expect(newest.exerciseSets.map((exercise) => exercise.name)).toEqual(
      Array.from({ length: 18 }, (_, index) => `Exercise ${index}`)
    );
  });
});
