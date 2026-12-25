import { describe, expect, test } from "vitest";
import { createReadGate } from "../readGate.js";

// Lets every settled promise's callbacks run.
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Reads that stay open until told to finish, noting the order they start in.
/** @param {number} maxActive */
const setUp = (maxActive) => {
  const run = createReadGate(maxActive);
  /** @type {string[]} */
  const started = [];
  /** @type {Map<string, PromiseWithResolvers<string>>} */
  const open = new Map();
  /**
   * @param {string} key
   * @param {string} name
   */
  const read = (key, name) =>
    run(key, () => {
      started.push(name);
      const held = /** @type {PromiseWithResolvers<string>} */ (Promise.withResolvers());
      open.set(name, held);
      return held.promise;
    });
  /** @param {string} name */
  const finish = async (name) => {
    open.get(name)?.resolve(name);
    await settle();
  };
  return { run, read, finish, started, open };
};

describe("createReadGate", () => {
  test("runs one read at a time for one key, in order", async () => {
    const { read, finish, started } = setUp(3);
    const reads = [read("a", "a1"), read("a", "a2"), read("a", "a3")];
    await settle();
    expect(started).toEqual(["a1"]);

    await finish("a1");
    expect(started).toEqual(["a1", "a2"]);
    await finish("a2");
    await finish("a3");
    expect(await Promise.all(reads)).toEqual(["a1", "a2", "a3"]);
  });

  test("runs at most maxActive reads across keys, first come first served", async () => {
    const { read, finish, started } = setUp(2);
    const reads = ["a", "b", "c", "d"].map((key) => read(key, key));
    await settle();
    expect(started).toEqual(["a", "b"]);

    await finish("b");
    expect(started).toEqual(["a", "b", "c"]);
    await finish("a");
    await finish("c");
    await finish("d");
    await Promise.all(reads);

    // Every slot came back.
    const again = ["e", "f", "g"].map((key) => read(key, key));
    await settle();
    expect(started).toEqual(["a", "b", "c", "d", "e", "f"]);
    for (const name of ["e", "f", "g"]) await finish(name);
    await Promise.all(again);
  });

  // One caller's queue must not fill the slots everyone shares.
  test("a key's waiting reads leave the other slots free", async () => {
    const { read, finish, started } = setUp(2);
    const reads = [read("a", "a1"), read("a", "a2"), read("a", "a3"), read("b", "b1")];
    await settle();
    expect(started).toEqual(["a1", "b1"]);
    for (const name of ["a1", "b1", "a2", "a3"]) await finish(name);
    await Promise.all(reads);
  });

  test("a read that fails passes its error on and frees its key and slot", async () => {
    const { run, read, finish, open } = setUp(1);
    const failed = read("a", "a1");
    const next = read("a", "a2");
    await settle();
    open.get("a1")?.reject(new Error("database gone"));
    await expect(failed).rejects.toThrow("database gone");
    await settle();
    await finish("a2");
    expect(await next).toBe("a2");

    await expect(
      run("b", () => {
        throw new Error("threw at once");
      })
    ).rejects.toThrow("threw at once");
    expect(await run("b", () => Promise.resolve("ok"))).toBe("ok");
  });
});
