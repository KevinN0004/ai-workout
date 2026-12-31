import { describe, expect, test } from "vitest";
import {
  DASHBOARD_ROUTE_VIEW_MAP,
  DASHBOARD_VIEWS,
  activityOptions,
  cardioOptions,
  defaultPersonalForm,
  experienceOptions,
  goalOptions,
  nutritionOptions,
  sexOptions,
  sleepOptions
} from "../constants";
import {
  allowedActivityValues,
  allowedCardioValues,
  allowedExperienceValues,
  allowedGoalValues,
  allowedNutritionValues,
  allowedSexValues,
  allowedSleepValues
} from "../../../../server/src/services/dashboard/dashboardDataBuildersService.js";

// Every list here is duplicated on the server, which rejects anything outside
// it with a 400. A list that omits a real option therefore makes a legitimate
// dropdown choice unsaveable -- which is the defect class this whole change
// exists to close, and which has already happened once on this plan.
//
// These assertions also keep knip quiet: the lists have no importer until the
// settings field descriptors land, and CI fails on an unused export.

describe("goalOptions", () => {
  test("offers the five goals the planner prompt understands", () => {
    expect(goalOptions).toEqual([
      "Build lean strength and energy",
      "Fat loss + conditioning",
      "Mobility",
      "Recovery",
      "Cardio"
    ]);
  });
});

describe("the closed-set option lists", () => {
  test("offers the four sex values the server accepts", () => {
    expect(sexOptions).toEqual(["Female", "Male", "Non-binary", "Prefer not to say"]);
  });

  test("offers the four activity levels the server accepts", () => {
    expect(activityOptions).toEqual(["Light", "Moderate", "High", "Very high"]);
  });

  // The hyphen has spaces around it. "7-8 hours" is not a value the form can
  // produce, and an earlier draft of this plan had it wrong.
  test("spells the sleep bands exactly as the form does", () => {
    expect(sleepOptions).toEqual(["Less than 4", "4 - 6 hours", "7 - 8 hours", "More than 8"]);
  });

  test("offers the three experience levels", () => {
    expect(experienceOptions).toEqual(["Beginner", "Intermediate", "Advanced"]);
  });

  test("offers the six nutrition preferences", () => {
    expect(nutritionOptions).toEqual([
      "No preference",
      "High-protein",
      "Balanced",
      "Low-carb",
      "Vegetarian",
      "Vegan"
    ]);
  });

  // EIGHT, not seven. "Mixed" was dropped once already from a hand-written
  // copy of this list, and useBodyModel scores it 0.7 like any other.
  test("offers all eight cardio styles, including Mixed", () => {
    expect(cardioOptions).toEqual([
      "None",
      "Walking",
      "Running",
      "Cycling",
      "Rowing",
      "Swimming",
      "HIIT",
      "Mixed"
    ]);
  });
});

describe("defaultPersonalForm", () => {
  test("declares goal so the generic change handler can set it", () => {
    expect(defaultPersonalForm).toHaveProperty("goal", "");
  });
});

// The literal assertions above pin what these lists should say. This block pins
// that the server agrees, which is a different failure and the one with teeth:
// the server rejects an out-of-list value with a 400, so a divergence shows up
// to a user as a valid dropdown choice they cannot save.
//
// The running app cannot import across the wire, but a test can. Verified to
// pull the live arrays rather than resolving to something inert -- asserting a
// deliberately wrong value reports the real eight cardio entries back.
//
// Both mistakes this plan actually made -- dropping "Mixed" from cardio, and
// writing "7-8 hours" for "7 - 8 hours" -- would have failed here mechanically
// instead of needing a human to spot them.
describe("agreement with the server's allowlists", () => {
  test.each([
    ["sex", sexOptions, allowedSexValues],
    ["activity", activityOptions, allowedActivityValues],
    ["sleep", sleepOptions, allowedSleepValues],
    ["experience", experienceOptions, allowedExperienceValues],
    ["nutrition", nutritionOptions, allowedNutritionValues],
    ["cardio", cardioOptions, allowedCardioValues],
    ["goal", goalOptions, allowedGoalValues]
  ])("the %s list matches the server exactly", (_label, client, server) => {
    expect(client).toEqual(server);
  });
});

describe("the dashboard's views", () => {
  test("are the eight the page renders", () => {
    expect(DASHBOARD_VIEWS).toEqual([
      "summary",
      "workouts",
      "calories",
      "plans",
      "meal",
      "tips",
      "settings",
      "home"
    ]);
  });

  test("each is named by its own URL slug, and no slug is the summary", () => {
    expect(DASHBOARD_ROUTE_VIEW_MAP).toEqual({
      "": "summary",
      ...Object.fromEntries(DASHBOARD_VIEWS.map((view) => [view, view]))
    });
  });
});
