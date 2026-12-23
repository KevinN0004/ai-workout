import { describe, expect, test, vi } from "vitest";
import { retryOnUniqueIndex } from "../uniqueIndexRetry.js";

// The retry on its own, with errors shaped as Prisma's pg driver adapter
// raises them. concurrentSaves.test.js runs it against real Postgres.

const INDEX = "workout_sessions_user_legacy_idx";

/**
 * A P2002 as Prisma raises it over the pg driver adapter, for `index`.
 * @param {string} index
 * @param {string} [code]
 */
const uniqueViolation = (index, code = "P2002") =>
  Object.assign(new Error(`Unique constraint failed on the constraint: \`${index}\``), {
    code,
    meta: {
      driverAdapterError: { cause: { kind: "UniqueConstraintViolation", constraint: { index } } }
    }
  });

describe("retryOnUniqueIndex", () => {
  test("answers the save's result, running it once", async () => {
    const save = vi.fn().mockResolvedValue("saved");

    await expect(retryOnUniqueIndex(INDEX, save)).resolves.toBe("saved");
    expect(save).toHaveBeenCalledOnce();
  });

  test("runs the save once more when it lost the insert on the index", async () => {
    const save = vi.fn().mockRejectedValueOnce(uniqueViolation(INDEX)).mockResolvedValue("updated");

    await expect(retryOnUniqueIndex(INDEX, save)).resolves.toBe("updated");
    expect(save).toHaveBeenCalledTimes(2);
  });

  test("runs it only once more: a second loss is thrown", async () => {
    const second = uniqueViolation(INDEX);
    const save = vi.fn().mockRejectedValueOnce(uniqueViolation(INDEX)).mockRejectedValue(second);

    await expect(retryOnUniqueIndex(INDEX, save)).rejects.toBe(second);
    expect(save).toHaveBeenCalledTimes(2);
  });

  test.each([
    ["a unique violation on another index", uniqueViolation("meal_logs_user_legacy_idx")],
    ["another Prisma error naming the index", uniqueViolation(INDEX, "P2003")],
    ["a P2002 without the adapter's details", Object.assign(new Error("dup"), { code: "P2002" })],
    ["a plain error", new Error("connection lost")],
    ["a thrown string", "boom"],
    ["a thrown null", null]
  ])("throws %s without running the save again", async (_label, error) => {
    const save = vi.fn().mockRejectedValue(error);

    await expect(retryOnUniqueIndex(INDEX, save)).rejects.toBe(error);
    expect(save).toHaveBeenCalledOnce();
  });
});
