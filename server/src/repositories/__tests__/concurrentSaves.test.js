import { afterAll, describe, expect, test } from "vitest";
import { prisma } from "../../db/prisma.js";
import { createWorkoutSessionRepository } from "../workoutSessionRepository.js";
import { createMealLogRepository } from "../mealLogRepository.js";
import { createProgressMetricRepository } from "../progressMetricRepository.js";
import { createSavedExerciseRepository } from "../savedExerciseRepository.js";

// The same entry saved twice at once, as two tabs replaying one outbox do,
// against real Postgres. Each save reads by the entry's id and then writes, so
// the race is staged: both reads are held until both have run, both find no
// row, and both insert. The per-user unique index refuses the second row, and
// that save runs again, finds the first's row, and updates it.

const createdUsers = /** @type {string[]} */ ([]);

/** @param {string} label */
const createUser = async (label) => {
  const email = `race-${label}-${Date.now()}@example.com`;
  const user = await prisma.appUser.create({
    data: { email, passwordHash: "x", legacyUserId: email }
  });
  createdUsers.push(user.id);
  return user.id;
};

afterAll(async () => {
  await prisma.appUser.deleteMany({ where: { id: { in: createdUsers } } });
});

/**
 * `client` with `model`'s lookups by legacyId held until two have run, so two
 * saves both read before either writes. A transaction's client is held alike.
 * Every other member is the client's own, bound to it.
 * @param {any} client
 * @param {string} model
 * @returns {any}
 */
const holdingLookups = (client, model) => {
  let lookups = 0;
  /** @type {() => void} */
  let release = () => {};
  const released = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  /**
   * @param {any} target
   * @param {PropertyKey} key
   */
  const own = (target, key) => {
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  };
  /** @param {any} delegate */
  const holdDelegate = (delegate) =>
    new Proxy(delegate, {
      get: (target, key) =>
        key !== "findFirst"
          ? own(target, key)
          : async (/** @type {any} */ args) => {
              const found = await target.findFirst(args);
              if (args?.where?.legacyId !== undefined) {
                lookups += 1;
                if (lookups === 2) release();
                await released;
              }
              return found;
            }
    });
  /** @param {any} target */
  const hold = (target) =>
    new Proxy(target, {
      get: (inner, key) => {
        if (key === model) return holdDelegate(inner[model]);
        if (key === "$transaction") {
          return (/** @type {any} */ run, /** @type {any} */ options) =>
            inner.$transaction((/** @type {any} */ tx) => run(hold(tx)), options);
        }
        return own(inner, key);
      }
    });
  return hold(client);
};

/**
 * `client` with its raw queries held until two have run, inside a transaction
 * too. Every other member is the client's own, bound to it.
 * @param {any} client
 * @returns {any}
 */
const holdingRawLookups = (client) => {
  let lookups = 0;
  /** @type {() => void} */
  let release = () => {};
  const released = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  /** @param {any} target */
  const hold = (target) =>
    new Proxy(target, {
      get: (inner, key) => {
        if (key === "$queryRaw") {
          return async (/** @type {any[]} */ ...args) => {
            const found = await inner.$queryRaw(...args);
            lookups += 1;
            if (lookups === 2) release();
            await released;
            return found;
          };
        }
        if (key === "$transaction") {
          return (/** @type {any} */ run, /** @type {any} */ options) =>
            inner.$transaction((/** @type {any} */ tx) => run(hold(tx)), options);
        }
        const value = Reflect.get(inner, key);
        return typeof value === "function" ? value.bind(inner) : value;
      }
    });
  return hold(client);
};

describe("the same entry saved twice at once", () => {
  test("a workout is saved once, and both saves answer it", async () => {
    const userId = await createUser("workout");
    const { saveWorkoutSession } = createWorkoutSessionRepository({
      prisma: holdingLookups(prisma, "workoutSession")
    });
    /** @param {string} notes */
    const session = (notes) => ({ id: "race-workout", date: "2026-12-20", duration: 30, notes });

    const saved = await Promise.all([
      saveWorkoutSession({ userId, session: session("first") }),
      saveWorkoutSession({ userId, session: session("second") })
    ]);

    expect(saved.map((entry) => entry?.id)).toEqual(["race-workout", "race-workout"]);
    const rows = await prisma.workoutSession.findMany({
      where: { userId, legacyId: "race-workout" }
    });
    expect(rows).toHaveLength(1);
    expect(["first", "second"]).toContain(rows[0].notes);
  });

  test("a meal is saved once, and its day's calories count it once", async () => {
    const userId = await createUser("meal");
    const { saveMealLogWithDailySync } = createMealLogRepository({
      prisma: holdingLookups(prisma, "mealLog")
    });
    const mealLog = {
      id: "race-meal",
      date: "2026-12-20",
      mealType: "lunch",
      name: "Oats",
      calories: 300,
      proteinG: null,
      carbsG: null,
      fatG: null,
      notes: "",
      loggedAt: new Date().toISOString()
    };

    const saved = await Promise.all([
      saveMealLogWithDailySync({ userId, mealLog }),
      saveMealLogWithDailySync({ userId, mealLog })
    ]);

    expect(saved.map((entry) => entry?.id)).toEqual(["race-meal", "race-meal"]);
    expect(await prisma.mealLog.count({ where: { userId, legacyId: "race-meal" } })).toBe(1);
    const derived = await prisma.calorieEntry.findMany({ where: { userId } });
    expect(derived.map((entry) => entry.calories)).toEqual([300]);
  });

  test("a progress metric is saved once, and both saves answer it", async () => {
    const userId = await createUser("metric");
    const { saveProgressMetric } = createProgressMetricRepository({
      prisma: holdingLookups(prisma, "progressMetric")
    });
    /** @param {number} weightLb */
    const metric = (weightLb) => ({ id: "race-metric", date: "2026-12-20", weightLb });

    const saved = await Promise.all([
      saveProgressMetric({ userId, metric: metric(160) }),
      saveProgressMetric({ userId, metric: metric(161) })
    ]);

    expect(saved.map((entry) => entry?.id)).toEqual(["race-metric", "race-metric"]);
    const rows = await prisma.progressMetric.findMany({
      where: { userId, legacyId: "race-metric" }
    });
    expect(rows).toHaveLength(1);
    expect([160, 161]).toContain(Number(rows[0].weightLb));
  });

  // A saved exercise is looked up by raw SQL inside its transaction, so the
  // held call is `$queryRaw`. The two saves carry different entry ids, as a
  // double tap does, and match only by the exercise's id and name.
  test("a saved exercise is saved once, and both saves answer it", async () => {
    const userId = await createUser("saved");
    const { saveExercise } = createSavedExerciseRepository({ prisma: holdingRawLookups(prisma) });
    /** @param {string} id */
    const entry = (id) => ({ id, exerciseId: 4321, name: "Race row" });

    const saved = await Promise.all([
      saveExercise({ userId, entry: entry("race-a") }),
      saveExercise({ userId, entry: entry("race-b") })
    ]);

    expect(saved.map((row) => row?.exerciseId)).toEqual([4321, 4321]);
    const rows = await prisma.savedExercise.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(["race-a", "race-b"]).toContain(rows[0].legacyId);
  });

  // Without an exercise id only the name's index can refuse the second row.
  test("a saved exercise without an id is saved once by its name", async () => {
    const userId = await createUser("saved-name");
    const { saveExercise } = createSavedExerciseRepository({ prisma: holdingRawLookups(prisma) });

    const saved = await Promise.all([
      saveExercise({ userId, entry: { id: "name-a", exerciseId: null, name: "Race plank" } }),
      saveExercise({ userId, entry: { id: "name-b", exerciseId: null, name: "race plank" } })
    ]);

    expect(saved.map((row) => row?.name.toLowerCase())).toEqual(["race plank", "race plank"]);
    expect(await prisma.savedExercise.count({ where: { userId } })).toBe(1);
  });
});
