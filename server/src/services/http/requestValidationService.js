/**
 * Validates request input against a zod schema and words the 400. validateQuery
 * and validateParams answer a failure with a 400 themselves; validateSchemaInput
 * returns the message, and apiSchemaService's validateBody words body 400s
 * through it.
 */
import { validationMessage } from "./validationMessages.js";

/**
 * @param {string} value
 * @param {number} [maxLen]
 */
const toShortError = (value, maxLen = 240) => value.trim().slice(0, maxLen);

/**
 * The part of a zod error the message builder reads. A ZodError satisfies it.
 * @typedef {{ issues?: Array<{ path?: PropertyKey[], message?: string }> } | null | undefined} IssueSource
 */

/**
 * The first issue in a zod error as `path: message`, cut to 240 characters. An
 * issue with no path is labelled with `fallbackPath`, and an error with no
 * issue reads `emptyMessage`. An array index stays in the path, as `sets.0`.
 *
 * @param {IssueSource} error
 * @param {string} [fallbackPath]
 * @param {string} [emptyMessage]
 */
export const getSchemaValidationMessage = (
  error,
  fallbackPath = "request",
  emptyMessage = "Invalid request."
) => {
  const issue = error?.issues?.[0];
  if (!issue) return emptyMessage;
  const pathParts = Array.isArray(issue.path) ? issue.path.filter((part) => part !== "") : [];
  const path = pathParts.length ? pathParts.join(".") : fallbackPath;
  return toShortError(`${path}: ${issue.message}`);
};

/**
 * Parses `input` with `schema`, in zod 3's wording (validationMessages.js).
 * Returns `{ data, error: "" }` on success, and `{ data: null, error }` with
 * the first issue's message on failure.
 *
 * @template {import("zod").ZodType} Schema
 * @param {Schema} schema
 * @param {unknown} input
 * @param {string} [fallbackPath]
 */
export const validateSchemaInput = (schema, input, fallbackPath = "request") => {
  const result = schema.safeParse(input, { error: validationMessage });
  if (result.success) return { data: result.data, error: "" };
  return {
    data: null,
    error: getSchemaValidationMessage(result.error, fallbackPath)
  };
};

/**
 * How validateQuery and validateParams answer a failure: the field to name when
 * the issue carries no path, and a fixed message in place of the issue's.
 * @typedef {{ fallbackPath?: string, message?: string }} ValidationOptions
 */

/**
 * Validates `req.query` against `schema` and returns the parsed data. On failure
 * it answers 400 and returns null, so the route stops on a null. The error is
 * the first schema issue unless `options.message` gives a fixed one instead;
 * `options.fallbackPath` names the field when that issue carries no path.
 *
 * @template {import("zod").ZodType} S
 * @param {{ query?: unknown }} req
 * @param {import("./apiSchemaService.js").JsonResponse} res
 * @param {S} schema
 * @param {ValidationOptions} [options]
 * @returns {import("zod").output<S> | null}
 */
export const validateQuery = (req, res, schema, options = {}) => {
  const { fallbackPath = "query", message = "" } = options;
  const { data, error } = validateSchemaInput(schema, req.query || {}, fallbackPath);
  if (!error) return data;
  res.status(400).json({ error: message || error });
  return null;
};

/**
 * The same as validateQuery, for `req.params`.
 *
 * @template {import("zod").ZodType} S
 * @param {{ params?: unknown }} req
 * @param {import("./apiSchemaService.js").JsonResponse} res
 * @param {S} schema
 * @param {ValidationOptions} [options]
 * @returns {import("zod").output<S> | null}
 */
export const validateParams = (req, res, schema, options = {}) => {
  const { fallbackPath = "params", message = "" } = options;
  const { data, error } = validateSchemaInput(schema, req.params || {}, fallbackPath);
  if (!error) return data;
  res.status(400).json({ error: message || error });
  return null;
};
