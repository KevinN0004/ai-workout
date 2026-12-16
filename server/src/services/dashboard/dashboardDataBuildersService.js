/**
 * Request input to stored values: the text and number coercions, the option
 * lists the profile accepts, the defaults, and a builder for each of the
 * workout, meal, metric, saved-exercise and profile bodies. index.js hands
 * these to the routes; apiSchemaService reads the lists.
 */
import crypto from "crypto";

/** @typedef {NonNullable<ReturnType<typeof import("../../repositories/userReadRepository.js").mapUser>>["dashboard"]} MappedDashboard */

/**
 * A stored dashboard as buildDashboard reads it: the lists mapUser loads, each
 * optional (a list that is not an array reads as empty), and the goals as
 * saved, each checked against its range.
 * @typedef {object} StoredDashboard
 * @property {MappedDashboard["workouts"]} [workouts]
 * @property {MappedDashboard["workoutSessions"]} [workoutSessions]
 * @property {MappedDashboard["calories"]} [calories]
 * @property {MappedDashboard["mealLogs"]} [mealLogs]
 * @property {MappedDashboard["progressMetrics"]} [progressMetrics]
 * @property {MappedDashboard["plans"]} [plans]
 * @property {MappedDashboard["savedExercises"]} [savedExercises]
 * @property {{ targetWeight?: unknown, targetCalories?: unknown, weeklyWorkouts?: unknown }} [goals]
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
 * A positive integer, or `fallback`. index.js reads every positive integer
 * setting with it, and hands it to generateRoutes.js and the HTTP cache. It
 * guards absent input before it coerces: the `> 0` would also reject the 0 that
 * `Number(null)` and `Number("")` make, but only by accident of the range, and a
 * copy of this shape for a range that includes 0 needs the guard to be right.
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

export const allowedSexValues = ["Female", "Male", "Non-binary", "Prefer not to say"];
export const allowedActivityValues = ["Light", "Moderate", "High", "Very high"];
// The profile's goal, which the client's planner form is seeded from.
export const allowedGoalValues = [
  "Build lean strength and energy",
  "Fat loss + conditioning",
  "Mobility",
  "Recovery",
  "Cardio"
];
// sleep, experience, nutrition and cardio are closed-set <select> dropdowns in
// HomePersonalStage.jsx, not free text, and useBodyModel.js looks each one up
// in an exact-match lowercased map -- so they are validated as closed sets,
// like sex, activity and goal above. timeline stays cleanText: it is a
// free-text input.
export const allowedSleepValues = ["Less than 4", "4 - 6 hours", "7 - 8 hours", "More than 8"];
export const allowedExperienceValues = ["Beginner", "Intermediate", "Advanced"];
export const allowedNutritionValues = [
  "No preference",
  "High-protein",
  "Balanced",
  "Low-carb",
  "Vegetarian",
  "Vegan"
];
// Includes "Mixed": the cardio <select> in HomePersonalStage.jsx offers it, and
// useBodyModel.js's cardioScore map scores it. Omitting it here would silently
// drop a legitimate value.
export const allowedCardioValues = [
  "None",
  "Walking",
  "Running",
  "Cycling",
  "Rowing",
  "Swimming",
  "HIIT",
  "Mixed"
];
export const allowedTrainingDayValues = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];
const allowedMealTypeValues = ["breakfast", "lunch", "dinner", "snack", "drink", "other"];

// Asked about whatever a body or a stored profile holds, so typed to take anything.
/** @type {Set<unknown>} */
const allowedSexes = new Set(allowedSexValues);
/** @type {Set<unknown>} */
const allowedActivities = new Set(allowedActivityValues);
/** @type {Set<unknown>} */
const allowedGoals = new Set(allowedGoalValues);
/** @type {Set<unknown>} */
const allowedSleeps = new Set(allowedSleepValues);
/** @type {Set<unknown>} */
const allowedExperiences = new Set(allowedExperienceValues);
/** @type {Set<unknown>} */
const allowedNutritions = new Set(allowedNutritionValues);
/** @type {Set<unknown>} */
const allowedCardios = new Set(allowedCardioValues);
/** @type {Set<unknown>} */
const allowedMealTypes = new Set(allowedMealTypeValues);

/**
 * A blank profile, stamped now. Every field is empty or null except `activity`,
 * which starts at "Moderate".
 */
export const defaultProfile = () => ({
  firstName: "",
  lastName: "",
  name: "",
  age: null,
  heightCm: null,
  weightKg: null,
  sex: "",
  bodyFat: null,
  activity: "Moderate",
  notes: "",
  sleep: "",
  timeline: "",
  experience: "",
  nutrition: "",
  cardio: "",
  goal: "",
  trainingDays: [],
  updatedAt: new Date().toISOString()
});

/**
 * The goals a new dashboard starts with, and the fallback buildDashboard uses
 * for any goal that is absent or out of range. There is no target weight: it is
 * the user's own choice, so it stays absent until they save one.
 */
export const defaultGoals = () => ({
  targetCalories: 2200,
  weeklyWorkouts: 3
});

/** An empty dashboard: every list empty, and the default goals. */
export const defaultDashboard = () => ({
  workouts: [],
  workoutSessions: [],
  calories: [],
  mealLogs: [],
  progressMetrics: [],
  plans: [],
  savedExercises: [],
  goals: defaultGoals()
});

/**
 * Normalises a stored dashboard for a response: each list becomes an array,
 * most of them capped, and each goal falls back to its default when absent or
 * out of range. The target weight has no default, so it is null then.
 *
 * @param {StoredDashboard} [input]
 */
export const buildDashboard = (input = {}) => {
  const base = defaultDashboard();
  const goals = input.goals || {};
  return {
    ...base,
    // Not sliced: the read already caps app workouts and imports apart.
    workouts: Array.isArray(input.workouts) ? input.workouts : [],
    workoutSessions: Array.isArray(input.workoutSessions) ? input.workoutSessions : [],
    calories: Array.isArray(input.calories) ? input.calories : [],
    mealLogs: Array.isArray(input.mealLogs) ? input.mealLogs.slice(0, 800) : [],
    progressMetrics: Array.isArray(input.progressMetrics)
      ? input.progressMetrics.slice(0, 400)
      : [],
    plans: Array.isArray(input.plans) ? input.plans : [],
    savedExercises: Array.isArray(input.savedExercises) ? input.savedExercises.slice(0, 200) : [],
    goals: {
      targetWeight: toNullableNumber(goals.targetWeight, 80, 400),
      targetCalories:
        toNullableNumber(goals.targetCalories, 1200, 4500) ?? base.goals.targetCalories,
      weeklyWorkouts: toNullableNumber(goals.weeklyWorkouts, 1, 7) ?? base.goals.weeklyWorkouts
    }
  };
};

// A workout's exercises and their sets, cleaned and range-checked as the
// table holds them, or undefined when none were sent: the repository keeps a
// session's stored sets for undefined, and clears them for an empty list.
/** @param {import("../http/apiSchemaService.js").WorkoutSessionBody["exerciseSets"]} value */
const toExerciseSets = (value) =>
  Array.isArray(value)
    ? value.slice(0, 18).map((exercise) => ({
        name: cleanText(exercise?.name, 140),
        sets: (Array.isArray(exercise?.sets) ? exercise.sets : []).slice(0, 20).map((set) => ({
          reps: toNullableNumber(set?.reps, 0, 200),
          seconds: toNullableNumber(set?.seconds, 1, 3600),
          loadKg: toNullableNumber(set?.loadKg, 0, 1000),
          rpe: toNullableNumber(set?.rpe, 1, 10)
        }))
      }))
    : undefined;

/**
 * The workout session the workout route saves, built from a validated body.
 * Each field is cleaned or range-checked, `rpe` is accepted for
 * `intensityRpe`, an id is minted when the body has none, and `createdAt` is
 * now. `planId` and `planDayIndex` name the plan day it was logged against, or
 * are null; the index is a whole number, and 0, the first day, is kept.
 * `exerciseSets` is carried through cleaned, and names the exercises when the
 * body sent no `exercises` of its own.
 *
 * @param {Partial<import("../http/apiSchemaService.js").WorkoutSessionBody>} [input]
 */
export const buildWorkoutSessionEntry = (input = {}) => {
  const planDayIndex = toNullableNumber(input.planDayIndex, 0, 31);
  const exerciseSets = toExerciseSets(input.exerciseSets);
  const exerciseNames =
    input.exercises === undefined && exerciseSets
      ? exerciseSets.map((exercise) => exercise.name)
      : input.exercises;
  return {
    id: cleanText(input.id, 64) || crypto.randomUUID(),
    date: cleanText(input.date, 20),
    focus: cleanText(input.focus, 80) || "General",
    duration: toNullableNumber(input.duration, 5, 360),
    exercises: toCleanArray(exerciseNames, 18, 140),
    exerciseSets,
    sets: toNullableNumber(input.sets, 1, 80),
    reps: toNullableNumber(input.reps, 1, 120),
    intensityRpe: toNullableNumber(input.intensityRpe ?? input.rpe, 1, 10),
    notes: cleanText(input.notes, 500),
    planId: cleanText(input.planId, 64) || null,
    planDayIndex: Number.isInteger(planDayIndex) ? planDayIndex : null,
    createdAt: new Date().toISOString()
  };
};

/**
 * The meal the meal-log route saves, built from a validated body. An unknown
 * `mealType` becomes "other", an id is minted when the body has none, and
 * `loggedAt` is now.
 *
 * @param {Partial<import("../http/apiSchemaService.js").MealLogBody>} [input]
 */
export const buildMealLogEntry = (input = {}) => {
  const mealTypeRaw = cleanText(input.mealType, 40).toLowerCase();
  return {
    id: cleanText(input.id, 64) || crypto.randomUUID(),
    date: cleanText(input.date, 20),
    mealType: allowedMealTypes.has(mealTypeRaw) ? mealTypeRaw : "other",
    name: cleanText(input.name, 140),
    calories: toNullableNumber(input.calories, 0, 5000),
    proteinG: toNullableNumber(input.proteinG, 0, 400),
    carbsG: toNullableNumber(input.carbsG, 0, 700),
    fatG: toNullableNumber(input.fatG, 0, 300),
    notes: cleanText(input.notes, 300),
    loggedAt: new Date().toISOString()
  };
};

/**
 * The metric the progress-metrics route saves, built from a validated body.
 * A reading out of range becomes null, an id is minted when the body has none,
 * and `loggedAt` is now.
 *
 * @param {Partial<import("../http/apiSchemaService.js").ProgressMetricBody>} [input]
 */
export const buildProgressMetricEntry = (input = {}) => ({
  id: cleanText(input.id, 64) || crypto.randomUUID(),
  date: cleanText(input.date, 20),
  weightLb: toNullableNumber(input.weightLb, 50, 700),
  bodyFatPct: toNullableNumber(input.bodyFatPct, 2, 70),
  waistCm: toNullableNumber(input.waistCm, 30, 250),
  restingHr: toNullableNumber(input.restingHr, 30, 220),
  notes: cleanText(input.notes, 320),
  loggedAt: new Date().toISOString()
});

/**
 * The exercise the saved-exercise route saves, built from a validated body.
 * Muscles and equipment may arrive as names or as objects carrying one,
 * `source` is always "wger", and `savedAt` is now.
 *
 * @param {Partial<import("../http/apiSchemaService.js").SavedExerciseBody>} [input]
 */
export const buildSavedExerciseEntry = (input = {}) => ({
  id: cleanText(input.id, 64) || crypto.randomUUID(),
  exerciseId: toNullableNumber(input.exerciseId, 1, 10000000),
  name: cleanText(input.name, 180),
  category: cleanText(input.category, 120),
  muscles: toCleanNameArray(input.muscles, 10, 120),
  equipment: toCleanNameArray(input.equipment, 10, 120),
  imageUrl: cleanText(input.imageUrl, 320),
  videoUrl: cleanHttpUrl(input.videoUrl, 320),
  reason: cleanText(input.reason, 260),
  source: "wger",
  savedAt: new Date().toISOString()
});

/**
 * A complete profile built from `input`: a signup body's profile, or for an
 * update the stored profile with the update spread over it. A full name is
 * split into first and last when they are not given, an option outside its list
 * falls back to its default, and `updatedAt` is now.
 *
 * @param {Partial<import("../http/apiSchemaService.js").ProfileBody>} [input]
 */
export const buildProfile = (input = {}) => {
  const base = defaultProfile();
  const rawName = cleanText(input.name, 80);
  const rawFirst = cleanText(input.firstName, 40);
  const rawLast = cleanText(input.lastName, 60);
  const nameParts = rawName.split(/\s+/).filter(Boolean);
  const firstName = rawFirst || nameParts[0] || "";
  const lastName = rawLast || nameParts.slice(1).join(" ") || "";
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();
  return {
    ...base,
    firstName,
    lastName,
    name: fullName || rawName,
    age: toNullableNumber(input.age, 10, 120),
    heightCm: toNullableNumber(input.heightCm, 100, 260),
    weightKg: toNullableNumber(input.weightKg, 25, 400),
    sex: allowedSexes.has(input.sex) ? input.sex : "",
    bodyFat: toNullableNumber(input.bodyFat, 3, 70),
    activity: allowedActivities.has(input.activity) ? input.activity : base.activity,
    notes: cleanText(input.notes, 500),
    sleep: allowedSleeps.has(input.sleep) ? input.sleep : "",
    timeline: cleanText(input.timeline, 60),
    experience: allowedExperiences.has(input.experience) ? input.experience : "",
    nutrition: allowedNutritions.has(input.nutrition) ? input.nutrition : "",
    cardio: allowedCardios.has(input.cardio) ? input.cardio : "",
    goal: allowedGoals.has(input.goal) ? input.goal : "",
    // Iterate the seven canonical days rather than the input array, with no
    // cap on the input at all: the result is bounded and deduped by
    // construction because it can only ever contain the seven canonical
    // names. Capping the raw input first just slices it ahead of this
    // membership check, silently discarding a valid day that happens to sit
    // past the cut. Input size is already bounded upstream by express's
    // request body limit.
    trainingDays: allowedTrainingDayValues.filter((day) =>
      (Array.isArray(input.trainingDays) ? input.trainingDays : []).some(
        (entry) => cleanText(entry, 20) === day
      )
    ),
    updatedAt: new Date().toISOString()
  };
};

/**
 * Whether a built profile has what signup requires: first and last name, age,
 * height, weight and sex.
 *
 * @param {ReturnType<typeof buildProfile>} profile
 */
export const isCompleteSignupProfile = (profile) =>
  Boolean(
    cleanText(profile?.firstName, 40) &&
    cleanText(profile?.lastName, 60) &&
    profile?.age !== null &&
    profile?.heightCm !== null &&
    profile?.weightKg !== null &&
    cleanText(profile?.sex, 40)
  );
