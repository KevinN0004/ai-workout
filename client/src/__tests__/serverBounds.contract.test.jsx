import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import AuthPage from "../pages/auth/AuthPage";
import CaloriesView from "../pages/dashboard/views/CaloriesView";
import DashboardWorkoutModal from "../pages/dashboard/components/DashboardWorkoutModal";
import MealLogPanel from "../pages/dashboard/meal/MealLogPanel";
import HomePersonalStage from "../pages/home/components/HomePersonalStage";
import PreviewPersonalChapter from "../pages/home/preview/components/PreviewPersonalChapter";
import { toBodyWeightLb, toCmFromFeetInches, toFeetInchesFromCm, toKg, toLb } from "../lib/units";
import { fieldsForTab } from "../pages/dashboard/settings/settingsFields";
import SettingsAccountPanel from "../pages/dashboard/settings/SettingsAccountPanel";
import {
  PASSWORD_MIN_LENGTH,
  newPasswordProblem
} from "../../../server/src/services/auth/passwordPolicy.js";
import {
  __testables as apiSchema,
  caloriesBodySchema,
  goalsBodySchema,
  mealLogBodySchema,
  profileBodySchema,
  progressMetricBodySchema,
  workoutSessionBodySchema
} from "../../../server/src/services/http/apiSchemaService.js";
import { MAX_LOAD_KG, newCard, toLoadKg } from "../lib/exerciseSets";

// Every numeric input whose value is posted to a route with a numeric schema,
// held to that schema's range. The client's bounds are attributes on rendered
// inputs, so each form is rendered and read as it ships; the server's are
// probed through the schema it validates with, imported directly. A client
// range tighter than the server's makes a value the server accepts
// unenterable, and a looser one lets through a value the server answers 400.
//
// The home form and the walkthrough are here too. Neither posts its fields,
// but the home form's answers prefill sign-up, which does, and the walkthrough
// shows the same form: a narrower range would turn away a visitor sign-up
// accepts. Feet and inches, and pounds, are converted before they are sent,
// and settingsFields.test.js pins how; the imperial ranges of the three forms
// are held to sign-up's below.
//
// Each form handed to a render holds only the fields that render reads, and the
// test fails at once if an input it looks up is missing.

// A server schema field, as the test uses one: it only asks whether a value parses.
/** @typedef {{ safeParse: (value: unknown) => { success: boolean } }} SchemaField */

// A handler none of these renders calls, so it stands in for every one.
/** @type {(...args: any[]) => any} */
const noop = () => {};

const renderCaloriesView = () =>
  render(
    <CaloriesView
      goalForm={{ targetWeight: "", targetCalories: "", weeklyWorkouts: "3" }}
      setGoalForm={noop}
      avgCalories={0}
      calorieGoal={2200}
      calorieDelta={0}
      buildLinePath={() => ""}
      calorieSeries={[]}
      workoutSeries={[]}
      last7Keys={[]}
      submitCalories={noop}
      calorieForm={{ calories: "" }}
      setCalorieForm={noop}
      calories={[]}
      goalPaceText=""
      submitGoals={noop}
      progressMetrics={[]}
      progressForm={{
        date: "",
        weightLb: "",
        bodyFatPct: "",
        waistCm: "",
        restingHr: "",
        notes: ""
      }}
      setProgressForm={noop}
      submitProgressMetric={noop}
    />
  );

const renderMealLogPanel = () =>
  render(
    <MealLogPanel
      safeMealLogForm={{
        date: "",
        mealType: "breakfast",
        name: "",
        calories: "",
        proteinG: "",
        carbsG: "",
        fatG: "",
        notes: ""
      }}
      safeMealLogs={[]}
      updateMealLogForm={noop}
      onSubmitMealLog={noop}
      mealLogNameInputRef={{ current: null }}
    />
  );

// The workout modal with one exercise card, its loads in kg unless a locale
// is given: a set's numbers are bounded per row, against the fields of one set
// of the server's exerciseSets.
const setFields = apiSchema.exerciseSetFields;
afterEach(() => {
  vi.restoreAllMocks();
});
/** @param {{ kind?: "reps" | "seconds", locale?: string }} [options] */
const renderWorkoutModal = ({ kind = "reps", locale = "en-GB" } = {}) => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue([locale]);
  return render(
    <DashboardWorkoutModal
      open
      workoutForm={
        /** @type {import("../lib/exerciseSets.js").WorkoutForm} */ ({
          exerciseSets: [newCard({ name: "Squat", kind })]
        })
      }
      setWorkoutForm={noop}
      onClose={noop}
      onSubmit={noop}
    />
  );
};
const renderWorkoutHold = () => renderWorkoutModal({ kind: "seconds" });

/**
 * @param {string} [heightUnit]
 * @param {string} [weightUnit]
 */
const renderHomeForm = (heightUnit = "cm", weightUnit = "kg") =>
  render(
    <HomePersonalStage
      personalPanelRef={{ current: null }}
      personalMode="basic"
      setPersonalMode={noop}
      // Signed out.
      user={null}
      onLogout={noop}
      go={noop}
      onPersonalSubmit={noop}
      personal={
        /** @type {import("../pages/home/HomePage.jsx").HomePageProps["personal"]} */ (
          /** @type {unknown} */ ({
            heightCm: "",
            heightFeet: "",
            heightInches: "",
            weight: "",
            trainingDays: []
          })
        )
      }
      onPersonalChange={noop}
      heightUnit={heightUnit}
      setHeightUnit={noop}
      toFeetInchesFromCm={toFeetInchesFromCm}
      toCmFromFeetInches={toCmFromFeetInches}
      setPersonal={noop}
      weightUnit={weightUnit}
      setWeightUnit={noop}
      toLb={toLb}
      toKg={toKg}
      trainingDayOptions={[]}
      toggleTrainingDay={noop}
      isPersonalComplete={false}
      goToStage={noop}
      isIntroTransitioning={false}
      isStageTransitioning={false}
    />
  );

/**
 * @param {string} [heightUnit]
 * @param {string} [weightUnit]
 */
const renderWalkthroughForm = (heightUnit = "cm", weightUnit = "kg") =>
  render(
    <PreviewPersonalChapter
      previewPersonalCollapsed={false}
      previewPersonalShifted={false}
      previewBuilderStage={0}
      previewFilledFields={{}}
      heightUnit={heightUnit}
      weightUnit={weightUnit}
      getPreviewTextRows={() => 1}
    />
  );

/**
 * @param {string} [signupHeightUnit]
 * @param {string} [signupWeightUnit]
 */
const renderSignup = (signupHeightUnit = "cm", signupWeightUnit = "kg") =>
  render(
    <AuthPage
      gradient={{}}
      authMode="signup"
      onAuthModeChange={noop}
      go={noop}
      onAuthSubmit={noop}
      authForm={{ email: "", password: "" }}
      onAuthChange={noop}
      signupProfileForm={
        /** @type {import("../pages/auth/AuthPage.jsx").AuthPageProps["signupProfileForm"]} */ ({
          heightCm: "",
          heightFeet: "",
          heightInches: "",
          weight: ""
        })
      }
      onSignupProfileChange={noop}
      signupHeightUnit={signupHeightUnit}
      setSignupHeightUnit={noop}
      signupWeightUnit={signupWeightUnit}
      setSignupWeightUnit={noop}
      toCmFromFeetInches={() => ""}
      toFeetInchesFromCm={() => ({ feet: "", inches: "" })}
      toKg={() => ""}
      toLb={() => ""}
      showPassword={false}
      setShowPassword={noop}
      authAutoSignIn={false}
      setAuthAutoSignIn={noop}
      authLoading={false}
      authError=""
    />
  );

/** @param {string} label */
const byLabel = (label) => () => /** @type {HTMLInputElement} */ (screen.getByLabelText(label));
// The sign-up inputs sit in labels that also hold the unit toggle, so their
// label text is ambiguous; their names are not.
/** @param {string} name */
const byName = (name) => () =>
  /** @type {HTMLInputElement} */ (document.querySelector(`input[name="${name}"]`));

/** @type {[string, () => unknown, () => HTMLInputElement, SchemaField][]} */
const INPUTS = [
  [
    "Goal: daily calories",
    renderCaloriesView,
    byLabel("Calories"),
    caloriesBodySchema.shape.calories
  ],
  [
    "Goal: target weight",
    renderCaloriesView,
    byLabel("Target weight (lb)"),
    goalsBodySchema.shape.targetWeight
  ],
  [
    "Goal: target calories",
    renderCaloriesView,
    byLabel("Target calories"),
    goalsBodySchema.shape.targetCalories
  ],
  [
    "Goal: weight",
    renderCaloriesView,
    byLabel("Weight lb"),
    progressMetricBodySchema.shape.weightLb
  ],
  [
    "Goal: body fat",
    renderCaloriesView,
    byLabel("Body fat (%)"),
    progressMetricBodySchema.shape.bodyFatPct
  ],
  [
    "Goal: waist",
    renderCaloriesView,
    byLabel("Waist (cm)"),
    progressMetricBodySchema.shape.waistCm
  ],
  [
    "Goal: resting heart rate",
    renderCaloriesView,
    byLabel("Resting HR"),
    progressMetricBodySchema.shape.restingHr
  ],
  ["Meal log: calories", renderMealLogPanel, byLabel("Calories"), mealLogBodySchema.shape.calories],
  [
    "Meal log: protein",
    renderMealLogPanel,
    byLabel("Protein (g)"),
    mealLogBodySchema.shape.proteinG
  ],
  ["Meal log: carbs", renderMealLogPanel, byLabel("Carbs (g)"), mealLogBodySchema.shape.carbsG],
  ["Meal log: fat", renderMealLogPanel, byLabel("Fat (g)"), mealLogBodySchema.shape.fatG],
  [
    "Workout: duration",
    renderWorkoutModal,
    byLabel("Duration (minutes)"),
    workoutSessionBodySchema.shape.duration
  ],
  ["Workout: a set's reps", renderWorkoutModal, byLabel("Set 1 reps, Squat"), setFields.reps],
  [
    "Workout: a hold's seconds",
    renderWorkoutHold,
    byLabel("Set 1 seconds, Squat"),
    setFields.seconds
  ],
  [
    "Workout: a set's load in kg",
    renderWorkoutModal,
    byLabel("Set 1 load in kg, Squat"),
    setFields.loadKg
  ],
  ["Workout: a set's RPE", renderWorkoutModal, byLabel("Set 1 RPE, Squat"), setFields.rpe],
  ["Sign-up: age", renderSignup, byName("age"), profileBodySchema.shape.age],
  ["Sign-up: height in cm", renderSignup, byName("heightCm"), profileBodySchema.shape.heightCm],
  ["Sign-up: weight in kg", renderSignup, byName("weight"), profileBodySchema.shape.weightKg],
  ["Home form: age", renderHomeForm, byName("age"), profileBodySchema.shape.age],
  ["Home form: height in cm", renderHomeForm, byName("heightCm"), profileBodySchema.shape.heightCm],
  ["Home form: weight in kg", renderHomeForm, byName("weight"), profileBodySchema.shape.weightKg],
  ["Walkthrough: age", renderWalkthroughForm, byName("age"), profileBodySchema.shape.age],
  [
    "Walkthrough: height in cm",
    renderWalkthroughForm,
    byName("heightCm"),
    profileBodySchema.shape.heightCm
  ],
  [
    "Walkthrough: weight in kg",
    renderWalkthroughForm,
    byName("weight"),
    profileBodySchema.shape.weightKg
  ]
];

/**
 * @param {SchemaField} field
 * @param {unknown} value
 */
const accepts = (field, value) => field.safeParse(value).success;
/** @param {HTMLInputElement} input */
const stepOf = (input) => (input.step ? Number(input.step) : 1);
// 2 - 0.1 and 250 + 0.1 must be the decimals they look like.
/** @param {number} value */
const nudge = (value) => Number(value.toFixed(4));

describe("client input bounds match the server's", () => {
  // Accepted at both of the client's bounds and refused one step past each, so
  // the two ranges are equal to the input's own precision.
  test.each(INPUTS)("%s", (_label, renderForm, findInput, field) => {
    renderForm();
    const input = findInput();
    const min = Number(input.min);
    const max = Number(input.max);

    expect(accepts(field, min)).toBe(true);
    expect(accepts(field, max)).toBe(true);
    expect(accepts(field, nudge(min - stepOf(input)))).toBe(false);
    expect(accepts(field, nudge(max + stepOf(input)))).toBe(false);
  });

  // The imperial inputs have no schema of their own, so they are held to
  // sign-up's, whose conversions settingsFields.test.js pins.
  test.each([
    ["the home form", renderHomeForm],
    ["the walkthrough", renderWalkthroughForm]
  ])("%s's feet, inches and pounds bounds are sign-up's", (_label, renderForm) => {
    const boundsOf = () =>
      ["heightFeet", "heightInches", "weight"].map((name) => {
        const input = byName(name)();
        return [name, input.min, input.max];
      });
    const { unmount } = renderSignup("ft", "lb");
    const signup = boundsOf();
    unmount();

    renderForm("ft", "lb");

    expect(boundsOf()).toEqual(signup);
  });

  // A load typed in pounds has no schema of its own: both of the input's ends,
  // converted as the save converts them, land inside the server's range, and
  // the max is the last one-decimal pound load inside it, so a tenth more is out.
  test("Workout: a set's load in pounds spans the server's range and stops at its edge", () => {
    renderWorkoutModal({ locale: "en-US" });
    const input = /** @type {HTMLInputElement} */ (
      screen.getByLabelText("Set 1 load in lb, Squat")
    );
    const pastMax = String(Number(input.max) + 0.1);

    expect(setFields.loadKg.safeParse(toLoadKg(input.min, "imperial")).success).toBe(true);
    expect(setFields.loadKg.safeParse(toLoadKg(input.max, "imperial")).success).toBe(true);
    expect(setFields.loadKg.safeParse(toLoadKg(pastMax, "imperial")).success).toBe(false);
  });

  // The client's load cap is the server's: the cap parses, and a hair past it
  // does not.
  test("Workout: MAX_LOAD_KG is the server's load bound", () => {
    expect(setFields.loadKg.safeParse(MAX_LOAD_KG).success).toBe(true);
    expect(setFields.loadKg.safeParse(MAX_LOAD_KG + 0.01).success).toBe(false);
  });

  // Body weight is typed in kg in a metric region and sent in pounds
  // (requestBodies.js, goalsBody and progressMetricBody). Each kg bound,
  // converted as the save converts it, is inside the server's pound range, and
  // one kg past it is not, so the ranges agree to the input's own step.
  test.each([
    ["Goal: target weight in kg", "Target weight (kg)", goalsBodySchema.shape.targetWeight],
    ["Goal: logged weight in kg", "Weight kg", progressMetricBodySchema.shape.weightLb]
  ])("%s converts into the server's range", (_label, label, field) => {
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
    const language = vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
    renderCaloriesView();
    const input = /** @type {HTMLInputElement} */ (screen.getByLabelText(label));
    languages.mockRestore();
    language.mockRestore();
    /** @param {number} kg */
    const sent = (kg) => toBodyWeightLb(String(kg), "metric");

    expect(accepts(field, sent(Number(input.min)))).toBe(true);
    expect(accepts(field, sent(Number(input.max)))).toBe(true);
    expect(accepts(field, sent(Number(input.min) - 1))).toBe(false);
    expect(accepts(field, sent(Number(input.max) + 1))).toBe(false);
  });

  test("Goal: the weekly workouts offered are every count the server accepts", () => {
    renderCaloriesView();
    const offered = Array.from(
      /** @type {HTMLSelectElement} */ (screen.getByLabelText("Weekly workouts")).options,
      (option) => Number(option.value)
    );
    const accepted = Array.from({ length: 15 }, (_, count) => count).filter((count) =>
      accepts(goalsBodySchema.shape.weeklyWorkouts, count)
    );

    expect(offered).toEqual(accepted);
  });

  // Settings declares its bounds as data, so they are read rather than
  // rendered. These are the metric ones; the unit conversions are pinned in
  // settingsFields.test.js. Each row knows the kind of field it names, so it
  // casts the field to that kind to read its bounds.
  test.each([
    [
      "age",
      (/** @type {unknown} */ field) => /** @type {{ bounds: [number, number] }} */ (field).bounds,
      profileBodySchema.shape.age
    ],
    [
      "bodyFat",
      (/** @type {unknown} */ field) => /** @type {{ bounds: [number, number] }} */ (field).bounds,
      profileBodySchema.shape.bodyFat
    ],
    [
      "heightCm",
      (/** @type {unknown} */ field) =>
        /** @type {{ bounds: { cm: [number, number] } }} */ (field).bounds.cm,
      profileBodySchema.shape.heightCm
    ],
    [
      "weight",
      (/** @type {unknown} */ field) =>
        /** @type {{ bounds: { kg: [number, number] } }} */ (field).bounds.kg,
      profileBodySchema.shape.weightKg
    ]
  ])("Settings: %s", (name, boundsOf, field) => {
    const [min, max] = boundsOf(fieldsForTab("profile").find((entry) => entry.name === name));

    expect(accepts(field, min)).toBe(true);
    expect(accepts(field, max)).toBe(true);
    expect(accepts(field, min - 1)).toBe(false);
    expect(accepts(field, max + 1)).toBe(false);
  });
});

// The date of each log form, held to the day range its route accepts: both of
// the input's ends parse, and the day past each does not.
describe("the log forms' date range", () => {
  /**
   * @param {string} key
   * @param {number} days
   */
  const shiftDay = (key, days) =>
    new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

  /** @type {[string, () => unknown, SchemaField][]} */
  const DATE_FORMS = [
    ["Workout", renderWorkoutModal, workoutSessionBodySchema.shape.date],
    ["Meal log", renderMealLogPanel, mealLogBodySchema.shape.date],
    ["Progress metrics", renderCaloriesView, progressMetricBodySchema.shape.date]
  ];

  test.each(DATE_FORMS)("%s", (_label, renderForm, field) => {
    renderForm();
    const inputs = /** @type {HTMLInputElement[]} */ (
      Array.from(document.querySelectorAll('input[type="date"]'))
    );

    expect(inputs).toHaveLength(1);
    const [{ min, max }] = inputs;
    expect(accepts(field, min)).toBe(true);
    expect(accepts(field, max)).toBe(true);
    expect(accepts(field, shiftDay(min, -1))).toBe(false);
    expect(accepts(field, shiftDay(max, 1))).toBe(false);
  });
});

// A new password's minimum, as each form that sets one asks for it, held to the
// one passwordPolicy.js enforces. The server's rule is probed with a password
// that meets every other rule, cut to the form's minimum and one short of it.
describe("the new password minimum", () => {
  /** @param {number} length */
  const passwordOfLength = (length) => "violet-kettle-harbour-lantern".slice(0, length);

  /** @param {HTMLInputElement} input */
  const assertMatchesServer = (input) => {
    const min = Number(input.getAttribute("minlength"));

    expect(min).toBe(PASSWORD_MIN_LENGTH);
    expect(newPasswordProblem(passwordOfLength(min), "someone@example.test")).toBe("");
    expect(newPasswordProblem(passwordOfLength(min - 1), "someone@example.test")).not.toBe("");
  };

  test("Sign-up", () => {
    renderSignup();
    assertMatchesServer(byName("password")());
  });

  test("Settings: New password", () => {
    render(<SettingsAccountPanel onChangePassword={noop} onDeleteAccount={noop} />);
    assertMatchesServer(byLabel("New password")());
  });
});
