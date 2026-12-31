/**
 * Turns request and setting values into stored ones: text trimmed and capped,
 * links kept only when http(s), numbers range-checked, and absent input kept
 * absent rather than read as 0. Shared by routes, services and index.js.
 */

/**
 * Trims a string and cuts it to `maxLen`; anything that is not a string is "".
 * @param {unknown} value
 * @param {number} [maxLen]
 */
export const cleanText = (value, maxLen = 120) =>
  typeof value === "string" ? value.trim().slice(0, maxLen) : "";

/**
 * `cleanText` of `value`, kept only when it parses as an http or https URL;
 * anything else, a javascript: or data: URL or a relative path among them, is
 * "". For a link the app renders as an `<a href>`.
 * @param {unknown} value
 * @param {number} [maxLen]
 */
export const cleanHttpUrl = (value, maxLen = 320) => {
  const text = cleanText(value, maxLen);
  if (!text) return "";
  try {
    const { protocol } = new URL(text);
    return protocol === "http:" || protocol === "https:" ? text : "";
  } catch {
    return "";
  }
};

/**
 * Puts text on one line, for a value interpolated into a single prompt line:
 * every run of whitespace, newlines included, becomes one space, and the ends
 * are trimmed, so the value cannot start a line of its own. Anything that is
 * not a string is "".
 *
 * @param {unknown} value
 */
export const collapseWhitespace = (value) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

/**
 * A finite number within [min, max], or null. Absent input (null, undefined,
 * or an empty or blank string) is null rather than the 0 `Number()` would
 * make it.
 *
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 */
export const toNullableNumber = (value, min, max) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
};

/**
 * A positive integer, or `fallback`. index.js and the rate limiters read their
 * positive integer settings with it, and index.js hands it to generateRoutes.js
 * and the HTTP cache. It guards absent input before it coerces: the `> 0` would
 * also reject the 0 that `Number(null)` and `Number("")` make, but only by
 * accident of the range, and a copy of this shape for a range that includes 0
 * needs the guard to be right.
 *
 * @param {unknown} value
 * @param {number} fallback
 */
export const toPositiveInt = (value, fallback) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

/**
 * Cleans a list of strings, or a single string, with cleanText: empties are
 * dropped and the first `maxItems` kept.
 *
 * @param {unknown} value
 * @param {number} [maxItems]
 * @param {number} [maxLen]
 */
export const toCleanArray = (value, maxItems = 8, maxLen = 60) =>
  (Array.isArray(value) ? value : [value])
    .map((item) => cleanText(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);

/**
 * Like toCleanArray, but each item may be a string or an object carrying a
 * `name`, and anything that is not an array gives [].
 *
 * @param {unknown} value
 * @param {number} [maxItems]
 * @param {number} [maxLen]
 */
export const toCleanNameArray = (value, maxItems = 10, maxLen = 120) =>
  (Array.isArray(value) ? value : [])
    .map((item) => cleanText(typeof item === "string" ? item : item?.name, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
