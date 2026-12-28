import { describe, expect, test } from "vitest";
import { lastDays, sleepMinutesByDay, valuesByDay } from "../healthDays";

/** @param {number} day @param {number} hour @param {number} [minute] */
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
/** @param {string} startDate @param {string} endDate @param {unknown} [value] */
const span = (startDate, endDate, value) => ({ startDate, endDate, value });

describe("lastDays", () => {
  test("gives each day's local midnight, oldest first, ending today", () => {
    const days = lastDays(new Date(2026, 11, 27, 15, 30), 3);
    expect(days.map((day) => day.key)).toEqual(["2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(days[0].start).toEqual(new Date(2026, 11, 25));
  });
});

describe("valuesByDay", () => {
  test("keys a day's bucket by its middle, so a clock change keeps the day", () => {
    expect(valuesByDay([span(at(25, 23), at(26, 23), 4000)])).toEqual({ "2026-12-26": 4000 });
  });

  test("keeps a measured zero and drops a missing value", () => {
    /** @param {unknown} value */
    const day = (value) => [span(at(26, 0), at(27, 0), value)];
    expect(valuesByDay(day(0))).toEqual({ "2026-12-26": 0 });
    for (const absent of [null, undefined, "", " ", "none"]) {
      expect(valuesByDay(day(absent))).toEqual({});
    }
  });
});

describe("sleepMinutesByDay", () => {
  test("gives a night to the day it ends", () => {
    expect(sleepMinutesByDay([span(at(25, 23), at(26, 7))])).toEqual({ "2026-12-26": 480 });
  });

  test("counts overlapping sessions once, in any order", () => {
    const samples = [
      span(at(26, 1), at(26, 7)),
      span(at(25, 23), at(26, 6)),
      span(at(26, 2), at(26, 3))
    ];
    expect(sleepMinutesByDay(samples)).toEqual({ "2026-12-26": 480 });
  });

  test("adds a nap to the same day's night", () => {
    const samples = [span(at(25, 23), at(26, 6)), span(at(26, 14), at(26, 14, 30))];
    expect(sleepMinutesByDay(samples)).toEqual({ "2026-12-26": 450 });
  });

  test("ignores a session with no usable times", () => {
    const samples = [span("", at(26, 6)), span(at(26, 6), at(26, 6))];
    expect(sleepMinutesByDay(samples)).toEqual({});
  });
});
