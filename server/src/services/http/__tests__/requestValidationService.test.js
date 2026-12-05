import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  getSchemaValidationMessage,
  validateParams,
  validateQuery,
  validateSchemaInput
} from "../requestValidationService.js";
import { getValidationMessage } from "../apiSchemaService.js";
import { wgerExercisesQuerySchema } from "../../../routes/external/validation.js";

describe("requestValidationService", () => {
  test("returns readable issue path/message from zod error", () => {
    const schema = z.object({
      profile: z.object({
        age: z.number().min(18)
      })
    });
    const result = schema.safeParse({
      profile: { age: 16 }
    });

    expect(result.success).toBe(false);
    const message = getSchemaValidationMessage(result.error);
    // The wording is zod's and changes between majors (zod 3 said "greater
    // than or equal to 18", zod 4 says ">=18"), so pin only what this module
    // owns: the dotted path joined to zod's message. The bound itself reaches
    // the reader in both.
    // The parse failed, as the test asserts above, so it carries its error.
    expect(message).toBe(
      `profile.age: ${/** @type {import("zod").ZodError} */ (result.error).issues[0].message}`
    );
    expect(message).toMatch(/18/);
  });

  test("validateSchemaInput returns parsed data on success", () => {
    const schema = z.object({
      email: z.string().email()
    });

    const parsed = validateSchemaInput(schema, { email: "dev@example.com" });
    expect(parsed.error).toBe("");
    expect(parsed.data).toEqual({ email: "dev@example.com" });
  });

  test("validateSchemaInput returns normalized error on failure", () => {
    const schema = z.object({
      limit: z.number().int().min(1).max(100)
    });

    const parsed = validateSchemaInput(schema, { limit: 1000 }, "query");
    expect(parsed.data).toBeNull();
    expect(parsed.error).toMatch(/^limit:/i);
  });
});

describe("validateQuery and validateParams", () => {
  const schema = z.object({ limit: z.coerce.number().int().min(1) });
  // A response that records what a validator answers.
  const fakeRes = () => {
    /** @type {{ statusCode: number | null, body: unknown }} */
    const sent = { statusCode: null, body: null };
    /** @type {import("../apiSchemaService.js").JsonResponse} */
    const res = {
      status: (code) => {
        sent.statusCode = code;
        return {
          json: (body) => {
            sent.body = body;
            return body;
          }
        };
      }
    };
    return { res, sent };
  };

  test("returns the parsed query and answers nothing when it is valid", () => {
    const { res, sent } = fakeRes();

    expect(validateQuery({ query: { limit: "5" } }, res, schema)).toEqual({ limit: 5 });
    expect(sent.statusCode).toBeNull();
  });

  test("answers 400 with the first issue and returns null when it is not", () => {
    const { res, sent } = fakeRes();

    expect(validateQuery({ query: { limit: "0" } }, res, schema)).toBeNull();
    expect(sent.statusCode).toBe(400);
    expect(sent.body).toEqual({ error: expect.stringMatching(/^limit: /) });
  });

  test("answers with options.message in place of the issue when one is given", () => {
    const { res, sent } = fakeRes();

    expect(validateQuery({ query: {} }, res, schema, { message: "Pick a limit." })).toBeNull();
    expect(sent.statusCode).toBe(400);
    expect(sent.body).toEqual({ error: "Pick a limit." });
  });

  test("names options.fallbackPath for an issue with no path, and reads no query as empty", () => {
    const rootSchema = z.object({}).refine(() => false, { message: "never" });
    const { res, sent } = fakeRes();

    expect(validateQuery({}, res, rootSchema, { fallbackPath: "search" })).toBeNull();
    expect(sent.body).toEqual({ error: "search: never" });
  });

  test("validateParams reads req.params", () => {
    const { res, sent } = fakeRes();

    expect(validateParams({ params: { limit: "2" } }, res, schema)).toEqual({ limit: 2 });
    expect(validateParams({ params: {} }, res, schema)).toBeNull();
    expect(sent.statusCode).toBe(400);
  });

  test("validateParams names `params` for an issue with no path, and uses options.message when given", () => {
    const rootSchema = z.object({}).refine(() => false, { message: "never" });
    const first = fakeRes();
    const second = fakeRes();

    expect(validateParams({ params: {} }, first.res, rootSchema)).toBeNull();
    expect(first.sent.body).toEqual({ error: "params: never" });
    expect(
      validateParams({ params: {} }, second.res, rootSchema, { message: "Pick one." })
    ).toBeNull();
    expect(second.sent.body).toEqual({ error: "Pick one." });
  });
});

describe("one message builder for bodies, queries and params", () => {
  const PINNED = "muscle.0: String must contain at least 1 character(s)";
  const PINNED_SECOND = "muscle.1: String must contain at least 1 character(s)";
  /**
   * @param {PropertyKey[]} path
   * @param {string} [message]
   */
  const issue = (path, message = "Too big") => ({ issues: [{ path, message }] });

  test("a body issue keeps an array index in its path", () => {
    expect(getValidationMessage(issue(["sets", 0, "reps"]))).toBe("sets.0.reps: Too big");
  });

  test("a body issue with no path names the request", () => {
    expect(getValidationMessage(issue([]))).toBe("request: Too big");
  });

  test("a body error with no issue says the body is invalid", () => {
    expect(getValidationMessage(undefined)).toBe("Invalid request body.");
    expect(getValidationMessage({ issues: [] })).toBe("Invalid request body.");
  });

  test("a query error with no issue says the request is invalid", () => {
    expect(getSchemaValidationMessage(undefined, "query")).toBe("Invalid request.");
  });

  test("cuts a message to 240 characters", () => {
    expect(getValidationMessage(issue(["name"], "x".repeat(400)))).toHaveLength(240);
    expect(getSchemaValidationMessage(issue(["name"], "x".repeat(400)), "query")).toHaveLength(240);
  });

  test("a wger list filter with an empty entry is refused at that entry", () => {
    const { error } = validateSchemaInput(wgerExercisesQuerySchema, { muscle: [""] }, "query");

    expect(error).toBe(PINNED);
  });

  test("a wger list filter names the empty entry by its index, not the first", () => {
    const { error } = validateSchemaInput(wgerExercisesQuerySchema, { muscle: ["5", ""] }, "query");

    expect(error).toBe(PINNED_SECOND);
  });
});
