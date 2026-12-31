import { describe, expect, test } from "vitest";
import {
  allowedCardioValues,
  allowedExperienceValues,
  allowedGoalValues,
  allowedNutritionValues,
  allowedSleepValues,
  allowedTrainingDayValues,
  buildDashboard,
  buildProfile,
  buildSavedExerciseEntry,
  buildWorkoutSessionEntry,
  cleanHttpUrl,
  defaultDashboard,
  defaultGoals,
  defaultProfile
} from "../dashboardDataBuildersService.js";

// The sets a workout body carries (roadmap B1). The schema has already
// checked them; the builder cleans them as it cleans every other field, keeps
// "not sent" apart from "sent empty", and names the exercises from the cards
// when no names came.
describe("buildWorkoutSessionEntry's exercise sets", () => {
  const squat = {
    name: "  Squat ",
    sets: [{ reps: "5", seconds: null, loadKg: "100.5", rpe: 8 }]
  };
  const plank = { name: "Plank", sets: [{ reps: null, seconds: 30, loadKg: "", rpe: null }] };

  test("carries the sets through, cleaned", () => {
    const entry = buildWorkoutSessionEntry({ exerciseSets: [squat, plank] });

    expect(entry.exerciseSets).toEqual([
      { name: "Squat", sets: [{ reps: 5, seconds: null, loadKg: 100.5, rpe: 8 }] },
      { name: "Plank", sets: [{ reps: null, seconds: 30, loadKg: null, rpe: null }] }
    ]);
  });

  test("keeps 0 reps and 0 kg", () => {
    const entry = buildWorkoutSessionEntry({
      exerciseSets: [{ name: "Pull-up", sets: [{ reps: 0, seconds: null, loadKg: 0, rpe: 10 }] }]
    });

    // A body that sent sets builds an entry that keeps them.
    expect(
      /** @type {NonNullable<typeof entry.exerciseSets>} */ (entry.exerciseSets)[0].sets[0]
    ).toEqual({ reps: 0, seconds: null, loadKg: 0, rpe: 10 });
  });

  // Undefined tells the repository to keep a session's stored sets; an empty
  // list tells it to clear them. The old bundle sends neither.
  test("leaves sets undefined when none were sent, and empty when an empty list was", () => {
    expect(buildWorkoutSessionEntry({}).exerciseSets).toBeUndefined();
    expect(buildWorkoutSessionEntry({ exerciseSets: [] }).exerciseSets).toEqual([]);
  });

  test("names the exercises from the cards when no names came", () => {
    expect(buildWorkoutSessionEntry({ exerciseSets: [squat, plank] }).exercises).toEqual([
      "Squat",
      "Plank"
    ]);
  });

  test("keeps the names that came over the cards' names", () => {
    const entry = buildWorkoutSessionEntry({ exercises: ["Back squat"], exerciseSets: [squat] });

    expect(entry.exercises).toEqual(["Back squat"]);
  });

  test("keeps the old body's names and summary as they were", () => {
    const entry = buildWorkoutSessionEntry({ exercises: ["Squat"], sets: 3, reps: 8 });

    expect(entry).toMatchObject({ exercises: ["Squat"], sets: 3, reps: 8 });
    expect(entry.exerciseSets).toBeUndefined();
  });
});

// A target weight is the user's own choice, so it is absent until they save
// one: a default would be progress measured toward a number nobody picked.
describe("the target weight", () => {
  test("is not among the goals a new dashboard starts with", () => {
    expect(defaultGoals()).toEqual({ targetCalories: 2200, weeklyWorkouts: 3 });
    expect(defaultDashboard().goals).toEqual({ targetCalories: 2200, weeklyWorkouts: 3 });
  });

  test.each([
    ["absent", {}],
    ["null", { targetWeight: null }],
    ["an empty string", { targetWeight: "" }],
    ["not a number", { targetWeight: "heavy" }],
    ["below the range", { targetWeight: 79 }],
    ["above the range", { targetWeight: 401 }]
  ])("is null when the stored one is %s", (_label, goals) => {
    expect(buildDashboard({ goals }).goals).toEqual({
      targetWeight: null,
      targetCalories: 2200,
      weeklyWorkouts: 3
    });
  });

  test.each([
    [80, 80],
    ["172.5", 172.5],
    [400, 400]
  ])("is the stored one when it is in range (%s)", (stored, expected) => {
    expect(buildDashboard({ goals: { targetWeight: stored } }).goals.targetWeight).toBe(expected);
  });

  test("leaves the other goals' defaults in place", () => {
    expect(buildDashboard({ goals: { targetCalories: 50, weeklyWorkouts: 9 } }).goals).toEqual({
      targetWeight: null,
      targetCalories: 2200,
      weeklyWorkouts: 3
    });
  });
});

// buildProfile is a whitelist, not a merge: a field missing from its returned
// object literal is dropped however permissive the Zod schema is. These seven
// fields reached the server and were discarded for exactly that reason, so the
// assertions below are what stops that recurring.

describe("defaultProfile", () => {
  test("declares every persisted field", () => {
    expect(defaultProfile()).toMatchObject({
      sleep: "",
      timeline: "",
      experience: "",
      nutrition: "",
      cardio: "",
      goal: "",
      trainingDays: []
    });
  });
});

describe("buildProfile", () => {
  test("keeps an age from 16 up and drops a younger one", () => {
    expect(buildProfile({ age: 16 }).age).toBe(16);
    expect(buildProfile({ age: 15 }).age).toBeNull();
  });

  test("persists the training and lifestyle fields", () => {
    // "7 - 8 hours" has spaces around the hyphen -- that is the literal value
    // of the <option> in HomePersonalStage.jsx. An earlier version of this
    // fixture used "7-8 hours" (no spaces), which useBodyModel's lowercased
    // lookup would never match; fixtures must be built from what the form
    // actually stores, not from what looks plausible.
    const profile = buildProfile({
      sleep: "7 - 8 hours",
      timeline: "3 months",
      experience: "Intermediate",
      nutrition: "High-protein",
      cardio: "HIIT"
    });

    expect(profile).toMatchObject({
      sleep: "7 - 8 hours",
      timeline: "3 months",
      experience: "Intermediate",
      nutrition: "High-protein",
      cardio: "HIIT"
    });
  });

  test("keeps trainingDays as an array of clean strings", () => {
    expect(buildProfile({ trainingDays: ["Monday", "  Tuesday  ", ""] }).trainingDays).toEqual([
      "Monday",
      "Tuesday"
    ]);
  });

  test("does not drop a day when an earlier duplicate would have consumed a cap slot", () => {
    // A cap-then-dedupe implementation (toCleanArray's slice(0, 7) applied
    // before the Set) drops Sunday here: the leading duplicate "Monday"
    // occupies a slot within the first 7 entries, pushing Sunday past the
    // cut before dedup ever runs. Validating against the seven canonical
    // days by construction has no cap step to get this wrong.
    const eight = [
      "Monday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday"
    ];
    expect(buildProfile({ trainingDays: eight }).trainingDays).toEqual(allowedTrainingDayValues);
  });

  test("rejects a value in trainingDays that is not one of the seven days", () => {
    expect(buildProfile({ trainingDays: ["Monday", "Someday"] }).trainingDays).toEqual(["Monday"]);
  });

  // The route now rejects an oversized or invalid trainingDays payload before
  // it ever reaches buildProfile (profileInputSchema validates it as
  // z.array(z.enum(...)).max(7)), so the route-level test for this can no
  // longer exercise buildProfile's own handling of a long raw array -- it is
  // asserted here instead, calling buildProfile directly the way any other
  // caller (present or future) could. A cap-then-filter implementation here
  // (this line has tried capping the raw input at both 7 and 64 before
  // filtering) drops "Sunday" once it sits far enough past the cut; iterating
  // the seven canonical names against the full, uncapped input cannot.
  test("keeps a valid day found deep in an oversized raw array", () => {
    const junkThenSunday = Array.from({ length: 64 }, (_, i) => `junk-${i}`).concat("Sunday");
    expect(buildProfile({ trainingDays: junkThenSunday }).trainingDays).toEqual(["Sunday"]);
  });

  test("dedupes repeated entries in trainingDays", () => {
    expect(buildProfile({ trainingDays: ["Monday", "Monday", "Tuesday"] }).trainingDays).toEqual([
      "Monday",
      "Tuesday"
    ]);
  });

  test("defaults trainingDays to an array when given a non-array", () => {
    // A value the schema refuses, which a direct caller can still pass.
    expect(
      buildProfile(
        /** @type {Parameters<typeof buildProfile>[0]} */ (
          /** @type {unknown} */ ({ trainingDays: null })
        )
      ).trainingDays
    ).toEqual([]);
  });

  // A bare string is not a one-day selection. toCleanArray used to wrap a scalar
  // into a single-element array, so this returned ["Monday"]; filtering the
  // canonical days against the raw input does not, and that is the intended
  // reading -- trainingDays is a multi-select and every other array field in
  // this file already refuses to invent a list from a scalar. Unreachable over
  // HTTP, where the schema rejects a non-array outright; pinned because a direct
  // caller can still reach it and the null case above cannot tell the two
  // implementations apart.
  test("does not treat a bare string as a one-day selection", () => {
    // A value the schema refuses, which a direct caller can still pass.
    expect(
      buildProfile(
        /** @type {Parameters<typeof buildProfile>[0]} */ (
          /** @type {unknown} */ ({ trainingDays: "Monday" })
        )
      ).trainingDays
    ).toEqual([]);
  });

  test("accepts a goal from the allowed list", () => {
    expect(buildProfile({ goal: allowedGoalValues[1] }).goal).toBe(allowedGoalValues[1]);
  });

  test("rejects a goal outside the allowed list", () => {
    expect(buildProfile({ goal: "Become a wizard" }).goal).toBe("");
  });

  test("accepts a sleep option from the allowed list and rejects anything else", () => {
    expect(buildProfile({ sleep: allowedSleepValues[2] }).sleep).toBe(allowedSleepValues[2]);
    expect(buildProfile({ sleep: "A solid 9 hours" }).sleep).toBe("");
  });

  test("accepts an experience option from the allowed list and rejects anything else", () => {
    expect(buildProfile({ experience: allowedExperienceValues[0] }).experience).toBe(
      allowedExperienceValues[0]
    );
    expect(buildProfile({ experience: "Elite" }).experience).toBe("");
  });

  test("accepts a nutrition option from the allowed list and rejects anything else", () => {
    expect(buildProfile({ nutrition: allowedNutritionValues[3] }).nutrition).toBe(
      allowedNutritionValues[3]
    );
    expect(buildProfile({ nutrition: "Carnivore" }).nutrition).toBe("");
  });

  test("accepts a cardio option from the allowed list, including Mixed, and rejects anything else", () => {
    expect(buildProfile({ cardio: allowedCardioValues[7] }).cardio).toBe("Mixed");
    expect(buildProfile({ cardio: "Boxing" }).cardio).toBe("");
  });

  test("still strips genuinely unknown fields", () => {
    // A field the profile does not have, which the build must drop.
    expect(
      buildProfile(/** @type {Parameters<typeof buildProfile>[0]} */ ({ favouriteColour: "green" }))
    ).not.toHaveProperty("favouriteColour");
  });
});

// The links the app renders as <a href>: only http and https survive, so a
// stored javascript: or data: URL never reaches a page.
describe("cleanHttpUrl", () => {
  test.each([
    ["https://wger.de/media/video.mp4", "https://wger.de/media/video.mp4"],
    ["http://example.com/a", "http://example.com/a"],
    ["  https://example.com/a  ", "https://example.com/a"],
    ["HTTPS://EXAMPLE.COM/A", "HTTPS://EXAMPLE.COM/A"],
    ["javascript:alert(1)", ""],
    ["JavaScript:alert(1)", ""],
    ["java\tscript:alert(1)", ""],
    ["data:text/html,<script>alert(1)</script>", ""],
    ["/media/video.mp4", ""],
    ["not a url", ""],
    ["", ""],
    [null, ""],
    [42, ""]
  ])("%j becomes %j", (value, expected) => {
    expect(cleanHttpUrl(value, 320)).toBe(expected);
  });

  test("cuts to the length before it checks", () => {
    const long = `https://example.com/${"a".repeat(400)}`;

    expect(cleanHttpUrl(long, 320)).toBe(long.slice(0, 320));
  });
});

describe("buildSavedExerciseEntry's video link", () => {
  test("keeps an https link", () => {
    expect(buildSavedExerciseEntry({ videoUrl: "https://wger.de/v.mp4" }).videoUrl).toBe(
      "https://wger.de/v.mp4"
    );
  });

  test("stores an empty link in place of a javascript: one", () => {
    expect(buildSavedExerciseEntry({ videoUrl: "javascript:alert(1)" }).videoUrl).toBe("");
  });
});
