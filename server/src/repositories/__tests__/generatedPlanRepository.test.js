import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { prisma } from "../../db/prisma.js";
import { buildPlanPayload } from "../../services/planning/planPayloadService.js";
import {
  createGeneratedPlanRepository,
  GENERATED_PLAN_LIMIT,
  mapGeneratedPlan
} from "../generatedPlanRepository.js";
import { createUserReadRepository } from "../userReadRepository.js";

// Pins the plan writes against real Postgres: the structure each plan is saved
// with, and the prune. Which plans the prune keeps is decided by the order the
// dashboard reads them in, so the tests compare against that read rather than
// restating the order.

const { saveGeneratedPlan, pruneGeneratedPlans, findPlanForUser, findNewestPlan, rewritePlan } =
  createGeneratedPlanRepository({ prisma });

// One of the real answers planPayloadService's tests are built on.
const realAnswer = readFileSync(
  new URL(
    "../../services/planning/__tests__/fixtures/plans/01-home-bodyweight-3d.txt",
    import.meta.url
  ),
  "utf8"
);
const { findUserWithDashboard } = createUserReadRepository({ prisma });

// Each read below follows the write that creates its row, so its result is cast
// to the row. mapGeneratedPlan's fixtures hold only the column it reads, and
// $queryRaw takes its row type only as a type argument, which JavaScript cannot
// pass, so its result is cast to the columns its query selects.
/** @typedef {NonNullable<Awaited<ReturnType<typeof findUserWithDashboard>>>} LoadedUser */
/** @typedef {NonNullable<Awaited<ReturnType<typeof saveGeneratedPlan>>>} SavedPlan */
/** @typedef {import("@prisma/client").GeneratedPlan} GeneratedPlan */

/**
 * @param {string} email
 * @param {string} [legacyUserId]
 */
const createUser = (email, legacyUserId) =>
  prisma.appUser.create({ data: { email, passwordHash: "x", legacyUserId } });

// One plan a second, oldest first, so creation order is the read order reversed.
/**
 * @param {string} userId
 * @param {number} count
 * @param {string} prefix
 * @param {{ sameTime?: boolean }} [options]
 */
const seedPlans = (userId, count, prefix, { sameTime = false } = {}) =>
  prisma.generatedPlan.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      userId,
      legacyId: `${prefix}-${index}`,
      planText: `plan ${index}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, sameTime ? 0 : index))
    }))
  });

/**
 * @param {string} userId
 */
const plansOf = async (userId) =>
  (await prisma.generatedPlan.findMany({ where: { userId }, select: { legacyId: true } }))
    .map((row) => row.legacyId)
    .sort();

// The plans the dashboard reads for this user, through the real read.
/**
 * @param {string} userId
 */
const readSetOf = async (userId) =>
  /** @type {LoadedUser} */ (await findUserWithDashboard(userId)).dashboard.plans
    .map((plan) => plan.id)
    .sort();

beforeEach(async () => {
  await prisma.appUser.deleteMany({});
});

afterAll(async () => {
  await prisma.appUser.deleteMany({});
});

describe("the plan's structure", () => {
  /**
   * @param {string} userId
   */
  const storedPayloadOf = async (userId) =>
    /** @type {Pick<GeneratedPlan, "planPayload">} */ (
      await prisma.generatedPlan.findFirst({ where: { userId }, select: { planPayload: true } })
    ).planPayload;

  test("is stored with the plan and returned as its payload", async () => {
    const user = await createUser("payload-saved@example.com");
    const payload = buildPlanPayload(realAnswer);

    const saved = /** @type {SavedPlan} */ (
      await saveGeneratedPlan({
        userId: user.id,
        entry: { plan: realAnswer, payload }
      })
    );

    expect(saved.payload).toEqual(payload);
    expect(await storedPayloadOf(user.id)).toEqual(payload);
  });

  // `{}` is the one way a row says "no structure", as every older plan's does.
  test.each([
    ["no structure", {}],
    ["a malformed structure", { payload: { version: 2, days: [], notes: [] } }]
  ])(
    "stores {} for an entry with %s, and returns null",
    async (_label, /** @type {{ payload?: unknown }} */ extra) => {
      const user = await createUser(`payload-none-${extra.payload ? "bad" : "absent"}@example.com`);

      const saved = /** @type {SavedPlan} */ (
        await saveGeneratedPlan({ userId: user.id, entry: { plan: "x", ...extra } })
      );

      expect(saved.payload).toBeNull();
      expect(await storedPayloadOf(user.id)).toEqual({});
    }
  );

  // Swaps and progression read these back: the injuries keep out exercises
  // that would hurt.
  test("keeps what the plan was asked for", async () => {
    const user = await createUser("plan-fields@example.com");
    const asked = {
      goal: "Build muscle",
      equipment: ["Dumbbells"],
      duration: 45,
      level: "Advanced",
      injuries: "Knee",
      days: 3,
      environment: "Commercial gym",
      focuses: ["Legs"]
    };

    const saved = /** @type {SavedPlan} */ (
      await saveGeneratedPlan({ userId: user.id, entry: { plan: "x", ...asked } })
    );

    expect(await findPlanForUser({ userId: user.id, planId: saved.id })).toMatchObject(asked);
  });

  test("reads a valid stored structure back, and anything else as null", () => {
    const payload = buildPlanPayload(realAnswer);

    // A plan's structure is JSON, but neither PlanPayload nor the malformed one
    // below has the index signature Prisma's JsonValue needs, so each fixture is
    // cast through unknown.
    expect(
      mapGeneratedPlan(
        /** @type {GeneratedPlan} */ (/** @type {unknown} */ ({ planPayload: payload }))
      ).payload
    ).toEqual(payload);
    expect(mapGeneratedPlan(/** @type {GeneratedPlan} */ ({ planPayload: {} })).payload).toBeNull();
    expect(
      mapGeneratedPlan(
        /** @type {GeneratedPlan} */ (
          /** @type {unknown} */ ({ planPayload: { version: 1, days: "x", notes: [] } })
        )
      ).payload
    ).toBeNull();
  });
});

describe("pruneGeneratedPlans", () => {
  test("deletes the plans past the newest ones the dashboard reads", async () => {
    const user = await createUser("prune-one@example.com");
    await seedPlans(user.id, GENERATED_PLAN_LIMIT + 1, "p");

    expect(await pruneGeneratedPlans({ userId: user.id })).toBe(1);

    const kept = await plansOf(user.id);
    expect(kept).toHaveLength(GENERATED_PLAN_LIMIT);
    expect(kept).not.toContain("p-0");
    expect(kept).toContain(`p-${GENERATED_PLAN_LIMIT}`);
  });

  // Rows saved in the same instant are told apart by id, in the read and in
  // the prune alike, so the prune never deletes a plan the dashboard shows.
  test("keeps exactly the plans the read returns when their times tie", async () => {
    const user = await createUser("prune-tie@example.com");
    await seedPlans(user.id, GENERATED_PLAN_LIMIT + 3, "t", { sameTime: true });
    const readBefore = await readSetOf(user.id);

    expect(await pruneGeneratedPlans({ userId: user.id })).toBe(3);

    expect(await plansOf(user.id)).toEqual(readBefore);
  });

  test("leaves every other user's plans alone", async () => {
    const owner = await createUser("prune-owner@example.com");
    const other = await createUser("prune-other@example.com");
    await seedPlans(owner.id, GENERATED_PLAN_LIMIT + 1, "own");
    await seedPlans(other.id, GENERATED_PLAN_LIMIT + 1, "other");

    await pruneGeneratedPlans({ userId: owner.id });

    // Counted across both accounts, the owner would keep about half its plans.
    expect(await plansOf(owner.id)).toHaveLength(GENERATED_PLAN_LIMIT);
    expect(await plansOf(other.id)).toHaveLength(GENERATED_PLAN_LIMIT + 1);
  });

  test("deletes nothing at or under the limit", async () => {
    const user = await createUser("prune-few@example.com");
    await seedPlans(user.id, 5, "few");

    expect(await pruneGeneratedPlans({ userId: user.id })).toBe(0);
    expect(await plansOf(user.id)).toHaveLength(5);
  });

  // A session can hold the legacy id instead of the UUID (commit 19cc8ac).
  test("resolves a legacy id, and does nothing for an unknown user", async () => {
    const user = await createUser("prune-legacy@example.com", "legacy-prune");
    await seedPlans(user.id, GENERATED_PLAN_LIMIT + 1, "lg");

    expect(await pruneGeneratedPlans({ userId: "legacy-prune" })).toBe(1);
    expect(await pruneGeneratedPlans({ userId: crypto.randomUUID() })).toBe(0);
  });
});

// Roadmap C4: a plan read for a swap, and rewritten under its row's lock.
describe("findPlanForUser and rewritePlan", () => {
  const payload = buildPlanPayload(realAnswer);
  /**
   * @param {string} email
   * @param {string | null} [legacyId]
   */
  const seedPlan = async (email, legacyId = null) => {
    const user = await createUser(email);
    const row = await prisma.generatedPlan.create({
      data: { userId: user.id, legacyId, planText: realAnswer, planPayload: payload }
    });
    return { user, row };
  };
  /**
   * @param {string} id
   */
  const textOf = async (id) =>
    /** @type {Pick<GeneratedPlan, "planText">} */ (
      await prisma.generatedPlan.findUnique({ where: { id }, select: { planText: true } })
    ).planText;

  test("finds the user's plan by its legacy id or its id, and no one else's", async () => {
    const { user, row } = await seedPlan("find-plan@example.com", "plan-legacy");
    const other = await createUser("find-plan-other@example.com");

    const byLegacy = await findPlanForUser({ userId: user.id, planId: "plan-legacy" });
    expect(byLegacy).toMatchObject({ id: "plan-legacy", plan: realAnswer, payload });
    expect(await findPlanForUser({ userId: user.id, planId: row.id })).toEqual(byLegacy);
    expect(await findPlanForUser({ userId: other.id, planId: "plan-legacy" })).toBeNull();
    expect(await findPlanForUser({ userId: crypto.randomUUID(), planId: row.id })).toBeNull();
  });

  test("writes what the rewrite returns, and returns the plan as written", async () => {
    const { user, row } = await seedPlan("rewrite-plan@example.com");
    const next = { ...payload, notes: ["A new note."] };

    const result = /** @type {NonNullable<Awaited<ReturnType<typeof rewritePlan>>>} */ (
      await rewritePlan({
        userId: user.id,
        planId: row.id,
        rewrite: (plan) => ({ payload: next, planText: `${plan.plan}\nchanged` })
      })
    );

    expect(result.plan).toMatchObject({ id: row.id, payload: next });
    expect(await textOf(row.id)).toBe(`${realAnswer}\nchanged`);
  });

  test("changes nothing when the rewrite declines, and nothing for no such plan", async () => {
    const { user, row } = await seedPlan("rewrite-declined@example.com");
    const other = await createUser("rewrite-other@example.com");
    const rewrite = () => ({ payload, planText: "never" });

    expect(await rewritePlan({ userId: user.id, planId: row.id, rewrite: () => null })).toEqual({
      conflict: true
    });
    expect(await rewritePlan({ userId: other.id, planId: row.id, rewrite })).toBeNull();
    expect(await rewritePlan({ userId: crypto.randomUUID(), planId: row.id, rewrite })).toBeNull();
    expect(await textOf(row.id)).toBe(realAnswer);
  });

  // The race, staged: the first rewrite reads the plan and then waits inside its
  // transaction. The lock makes the second wait for the first to commit, so it
  // reads the first's text and both changes land. Without the lock the second
  // reads the old text, writes, and the first's write then drops it.
  test("a rewrite waits for one in flight, so neither is lost", async () => {
    const { user, row } = await seedPlan("rewrite-race@example.com");
    /** @type {((value?: unknown) => void) | undefined} */
    let release;
    const held = new Promise((resolve) => (release = resolve));
    /** @type {(value?: unknown) => void} */
    let firstRead;
    const firstHasRead = new Promise((resolve) => (firstRead = resolve));
    /**
     * @param {string} suffix
     * @param {boolean} [wait]
     */
    const appending = (suffix, wait) => async (/** @type {{ plan: string }} */ plan) => {
      if (wait) {
        firstRead();
        await held;
      }
      return { payload, planText: `${plan.plan}${suffix}` };
    };

    const first = rewritePlan({ userId: user.id, planId: row.id, rewrite: appending("+x", true) });
    await firstHasRead;
    const second = rewritePlan({ userId: user.id, planId: row.id, rewrite: appending("+y") });
    await Promise.race([second, new Promise((resolve) => setTimeout(resolve, 300))]);
    // The executor runs at once, so release is set.
    /** @type {(value?: unknown) => void} */ (release)();
    await Promise.all([first, second]);

    expect(await textOf(row.id)).toBe(`${realAnswer}+x+y`);
  });

  // The plan goes while a rewrite waits for its lock, as when the prune after a
  // new plan or an account deletion commits in between. The rewrite then finds
  // no plan, as for an unknown one, rather than mapping a row that is not there.
  // Each step waits until Postgres shows the expected sessions blocked on a lock.
  test("finds no plan when the plan is deleted while it waits for the lock", async () => {
    const { user, row } = await seedPlan("rewrite-deleted@example.com");
    /**
     * @param {number} count
     */
    const blockedOnLocks = async (count) => {
      for (;;) {
        const [{ blocked }] = /** @type {Array<{ blocked: number }>} */ (
          await prisma.$queryRaw`
          select count(*)::int as blocked from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`
        );
        if (blocked >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    };
    /** @type {((value?: unknown) => void) | undefined} */
    let release;
    const held = new Promise((resolve) => (release = resolve));
    /** @type {(value?: unknown) => void} */
    let firstRead;
    const firstHasRead = new Promise((resolve) => (firstRead = resolve));

    const first = rewritePlan({
      userId: user.id,
      planId: row.id,
      rewrite: async () => {
        firstRead();
        await held;
        return null;
      }
    });
    await firstHasRead;
    // A Prisma query runs only once something calls its then, so start it here.
    const deleted = prisma.generatedPlan.delete({ where: { id: row.id } }).then((gone) => gone);
    await blockedOnLocks(1);
    const second = rewritePlan({
      userId: user.id,
      planId: row.id,
      rewrite: () => ({ payload, planText: "never" })
    });
    await blockedOnLocks(2);
    // The executor runs at once, so release is set.
    /** @type {(value?: unknown) => void} */ (release)();

    expect(await first).toEqual({ conflict: true });
    await deleted;
    expect(await second).toBeNull();
  });
});

// The progression routes read the newest plan alone, in the order the dashboard
// reads plans (GENERATED_PLAN_ORDER).
describe("findNewestPlan", () => {
  test("is the user's newest plan, mapped as the dashboard maps it", async () => {
    const user = await createUser("newest-plan@example.com", "legacy-newest");
    await prisma.generatedPlan.create({
      data: { userId: user.id, planText: "old", createdAt: new Date("2026-11-01T10:00:00Z") }
    });
    await prisma.generatedPlan.create({
      data: { userId: user.id, planText: "new", createdAt: new Date("2026-11-02T10:00:00Z") }
    });

    const plan = await findNewestPlan({ userId: user.id });

    expect(plan?.plan).toBe("new");
    expect(plan).toEqual(
      /** @type {LoadedUser} */ (await findUserWithDashboard(user.id)).dashboard.plans[0]
    );
    // A session can hold the legacy id instead of the UUID (commit 19cc8ac).
    expect(await findNewestPlan({ userId: "legacy-newest" })).toEqual(plan);
  });

  // The index on (user_id, created_at desc) gives the newest time first even
  // unordered, so only a tie shows the read's own order: the higher id first.
  test("breaks a tie on time by id, as the dashboard read does", async () => {
    const user = await createUser("tied-plan@example.com");
    const createdAt = new Date("2026-11-02T10:00:00Z");
    // The lower id is saved first, so the table's own order would give it.
    for (const [id, planText] of [
      ["00000000-0000-4000-8000-000000000001", "lower"],
      ["ffffffff-ffff-4fff-bfff-ffffffffffff", "higher"]
    ]) {
      await prisma.generatedPlan.create({ data: { id, userId: user.id, planText, createdAt } });
    }

    expect((await findNewestPlan({ userId: user.id }))?.plan).toBe("higher");
  });

  test("is null for a user with no plan, and for an unknown user", async () => {
    const user = await createUser("no-plan@example.com");
    expect(await findNewestPlan({ userId: user.id })).toBeNull();
    expect(await findNewestPlan({ userId: "nobody" })).toBeNull();
    expect(await findNewestPlan({ userId: crypto.randomUUID() })).toBeNull();
  });

  test("never returns another user's plan", async () => {
    const [a, b] = await Promise.all([
      createUser("plan-a@example.com"),
      createUser("plan-b@example.com")
    ]);
    await prisma.generatedPlan.create({ data: { userId: b.id, planText: "b's" } });
    expect(await findNewestPlan({ userId: a.id })).toBeNull();
  });
});
