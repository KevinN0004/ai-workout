/**
 * Units, locale and form-value helpers shared by the home flow and its preview,
 * sign-up, the dashboard, the workout page and the profile mapping: name
 * splitting, the visitor's measurement system, local date keys, height and
 * weight conversion, and reading a value that may be absent as a number or null.
 */

/**
 * The regions that measure height in feet and inches and weight in pounds.
 * getPreferredMeasurementSystem picks App's units by it, and usePreviewDerivedData
 * the walkthrough's.
 */
export const IMPERIAL_REGION_CODES = new Set(["US", "LR", "MM"]);

/**
 * Splits a full name at whitespace: the first word is the first name and the
 * rest, rejoined with single spaces, the last name. Blank input gives two
 * empty strings.
 * @param {unknown} nameValue
 */
export const splitFullName = (nameValue) => {
  const nameParts = String(nameValue || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!nameParts.length) {
    return { firstName: "", lastName: "" };
  }
  return {
    firstName: nameParts[0],
    lastName: nameParts.slice(1).join(" ")
  };
};

/**
 * The region of a locale tag, upper-cased ("en-US" and "en_us" both give "US"),
 * or "" when there is none. Intl.Locale reads the tag, so a script subtag is not
 * taken for the region ("zh-Hant-TW" gives "TW"). A tag it cannot parse falls
 * back to its second subtag.
 * @param {unknown} locale
 */
export const getRegionFromLocale = (locale) => {
  if (!locale || typeof locale !== "string") return "";
  try {
    // Intl.Locale takes hyphens only, and returns the region upper-cased.
    return new Intl.Locale(locale.replace(/_/g, "-")).region || "";
  } catch {
    const localeParts = locale.split(/[-_]/).filter(Boolean);
    return localeParts.length > 1 ? localeParts[1].toUpperCase() : "";
  }
};

/**
 * "imperial" when any of the browser's preferred locales, not only the first,
 * names a region in IMPERIAL_REGION_CODES; otherwise, and with no navigator,
 * "metric".
 */
export const getPreferredMeasurementSystem = () => {
  if (typeof navigator === "undefined") return "metric";
  const locales =
    Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language];
  for (const locale of locales) {
    const region = getRegionFromLocale(locale);
    if (IMPERIAL_REGION_CODES.has(region)) {
      return "imperial";
    }
  }
  return "metric";
};

/**
 * `date` as YYYY-MM-DD in the visitor's own time zone. Built from local getters,
 * because toISOString would give the UTC date. getLocalDateKey and the
 * dashboard's date keys share it.
 * @param {Date} date
 */
export const toLocalDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

/** Today as YYYY-MM-DD in the visitor's own time zone, the date the log forms default to. */
export const getLocalDateKey = () => toLocalDateKey(new Date());

/**
 * A value as a number, or null when it is absent (null, undefined, or an empty
 * or blank string) or not a number. It guards before it coerces, because
 * `Number(null)`, `Number("")` and `Number(" ")` are all 0: testing afterwards
 * would turn a missing reading into a measured zero, while a measured 0 stays
 * 0. Same shape as toNumberOrNull in the server's repositories/rowValues.js.
 * @param {unknown} value
 */
export const toNumberOrNull = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Feet and inches, as form values, to whole centimetres as a string. A blank or
 * non-numeric part counts as zero, and a zero total gives "" rather than "0".
 * @param {unknown} feetValue
 * @param {unknown} inchesValue
 */
export const toCmFromFeetInches = (feetValue, inchesValue) => {
  const feetNum = Number(feetValue);
  const inchesNum = Number(inchesValue);
  if (Number.isNaN(feetNum) && Number.isNaN(inchesNum)) return "";
  const totalInches =
    (Number.isNaN(feetNum) ? 0 : feetNum * 12) + (Number.isNaN(inchesNum) ? 0 : inchesNum);
  if (!totalInches) return "";
  return String(Math.round(totalInches * 2.54));
};

/**
 * Centimetres to `{ feet, inches }` as strings, with the inches rounded and 12
 * of them carried into a foot. A blank, zero or non-numeric value gives two
 * empty strings.
 * @param {unknown} cmValue
 */
export const toFeetInchesFromCm = (cmValue) => {
  const cmNum = Number(cmValue);
  if (!cmNum || Number.isNaN(cmNum)) return { feet: "", inches: "" };
  const totalInches = cmNum / 2.54;
  let feet = Math.floor(totalInches / 12);
  let inches = Math.round(totalInches - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet: String(feet), inches: String(inches) };
};

/** Kilograms in one pound, exact by definition; every conversion uses it. */
export const KG_PER_LB = 0.45359237;

/**
 * A weight in `fromUnit` to kilograms as a string: from "lb" it converts and
 * rounds to a whole kilogram, and any other unit passes the number through. A
 * falsy value (the number 0 included) or a blank string gives "", and a
 * non-numeric one comes back unchanged.
 * @param {string | number | null | undefined} value
 * @param {string} fromUnit
 * @returns {string}
 */
export const toKg = (value, fromUnit) => {
  if (!value) return "";
  if (typeof value === "string" && value.trim() === "") return "";
  const num = Number(value);
  // Only a string gets here not a number: NaN, the one number that is not one,
  // is falsy and returned above.
  if (Number.isNaN(num)) return /** @type {string} */ (value);
  return fromUnit === "lb" ? String(Math.round(num * KG_PER_LB)) : String(num);
};

/**
 * toKg's mirror: to whole pounds from "kg", with falsy and non-numeric input
 * handled the same way.
 * @param {string | number | null | undefined} value
 * @param {string} fromUnit
 * @returns {string}
 */
export const toLb = (value, fromUnit) => {
  if (!value) return "";
  if (typeof value === "string" && value.trim() === "") return "";
  const num = Number(value);
  // Only a string gets here not a number: NaN, the one number that is not one,
  // is falsy and returned above.
  if (Number.isNaN(num)) return /** @type {string} */ (value);
  return fromUnit === "kg" ? String(Math.round(num / KG_PER_LB)) : String(num);
};

/**
 * The unit a weight is shown and typed in, body weight and loads alike: kg, or
 * lb for the imperial system. Body weight is stored in pounds (owner decision,
 * 2026-11-29) and loads in kg (006_exercise_sets.sql), whatever the region.
 * @param {string} measurementSystem
 * @returns {"kg" | "lb"}
 */
export const weightUnit = (measurementSystem) => (measurementSystem === "imperial" ? "lb" : "kg");

/**
 * The height and weight units of `measurementSystem`: ft and lb for the
 * imperial system, cm and kg otherwise. Settings reads them for the stored
 * profile's system.
 * @param {string} measurementSystem
 * @returns {{ heightUnit: "ft" | "cm", weightUnit: "lb" | "kg" }}
 */
export const unitsForSystem = (measurementSystem) => ({
  heightUnit: measurementSystem === "imperial" ? "ft" : "cm",
  weightUnit: weightUnit(measurementSystem)
});

/**
 * The height and weight units the region reads: cm and kg, or ft and lb for the
 * imperial system. The home flow and sign-up both start in them. Typed as plain
 * strings, because App seeds string state from it.
 * @returns {{ heightUnit: string, weightUnit: string }}
 */
export const preferredUnits = () => unitsForSystem(getPreferredMeasurementSystem());

/**
 * A body weight stored in pounds, or a difference of two, as the region shows
 * it: in kg to a tenth, or in pounds as stored; null when it is absent or not a
 * number, guarded before it converts (toNumberOrNull).
 * @param {unknown} lb
 * @param {string} measurementSystem
 * @returns {number | null}
 */
export const fromBodyWeightLb = (lb, measurementSystem) => {
  const pounds = toNumberOrNull(lb);
  if (pounds === null) return null;
  if (measurementSystem === "imperial") return pounds;
  return Math.round(pounds * KG_PER_LB * 10) / 10;
};

/**
 * A body weight typed in the region's unit as the pounds the server stores, to
 * two decimals: "" when it is blank or not a number, so a blank is never sent
 * as 0. A measured 0 stays "0" for the server to refuse.
 * @param {unknown} typed
 * @param {string} measurementSystem
 * @returns {string}
 */
export const toBodyWeightLb = (typed, measurementSystem) => {
  const value = toNumberOrNull(typed);
  if (value === null) return "";
  if (measurementSystem === "imperial") return String(value);
  return String(Math.round((value / KG_PER_LB) * 100) / 100);
};

/**
 * A distance in meters as "5.0 km", or "3.1 mi" for the imperial system, to a
 * tenth; null when it is absent, not a finite number, or not above 0, since
 * Strava sends 0 for an activity with no distance (roadmap C2). It guards
 * before it converts, as toNumberOrNull does.
 * @param {unknown} meters
 * @param {string} measurementSystem
 */
export const toKmOrMi = (meters, measurementSystem) => {
  const value = toNumberOrNull(meters);
  if (value === null || value <= 0) return null;
  return measurementSystem === "imperial"
    ? `${(value / 1609.344).toFixed(1)} mi`
    : `${(value / 1000).toFixed(1)} km`;
};
