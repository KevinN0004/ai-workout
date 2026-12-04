import { afterEach, describe, expect, test, vi } from "vitest";
import {
  fromBodyWeightLb,
  getLocalDateKey,
  toLocalDateKey,
  getPreferredMeasurementSystem,
  preferredUnits,
  getRegionFromLocale,
  KG_PER_LB,
  splitFullName,
  toCmFromFeetInches,
  toFeetInchesFromCm,
  toKg,
  toBodyWeightLb,
  toKmOrMi,
  toLb,
  unitsForSystem,
  weightUnit
} from "../units";

// The zone the run started in, restored after each test that pins its own.
const SYSTEM_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

// Measurement conversion and the locale guess that decides which units a user
// is shown. Pure functions, previously at 54% and only reached incidentally
// through page tests. A wrong conversion here is a wrong weight or height on
// screen, and those numbers feed the profile the planner reads.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("splitFullName", () => {
  test("splits on the first space", () => {
    expect(splitFullName("Jordan Kim")).toEqual({ firstName: "Jordan", lastName: "Kim" });
  });

  // Everything after the first token is the surname, so double-barrelled and
  // multi-word names survive a round trip through the profile form.
  test("keeps a multi-word surname together", () => {
    expect(splitFullName("Ana Maria de la Cruz")).toEqual({
      firstName: "Ana",
      lastName: "Maria de la Cruz"
    });
  });

  test("returns an empty surname for a single name", () => {
    expect(splitFullName("Prince")).toEqual({ firstName: "Prince", lastName: "" });
  });

  test("collapses runs of whitespace rather than making empty parts", () => {
    expect(splitFullName("  Jordan   Kim  ")).toEqual({ firstName: "Jordan", lastName: "Kim" });
  });

  test.each([
    ["an empty string", ""],
    ["only spaces", "   "],
    ["null", null],
    ["undefined", undefined]
  ])("returns two empty strings for %s", (_label, input) => {
    expect(splitFullName(input)).toEqual({ firstName: "", lastName: "" });
  });
});

describe("getRegionFromLocale", () => {
  test.each([
    ["en-US", "US"],
    ["en_US", "US"],
    ["en-us", "US"],
    ["fr-CA", "CA"]
  ])("reads the region out of %s", (locale, expected) => {
    expect(getRegionFromLocale(locale)).toBe(expected);
  });

  // A bare language has no region, and Intl.Locale does not invent one.
  test("returns nothing for a bare language", () => {
    expect(getRegionFromLocale("en")).toBe("");
  });

  // A script subtag sits between the language and the region, so the second
  // subtag is not always the region.
  test.each([
    ["zh-Hant-TW", "TW"],
    ["en-Latn-US", "US"],
    ["sr-Latn-RS", "RS"]
  ])("reads the region, not the script, out of %s", (locale, expected) => {
    expect(getRegionFromLocale(locale)).toBe(expected);
  });

  test("a script with no region gives no region", () => {
    expect(getRegionFromLocale("zh-Hant")).toBe("");
  });

  // Intl.Locale refuses a doubled separator; the fallback still reads the
  // second subtag, as before.
  test("a tag Intl.Locale cannot parse falls back to its second subtag", () => {
    expect(getRegionFromLocale("en--us")).toBe("US");
  });

  test.each([
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
    ["a number", 42]
  ])("returns nothing for %s", (_label, input) => {
    expect(getRegionFromLocale(input)).toBe("");
  });

  // Intl.Locale throws on a malformed tag, and that must not reach a caller.
  test("returns nothing rather than throwing on a malformed tag", () => {
    expect(() => getRegionFromLocale("!!!")).not.toThrow();
    expect(getRegionFromLocale("!!!")).toBe("");
  });
});

describe("getPreferredMeasurementSystem", () => {
  /**
   * @param {string[] | undefined} languages
   * @param {string} [language]
   */
  const withLanguages = (languages, language) => {
    vi.stubGlobal("navigator", { languages, language });
  };

  // The three countries that do not use metric for body measurements.
  test.each(["en-US", "en-LR", "my-MM"])("chooses imperial for %s", (locale) => {
    withLanguages([locale]);

    expect(getPreferredMeasurementSystem()).toBe("imperial");
  });

  test("chooses imperial for a US locale that names its script", () => {
    withLanguages(["en-Latn-US"]);

    expect(getPreferredMeasurementSystem()).toBe("imperial");
  });

  test.each(["en-GB", "fr-FR", "ja-JP", "en"])("chooses metric for %s", (locale) => {
    withLanguages([locale]);

    expect(getPreferredMeasurementSystem()).toBe("metric");
  });

  // The list is in preference order, so any imperial entry counts.
  test("chooses imperial when it appears later in the list", () => {
    withLanguages(["fr-FR", "en-US"]);

    expect(getPreferredMeasurementSystem()).toBe("imperial");
  });

  test("falls back to the single language when there is no list", () => {
    withLanguages(undefined, "en-US");

    expect(getPreferredMeasurementSystem()).toBe("imperial");
  });

  test("falls back to the single language when the list is empty", () => {
    withLanguages([], "en-US");

    expect(getPreferredMeasurementSystem()).toBe("imperial");
  });

  // Metric is the default for everyone the list does not name.
  test("defaults to metric when the locale says nothing", () => {
    withLanguages([], undefined);

    expect(getPreferredMeasurementSystem()).toBe("metric");
  });

  // With no navigator there is no locale to read, and reading one would throw.
  test("chooses metric when there is no navigator at all", () => {
    vi.stubGlobal("navigator", undefined);

    expect(getPreferredMeasurementSystem()).toBe("metric");
  });
});

describe("getLocalDateKey", () => {
  // Deliberately built from local getters rather than toISOString. A user in a
  // negative offset late at night is already on tomorrow's date in UTC, and
  // logging a meal would file it under the wrong day.
  test("uses the local date, not the UTC one", () => {
    vi.useFakeTimers();
    // 23:30 on 2 March in a UTC-5 zone is 04:30 on 3 March UTC.
    vi.setSystemTime(new Date(2026, 2, 2, 23, 30, 0));

    expect(getLocalDateKey()).toBe("2026-03-02");
  });

  test("pads the month and day to two digits", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, 5, 12, 0, 0));

    expect(getLocalDateKey()).toBe("2026-01-05");
  });

  test("always produces a sortable yyyy-mm-dd key", () => {
    expect(getLocalDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("toLocalDateKey", () => {
  // CI runs in UTC, where a toISOString().slice(0, 10) reading agrees with the
  // local one, so the zones are set here: 23:30 on 2 March is already 3 March in
  // UTC west of it (Los Angeles), and 00:00 on 5 January is still 4 January in
  // UTC east of it (Tokyo).
  test.each(["America/Los_Angeles", "UTC", "Asia/Tokyo"])(
    "is a date's own local day, padded, whatever its UTC day, in %s",
    (zone) => {
      process.env.TZ = zone;
      try {
        expect(toLocalDateKey(new Date(2026, 2, 2, 23, 30, 0))).toBe("2026-03-02");
        expect(toLocalDateKey(new Date(2026, 0, 5, 0, 0, 0))).toBe("2026-01-05");
      } finally {
        process.env.TZ = SYSTEM_ZONE;
      }
    }
  );
});

describe("toCmFromFeetInches", () => {
  test.each([
    [5, 10, "178"],
    [6, 0, "183"],
    [5, 0, "152"],
    [0, 10, "25"]
  ])("converts %s ft %s in to %s cm", (feet, inches, expected) => {
    expect(toCmFromFeetInches(feet, inches)).toBe(expected);
  });

  test("accepts the strings a form field produces", () => {
    expect(toCmFromFeetInches("5", "10")).toBe("178");
  });

  // A blank field counts as zero of that unit rather than voiding the whole
  // measurement, so someone entering only feet still gets a height.
  test("treats a missing part as zero", () => {
    expect(toCmFromFeetInches(6, "")).toBe("183");
    expect(toCmFromFeetInches("", 10)).toBe("25");
  });

  test("returns nothing when the result would be zero height", () => {
    expect(toCmFromFeetInches(0, 0)).toBe("");
    expect(toCmFromFeetInches("", "")).toBe("");
  });

  test("returns nothing when neither part is a number", () => {
    expect(toCmFromFeetInches("tall", "ish")).toBe("");
  });
});

describe("toFeetInchesFromCm", () => {
  test.each([
    [178, "5", "10"],
    [183, "6", "0"],
    // 152cm is 59.84in: 4ft and 11.84in, which rounds up and carries.
    [152, "5", "0"],
    [160, "5", "3"]
  ])("converts %s cm to %s ft %s in", (cm, feet, inches) => {
    const result = toFeetInchesFromCm(cm);
    expect(result.feet).toBe(feet);
    expect(result.inches).toBe(inches);
  });

  // Rounding the remainder can land on a full twelve inches, which has to
  // carry into the feet rather than be shown as 5 ft 12 in.
  test("carries a rounded twelve inches into the next foot", () => {
    // 182.7cm is 71.93in -- 5ft and 11.93in, which rounds to 12.
    const result = toFeetInchesFromCm(182.7);

    expect(result).toEqual({ feet: "6", inches: "0" });
  });

  test("never reports twelve inches at any height", () => {
    for (let cm = 120; cm <= 220; cm += 0.1) {
      expect(Number(toFeetInchesFromCm(cm).inches)).toBeLessThan(12);
    }
  });

  test("accepts the string a form field produces", () => {
    expect(toFeetInchesFromCm("178")).toEqual({ feet: "5", inches: "10" });
  });

  test.each([
    ["zero", 0],
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
    ["text", "tall"]
  ])("returns empty parts for %s", (_label, input) => {
    expect(toFeetInchesFromCm(input)).toEqual({ feet: "", inches: "" });
  });
});

describe("weight conversion", () => {
  // The one constant is the exact definition. 190.7 lb is the first tenth of a
  // pound where it and the 0.453592 the converters used to carry round apart.
  test("converts with the exact pound", () => {
    expect(toKg("190.7", "lb")).toBe("87");
    expect(KG_PER_LB).toBe(0.45359237);
  });

  test("reads a blank string as no weight, not as 0", () => {
    expect(toKg(" ", "lb")).toBe("");
    // A number never reaches the blank test, and passes through as before.
    expect(toKg(76, "kg")).toBe("76");
    expect(toLb(" ", "kg")).toBe("");
  });

  test("converts pounds to kilograms", () => {
    expect(toKg("168", "lb")).toBe("76");
  });

  test("leaves a kilogram value alone", () => {
    expect(toKg("76", "kg")).toBe("76");
  });

  test("converts kilograms to pounds", () => {
    expect(toLb("76", "kg")).toBe("168");
  });

  test("leaves a pound value alone", () => {
    expect(toLb("168", "lb")).toBe("168");
  });

  // Both conversions round to whole units, so a round trip is close but not
  // guaranteed identical. Pinning the tolerance stops a future change turning
  // a 1kg drift into a larger one.
  test("round-trips within a kilogram", () => {
    for (const kg of [50, 63, 76, 90, 110]) {
      const back = Number(toKg(toLb(String(kg), "kg"), "lb"));
      expect(Math.abs(back - kg)).toBeLessThanOrEqual(1);
    }
  });

  test.each([
    ["an empty string", ""],
    ["null", null],
    ["undefined", undefined],
    ["zero", 0]
  ])("returns an empty string for %s", (_label, input) => {
    expect(toKg(input, "lb")).toBe("");
    expect(toLb(input, "kg")).toBe("");
  });

  // A half-typed value is handed back untouched so the field does not clear
  // itself under the user mid-entry.
  test("returns unusable text unchanged rather than blanking the field", () => {
    expect(toKg("seventy", "lb")).toBe("seventy");
    expect(toLb("seventy", "kg")).toBe("seventy");
  });

  test("never converts twice for an unknown source unit", () => {
    expect(toKg("76", "stone")).toBe("76");
    expect(toLb("168", "stone")).toBe("168");
  });
});

// An imported workout's distance (roadmap C2), in the visitor's units.
// Body weight is stored in pounds (goals.targetWeight, progress_metrics.weight_lb)
// and shown and typed in the region's unit, as lift loads are (owner decision,
// 2026-11-29).
describe("body weight in the region's unit", () => {
  test("is kg, or lb for the imperial system, for body weight and loads alike", () => {
    expect(weightUnit("metric")).toBe("kg");
    expect(weightUnit("imperial")).toBe("lb");
    expect(weightUnit("")).toBe("kg");
  });

  test("a stored weight shows in kg to a tenth, and in pounds as stored", () => {
    expect(fromBodyWeightLb(176.37, "metric")).toBe(80);
    expect(fromBodyWeightLb(160, "metric")).toBe(72.6);
    expect(fromBodyWeightLb("160.5", "imperial")).toBe(160.5);
  });

  test("a stored difference converts the same way", () => {
    expect(fromBodyWeightLb(-4.4, "metric")).toBe(-2);
  });

  test.each([null, undefined, "", "heavy"])("shows nothing for %s", (value) => {
    expect(fromBodyWeightLb(value, "metric")).toBeNull();
    expect(fromBodyWeightLb(value, "imperial")).toBeNull();
  });

  test("a weight typed in kg is sent as pounds, to two decimals", () => {
    expect(toBodyWeightLb("80", "metric")).toBe("176.37");
    expect(toBodyWeightLb("72.6", "metric")).toBe("160.06");
  });

  test("a weight typed in pounds is sent as typed", () => {
    expect(toBodyWeightLb("160", "imperial")).toBe("160");
  });

  test("a kg weight survives the round trip to a tenth", () => {
    for (const kg of [37, 62.5, 80, 181]) {
      expect(fromBodyWeightLb(toBodyWeightLb(String(kg), "metric"), "metric")).toBe(kg);
    }
  });

  test.each([null, undefined, "", "  ", "heavy"])("sends %s as blank, never as 0", (value) => {
    expect(toBodyWeightLb(value, "metric")).toBe("");
    expect(toBodyWeightLb(value, "imperial")).toBe("");
  });

  test("keeps a measured 0, which the server then refuses", () => {
    expect(toBodyWeightLb("0", "metric")).toBe("0");
    expect(fromBodyWeightLb(0, "metric")).toBe(0);
  });
});

describe("toKmOrMi", () => {
  test("shows meters as kilometers, or as miles for the imperial system, to a tenth", () => {
    expect(toKmOrMi(5000, "metric")).toBe("5.0 km");
    expect(toKmOrMi(5000, "imperial")).toBe("3.1 mi");
    expect(toKmOrMi("42195", "metric")).toBe("42.2 km");
  });
});

describe("preferredUnits", () => {
  test("is cm and kg in a metric region", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");

    expect(preferredUnits()).toEqual({ heightUnit: "cm", weightUnit: "kg" });
  });

  test("is ft and lb in an imperial one", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");

    expect(preferredUnits()).toEqual({ heightUnit: "ft", weightUnit: "lb" });
  });
});

describe("unitsForSystem", () => {
  test.each([
    ["imperial", { heightUnit: "ft", weightUnit: "lb" }],
    ["metric", { heightUnit: "cm", weightUnit: "kg" }],
    ["", { heightUnit: "cm", weightUnit: "kg" }]
  ])("%j reads %j", (system, units) => {
    expect(unitsForSystem(system)).toEqual(units);
  });
});
