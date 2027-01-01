// The fake dependencies the event handler tests hand createAppEventHandlers. They
// hold only the members the handlers read, each function a mock.
import { vi } from "vitest";
import { createAppEventHandlers } from "../lib/events.js";
import { defaultSignupProfileForm } from "../lib/constants";
import { newCard } from "../lib/exerciseSets";
import { toCmFromFeetInches, toFeetInchesFromCm, toKg } from "../lib/units";
import { jsonResponse } from "./helpers.js";

/** @typedef {import("../lib/events.js").AppEventDeps} AppEventDeps */
/** @typedef {Omit<import("vitest").Mocked<AppEventDeps>, "apiFetch"> & { apiFetch: import("vitest").Mock }} FakeDeps */
/** @typedef {{ [K in keyof AppEventDeps]?: unknown }} DepsOverrides */

/**
 * Every dependency, as a signed-out visitor in metric units has them. The unit
 * conversions are the real ones: the sign-up body is built from them, and a stub
 * would prove nothing about what is sent.
 * @returns {FakeDeps}
 */
export const freshDeps = () =>
  /** @type {FakeDeps} */ (
    /** @type {unknown} */ ({
      apiFetch: vi.fn(async () => jsonResponse({ user: { id: "u-1" } })),
      form: {},
      setLoading: vi.fn(),
      setError: vi.fn(),
      setResult: vi.fn(),
      setResultPayload: vi.fn(),
      setDashboard: vi.fn(),
      closePlanner: vi.fn(),
      isDashboardRoute: false,
      setDashView: vi.fn(),
      go: vi.fn(),
      personal: {},
      heightUnit: "cm",
      weightUnit: "kg",
      setAuthForm: vi.fn(),
      setAuthMode: vi.fn(),
      setAuthError: vi.fn(),
      setShowPassword: vi.fn(),
      setAuthAutoSignIn: vi.fn(),
      setSignupHeightUnit: vi.fn(),
      setSignupWeightUnit: vi.fn(),
      setSignupProfileForm: vi.fn(),
      toCmFromFeetInches,
      toFeetInchesFromCm,
      toKg,
      result: "",
      authMode: "login",
      setAuthLoading: vi.fn(),
      signupProfileForm: { ...defaultSignupProfileForm },
      signupHeightUnit: "cm",
      signupWeightUnit: "kg",
      authForm: { email: "person@example.com", password: "StrongPass123!" },
      setUser: vi.fn(),
      setSignOutUnfinished: vi.fn(),
      authAutoSignIn: false,
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn(),
      queueOptimisticLogCommit: vi.fn(),
      workoutForm: { exercises: "" },
      setWorkoutForm: vi.fn(),
      setWorkoutModalOpen: vi.fn(),
      calorieForm: {},
      setCalorieForm: vi.fn(),
      goalForm: {},
      setDashError: vi.fn(),
      showDashboardToast: vi.fn(),
      // The account never changes in these tests unless one says so.
      captureAccount: () => () => true,
      flushOptimisticOperations: vi.fn(async () => {}),
      mealLogForm: {},
      setMealLogForm: vi.fn(),
      progressForm: {},
      setProgressForm: vi.fn()
    })
  );

/**
 * The handlers over the given fakes, an override replacing what one test needs.
 * @param {FakeDeps} deps
 * @param {DepsOverrides} [overrides]
 */
export const handlersFor = (deps, overrides = {}) =>
  createAppEventHandlers(/** @type {AppEventDeps} */ ({ ...deps, ...overrides }));

// The form's exercise cards: two filled, the first typed in pounds, and one
// wholly blank, which a save drops.
const workoutCards = () => {
  const bench = newCard({ name: " Bench press " });
  const squat = newCard({ name: "Squat" });
  return [
    { ...bench, sets: [{ ...bench.sets[0], amount: "10", load: "100", rpe: "7.5" }] },
    { ...squat, sets: [{ ...squat.sets[0], amount: "5" }] },
    newCard()
  ];
};

/**
 * A signed-in dashboard with its workout and calorie forms filled, and the
 * handlers over it.
 * @param {DepsOverrides} [overrides]
 */
export const buildDeps = (overrides = {}) => {
  const deps = /** @type {FakeDeps} */ (
    /** @type {unknown} */ ({
      apiFetch: vi.fn(async () => jsonResponse({ dashboard: { workouts: [] } })),
      queueOptimisticLogCommit: vi.fn(),
      setWorkoutForm: vi.fn(),
      setWorkoutModalOpen: vi.fn(),
      setCalorieForm: vi.fn(),
      setDashboard: vi.fn(),
      setDashError: vi.fn(),
      showDashboardToast: vi.fn(),
      captureAccount: () => () => true,
      flushOptimisticOperations: vi.fn(async () => {}),
      workoutForm: {
        date: "2026-03-01",
        focus: "Push",
        duration: "45",
        exerciseSets: workoutCards(),
        notes: "felt good"
      },
      calorieForm: { calories: "2200" },
      ...overrides
    })
  );
  return {
    deps,
    handlers: createAppEventHandlers(deps)
  };
};
