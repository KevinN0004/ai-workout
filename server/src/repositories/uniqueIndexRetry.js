/**
 * Runs a save once more when a concurrent save of the same entry won the insert:
 * both read no row by the entry's id, and the per-user unique index refused the
 * second row. Used by the workout, meal and progress-metric saves.
 */

/**
 * Whether `error` is Prisma's P2002 for the unique index `index`, as the pg
 * driver adapter reports it.
 * @param {unknown} error
 * @param {string} index
 */
const isUniqueViolationOn = (error, index) => {
  const known = /** @type {{ code?: unknown, meta?: any } | null | undefined} */ (error);
  return (
    known?.code === "P2002" && known.meta?.driverAdapterError?.cause?.constraint?.index === index
  );
};

/**
 * Runs `save`, and runs it once more when it fails on the unique index `index`.
 * Postgres raises that only once the other row is committed, so the second run
 * reads it and updates it. Any other failure, and a second one, is thrown.
 * `save` must run in a transaction of its own: a refused insert aborts the
 * transaction it ran in.
 * @template T
 * @param {string} index
 * @param {() => Promise<T>} save
 * @returns {Promise<T>}
 */
export const retryOnUniqueIndex = async (index, save) => {
  try {
    return await save();
  } catch (error) {
    if (!isUniqueViolationOn(error, index)) throw error;
    return save();
  }
};
