/**
 * The date each logging route takes: a real calendar day written YYYY-MM-DD,
 * from 1900-01-01 to 2100-12-31, refused with a 400 rather than failing the insert.
 */
import { describe, expect, test } from "vitest";
import {
  caloriesBodySchema,
  mealLogBodySchema,
  progressMetricBodySchema,
  validateBody,
  workoutSessionBodySchema
} from "../apiSchemaService.js";

// Each route's schema with a body it accepts once a date is added.
/** @type {[string, import("zod").ZodType, Record<string, unknown>][]} */
const ROUTES = [
  ["workout session", workoutSessionBodySchema, { duration: 45 }],
  ["calories", caloriesBodySchema, { calories: 2100 }],
  ["meal log", mealLogBodySchema, { name: "Salad", calories: 400 }],
  ["progress metric", progressMetricBodySchema, { weightLb: 180 }]
];

// What validateBody answers: the parsed body, or the 400's message.
/**
 * @param {import("zod").ZodType} schema
 * @param {unknown} body
 */
const parse = (schema, body) => {
  /** @type {string | null} */
  let error = null;
  const res = {
    status: () => res,
    json: (/** @type {unknown} */ payload) => {
      // validateBody answers a refusal as { error }.
      error = /** @type {{ error: string }} */ (payload).error;
      return res;
    }
  };
  const data = validateBody({ body }, res, schema);
  return { data, error };
};

const ACCEPTED = ["2026-12-20", "1900-01-01", "2100-12-31", "2000-02-29", "2024-02-29"];
const REFUSED = [
  "1899-12-31",
  "2101-01-01",
  "2026-02-30",
  "2100-02-29",
  "2026-13-01",
  "2026-00-10",
  "2026-12-00",
  "2026-12-32",
  "0000-01-01",
  "-0001-01-01",
  "275760-09-13",
  "1-1-1",
  "2026-1-05",
  "2026-12-xx",
  "hello",
  "2026-12-20T10:00:00Z",
  "",
  20261220
];

describe.each(ROUTES)("the %s date", (_label, schema, fields) => {
  test.each(ACCEPTED)("accepts %s", (date) => {
    const { data, error } = parse(schema, { ...fields, date });

    expect(error).toBeNull();
    expect(/** @type {{ date: string }} */ (data).date).toBe(date);
  });

  test("trims the spaces around a date, as the other text fields are trimmed", () => {
    expect(
      /** @type {{ date: string }} */ (parse(schema, { ...fields, date: " 2026-12-20 " }).data).date
    ).toBe("2026-12-20");
  });

  test.each(REFUSED)("refuses %j with a reason", (date) => {
    const { data, error } = parse(schema, { ...fields, date });

    expect(data).toBeNull();
    expect(error).toMatch(/^date: /);
  });

  test("is required", () => {
    expect(parse(schema, fields).error).toMatch(/^date: /);
  });
});
