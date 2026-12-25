import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "../../db/prisma.js";
import { createUserReadRepository, mapUser } from "../userReadRepository.js";
import { createProgressMetricRepository } from "../progressMetricRepository.js";
import { createDashboardCollectionRepository } from "../dashboardCollectionRepository.js";
import { createSavedExerciseRepository } from "../savedExerciseRepository.js";
import { createUserRepository } from "../userRepository.js";
import { createGeneratedPlanRepository } from "../generatedPlanRepository.js";
import { createWorkoutSessionRepository } from "../workoutSessionRepository.js";
import { createMealLogRepository } from "../mealLogRepository.js";

const { findUserWithDashboard, findUserRow, findUserRowByEmail, createUserWithDashboard } =
  createUserReadRepository({ prisma });
const { saveWorkoutSession } = createWorkoutSessionRepository({ prisma });
const { saveMealLog, sumCaloriesForDate } = createMealLogRepository({ prisma });
const { saveProgressMetric } = createProgressMetricRepository({ prisma });
const { loadCollectionPage } = createDashboardCollectionRepository({ prisma });
const { saveExercise, removeExercise } = createSavedExerciseRepository({ prisma });
const { updateProfile, updateGoals, updatePasswordHash, saveCalorieEntry } = createUserRepository({
  prisma
});
const { saveGeneratedPlan } = createGeneratedPlanRepository({ prisma });

// Each read below follows the write that creates its row, so its result is cast
// to the row. mapUser's fixtures hold only the columns it reads, and
// loadCollectionPage returns its entries as object, so a test reading their
// fields casts them to the collection's entry.
/** @typedef {NonNullable<ReturnType<typeof mapUser>>} LoadedUser */
/** @typedef {NonNullable<Awaited<ReturnType<typeof findUserRow>>>} UserRow */
/** @typedef {import("@prisma/client").AppUser} AppUser */
/** @typedef {ReturnType<typeof import("../workoutSessionRepository.js").mapWorkoutSession>} SessionEntry */
/** @typedef {ReturnType<typeof import("../progressMetricRepository.js").mapProgressMetric>} MetricEntry */

/**
 * @param {Record<string, any>} [overrides]
 */
const baseUserDoc = (overrides = {}) => ({
  userId: overrides.userId ?? crypto.randomUUID(),
  email: overrides.email ?? `shim-${crypto.randomUUID().slice(0, 8)}@example.com`,
  salt: "",
  hash: "$argon2id$v=19$m=65536,t=3,p=4$placeholder",
  passwordAlgo: "argon2id",
  ...overrides
});

beforeEach(async () => {
  await prisma.appUser.deleteMany({});
});

afterAll(async () => {
  await prisma.appUser.deleteMany({});
});

describe("userReadRepository", () => {
  // Imports have no sets and are dated by when they came in, so 500 of them must
  // not push an older workout logged in the app out of the dashboard.
  test("imports never push app workouts out of the dashboard", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    const user = await prisma.appUser.findFirstOrThrow({ where: { email: doc.email } });
    await prisma.workoutSession.create({
      data: {
        userId: user.id,
        workoutDate: new Date("2026-01-05T00:00:00Z"),
        focus: "Lower A",
        createdAt: new Date("2026-01-05T18:00:00Z")
      }
    });
    await prisma.workoutSession.createMany({
      data: Array.from({ length: 500 }, (_, index) => ({
        userId: user.id,
        source: "strava",
        externalId: String(10000 + index),
        sport: "Run",
        focus: "Run",
        workoutDate: new Date("2026-02-01T00:00:00Z")
      }))
    });

    const found = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    const sessions = found.dashboard.workoutSessions;

    expect(sessions).toHaveLength(501);
    expect(sessions.some((session) => session.focus === "Lower A")).toBe(true);
  });

  // The merged list reads newest first by createdAt, and equal times fall back to
  // the newer id first.
  test("app workouts and imports merge newest first, ties by id", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    const user = await prisma.appUser.findFirstOrThrow({ where: { email: doc.email } });
    const tied = new Date("2026-03-01T10:00:00Z");
    /** @param {number} n */
    const idFor = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    await prisma.workoutSession.createMany({
      data: [
        {
          id: idFor(1),
          userId: user.id,
          focus: "Old app",
          createdAt: new Date("2026-02-01T00:00:00Z")
        },
        { id: idFor(2), userId: user.id, focus: "Tie low", createdAt: tied },
        { id: idFor(3), userId: user.id, focus: "Tie mid", createdAt: tied },
        { id: idFor(4), userId: user.id, focus: "Tie high", createdAt: tied },
        {
          id: idFor(6),
          userId: user.id,
          source: "strava",
          externalId: "20002",
          sport: "Run",
          focus: "Tie import",
          createdAt: tied
        },
        {
          id: idFor(5),
          userId: user.id,
          source: "strava",
          externalId: "20001",
          sport: "Run",
          focus: "Newest import",
          createdAt: new Date("2026-04-01T00:00:00Z")
        }
      ]
    });

    const found = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));

    expect(found.dashboard.workoutSessions.map((session) => session.focus)).toEqual([
      "Newest import",
      "Tie import",
      "Tie high",
      "Tie mid",
      "Tie low",
      "Old app"
    ]);
  });

  test("create round-trips through findOne by userId", async () => {
    const doc = baseUserDoc({ profile: { firstName: "Ada" } });
    const created = /** @type {LoadedUser} */ (await createUserWithDashboard(doc));

    expect(created.userId).toBe(doc.userId);
    expect(created.email).toBe(doc.email);
    expect(created.profile).toEqual({ firstName: "Ada" });
    expect(created.dashboard.workoutSessions).toEqual([]);

    const found = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(found.userId).toBe(doc.userId);
    expect(found.hash).toBe(doc.hash);
  });

  test("findOne by email is case-insensitive", async () => {
    const doc = baseUserDoc({ email: "Mixed.Case@Example.com" });
    await createUserWithDashboard(doc);

    const found = /** @type {UserRow} */ (await findUserRowByEmail("mixed.case@example.com"));
    expect(found).not.toBeNull();
    expect(found.email).toBe("mixed.case@example.com");
  });

  // An email is an address, not a pattern: `%` and `_` in it match only
  // themselves, or a sign-in finds someone else's account.
  test.each(["%", "first%@example.com", "%@example.com", "firstxlast@example.co_"])(
    "findOne by email reads %s literally",
    async (probe) => {
      await createUserWithDashboard(baseUserDoc({ email: "firstxlast@example.com" }));
      expect(await findUserRowByEmail(probe)).toBeNull();
    }
  );

  // An update moves a Postgres row, so a pattern match would then find the
  // look-alike first and lock the owner of first_last@ out.
  test("findOne by email finds its own row beside a look-alike, after an update", async () => {
    const owner = baseUserDoc({ email: "first_last@example.com" });
    await createUserWithDashboard(owner);
    await createUserWithDashboard(baseUserDoc({ email: "firstxlast@example.com" }));
    await updateProfile({ userId: owner.userId, profile: { firstName: "Moved" } });

    const found = /** @type {UserRow} */ (await findUserRowByEmail("first_last@example.com"));
    expect(found.email).toBe("first_last@example.com");
  });

  // The repository writes addresses lower-cased, but the unique index is on
  // lower(email), so a row stored in another case must still be found.
  test("findOne by email finds a row stored in mixed case", async () => {
    await prisma.appUser.create({ data: { email: "Stored.Mixed@Example.com", passwordHash: "x" } });
    const found = /** @type {UserRow} */ (await findUserRowByEmail("stored.mixed@example.com"));
    expect(found.email).toBe("Stored.Mixed@Example.com");
  });

  // Sign-up asks this lookup whether the address is taken.
  test("findOne by email leaves an unused underscore address free", async () => {
    await createUserWithDashboard(baseUserDoc({ email: "secondxlast@example.com" }));
    expect(await findUserRowByEmail("second_last@example.com")).toBeNull();
  });

  test("findOne returns null for unknown user and empty query", async () => {
    expect(await findUserWithDashboard(crypto.randomUUID())).toBeNull();
    expect(await findUserWithDashboard("")).toBeNull();
    expect(await findUserRow(crypto.randomUUID())).toBeNull();
    expect(await findUserRow("")).toBeNull();
    expect(await findUserRowByEmail("nobody@example.com")).toBeNull();
    expect(await findUserRowByEmail("")).toBeNull();
  });

  // The row lookups serve every signed-in request, so they read the user row
  // and nothing else: no dashboard key at all, which an empty one would hide.
  // Both id forms must resolve, because a session holds whichever one the
  // account had when it signed in (commit 19cc8ac).
  test("findUserRow resolves the UUID and the legacy id without the collections", async () => {
    const doc = baseUserDoc({ profile: { firstName: "Ada" } });
    await createUserWithDashboard(doc);
    await saveGeneratedPlan({ userId: doc.userId, entry: { goal: "Strength", plan: "squat" } });
    const pk = /** @type {AppUser} */ (
      await prisma.appUser.findFirst({ where: { legacyUserId: doc.userId } })
    ).id;

    for (const id of [doc.userId, pk]) {
      const found = /** @type {UserRow} */ (await findUserRow(id));
      expect(found.userId).toBe(doc.userId);
      expect(found.hash).toBe(doc.hash);
      expect(found.profile).toEqual({ firstName: "Ada" });
      expect(found).not.toHaveProperty("dashboard");
    }
    expect(await findUserRowByEmail(doc.email)).not.toHaveProperty("dashboard");
  });

  test("findUserRow reads passwordChangedAt exactly as the full load does", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    expect(/** @type {UserRow} */ (await findUserRow(doc.userId)).passwordChangedAt).toBeNull();

    await updatePasswordHash({
      userId: doc.userId,
      lastChangedAt: null,
      hash: "h2",
      stampPasswordChange: true
    });

    // The update above stamps the change, so the row holds its time.
    const changed = /** @type {string} */ (
      /** @type {UserRow} */ (await findUserRow(doc.userId)).passwordChangedAt
    );
    expect(Number.isFinite(Date.parse(changed))).toBe(true);
    expect(changed).toBe(
      /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId)).passwordChangedAt
    );
  });

  // Goals live in one JSON column, so a partial write must patch rather than
  // replace: the repository reads, merges and writes the column.
  test("updateGoals merges instead of replacing sibling keys", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);

    await updateGoals({ userId: doc.userId, goals: { calories: 2200 } });
    await updateGoals({ userId: doc.userId, goals: { protein: 160 } });

    const updated = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(updated.dashboard.goals).toEqual({ calories: 2200, protein: 160 });
  });

  test("updateGoals treats an empty patch as a no-op", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    await updateGoals({ userId: doc.userId, goals: { calories: 2200 } });

    expect(await updateGoals({ userId: doc.userId, goals: {} })).toBe(true);

    const updated = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(updated.dashboard.goals).toEqual({ calories: 2200 });
  });

  test("updateProfile replaces the profile it is given", async () => {
    const doc = baseUserDoc({ profile: { firstName: "Ada" } });
    await createUserWithDashboard(doc);

    expect(await updateProfile({ userId: doc.userId, profile: { firstName: "Grace" } })).toBe(true);

    const updated = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(updated.profile).toEqual({ firstName: "Grace" });
  });

  test("saveCalorieEntry upserts by id rather than duplicating", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);

    const entry = { id: "cal-1", date: "2026-03-02", calories: 1800, source: "manual" };
    await saveCalorieEntry({ userId: doc.userId, entry });
    await saveCalorieEntry({ userId: doc.userId, entry: { ...entry, calories: 2000 } });

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.calories).toHaveLength(1);
    expect(after.dashboard.calories[0].calories).toBe(2000);
  });

  test("saving a generated plan stores it and returns it newest first", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);

    await saveGeneratedPlan({ userId: doc.userId, entry: { id: "p-1", goal: "First", plan: "a" } });
    await saveGeneratedPlan({
      userId: doc.userId,
      entry: { id: "p-2", goal: "Second", plan: "b" }
    });

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.plans).toHaveLength(2);
    expect(after.dashboard.plans[0].goal).toBe("Second");
  });

  // The read caps plans by itself. Only the generate route prunes, after a save
  // (generatedPlanRepository.test.js), so rows put in directly, as here, stay,
  // and the read still returns just the newest 200.
  test("the 200 plan limit is applied on read, whatever is stored", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    const userPk = /** @type {AppUser} */ (
      await prisma.appUser.findFirst({ where: { legacyUserId: doc.userId } })
    ).id;

    await prisma.generatedPlan.createMany({
      data: Array.from({ length: 205 }, (_, index) => ({
        userId: userPk,
        legacyId: `p-${index}`,
        goal: `G${index}`,
        planText: `plan ${index}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index))
      }))
    });

    expect(await prisma.generatedPlan.count()).toBe(205);

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.plans).toHaveLength(200);
    expect(after.dashboard.plans[0].goal).toBe("G204");
  });

  test("user writes report a miss for an unknown user", async () => {
    const userId = crypto.randomUUID();
    expect(await updateProfile({ userId, profile: {} })).toBe(false);
    expect(await updateGoals({ userId, goals: { calories: 1 } })).toBe(false);
    expect(await saveCalorieEntry({ userId, entry: { calories: 1 } })).toBe(false);
    expect(await updatePasswordHash({ userId, lastChangedAt: null, hash: "x" })).toBeNull();
  });

  // This spans two repositories: savedExerciseRepository removes the row, and
  // userReadRepository's read of the user has to stop reporting it.
  test("removing a saved exercise clears it from the user's dashboard", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    const userPk = /** @type {AppUser} */ (
      await prisma.appUser.findFirst({ where: { legacyUserId: doc.userId } })
    ).id;
    await prisma.savedExercise.create({
      data: { userId: userPk, legacyId: "saved-1", name: "Squat" }
    });

    expect(await removeExercise({ userId: doc.userId, entryId: "saved-1" })).toBe(1);

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.savedExercises).toEqual([]);
  });

  test("saving an exercise twice by name updates rather than duplicating", async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);

    await saveExercise({ userId: doc.userId, entry: { name: "Squat", reason: "first" } });
    await saveExercise({ userId: doc.userId, entry: { name: "squat", reason: "second" } });

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.savedExercises).toHaveLength(1);
    expect(after.dashboard.savedExercises[0].reason).toBe("second");
  });

  // A name is compared as text, not as a pattern: `_` and `%` in it do not
  // make it a duplicate of another exercise, which it would then overwrite.
  test.each(["Push_up", "%"])("saving %s leaves a different saved name alone", async (name) => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);

    await saveExercise({ userId: doc.userId, entry: { name: "Push-up", reason: "first" } });
    await saveExercise({ userId: doc.userId, entry: { name, reason: "second" } });

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(doc.userId));
    expect(after.dashboard.savedExercises.map((entry) => entry.name).sort()).toEqual(
      [name, "Push-up"].sort()
    );
  });

  test("saving a name another user has saved leaves theirs alone", async () => {
    const first = baseUserDoc();
    const second = baseUserDoc();
    await createUserWithDashboard(first);
    await createUserWithDashboard(second);

    await saveExercise({ userId: first.userId, entry: { name: "Squat", exerciseId: 5 } });
    await saveExercise({ userId: second.userId, entry: { name: "Squat", exerciseId: 5 } });

    const after = /** @type {LoadedUser} */ (await findUserWithDashboard(first.userId));
    expect(after.dashboard.savedExercises).toHaveLength(1);
  });

  test("saved-exercise writes are no-ops for an unknown user", async () => {
    const userId = crypto.randomUUID();
    expect(await saveExercise({ userId, entry: { name: "Squat" } })).toBeNull();
    expect(await removeExercise({ userId, entryId: "whatever" })).toBe(0);
  });
});

// mapUser is the row -> API shape mapper at the heart of this file. These two
// exercise it directly rather than through Postgres, because the property
// under test -- an unset column reading back as null rather than "" -- is a
// mapping concern, not a storage one.
describe("passwordChangedAt", () => {
  test("is carried through as an ISO string when set", () => {
    const mapped = /** @type {LoadedUser} */ (
      mapUser(
        /** @type {AppUser} */ ({
          id: "00000000-0000-0000-0000-000000000001",
          email: "person@example.com",
          passwordHash: "$argon2id$hash",
          passwordAlgo: "argon2id",
          passwordChangedAt: new Date("2026-09-18T10:00:00.000Z"),
          profile: {},
          goals: {}
        })
      )
    );
    expect(mapped.passwordChangedAt).toBe("2026-09-18T10:00:00.000Z");
  });

  test("is null when the column has never been written", () => {
    const mapped = /** @type {LoadedUser} */ (
      mapUser(
        /** @type {AppUser} */ ({
          id: "00000000-0000-0000-0000-000000000001",
          email: "person@example.com",
          passwordHash: "$argon2id$hash",
          passwordAlgo: "argon2id",
          passwordChangedAt: null,
          profile: {},
          goals: {}
        })
      )
    );
    expect(mapped.passwordChangedAt).toBeNull();
  });
});

describe("dashboard collection repositories", () => {
  const seedUser = async () => {
    const doc = baseUserDoc();
    await createUserWithDashboard(doc);
    return doc.userId;
  };

  /**
   * @param {Parameters<typeof loadCollectionPage>[0]["collection"]} collection
   * @param {string} userId
   * @param {string} sortField
   * @param {number} [limit]
   * @param {number} [offset]
   */
  const page = (collection, userId, sortField, limit = 100, offset = 0) =>
    loadCollectionPage({ collection, userId, sortField, limit, offset });

  test("workout save creates then updates the same legacy id", async () => {
    const userId = await seedUser();

    const created = /** @type {SessionEntry} */ (
      await saveWorkoutSession({
        userId,
        session: { id: "w-1", date: "2026-03-02", focus: "Push", duration: 45, sets: 4, reps: 8 }
      })
    );
    expect(created.focus).toBe("Push");
    expect(created.date).toBe("2026-03-02");

    const updated = /** @type {SessionEntry} */ (
      await saveWorkoutSession({
        userId,
        session: { id: "w-1", date: "2026-03-02", focus: "Pull", duration: 50 }
      })
    );
    expect(updated.focus).toBe("Pull");
    expect((await page("workoutSessions", userId, "createdAt")).total).toBe(1);
  });

  test("collection page applies sort, offset and limit", async () => {
    const userId = await seedUser();
    for (const [index, focus] of ["A", "B", "C"].entries()) {
      await saveWorkoutSession({
        userId,
        session: {
          id: `w-${index}`,
          focus,
          date: "2026-03-02",
          createdAt: new Date(Date.UTC(2026, 2, 2, index)).toISOString()
        }
      });
    }

    const newestFirst = await page("workoutSessions", userId, "createdAt");
    expect(/** @type {SessionEntry[]} */ (newestFirst.items).map((row) => row.focus)).toEqual([
      "C",
      "B",
      "A"
    ]);

    const paged = await page("workoutSessions", userId, "createdAt", 1, 1);
    expect(/** @type {SessionEntry[]} */ (paged.items).map((row) => row.focus)).toEqual(["B"]);
    expect(paged.total).toBe(3);
  });

  // Regression for 19cc8ac: callers hold either the UUID primary key or the
  // legacy id, so both must resolve. Items and total must agree either way.
  test("items and total agree when the row has no legacy user id", async () => {
    const row = await prisma.appUser.create({
      data: {
        legacyUserId: null,
        email: `nolegacy-${crypto.randomUUID().slice(0, 8)}@example.com`,
        passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$placeholder"
      }
    });
    await prisma.workoutSession.create({ data: { userId: row.id, focus: "Legs" } });

    const result = await page("workoutSessions", row.id, "createdAt");

    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(result.total);
    expect(/** @type {SessionEntry[]} */ (result.items)[0].focus).toBe("Legs");
  });

  // loadCollectionPage breaks ties on the sort field by id, so paging over tied
  // timestamps cannot repeat or skip a row.
  test("pages tied timestamps without repeating or dropping a row", async () => {
    const userId = await seedUser();
    const tied = new Date(Date.UTC(2026, 2, 2)).toISOString();
    for (let index = 0; index < 6; index += 1) {
      await saveWorkoutSession({
        userId,
        session: { id: `t-${index}`, focus: `F${index}`, date: "2026-03-02", createdAt: tied }
      });
    }

    const seen = [];
    for (let offset = 0; offset < 6; offset += 2) {
      const result = await page("workoutSessions", userId, "createdAt", 2, offset);
      seen.push(.../** @type {SessionEntry[]} */ (result.items).map((row) => row.id));
    }

    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(6);
  });

  test("rejects an unknown collection rather than querying blindly", async () => {
    // A collection the read does not know, which it must refuse.
    await expect(
      page(/** @type {Parameters<typeof page>[0]} */ ("nonsense"), "whoever", "createdAt")
    ).rejects.toThrow(/Unknown dashboard collection/);
  });

  test("meal calorie total covers one date only", async () => {
    const userId = await seedUser();
    await saveMealLog({
      userId,
      mealLog: { id: "m-1", date: "2026-03-02", name: "Oats", calories: 400 }
    });
    await saveMealLog({
      userId,
      mealLog: { id: "m-2", date: "2026-03-02", name: "Chicken", calories: 650 }
    });
    await saveMealLog({
      userId,
      mealLog: { id: "m-3", date: "2026-03-03", name: "Rice", calories: 300 }
    });

    expect(await sumCaloriesForDate({ userId, date: "2026-03-02" })).toBe(1050);
    expect(await sumCaloriesForDate({ userId, date: "2026-03-03" })).toBe(300);
    expect(await sumCaloriesForDate({ userId, date: "2026-03-04" })).toBe(0);
    expect(await sumCaloriesForDate({ userId, date: "" })).toBe(0);
  });

  // Prisma's _sum returns null when no row carries a value, which is not the
  // same as a zero total. sumCaloriesForDate turns it into 0, because an empty
  // day's total is zero, not absent.
  test("meal calorie total is 0, not null, when no meal carries calories", async () => {
    const userId = await seedUser();
    await saveMealLog({
      userId,
      mealLog: { id: "m-macro", date: "2026-03-05", name: "Shake", proteinG: 30 }
    });

    expect(await sumCaloriesForDate({ userId, date: "2026-03-05" })).toBe(0);
  });

  test("meal calorie total is 0 for an unknown user", async () => {
    expect(await sumCaloriesForDate({ userId: crypto.randomUUID(), date: "2026-03-05" })).toBe(0);
  });

  test("progress metrics round-trip decimal columns as numbers", async () => {
    const userId = await seedUser();
    await saveProgressMetric({
      userId,
      metric: { id: "p-1", date: "2026-03-02", weightLb: 181.5, bodyFatPct: 17.25, restingHr: 54 }
    });

    const [metric] = /** @type {MetricEntry[]} */ (
      (await page("progressMetrics", userId, "loggedAt")).items
    );
    expect(metric.weightLb).toBe(181.5);
    expect(metric.bodyFatPct).toBe(17.25);
    expect(metric.restingHr).toBe(54);
  });

  test("writes are no-ops and reads are empty for an unknown user", async () => {
    const userId = crypto.randomUUID();
    expect(await saveWorkoutSession({ userId, session: { focus: "X" } })).toBeNull();

    const result = await page("workoutSessions", userId, "createdAt");
    expect(result.total).toBe(0);
    expect(result.items).toEqual([]);
  });
});
