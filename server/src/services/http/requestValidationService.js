/**
 * Validates a query string or route params against a zod schema.
 * validateSchemaInput returns the result for the caller to answer; validateQuery
 * and validateParams answer a failure with a 400 themselves. Used by the
 * dashboard and external routes.
 */
import { validationMessage } from "./validationMessages.js";

/**
 * @param {unknown} value
 * @param {number} [maxLen]
 */
const toShortError = (value, maxLen = 240) =>
  typeof value === "string" ? value.trim().slice(0, maxLen) : "";

/**
 * The first issue in a zod error as `path: message`, cut to 240 characters. An
 * issue with no path is labelled with `fallbackPath`, and an error with no
 * issue reads `emptyMessage`. An array index stays in the path, as `sets.0`.
 *
 * @param {{ issues?: Array<{ path?: PropertyKey[], message?: string }> } | null | undefined} error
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
  return toShortError(`${path}: ${issue.message}`) || emptyMessage;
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
 * @param {string} [emptyMessage]
 */
export const validateSchemaInput = (schema, input, fallbackPath = "request", emptyMessage) => {
  const result = schema.safeParse(input, { error: validationMessage });
  if (result.success) return { data: result.data, error: "" };
  return {
    data: null,
    error: getSchemaValidationMessage(result.error, fallbackPath, emptyMessage)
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
