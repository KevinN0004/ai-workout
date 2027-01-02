import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import request from "supertest";
import { app } from "../../../../index.js";
import { prisma } from "../../../../db/prisma.js";
import { getCsrf } from "../../../../__tests__/csrf.js";
import { signUp } from "../../../../__tests__/signUp.js";
import { createMealLogRepository } from "../../../../repositories/mealLogRepository.js";

// Pins POST /api/dashboard/meal-logs against real Postgres: each save writes
// the meal and, in the same transaction, keeps that day's derived calorie
// entry in step with the day's meals. A manual entry for the day suppresses
// it, it is clamped to its column's ceiling, and it goes when the day's
// meals carry no calories.

// The profile this file's accounts sign up with; its assertions are written against it.
const PROFILE = {
  firstName: "Robin",
  lastName: "Hale",
  age: 34,
  heightCm: 172,
  weightKg: 68,
  sex: "Non-binary",
  activity: "Light"
};

/**
 * @param {ReturnType<typeof request.agent>} agent
 * @param {string} csrfToken
 * @param {object} body
 */
const postMeal = (agent, csrfToken, body) =>
  agent.post("/api/dashboard/meal-logs").set("X-CSRF-Token", csrfToken).send(body);

describe("POST /api/dashboard/meal-logs", () => {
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
    csrfToken = await signUp(agent, "meal-logs@example.com", PROFILE);
  });

  test("stores a meal and echoes it back with the dashboard", async () => {
    const response = await postMeal(agent, csrfToken, {
      date: "2026-06-01",
      mealType: "lunch",
      name: "Rice bowl",
      calories: 700,
      proteinG: 35,
      carbsG: 90,
      fatG: 18,
      notes: "post-gym"
    });

    expect(response.status).toBe(200);
    expect(response.body.mealLog).toMatchObject({
      date: "2026-06-01",
      mealType: "lunch",
      name: "Rice bowl",
      calories: 700,
      notes: "post-gym"
    });

    // The response echoes the request's meal, so the row is what proves the
    // type was kept.
    const rows = await prisma.mealLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Rice bowl");
    expect(rows[0].mealType).toBe("lunch");
    expect(Number(rows[0].proteinG)).toBe(35);
  });

  test("returns the meal in the dashboard payload", async () => {
    const response = await postMeal(agent, csrfToken, {
      date: "2026-06-02",
      name: "Oats",
      calories: 350
    });

    const logs = response.body.dashboard?.mealLogs || [];
    expect(logs.some((/** @type {{ name: string }} */ m) => m.name === "Oats")).toBe(true);
  });

  test("updates in place when the same id is sent twice", async () => {
    await postMeal(agent, csrfToken, {
      id: "meal-fixed",
      date: "2026-06-03",
      name: "Toast",
      calories: 200
    });
    await postMeal(agent, csrfToken, {
      id: "meal-fixed",
      date: "2026-06-03",
      name: "Toast with jam",
      calories: 260
    });

    const rows = await prisma.mealLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Toast with jam");
    expect(rows[0].calories).toBe(260);
  });

  // A resent id is the outbox replaying a meal logged offline: it keeps the
  // time it was first logged, as a workout keeps its createdAt, so it does not
  // jump to the top of the list.
  test("keeps the first logged time when the same id is sent again", async () => {
    const meal = { id: "meal-replayed", date: "2026-06-03", name: "Toast", calories: 200 };
    await postMeal(agent, csrfToken, meal);
    const firstLogged = new Date("2026-06-03T08:00:00.000Z");
    await prisma.mealLog.updateMany({ data: { loggedAt: firstLogged } });

    const replay = await postMeal(agent, csrfToken, meal);

    expect(replay.status).toBe(200);
    const rows = await prisma.mealLog.findMany({ where: { legacyId: "meal-replayed" } });
    expect(rows.map((row) => row.loggedAt.toISOString())).toEqual([firstLogged.toISOString()]);
  });

  test("defaults mealType to other when none is supplied", async () => {
    await postMeal(agent, csrfToken, { date: "2026-06-04", name: "Snack", calories: 120 });

    const [row] = await prisma.mealLog.findMany();
    expect(row.mealType).toBe("other");
  });

  // A black coffee has no calories, which is not the same as none recorded.
  test("keeps a measured zero as zero", async () => {
    const zeroes = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
    const response = await postMeal(agent, csrfToken, {
      date: "2026-06-05",
      name: "Black coffee",
      ...zeroes
    });

    expect(response.status).toBe(200);
    expect(response.body.dashboard.mealLogs).toEqual([expect.objectContaining(zeroes)]);
  });

  test("accepts a meal with macros but no calories", async () => {
    const response = await postMeal(agent, csrfToken, {
      date: "2026-06-05",
      name: "Protein shake",
      proteinG: 30
    });

    expect(response.status).toBe(200);
    const [row] = await prisma.mealLog.findMany();
    expect(row.calories).toBeNull();
    expect(Number(row.proteinG)).toBe(30);
  });

  test("rejects a meal with no date", async () => {
    const response = await postMeal(agent, csrfToken, { name: "Lunch", calories: 500 });

    expect(response.status).toBe(400);
    expect(await prisma.mealLog.count()).toBe(0);
  });

  test("rejects a meal with no name", async () => {
    const response = await postMeal(agent, csrfToken, { date: "2026-06-06", calories: 500 });

    expect(response.status).toBe(400);
    expect(await prisma.mealLog.count()).toBe(0);
  });

  test("rejects a meal carrying neither calories nor any macro", async () => {
    const response = await postMeal(agent, csrfToken, { date: "2026-06-07", name: "Water" });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/calories or at least one macro/i);
    expect(await prisma.mealLog.count()).toBe(0);
  });

  // Meal logs feeding the calories view. The rules are taken from the Mongo
  // pipeline that was supposed to do this and never ran; see
  // docs/plans/2026-09-04-retiring-the-mongo-compat-shim.md.
  describe("derived calorie entries", () => {
    test("creates a meal_logs entry holding the day's total", async () => {
      const response = await postMeal(agent, csrfToken, {
        date: "2026-06-08",
        name: "Big dinner",
        calories: 900
      });

      expect(response.status).toBe(200);
      const [row] = await prisma.calorieEntry.findMany();
      expect(row.calories).toBe(900);
      expect(row.source).toBe("meal_logs");
      expect(row.legacyId).toBe("meal-logs-2026-06-08");

      const entries = response.body.dashboard?.calories || [];
      expect(
        entries.some((/** @type {{ calories: number }} */ entry) => entry.calories === 900)
      ).toBe(true);
    });

    test("updates the same entry as more meals are logged that day", async () => {
      await postMeal(agent, csrfToken, { date: "2026-06-09", name: "Breakfast", calories: 400 });
      await postMeal(agent, csrfToken, { date: "2026-06-09", name: "Lunch", calories: 650 });

      const rows = await prisma.calorieEntry.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0].calories).toBe(1050);
    });

    test("keeps separate entries for separate days", async () => {
      await postMeal(agent, csrfToken, { date: "2026-06-10", name: "A", calories: 300 });
      await postMeal(agent, csrfToken, { date: "2026-06-11", name: "B", calories: 500 });

      const rows = await prisma.calorieEntry.findMany({ orderBy: { calorieDate: "asc" } });
      expect(rows.map((row) => row.calories)).toEqual([300, 500]);
    });

    // A number the user typed themselves outranks one derived from meals.
    test("a manual entry for that day suppresses the derived one", async () => {
      await agent
        .post("/api/dashboard/calories")
        .set("X-CSRF-Token", csrfToken)
        .send({ date: "2026-06-12", calories: 2000 });

      await postMeal(agent, csrfToken, { date: "2026-06-12", name: "Snack", calories: 250 });

      const rows = await prisma.calorieEntry.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0].source).toBe("manual");
      expect(rows[0].calories).toBe(2000);
    });

    test("a manual entry on another day does not block the derived one", async () => {
      await agent
        .post("/api/dashboard/calories")
        .set("X-CSRF-Token", csrfToken)
        .send({ date: "2026-06-13", calories: 2000 });

      await postMeal(agent, csrfToken, { date: "2026-06-14", name: "Snack", calories: 250 });

      const rows = await prisma.calorieEntry.findMany({ orderBy: { calorieDate: "asc" } });
      expect(rows).toHaveLength(2);
      expect(rows[1].source).toBe("meal_logs");
    });

    // Macros-only meals total zero, and the original rules wrote nothing in
    // that case rather than a misleading 0-calorie day.
    test("writes nothing when the day's meals carry no calories", async () => {
      const response = await postMeal(agent, csrfToken, {
        date: "2026-06-15",
        name: "Protein shake",
        proteinG: 30
      });

      expect(response.status).toBe(200);
      expect(await prisma.calorieEntry.count()).toBe(0);
    });
  });

  // A single meal is bounded on its own, but calorie_entries bounds the day's derived
  // row separately (calorie_entries_calories_check), so a day's sum can overflow it.
  // The sync clamps the entry to that ceiling, so the route answers 200.
  describe("a day whose meals exceed the calorie_entries ceiling", () => {
    /**
     * @param {number} count
     */
    const logBigMeals = async (count) => {
      /** @type {import("supertest").Response | undefined} */
      let response;
      for (let i = 0; i < count; i += 1) {
        response = await postMeal(agent, csrfToken, {
          id: `big-${i}`,
          date: "2026-06-16",
          name: `Feast ${i}`,
          calories: 4000
        });
      }
      // Each caller logs at least one meal, so the loop sets it.
      return /** @type {import("supertest").Response} */ (response);
    };

    test("clamps the derived entry to the column ceiling and keeps every meal", async () => {
      const response = await logBigMeals(3);

      expect(response.status).toBe(200);
      expect(await prisma.mealLog.count()).toBe(3);
      expect(response.body.dashboard.mealLogs).toHaveLength(3);
      const rows = await prisma.calorieEntry.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0].calories).toBe(10000);
    });

    test("a retry of the same meal id does not add a meal", async () => {
      await logBigMeals(3);
      const retry = await postMeal(agent, csrfToken, {
        id: "big-2",
        date: "2026-06-16",
        name: "Feast 2",
        calories: 4000
      });

      expect(retry.status).toBe(200);
      expect(await prisma.mealLog.count()).toBe(3);
    });
  });

  test("a failing derived-entry write rolls the meal back", async () => {
    const [user] = await prisma.appUser.findMany({ select: { id: true } });
    // Real delegates everywhere except the derived write, which throws. Both the
    // root client and the transaction client are built this way, so the sync fails
    // on the same error whether or not it runs inside the transaction; only the
    // transaction decides whether the meal survives.
    /**
     * @param {import("@prisma/client").Prisma.TransactionClient} client
     */
    const failingOver = (client) =>
      /** @satisfies {{ [K in keyof import("@prisma/client").PrismaClient]?: unknown }} */ ({
        appUser: client.appUser,
        mealLog: client.mealLog,
        // The save's own arguments, passed on as it gave them.
        $queryRaw: (/** @type {unknown[]} */ ...args) =>
          client.$queryRaw(.../** @type {Parameters<typeof client.$queryRaw>} */ (args)),
        calorieEntry: {
          findFirst: (
            /** @type {import("@prisma/client").Prisma.CalorieEntryFindFirstArgs} */ args
          ) => client.calorieEntry.findFirst(args),
          create: () => Promise.reject(new Error("derived write failed")),
          update: () => Promise.reject(new Error("derived write failed")),
          upsert: () => Promise.reject(new Error("derived write failed"))
        }
      });
    const failingPrisma =
      /** @satisfies {{ [K in keyof import("@prisma/client").PrismaClient]?: unknown }} */ ({
        ...failingOver(prisma),
        $transaction: (
          /** @type {(client: ReturnType<typeof failingOver>) => Promise<unknown>} */ callback
        ) => prisma.$transaction((tx) => callback(failingOver(tx)))
      });
    // The failing client holds the delegates the save uses, so it is cast through
    // unknown; each meal below holds only the fields the save reads.
    const { saveMealLogWithDailySync } = createMealLogRepository({
      prisma: /** @type {import("@prisma/client").PrismaClient} */ (
        /** @type {unknown} */ (failingPrisma)
      )
    });

    await expect(
      saveMealLogWithDailySync({
        userId: user.id,
        mealLog:
          /** @type {import("../../../../repositories/mealLogRepository.js").MealLogEntry} */ ({
            id: "rollback-1",
            date: "2026-06-17",
            name: "Lost",
            calories: 500
          })
      })
    ).rejects.toThrow("derived write failed");

    expect(await prisma.mealLog.count()).toBe(0);
  });

  test("editing the only calorie meal to macros only removes the derived entry", async () => {
    const first = await postMeal(agent, csrfToken, {
      id: "zero-1",
      date: "2026-06-19",
      name: "Shake",
      calories: 300
    });
    expect(first.status).toBe(200);
    expect(await prisma.calorieEntry.count()).toBe(1);

    const edit = await postMeal(agent, csrfToken, {
      id: "zero-1",
      date: "2026-06-19",
      name: "Shake",
      proteinG: 30
    });

    expect(edit.status).toBe(200);
    expect(await prisma.mealLog.count()).toBe(1);
    expect(await prisma.calorieEntry.count()).toBe(0);
  });

  // Two meals saved at once for the same day. Each save sums the day's meals
  // in its own transaction, and neither can see the other's uncommitted meal,
  // so without a lock each derives the day's entry from its own meal alone:
  // the second write either collides with the first's entry (a unique
  // violation, and its meal rolled back) or overwrites it with a total that
  // leaves the first meal out. The barrier holds each save after its sum until
  // the other has summed too, or 300 ms have passed, which makes that
  // interleaving certain rather than lucky.
  test("two meals saved at once for the same day both count", async () => {
    const [user] = await prisma.appUser.findMany({ select: { id: true } });
    let arrived = 0;
    /** @type {(value?: unknown) => void} */
    let releaseAll;
    const allArrived = new Promise((resolve) => {
      releaseAll = resolve;
    });
    const meet = async () => {
      arrived += 1;
      if (arrived >= 2) releaseAll();
      await Promise.race([allArrived, new Promise((resolve) => setTimeout(resolve, 300))]);
    };
    // The transaction client, with mealLog.aggregate waiting at the barrier
    // once its sum is read. Everything else is the real client.
    /**
     * @param {import("@prisma/client").Prisma.TransactionClient} tx
     */
    const pausingAfterSum = (tx) =>
      new Proxy(tx, {
        get(target, prop) {
          if (prop === "mealLog") {
            return {
              ...target.mealLog,
              findFirst: (
                /** @type {import("@prisma/client").Prisma.MealLogFindFirstArgs} */ args
              ) => target.mealLog.findFirst(args),
              create: (/** @type {import("@prisma/client").Prisma.MealLogCreateArgs} */ args) =>
                target.mealLog.create(args),
              update: (/** @type {import("@prisma/client").Prisma.MealLogUpdateArgs} */ args) =>
                target.mealLog.update(args),
              aggregate: async (
                /** @type {import("@prisma/client").Prisma.MealLogAggregateArgs} */ args
              ) => {
                const sum = await target.mealLog.aggregate(args);
                await meet();
                return sum;
              }
            };
          }
          const value = Reflect.get(target, prop);
          return typeof value === "function" ? value.bind(target) : value;
        }
      });
    const racingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return (
            /** @type {(tx: import("@prisma/client").Prisma.TransactionClient) => Promise<unknown>} */ callback
          ) => target.$transaction((tx) => callback(pausingAfterSum(tx)));
        }
        return Reflect.get(target, prop);
      }
    });
    const { saveMealLogWithDailySync } = createMealLogRepository({ prisma: racingPrisma });

    const results = await Promise.allSettled([
      saveMealLogWithDailySync({
        userId: user.id,
        mealLog:
          /** @type {import("../../../../repositories/mealLogRepository.js").MealLogEntry} */ ({
            id: "race-1",
            date: "2026-06-21",
            name: "Oats",
            calories: 400
          })
      }),
      saveMealLogWithDailySync({
        userId: user.id,
        mealLog:
          /** @type {import("../../../../repositories/mealLogRepository.js").MealLogEntry} */ ({
            id: "race-2",
            date: "2026-06-21",
            name: "Soup",
            calories: 300
          })
      })
    ]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await prisma.mealLog.count()).toBe(2);
    const entries = await prisma.calorieEntry.findMany({ select: { calories: true } });
    expect(entries).toEqual([{ calories: 700 }]);
  });

  test("saveMealLogWithDailySync returns null for an unknown user", async () => {
    const { saveMealLogWithDailySync } = createMealLogRepository({ prisma });
    const result = await saveMealLogWithDailySync({
      userId: "00000000-0000-4000-8000-000000000000",
      mealLog:
        /** @type {import("../../../../repositories/mealLogRepository.js").MealLogEntry} */ ({
          date: "2026-06-18",
          name: "Ghost",
          calories: 100
        })
    });
    expect(result).toBeNull();
  });

  test("requires authentication", async () => {
    const anon = request.agent(app);
    const anonCsrf = await getCsrf(anon);

    const response = await anon
      .post("/api/dashboard/meal-logs")
      .set("X-CSRF-Token", anonCsrf)
      .send({ date: "2026-06-09", name: "Lunch", calories: 500 });

    expect(response.status).toBe(401);
  });

  test("scopes meals to the signed-in user", async () => {
    await postMeal(agent, csrfToken, { date: "2026-06-10", name: "Mine", calories: 400 });

    const other = request.agent(app);
    const otherCsrf = await signUp(other, "meal-other@example.com", PROFILE);
    const response = await other.get("/api/dashboard/meal-logs").set("X-CSRF-Token", otherCsrf);

    expect(response.status).toBe(200);
    expect(response.body.mealLogs).toEqual([]);
  });
});
