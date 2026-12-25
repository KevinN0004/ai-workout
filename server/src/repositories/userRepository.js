/**
 * Prisma-native writes against the user row and its calorie entries. Each one
 * reports whether it matched a user; a route that answers with the updated data
 * then re-reads the user through findUserWithDashboard for the response body.
 */
import { DERIVED_CALORIE_SOURCE, lockUserCalorieWrites } from "./mealLogRepository.js";
import { dateOnlyToDate, toIso, toJsonObject } from "./rowValues.js";
import { getUserPk, userIdWhere } from "./userLookup.js";

/**
 * Builds the user writers over `prisma`: the profile, goals and password hash,
 * a calorie entry, and the account itself.
 *
 * @param {{ prisma: import("@prisma/client").PrismaClient }} deps
 */
export const createUserRepository = ({ prisma }) => {
  /**
   * Replaces the profile JSON wholesale. Callers merge before calling.
   * @param {{ userId: string, profile: import("@prisma/client").Prisma.InputJsonObject }} args
   */
  const updateProfile = async ({ userId, profile }) => {
    const { count } = await prisma.appUser.updateMany({
      where: userIdWhere(userId),
      data: { profile: profile || {} }
    });
    return count > 0;
  };

  /**
   * Patches goals, preserving keys the caller did not send.
   *
   * Goals live in a single JSON column, so writing only the patch would
   * silently drop the other goals -- hence the read, merge, write, and a test
   * that sends one goal and checks the rest survive.
   *
   * An empty patch is a no-op rather than a write of `{}`.
   *
   * @param {{ userId: string, goals?: Record<string, number | undefined> }} args
   */
  const updateGoals = async ({ userId, goals = {} }) => {
    const patch = Object.fromEntries(
      Object.entries(goals).filter(([, value]) => value !== undefined)
    );
    if (!Object.keys(patch).length) {
      const existing = await prisma.appUser.findFirst({
        where: userIdWhere(userId),
        select: { id: true }
      });
      return Boolean(existing);
    }

    const existing = await prisma.appUser.findFirst({
      where: userIdWhere(userId),
      select: { goals: true }
    });
    if (!existing) return false;

    const { count } = await prisma.appUser.updateMany({
      where: userIdWhere(userId),
      // The stored goals are JSON read back, and go back as JSON.
      data: {
        goals: /** @type {import("@prisma/client").Prisma.InputJsonObject} */ ({
          ...toJsonObject(existing.goals),
          ...patch
        })
      }
    });
    return count > 0;
  };

  /**
   * Called by the silent pbkdf2 -> argon2id upgrade that runs when an account
   * with a legacy hash signs in, and by the user-initiated password change.
   * Only the latter passes `stampPasswordChange: true`. The login-time rehash is
   * invisible to the user, so if it moved the column an ordinary sign-in on
   * a legacy-hash account would sign that user out of every other device --
   * strictly worse than the stale-hash problem the rehash exists to fix.
   *
   * `stampPasswordChange` is an intent flag, not a value, and the repository
   * reads its own clock rather than accepting one from the caller. A
   * caller-supplied timestamp could be absent, malformed, or simply wrong,
   * and an explicit `null` would clear the column outright -- resurrecting
   * every session a real password change had invalidated, which is worse
   * than never stamping at all.
   *
   * `lastChangedAt` is the account's `passwordChangedAt` as read with the hash
   * the caller checked. The write matches only while the row still holds it, so
   * a sign-in or a second change that was checking the old password while
   * another change landed cannot put the old password back. The hash itself is
   * not compared: the sign-in rehash replaces it without changing the password,
   * and would make a password change at the same moment fail.
   *
   * Answers the row's `passwordChangedAt` after the write, or null when no row
   * matched: the account is gone, or its password has changed since.
   *
   * @param {object} args
   * @param {string} args.userId
   * @param {string | null} args.lastChangedAt
   * @param {string} [args.salt] Empty for an argon2id hash, which carries its own.
   * @param {string} args.hash
   * @param {string} [args.passwordAlgo]
   * @param {boolean} [args.stampPasswordChange]
   */
  const updatePasswordHash = async ({
    userId,
    lastChangedAt,
    salt,
    hash,
    passwordAlgo,
    stampPasswordChange
  }) => {
    /** @type {import("@prisma/client").Prisma.AppUserUpdateManyMutationInput} */
    const data = {
      passwordSalt: salt || "",
      passwordHash: hash,
      passwordAlgo: passwordAlgo || "argon2id"
    };
    if (stampPasswordChange) data.passwordChangedAt = new Date();
    const [updated] = await prisma.appUser.updateManyAndReturn({
      where: {
        ...userIdWhere(userId),
        passwordChangedAt: lastChangedAt ? new Date(lastChangedAt) : null
      },
      data,
      select: { passwordChangedAt: true }
    });
    return updated ? { passwordChangedAt: toIso(updated.passwordChangedAt) || null } : null;
  };

  /**
   * Inserts a calorie entry, or updates the existing row with the same legacy
   * id. Its one caller, the calories route, passes the client's replay key, or a
   * fresh uuid when none is sent, so an entry the outbox resends updates its row
   * rather than colliding with calorie_entries_user_legacy_idx, as the workout,
   * meal and metric saves do with theirs.
   *
   * An entry that is not itself derived from meals also removes the day's
   * derived entry: a number the user typed outranks it (the rule
   * mealLogRepository's syncDerivedCalorieEntry follows), and keeping both
   * would count the day twice. It runs in one transaction under
   * lockUserCalorieWrites, the lock that sync takes, so a meal saved at the
   * same moment either sees this entry or has its derived entry removed here.
   *
   * @param {{ userId: string, entry?: { id?: string, date?: string, calories?: number, source?: string } }} args
   */
  const saveCalorieEntry = ({ userId, entry = {} }) =>
    prisma.$transaction(async (tx) => {
      const userPk = await getUserPk(tx, userId);
      if (!userPk) return false;
      await lockUserCalorieWrites(tx, userPk);

      const existing = entry.id
        ? await tx.calorieEntry.findFirst({
            where: { userId: userPk, legacyId: entry.id },
            select: { id: true }
          })
        : null;

      const data = {
        userId: userPk,
        legacyId: entry.id || null,
        // The calories route answers 400 on an empty date before it calls this.
        calorieDate: /** @type {Date} */ (dateOnlyToDate(entry.date)),
        calories: Math.round(Number(entry.calories) || 0),
        source: entry.source || "manual"
      };

      if (existing) await tx.calorieEntry.update({ where: { id: existing.id }, data });
      else await tx.calorieEntry.create({ data });
      if (data.source !== DERIVED_CALORIE_SOURCE) {
        await tx.calorieEntry.deleteMany({
          where: { userId: userPk, calorieDate: data.calorieDate, source: DERIVED_CALORIE_SOURCE }
        });
      }
      return true;
    });

  /**
   * Removes the account row. Every AppUser relation carries onDelete: Cascade
   * in schema.prisma, so every row the user owns goes with it -- there is
   * deliberately no hand-written cascade here to drift out of step with the
   * schema.
   *
   * Goes through userIdWhere because a caller may hold either the UUID primary
   * key or the legacy string id.
   *
   * @param {{ userId: string }} args
   */
  const deleteUser = async ({ userId }) => {
    const { count } = await prisma.appUser.deleteMany({ where: userIdWhere(userId) });
    return count > 0;
  };

  return { updateProfile, updateGoals, updatePasswordHash, saveCalorieEntry, deleteUser };
};
