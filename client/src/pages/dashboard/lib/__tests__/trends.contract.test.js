/**
 * The panel's "felt harder" flag and the plan's RPE deload are one rule in two
 * places; this runs both on the same sessions. Every case ends before this week,
 * the part of the history both read.
 */
import { describe, expect, test } from "vitest";
import { trendsOf } from "../trends";
import { buildProgression } from "../../../../../../server/src/services/planning/progression.js";

const TODAY = "2026-11-04";
const LIFT = "Contract lift";
const DATES = ["2026-10-19", "2026-10-23", "2026-10-28"];

/**
 * @param {number | null} rpe
 * @param {number | null} [loadKg]
 */
const set = (rpe, loadKg = 100) => ({ reps: 5, loadKg, rpe });

/**
 * @param {Record<string, unknown>[][]} setsBySession
 * @param {string[]} [dates]
 */
const logged = (setsBySession, dates = DATES) =>
  setsBySession.map((sets, index) => ({
    id: `s-${index}`,
    date: dates[index],
    createdAt: `${dates[index]}T10:00:00.000Z`,
    exerciseSets: [{ name: LIFT, sets }]
  }));

/** @param {ReturnType<typeof logged>} sessions */
const planDeloads = (sessions) => {
  const progression = buildProgression({
    plan: {
      level: "intermediate",
      injuries: "",
      payload:
        /** @type {import("../../../../../../server/src/services/dashboard/planPayloadService.js").PlanPayload} */ (
          /** @type {unknown} */ ({
            days: [{ prescriptions: [{ name: LIFT, sets: 3, reps: { min: 3, max: 8 } }] }]
          })
        )
    },
    sessions,
    decisions: {},
    today: TODAY,
    notes: ""
  });
  return progression?.lifts[0].why.startsWith("RPE rose") ?? false;
};

/** @param {ReturnType<typeof logged>} sessions */
const panelFlags = (sessions) => trendsOf(sessions, TODAY).some((trend) => trend.flag === "effort");

describe("the panel's effort flag agrees with the plan's deload", () => {
  test.each([
    ["a rise past 8", logged([[set(7)], [set(8)], [set(9)]]), true],
    ["a rise ending at 8", logged([[set(6)], [set(7)], [set(8)]]), false],
    ["a flat effort", logged([[set(9)], [set(9)], [set(9)]]), false],
    ["a changed load", logged([[set(7, 97.5)], [set(8)], [set(9)]]), false],
    ["a missing RPE", logged([[set(7)], [set(null)], [set(9)]]), false],
    ["two sessions", logged([[set(8)], [set(9)]], DATES.slice(1)), false],
    ["a lighter back-off set", logged([[set(7), set(10, 80)], [set(8.5)], [set(9)]]), true],
    [
      "averaged sets",
      logged([
        [set(7), set(8)],
        [set(8), set(8.5)],
        [set(8), set(9)]
      ]),
      true
    ],
    [
      "an older hard session",
      logged([[set(9.5)], [set(7)], [set(8)], [set(9)]], ["2026-10-12", ...DATES]),
      true
    ],
    [
      "a first session outside the window",
      logged([[set(7)], [set(8)], [set(9)]], ["2026-10-04", "2026-10-23", "2026-10-28"]),
      false
    ]
  ])("%s", (_label, sessions, expected) => {
    expect(planDeloads(sessions)).toBe(expected);
    expect(panelFlags(sessions)).toBe(expected);
  });
});
