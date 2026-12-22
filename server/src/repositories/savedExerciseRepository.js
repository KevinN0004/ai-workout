/**
 * Prisma-native persistence for saved exercises. Saving one the user already
 * has -- the same external exercise id, or the same name ignoring case --
 * updates that row instead of adding a second.
 */
import { toIso, toJsonArray } from "./rowValues.js";
import { getUserPk } from "./userLookup.js";

// Both callers pass a row (the repository and mapUser); the default guards a bare call.
// The muscles and equipment columns hold the string lists the saved-exercise
// builder wrote (toCleanNameArray), and are written back as JSON.
/**
 * Maps a saved_exercises row to the entry the API returns. `exerciseId` is the
 * wger exercise id, or null for an exercise that has none.
 *
 * @param {import("@prisma/client").SavedExercise} [row]
 */
export const mapSavedExercise = (
  row = /** @type {import("@prisma/client").SavedExercise} */ ({})
) => ({
  id: row.legacyId || row.id,
  exerciseId: row.externalExerciseId ?? null,
  name: row.name || "",
  category: row.category || "",
  muscles: /** @type {string[]} */ (toJsonArray(row.muscles)),
  equipment: /** @type {string[]} */ (toJsonArray(row.equipment)),
  imageUrl: row.imageUrl || "",
  videoUrl: row.videoUrl || "",
  reason: row.reason || "",
  source: row.source || "wger",
  savedAt: toIso(row.savedAt)
});

/**
 * Builds the saved-exercise writer over `prisma`. Returns `saveExercise` and
 * `removeExercise`, which the saved-exercise POST and DELETE routes call.
 *
 * @param {{ prisma: import("@prisma/client").PrismaClient }} deps
 */
export const createSavedExerciseRepository = ({ prisma }) => {
  /**
   * Saves an exercise, replacing any existing one the user already has for the
   * same external exercise id **or** the same name, compared case-insensitively.
   *
   * Both arms matter: the same movement can arrive with an id from the exercise
   * API or as free text, and either match makes it a duplicate.
   *
   * Returns null when the user cannot be resolved.
   *
   * @param {{ userId: string, entry?: Partial<ReturnType<typeof import("../services/dashboard/dashboardDataBuildersService.js").buildSavedExerciseEntry>> }} args
   */
  const saveExercise = async ({ userId, entry = {} }) => {
    const userPk = await getUserPk(prisma, userId);
    if (!userPk) return null;

    // The name compares exactly on lower(name), the unique index's own
    // expression. Not Prisma's insensitive equals: Postgres runs that as ILIKE,
    // where `%` and `_` in a name are wildcards that match other exercises.
    // A null exercise id compares as null, so only the name can match then.
    /** @type {{ id: string }[]} */
    const [existing] = await prisma.$queryRaw`
      select id from saved_exercises
      where user_id = ${userPk}::uuid
        and (external_exercise_id = ${entry.exerciseId ?? null}::integer
          or lower(name) = lower(${entry.name || ""}))
      limit 1`;

    const data = {
      userId: userPk,
      legacyId: entry.id || null,
      externalExerciseId: entry.exerciseId ?? null,
      name: entry.name || "",
      category: entry.category || "",
      muscles: /** @type {import("@prisma/client").Prisma.InputJsonArray} */ (
        toJsonArray(entry.muscles)
      ),
      equipment: /** @type {import("@prisma/client").Prisma.InputJsonArray} */ (
        toJsonArray(entry.equipment)
      ),
      imageUrl: entry.imageUrl || "",
      videoUrl: entry.videoUrl || "",
      reason: entry.reason || "",
      source: entry.source || "wger",
      savedAt: entry.savedAt ? new Date(entry.savedAt) : new Date()
    };

    const row = existing
      ? await prisma.savedExercise.update({ where: { id: existing.id }, data })
      : await prisma.savedExercise.create({ data });

    return mapSavedExercise(row);
  };

  /**
   * Removes one saved exercise belonging to this user. Scoped by user so an id
   * from another account cannot delete a row. Deleting an unknown id is a
   * no-op rather than an error, and the route still answers ok.
   *
   * @param {{ userId: string, entryId: string }} args
   */
  const removeExercise = async ({ userId, entryId }) => {
    const userPk = await getUserPk(prisma, userId);
    if (!userPk || !entryId) return 0;

    const { count } = await prisma.savedExercise.deleteMany({
      where: { userId: userPk, legacyId: entryId }
    });
    return count;
  };

  return { saveExercise, removeExercise };
};
