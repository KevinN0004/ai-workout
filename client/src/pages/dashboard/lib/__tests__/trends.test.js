/** The D3 trend flags, each rule at its edges. "Today" is Wednesday 2026-11-04. */
import { describe, expect, test } from "vitest";
import { trendsOf } from "../trends";

const TODAY = "2026-11-04";

let saved = 0;
/**
 * @param {string} date
 * @param {unknown[]} sets
 * @param {string} [name]
 */
const session = (date, sets, name = "Squat") => {
  saved += 1;
  return {
    id: `s-${saved}`,
    date,
    createdAt: new Date(Date.UTC(2026, 0, 1) + saved * 1000).toISOString(),
    exerciseSets: [{ name, sets }]
  };
};
/**
 * @param {number | null} reps
 * @param {number | null} [loadKg]
 * @param {number | string | null} [rpe]
 */
const set = (reps, loadKg = null, rpe = null) => ({ reps, loadKg, rpe });

/** @param {unknown[]} sessions */
const flags = (sessions) => trendsOf(sessions, TODAY).map((trend) => trend.flag);

/**
 * One earlier session and two recent ones, the recent two logging `recent`.
 * @param {unknown[]} earlier
 * @param {unknown[]} recent
 */
const block = (earlier, recent = earlier) => [
  session("2026-10-12", earlier),
  session("2026-10-26", recent),
  session("2026-11-02", recent)
];

describe("a stalled lift", () => {
  test("is one whose last two weeks beat nothing from the four before", () => {
    expect(trendsOf(block([set(5, 100)]), TODAY)).toEqual([{ name: "Squat", flag: "stalled" }]);
  });

  test.each([
    ["a heavier load", set(5, 102.5)],
    ["more reps at the same load", set(6, 100)],
    ["a better e1RM at a lighter load", set(10, 95)]
  ])("is not one with %s", (_label, better) => {
    expect(flags(block([set(5, 100)], [better]))).toEqual([]);
  });

  test("is judged by its heaviest set when every set is above 10 reps", () => {
    expect(flags(block([set(12, 100)]))).toEqual(["stalled"]);
    expect(flags(block([set(12, 100)], [set(13, 100)]))).toEqual([]);
  });

  test("counts more reps only for a bodyweight lift", () => {
    expect(flags(block([set(8)]))).toEqual(["stalled"]);
    expect(flags(block([set(8)], [set(9)]))).toEqual([]);
    expect(flags(block([set(5, 100), set(10)], [set(5, 100), set(15)]))).toEqual(["stalled"]);
  });

  test("is not one when the earlier sessions carry no load and the recent ones do", () => {
    expect(flags(block([set(8)], [set(5, 100)]))).toEqual([]);
  });

  // With the last session on 11-02, recent is after 10-19 and earlier 09-21 to 10-19.
  test.each([
    ["2026-10-19", ["stalled"]],
    ["2026-10-20", []],
    ["2026-09-21", ["stalled"]],
    ["2026-09-20", []]
  ])("with its earlier session on %s, gives %j", (date, expected) => {
    const sets = [set(5, 100)];
    expect(
      flags([session(date, sets), session("2026-10-26", sets), session("2026-11-02", sets)])
    ).toEqual(expected);
  });

  test("needs two recent sessions", () => {
    const sets = [set(5, 100)];
    expect(flags([session("2026-10-12", sets), session("2026-11-02", sets)])).toEqual([]);
  });

  test("counts no session without a rep", () => {
    const sets = [set(5, 100)];
    expect(
      flags([
        session("2026-10-12", sets),
        session("2026-10-26", [set(0, 100)]),
        session("2026-11-02", sets)
      ])
    ).toEqual([]);
    expect(flags(block([set(null)]))).toEqual([]);
  });

  test.each([
    ["2026-10-21", ["stalled"]],
    ["2026-10-20", []]
  ])("last trained on %s, gives %j", (last, expected) => {
    const sets = [set(5, 100)];
    expect(
      flags([session("2026-09-29", sets), session("2026-10-13", sets), session(last, sets)])
    ).toEqual(expected);
  });
});

/**
 * Three sessions at 100 kg with no earlier session, so nothing can be stalled.
 * @param {(number | string | null)[]} rpes
 * @param {number | null} [loadKg]
 */
const run = (rpes, loadKg = 100) =>
  ["2026-10-26", "2026-10-28", "2026-11-02"].map((date, index) =>
    session(date, [set(5, loadKg, rpes[index])])
  );

describe("rising effort", () => {
  test("is three sessions at one load, each harder, the last above 8", () => {
    expect(trendsOf(run([7, 8, 9]), TODAY)).toEqual([
      { name: "Squat", flag: "effort", loadKg: 100 }
    ]);
  });

  test.each([
    ["the last at 8", run([6, 7, 8])],
    ["no rise", run([9, 9, 9])],
    ["a null RPE", run([7, null, 9])],
    ["a blank RPE", run([7, "", 9])],
    ["no load", run([7, 8, 9], null)],
    ["a 0 kg load", run([7, 8, 9], 0)],
    ["two sessions", run([7, 8, 9]).slice(1)]
  ])("is not flagged with %s", (_label, sessions) => {
    expect(flags(sessions)).toEqual([]);
  });

  test("is not flagged when the working load changed", () => {
    const [, second, third] = run([7, 8, 9]);
    expect(flags([session("2026-10-26", [set(5, 97.5, 7)]), second, third])).toEqual([]);
  });

  test("reads only the sets at a session's heaviest load", () => {
    const [, second, third] = run([7, 8, 9]);
    const first = session("2026-10-26", [set(5, 100, 7), set(5, 80, 10)]);
    expect(flags([first, second, third])).toEqual(["effort"]);
  });

  // The window opens 28 days before Monday 11-02.
  test.each([
    ["2026-10-05", true],
    ["2026-10-04", false]
  ])("with its first session on %s, is flagged: %j", (date, expected) => {
    const [, second, third] = run([7, 8, 9]);
    expect(flags([session(date, [set(5, 100, 7)]), second, third]).includes("effort")).toBe(
      expected
    );
  });

  // The later session also becomes the lift's last, so it reads as stalled too.
  test("ignores a session dated after this week", () => {
    expect(flags([...run([7, 8, 9]), session("2026-11-09", [set(5, 100, 6)])])).toContain("effort");
  });
});

describe("the flags together", () => {
  test("list the lift trained last first, its stall before its effort", () => {
    const bench = block([set(5, 80)]).map((entry) => ({
      ...entry,
      exerciseSets: [{ name: "Bench press", sets: entry.exerciseSets[0].sets }]
    }));
    const squat = [
      session("2026-10-12", [set(5, 100, 7)]),
      session("2026-10-26", [set(5, 100, 8)], "squat "),
      session("2026-11-03", [set(5, 100, 9)])
    ];

    expect(trendsOf([...bench, ...squat], TODAY)).toEqual([
      { name: "Squat", flag: "stalled" },
      { name: "Squat", flag: "effort", loadKg: 100 },
      { name: "Bench press", flag: "stalled" }
    ]);
  });

  test("ignore a session with no date, and anything that is not a list", () => {
    expect(trendsOf([session("", [set(5, 100)])], TODAY)).toEqual([]);
    expect(trendsOf(undefined, TODAY)).toEqual([]);
  });
});
