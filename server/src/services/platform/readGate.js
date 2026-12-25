/**
 * A gate for reads that hold a lot of memory: it bounds how many run at once,
 * in all and for one caller. index.js puts the workout reads behind one.
 */

/**
 * Builds a gate that lets `maxActive` reads run at once. The returned `run`
 * calls `read` when its turn comes and passes on its result or its error. Reads
 * with one `key` run one at a time and hold at most one of the shared slots, so
 * one caller's queue does not keep the others out.
 *
 * @param {number} maxActive
 */
export const createReadGate = (maxActive) => {
  let active = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  // The newest read of each key, settled when it is done.
  /** @type {Map<string, Promise<void>>} */
  const newest = new Map();

  const takeSlot = async () => {
    if (active < maxActive) active += 1;
    else await new Promise((resolve) => waiting.push(() => resolve(undefined)));
  };
  // A slot goes straight to the next read waiting, so `active` stays as it is.
  const giveSlot = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  /**
   * @template T
   * @param {string} key
   * @param {() => Promise<T>} read
   * @returns {Promise<T>}
   */
  return async (key, read) => {
    const before = newest.get(key);
    const done = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
    newest.set(key, done.promise);
    await before;
    await takeSlot();
    try {
      return await read();
    } finally {
      giveSlot();
      if (newest.get(key) === done.promise) newest.delete(key);
      done.resolve();
    }
  };
};
