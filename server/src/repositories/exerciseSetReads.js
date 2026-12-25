/**
 * Loads the logged sets for a list of workouts, up to SET_READ_LIMIT in all, so
 * no single read brings back more sets than the server has memory for. The
 * dashboard, a page of workouts and progression's history read through it.
 */

/**
 * How many sets one read loads. A full workout holds 360, so without a limit an
 * account's 500 newest could bring back 180,000. 500 regular workouts of 24
 * sets hold 12,000, so an account at that rate keeps every set.
 */
export const SET_READ_LIMIT = 15000;

// The columns mapWorkoutSession reads, and the session each row belongs to.
const SET_FIELDS = /** @satisfies {import("@prisma/client").Prisma.ExerciseSetSelect} */ ({
  sessionId: true,
  exerciseOrder: true,
  exerciseName: true,
  reps: true,
  seconds: true,
  loadKg: true,
  rpe: true
});

/** @typedef {import("@prisma/client").Prisma.ExerciseSetGetPayload<{ select: typeof SET_FIELDS }>} SetRow */

/**
 * `sessions` in the order given, each with its set rows as `exerciseSets`, in
 * the order they were logged. The first session that would take the total past
 * SET_READ_LIMIT, and every one after it, gets an empty list, so callers pass
 * the newest first.
 *
 * @template {{ id: string }} T
 * @param {import("@prisma/client").PrismaClient} prisma
 * @param {T[]} sessions
 * @returns {Promise<(T & { exerciseSets: SetRow[] })[]>}
 */
export const withExerciseSets = async (prisma, sessions) => {
  const counts = await prisma.exerciseSet.groupBy({
    by: ["sessionId"],
    where: { sessionId: { in: sessions.map((session) => session.id) } },
    _count: { _all: true }
  });
  const countOf = new Map(counts.map((row) => [row.sessionId, row._count._all]));

  /** @type {Map<string, SetRow[]>} */
  const setsOf = new Map();
  let total = 0;
  for (const { id } of sessions) {
    total += countOf.get(id) ?? 0;
    if (total > SET_READ_LIMIT) break;
    setsOf.set(id, []);
  }

  const rows = await prisma.exerciseSet.findMany({
    where: { sessionId: { in: [...setsOf.keys()] } },
    orderBy: [{ exerciseOrder: "asc" }, { setNumber: "asc" }],
    select: SET_FIELDS
  });
  for (const row of rows) setsOf.get(row.sessionId)?.push(row);

  return sessions.map((session) => ({ ...session, exerciseSets: setsOf.get(session.id) ?? [] }));
};
