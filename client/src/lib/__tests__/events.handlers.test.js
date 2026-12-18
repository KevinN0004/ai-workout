import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createAppEventHandlers } from "../events.js";
import { buildScopedCacheKey } from "../cache.js";
import { addToOutbox, readOutbox } from "../outbox.js";
import { clearActiveSession, readActiveSession, writeActiveSession } from "../activeSession.js";
import { addExercise, blankSession, logSet, sessionFromPlanDay } from "../workoutSession.js";
import { newCard } from "../exerciseSets";
import {
  AIR_QUALITY_CACHE_PREFIX,
  DASHBOARD_CACHE_PREFIX,
  OUTBOX_CACHE_PREFIX,
  SESSION_CACHE_KEY,
  WEATHER_CACHE_PREFIX
} from "../constants";

// The fake deps hold only the members these handlers read, each function a
// mock; each answer only ok and json, and each event only preventDefault, which
// is all the handlers read of them.
/** @typedef {import("../events.js").AppEventDeps} AppEventDeps */
/** @typedef {Omit<import("vitest").Mocked<AppEventDeps>, "apiFetch"> & { apiFetch: import("vitest").Mock }} FakeDeps */

/**
 * @param {unknown} body
 * @param {boolean} [ok]
 */
const jsonResponse = (body, ok = true) =>
  /** @type {Response} */ (
    /** @type {unknown} */ ({
      ok,
      json: async () => body
    })
  );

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

// An override replaces a fake with what one test needs, so it is cast with them.
/** @param {{ [K in keyof AppEventDeps]?: unknown }} [overrides] */
const buildDeps = (overrides = {}) => {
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

const submitEvent = () =>
  /** @type {import("react").FormEvent} */ (/** @type {unknown} */ ({ preventDefault: vi.fn() }));

describe("submitWorkout", () => {
  // Loads are typed in the region's unit; pin an imperial one, so the
  // conversion to kg is part of what these pin.
  beforeEach(() => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const loggedSets = [
    { name: "Bench press", sets: [{ reps: 10, seconds: null, loadKg: 45.36, rpe: 7.5 }] },
    { name: "Squat", sets: [{ reps: 5, seconds: null, loadKg: null, rpe: null }] }
  ];

  test("names the exercises from the filled cards, in order", async () => {
    const { deps, handlers } = buildDeps();

    await handlers.submitWorkout(submitEvent());

    const commit = deps.queueOptimisticLogCommit.mock.calls[0][0];
    expect(commit.item.exercises).toEqual(["Bench press", "Squat"]);
  });

  test("shows the sets at once, loads in kg, with no session summary", async () => {
    const { deps, handlers } = buildDeps();

    await handlers.submitWorkout(submitEvent());

    const { item, type } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    expect(type).toBe("workout");
    expect(item).toMatchObject({
      date: "2026-03-01",
      focus: "Push",
      duration: 45,
      sets: null,
      reps: null,
      intensityRpe: null,
      notes: "felt good"
    });
    expect(item.exerciseSets).toEqual(loggedSets);
  });

  test("falls back to General focus and null numerics when fields are blank", async () => {
    const { deps, handlers } = buildDeps({
      workoutForm: {
        date: "",
        focus: "",
        duration: "",
        exerciseSets: [newCard()],
        notes: ""
      }
    });

    await handlers.submitWorkout(submitEvent());

    const { item } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    expect(item.focus).toBe("General");
    expect(item.duration).toBeNull();
    expect(item.exercises).toEqual([]);
    expect(item.exerciseSets).toEqual([]);
    // A blank date falls back to today rather than posting an empty string.
    expect(item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("posts the normalized payload when the queued request runs", async () => {
    const { deps, handlers } = buildDeps();
    await handlers.submitWorkout(submitEvent());

    const { request } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    await request();

    const [url, options] = deps.apiFetch.mock.calls[0];
    expect(url).toBe("/api/dashboard/workout-sessions");
    expect(options.method).toBe("POST");
    const body = JSON.parse(options.body);
    expect(body.exercises).toEqual(["Bench press", "Squat"]);
    expect(body.exerciseSets).toEqual(loggedSets);
    // The session summary is the old form's; the server keeps it for older
    // sessions, and this form no longer sends it.
    expect(body).not.toHaveProperty("sets");
    expect(body).not.toHaveProperty("reps");
    expect(body).not.toHaveProperty("intensityRpe");
  });

  test("surfaces the server's error message when the request fails", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "duration too long" }, false))
    });
    await handlers.submitWorkout(submitEvent());

    const { request } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    await expect(request()).rejects.toThrow("duration too long");
  });

  test("falls back to a generic message when the error body is unreadable", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      }))
    });
    await handlers.submitWorkout(submitEvent());

    const { request } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    await expect(request()).rejects.toThrow("Unable to save workout.");
  });

  test("clears the form and closes the modal", async () => {
    const { deps, handlers } = buildDeps();

    await handlers.submitWorkout(submitEvent());

    // The save ends by resetting the form to a fresh one.
    const reset = /** @type {import("../exerciseSets.js").WorkoutForm} */ (
      /** @type {unknown[]} */ (deps.setWorkoutForm.mock.calls.at(-1))[0]
    );
    expect(reset).toMatchObject({ focus: "", duration: "", notes: "", planId: null });
    expect(reset.exerciseSets).toHaveLength(1);
    expect(reset.exerciseSets[0].name).toBe("");
    expect(deps.setWorkoutModalOpen).toHaveBeenCalledWith(false);
  });
});

describe("submitCalories", () => {
  test("logs against today rather than any date held in the form", async () => {
    const { deps, handlers } = buildDeps({
      calorieForm: { calories: "2200", date: "1999-01-01" }
    });

    await handlers.submitCalories(submitEvent());

    const { request, item, type } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    expect(type).toBe("calorie");
    expect(item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(item.date).not.toBe("1999-01-01");

    await request();
    expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body).date).not.toBe("1999-01-01");
  });

  test("treats a blank calorie field as zero", async () => {
    const { deps, handlers } = buildDeps({ calorieForm: { calories: "" } });

    await handlers.submitCalories(submitEvent());

    expect(deps.queueOptimisticLogCommit.mock.calls[0][0].item.calories).toBe(0);
  });

  test("resets the field after submitting", async () => {
    const { deps, handlers } = buildDeps();

    await handlers.submitCalories(submitEvent());

    expect(deps.setCalorieForm).toHaveBeenCalledWith({ calories: "" });
  });
});

describe("saveExerciseToPlan", () => {
  beforeEach(() => vi.clearAllMocks());

  test("stores the returned dashboard and confirms via toast", async () => {
    const dashboard = { savedExercises: [{ id: "e1" }] };
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ dashboard }))
    });

    const result = await handlers.saveExerciseToPlan({ name: "Squat" });

    expect(result).toEqual({ ok: true, data: { dashboard } });
    expect(deps.setDashboard).toHaveBeenCalledWith(dashboard);
    expect(deps.showDashboardToast).toHaveBeenCalledWith("Exercise saved to your plan.");
    expect(deps.setDashError).toHaveBeenCalledWith("");
  });

  test("reports failure through both the error state and an error toast", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "already saved" }, false))
    });

    const result = await handlers.saveExerciseToPlan({ name: "Squat" });

    expect(result).toEqual({ ok: false, error: "already saved" });
    expect(deps.setDashError).toHaveBeenLastCalledWith("already saved");
    expect(deps.showDashboardToast).toHaveBeenCalledWith("already saved", "error");
    expect(deps.setDashboard).not.toHaveBeenCalled();
  });

  test("sends an empty object when no payload is supplied", async () => {
    const { deps, handlers } = buildDeps();

    // Nothing at all, which the save sends as {}.
    await handlers.saveExerciseToPlan(
      /** @type {Parameters<typeof handlers.saveExerciseToPlan>[0]} */ (
        /** @type {unknown} */ (undefined)
      )
    );

    expect(deps.apiFetch.mock.calls[0][1].body).toBe("{}");
  });
});

describe("removeSavedExercise", () => {
  beforeEach(() => vi.clearAllMocks());

  test("deletes by id and stores the returned dashboard", async () => {
    const dashboard = { savedExercises: [] };
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ dashboard }))
    });

    const result = await handlers.removeSavedExercise("entry-7");

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/dashboard/saved-exercises/entry-7", {
      method: "DELETE"
    });
    expect(result).toEqual({ ok: true, data: { dashboard } });
    expect(deps.showDashboardToast).toHaveBeenCalledWith("Saved exercise removed.");
  });

  test("reports failure without clearing the dashboard", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "not found" }, false))
    });

    const result = await handlers.removeSavedExercise("missing");

    expect(result).toEqual({ ok: false, error: "not found" });
    expect(deps.showDashboardToast).toHaveBeenCalledWith("not found", "error");
    expect(deps.setDashboard).not.toHaveBeenCalled();
  });
});

// A workout imported from Strava (roadmap C2). The route answers the dashboard
// without the deleted workout, and refuses a workout logged in the app.
describe("deleteImportedWorkout", () => {
  beforeEach(() => vi.clearAllMocks());

  test("deletes by id and stores the returned dashboard", async () => {
    const dashboard = { workoutSessions: [] };
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ dashboard, ok: true }))
    });

    const result = await handlers.deleteImportedWorkout("session 1");

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/dashboard/workouts/session%201", {
      method: "DELETE"
    });
    expect(deps.setDashboard).toHaveBeenCalledWith(dashboard);
    expect(result).toEqual({ ok: true, data: { dashboard, ok: true } });
    expect(deps.showDashboardToast).toHaveBeenCalledWith("Workout deleted.");
  });

  test("reports failure without clearing the dashboard", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Workout not found." }, false))
    });

    const result = await handlers.deleteImportedWorkout("own-1");

    expect(result).toEqual({ ok: false, error: "Workout not found." });
    expect(deps.showDashboardToast).toHaveBeenCalledWith("Workout not found.", "error");
    expect(deps.setDashError).toHaveBeenCalledWith("Workout not found.");
    expect(deps.setDashboard).not.toHaveBeenCalled();
  });
});

// The optimistic log actions hand a `request` closure to
// `queueOptimisticLogCommit` rather than calling the API themselves, and every
// test above mocks that queue -- so the closure, and the failure handling
// inside it, was never run. These capture it and drive it directly.
describe("the optimistic log requests", () => {
  /** @param {FakeDeps["queueOptimisticLogCommit"]} queueMock */
  const queuedRequest = (queueMock) =>
    // The submit has just queued its commit.
    /** @type {Parameters<AppEventDeps["queueOptimisticLogCommit"]>} */ (
      queueMock.mock.calls.at(-1)
    )[0].request;

  const mealForm = {
    date: "2026-03-01",
    mealType: "lunch",
    name: "Rice bowl",
    calories: "600",
    proteinG: "40",
    carbsG: "70",
    fatG: "12",
    notes: "post-workout"
  };

  describe.each(
    /** @type {const} */ ([
      ["calories", "submitCalories", "/api/dashboard/calories", "Unable to save calories.", {}],
      [
        "meal log",
        "submitMealLog",
        "/api/dashboard/meal-logs",
        "Unable to save meal log.",
        { mealLogForm: mealForm, setMealLogForm: () => {} }
      ]
    ])
  )("%s", (_label, method, path, fallbackMessage, extraDeps) => {
    test("posts to its own endpoint", async () => {
      const { deps, handlers } = buildDeps(extraDeps);
      await handlers[method](submitEvent());

      await queuedRequest(deps.queueOptimisticLogCommit)();

      // The queued request has just been sent.
      const [url, options] = /** @type {[string, RequestInit]} */ (deps.apiFetch.mock.calls.at(-1));
      expect(url).toBe(path);
      expect(options.method).toBe("POST");
    });

    test("surfaces the server's own refusal", async () => {
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => jsonResponse({ error: "Daily limit reached." }, false))
      });
      await handlers[method](submitEvent());

      await expect(queuedRequest(deps.queueOptimisticLogCommit)()).rejects.toThrow(
        "Daily limit reached."
      );
    });

    test("falls back to its own message when the refusal carries none", async () => {
      // Every write action in this file has its own default. A shared or
      // missing one tells the visitor the wrong thing failed.
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => jsonResponse({}, false))
      });
      await handlers[method](submitEvent());

      await expect(queuedRequest(deps.queueOptimisticLogCommit)()).rejects.toThrow(fallbackMessage);
    });

    test("falls back when the refusal body cannot be read at all", async () => {
      // A proxy timeout answers with an error status and an HTML body.
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => ({
          ok: false,
          json: async () => {
            throw new Error("not json");
          }
        }))
      });
      await handlers[method](submitEvent());

      await expect(queuedRequest(deps.queueOptimisticLogCommit)()).rejects.toThrow(fallbackMessage);
    });

    test("returns the server's payload on success", async () => {
      const dashboard = { workouts: [] };
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => jsonResponse({ dashboard }))
      });
      await handlers[method](submitEvent());

      await expect(queuedRequest(deps.queueOptimisticLogCommit)()).resolves.toEqual({
        dashboard
      });
    });
  });

  test("a meal with no name is queued as an empty one rather than as undefined", () => {
    // The optimistic row is rendered before the server answers, and
    // "undefined" would appear in the list beside the date.
    // The field must be *absent*, not empty: an empty string is already ""
    // and cannot tell the fallback from its absence.
    const { name: _name, notes: _notes, ...withoutText } = mealForm;
    const { deps, handlers } = buildDeps({
      mealLogForm: withoutText,
      setMealLogForm: () => {}
    });

    handlers.submitMealLog(submitEvent());

    const { item } = /** @type {Parameters<AppEventDeps["queueOptimisticLogCommit"]>} */ (
      deps.queueOptimisticLogCommit.mock.calls.at(-1)
    )[0];
    expect(item.name).toBe("");
    expect(item.notes).toBe("");
  });

  test("a meal with no macros is queued as absent rather than as zero", () => {
    // A logged 0g of protein and an unrecorded one are different claims.
    const { deps, handlers } = buildDeps({
      mealLogForm: { ...mealForm, calories: "", proteinG: "", carbsG: "", fatG: "" },
      setMealLogForm: () => {}
    });

    handlers.submitMealLog(submitEvent());

    const { item } = /** @type {Parameters<AppEventDeps["queueOptimisticLogCommit"]>} */ (
      deps.queueOptimisticLogCommit.mock.calls.at(-1)
    )[0];
    expect(item.calories).toBeNull();
    expect(item.proteinG).toBeNull();
  });

  test("a meal with no type is queued as other", () => {
    const { deps, handlers } = buildDeps({
      mealLogForm: { ...mealForm, mealType: "" },
      setMealLogForm: () => {}
    });

    handlers.submitMealLog(submitEvent());

    expect(
      /** @type {Parameters<AppEventDeps["queueOptimisticLogCommit"]>} */ (
        deps.queueOptimisticLogCommit.mock.calls.at(-1)
      )[0].item.mealType
    ).toBe("other");
  });
});

// Each direct write action carries its own default message for a refusal that
// carries none, and its own default for a thrown error with no message. The
// tests above supply a message every time, so only the server's own wording was
// ever seen.
// Each log's body carries its own replay key as `id`, which the server keeps as
// the entry's id, so a resent entry updates its row instead of adding one
// (docs/specs/2026-11-06-offline-ready-pwa-design.md). It is not the optimistic
// id: the server hands the key back as the entry's id, and useProgression reads
// an id starting "optimistic-" as not yet saved.
describe("each log's replay key", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  /**
   * @param {FakeDeps} deps
   * @param {number} call
   */
  const sentBody = async (deps, call) => {
    await deps.queueOptimisticLogCommit.mock.calls[call][0].request();
    return JSON.parse(deps.apiFetch.mock.calls[call][1].body);
  };

  describe.each(
    /** @type {const} */ ([
      ["a workout", "submitWorkout", {}],
      ["calories", "submitCalories", {}],
      [
        "a meal",
        "submitMealLog",
        {
          mealLogForm: {
            date: "2026-03-01",
            mealType: "lunch",
            name: "Rice bowl",
            calories: "600"
          },
          setMealLogForm: () => {}
        }
      ]
    ])
  )("%s", (_label, method, extraDeps) => {
    test("is sent as the body's id, a fresh UUID on every submit", async () => {
      const { deps, handlers } = buildDeps(extraDeps);
      await handlers[method](submitEvent());
      await handlers[method](submitEvent());

      const first = await sentBody(deps, 0);
      const second = await sentBody(deps, 1);
      expect(first.id).toMatch(UUID);
      expect(second.id).toMatch(UUID);
      expect(second.id).not.toBe(first.id);
    });

    test("is not the optimistic id, which stays the entry's on screen", async () => {
      const { deps, handlers } = buildDeps(extraDeps);
      await handlers[method](submitEvent());

      const { item } = deps.queueOptimisticLogCommit.mock.calls[0][0];
      const body = await sentBody(deps, 0);
      expect(item.id).toMatch(/^optimistic-/);
      expect(body.id).not.toMatch(/^optimistic-/);
      expect(body.id).not.toBe(item.id);
    });
  });
});

describe("the direct write actions' fallback messages", () => {
  const goalForm = { targetWeight: "170", targetCalories: "2200", weeklyWorkouts: "4" };
  const progressForm = { date: "2026-03-01", weightLb: "170" };

  // Each row holds the arguments its own method takes, so the call is cast to take them.
  /** @type {[keyof ReturnType<typeof createAppEventHandlers>, string, Record<string, unknown>, unknown[]][]} */
  const cases = [
    ["submitGoals", "Unable to save goals.", { goalForm, setGoalForm: () => {} }, [submitEvent()]],
    [
      "submitProgressMetric",
      "Unable to save progress metric.",
      { progressForm, setProgressForm: () => {} },
      [submitEvent()]
    ],
    ["saveExerciseToPlan", "Unable to save exercise.", {}, [{ name: "Row" }]],
    ["removeSavedExercise", "Unable to remove saved exercise.", {}, ["entry-1"]],
    ["deleteImportedWorkout", "Unable to delete that workout.", {}, ["import-1"]]
  ];

  test.each(cases)(
    "%s uses its own default when the refusal carries none",
    async (method, fallbackMessage, extraDeps, args) => {
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => jsonResponse({}, false))
      });

      await /** @type {(...args: unknown[]) => unknown} */ (handlers[method])(...args);

      expect(deps.showDashboardToast).toHaveBeenCalledWith(fallbackMessage, "error");
      expect(deps.setDashError).toHaveBeenCalledWith(fallbackMessage);
    }
  );

  test.each(cases)(
    "%s uses it again when the refusal body is unreadable",
    async (method, fallbackMessage, extraDeps, args) => {
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => ({
          ok: false,
          json: async () => {
            throw new Error("not json");
          }
        }))
      });

      await /** @type {(...args: unknown[]) => unknown} */ (handlers[method])(...args);

      expect(deps.showDashboardToast).toHaveBeenCalledWith(fallbackMessage, "error");
    }
  );

  test.each(cases)(
    "%s shows it when a success's body cannot be read",
    async (method, fallbackMessage, extraDeps, args) => {
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => ({
          ok: true,
          json: async () => {
            throw new SyntaxError("Unexpected token '<'");
          }
        }))
      });

      await /** @type {(...args: unknown[]) => unknown} */ (handlers[method])(...args);

      expect(deps.showDashboardToast).toHaveBeenCalledWith(fallbackMessage, "error");
    }
  );

  test.each(cases)(
    "%s uses it when the request throws without a message",
    async (method, fallbackMessage, extraDeps, args) => {
      // An aborted request rejects with an empty message, and an empty toast
      // tells the visitor nothing at all.
      const { deps, handlers } = buildDeps({
        ...extraDeps,
        apiFetch: vi.fn(async () => {
          throw new Error("");
        })
      });

      await /** @type {(...args: unknown[]) => unknown} */ (handlers[method])(...args);

      expect(deps.showDashboardToast).toHaveBeenCalledWith(fallbackMessage, "error");
    }
  );
});

describe("submitProfile", () => {
  test("posts the mapped profile and refreshes the signed-in user", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () =>
        jsonResponse({ profile: { firstName: "Sam", lastName: "Fields", heightCm: 178 } })
      ),
      setUser: vi.fn()
    });

    await handlers.submitProfile({ name: "Sam Fields", heightCm: "178" });

    const [url, options] = deps.apiFetch.mock.calls[0];
    expect(url).toBe("/api/profile");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toMatchObject({ firstName: "Sam", lastName: "Fields" });
    expect(deps.setUser).toHaveBeenCalled();
  });

  // The handler is where units reach the mapper. Drop them and a user weighing
  // 170 lb is stored as 170 kg -- so these assert the converted value, not just
  // that a request was made.
  test("falls back to the app's active units when the caller passes none", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn(),
      weightUnit: "lb",
      heightUnit: "ft"
    });

    await handlers.submitProfile({ weight: "170", heightFeet: "5", heightInches: "10" });

    expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body)).toMatchObject({
      weightKg: 77,
      heightCm: 178
    });
  });

  // Settings renders in the visitor's locale units, which are not the home
  // flow's toggles. If the caller's units were ignored in favour of the
  // app-level ones, this stores 170 lb as 170 kg.
  test("uses the caller's units over the app's when given them", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn(),
      weightUnit: "kg",
      heightUnit: "cm"
    });

    await handlers.submitProfile({ weight: "170" }, { weightUnit: "lb", heightUnit: "ft" });

    expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body)).toMatchObject({ weightKg: 77 });
  });

  // SettingsView closes the edit form on `ok`. Without this the save succeeds,
  // the toast appears, and the form stays open as though it had failed.
  test("reports success so the caller can close the form", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn()
    });

    await expect(handlers.submitProfile({})).resolves.toEqual({ ok: true });
  });

  // The read-only rows in Settings render from user.profile, not from personal,
  // so leaving the user untouched shows the visitor their OLD values straight
  // after a save that succeeded.
  test("refreshes the signed-in user so the read rows are not stale", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: { name: "Sam Fields" } })),
      setUser: vi.fn()
    });

    await handlers.submitProfile({});

    const update = deps.setUser.mock.calls[0][0];
    expect(update({ email: "a@b.c", profile: { name: "Jordan" } })).toEqual({
      email: "a@b.c",
      profile: { name: "Sam Fields" }
    });
  });

  // Nobody signed in means nothing to refresh -- the updater must not conjure
  // a user object out of a profile response.
  test("leaves a signed-out visitor signed out", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn()
    });

    await handlers.submitProfile({});

    expect(deps.setUser.mock.calls[0][0](null)).toBeNull();
  });

  test("surfaces a server error and leaves the signed-in user alone", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () =>
        jsonResponse({ error: "Age must be between 10 and 120." }, false)
      ),
      setUser: vi.fn()
    });

    const result = await handlers.submitProfile({ age: "3" });

    expect(result).toMatchObject({ ok: false, error: "Age must be between 10 and 120." });
    expect(deps.setUser).not.toHaveBeenCalled();
  });

  test("shows Unable to save profile. when a success's body cannot be read", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      })),
      setUser: vi.fn()
    });

    const result = await handlers.submitProfile({});

    expect(result).toEqual({ ok: false, error: "Unable to save profile." });
    expect(deps.setUser).not.toHaveBeenCalled();
  });
});

describe("changePassword", () => {
  test("posts the two passwords and reports success", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
    });

    const result = await handlers.changePassword({
      currentPassword: "old-pass",
      newPassword: "new-pass-123"
    });

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "old-pass", newPassword: "new-pass-123" })
    });
    expect(result).toEqual({ ok: true });
  });

  // A password change reads no success body, so one that is not JSON still succeeds.
  test("succeeds when a success's body cannot be read", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      }))
    });

    const result = await handlers.changePassword({
      currentPassword: "old-pass",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: true });
  });

  test("surfaces the server's message on failure", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Current password is incorrect." }, false))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Current password is incorrect." });
  });

  test("reports a failure once, not twice", async () => {
    // SettingsAccountPanel renders the returned error in a role="alert" region
    // on the form itself. Raising a toast as well announced every failure
    // twice -- assertive inline, polite toast -- so these two handlers return
    // the message and stay silent. Pinned because the toast is what every
    // neighbouring handler does, and re-adding it here would look like a fix.
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Current password is incorrect." }, false))
    });

    await handlers.changePassword({ currentPassword: "wrong", newPassword: "new-pass-123" });

    expect(deps.showDashboardToast).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal carries no error field", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({}, false))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });

  test("falls back to a generic message when the refusal body is unreadable", async () => {
    // A proxy timeout answers with an error status and an HTML body.
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      }))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });

  test("falls back to a generic message when the request throws without a message", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("");
      })
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });
});

describe("deleteAccount", () => {
  test("deletes, then clears local state and returns home", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ ok: true })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/auth/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "old-pass" })
    });
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(result).toEqual({ ok: true });
  });

  // The delete reads no success body, so one that is not JSON still deletes.
  test("proceeds when a success's body cannot be read", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(result).toEqual({ ok: true });
  });

  test("a rejected password leaves the user signed in", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false)),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    // This is the assertion that separates deleteAccount from onLogout. Logging
    // out clears local state even when the request fails, deliberately. Deleting
    // must not: a rejected password means the account is still there, and
    // signing the user out anyway would look exactly like it had worked.
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Password is incorrect." });
  });

  test("a thrown apiFetch is reported, not swallowed, and does not sign the user out", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("Security token unavailable. Refresh and try again.");
      }),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(result).toEqual({
      ok: false,
      error: "Security token unavailable. Refresh and try again."
    });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal carries no error field", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({}, false)),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal body is unreadable", async () => {
    // A proxy timeout answers with an error status and an HTML body.
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the request throws without a message", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("");
      }),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
    // Announced by the panel's role="alert" region, not also by a toast --
    // see the matching assertion in changePassword.
    expect(deps.showDashboardToast).not.toHaveBeenCalled();
  });

  // The panel promises deletion "cannot be undone", and the server honours that
  // -- six onDelete: Cascade relations take the account's data with the row.
  // The browser did not: clearDashboardDataState is pure setState and touches
  // no storage, so the full dashboard stayed in localStorage under a key
  // scoped by EMAIL. Signing up again with the same address on the same
  // browser rehydrated the deleted account's workouts, meals, metrics and
  // goals into the new one. Shared machines are exactly where someone deletes
  // an account.
  describe("scoped cache", () => {
    const user = { email: "person@example.com" };
    const scopedKeys = [DASHBOARD_CACHE_PREFIX, WEATHER_CACHE_PREFIX, AIR_QUALITY_CACHE_PREFIX].map(
      (prefix) => buildScopedCacheKey(prefix, user)
    );

    const seedCache = () => {
      scopedKeys.forEach((key) => window.localStorage.setItem(key, JSON.stringify({ a: 1 })));
    };

    const clearDeps = () => ({
      user,
      go: vi.fn(),
      setUser: vi.fn(),
      setSignOutUnfinished: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    afterEach(() => {
      scopedKeys.forEach((key) => window.localStorage.removeItem(key));
    });

    test("a successful deletion removes every scoped key", async () => {
      seedCache();
      const { handlers } = buildDeps({
        ...clearDeps(),
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });

      await handlers.deleteAccount("old-pass");

      scopedKeys.forEach((key) => expect(window.localStorage.getItem(key)).toBeNull());
    });

    test("a rejected password leaves the cache alone", async () => {
      seedCache();
      const { handlers } = buildDeps({
        ...clearDeps(),
        apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false))
      });

      // The account still exists, so destroying its cache would be wrong.
      await handlers.deleteAccount("wrong");

      scopedKeys.forEach((key) => expect(window.localStorage.getItem(key)).not.toBeNull());
    });

    test("deletion still succeeds when removeItem throws", async () => {
      seedCache();
      vi.spyOn(window.localStorage, "removeItem").mockImplementation(() => {
        throw new Error("storage disabled");
      });
      const deps = clearDeps();
      const { handlers } = buildDeps({
        ...deps,
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });

      // Private mode and blocked site data must not make an account
      // undeletable.
      const result = await handlers.deleteAccount("old-pass");

      expect(result).toEqual({ ok: true });
      expect(deps.go).toHaveBeenCalledWith("/");
      vi.restoreAllMocks();
    });

    test("deletion still finishes when the browser blocks site data", async () => {
      // The server has already deleted the account by the time the cache is
      // cleared, so a throw here would leave the visitor on a signed-out
      // dashboard instead of home. Restored before this describe's afterEach,
      // which removes the keys through window.localStorage.
      const deps = clearDeps();
      const { handlers } = buildDeps({
        ...deps,
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });
      const getter = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      });
      try {
        const result = await handlers.deleteAccount("old-pass");

        expect(result).toEqual({ ok: true });
        expect(deps.go).toHaveBeenCalledWith("/");
      } finally {
        getter.mockRestore();
      }
    });

    // Signing out clears them too: on a shared device they showed the next
    // visitor the account's email, workouts and a location within ~200 m.
    // Every account's copy goes, so those an earlier sign-out left go too.
    describe("on sign-out", () => {
      const other = { email: "other@example.com" };
      const otherKeys = [
        DASHBOARD_CACHE_PREFIX,
        WEATHER_CACHE_PREFIX,
        AIR_QUALITY_CACHE_PREFIX
      ].map((prefix) => buildScopedCacheKey(prefix, other));
      // Kept: another account's unsent entries can still be sent when it signs
      // in again, and a key outside the three caches is not theirs to clear.
      const keptKeys = [buildScopedCacheKey(OUTBOX_CACHE_PREFIX, other), "unrelated-key"];

      afterEach(() => {
        [...otherKeys, ...keptKeys].forEach((key) => window.localStorage.removeItem(key));
      });

      test.each([
        ["the server ends the session", async () => jsonResponse({ ok: true })],
        [
          "the server cannot be reached",
          async () => {
            throw new TypeError("Failed to fetch");
          }
        ]
      ])("removes every account's cached copies when %s", async (_label, apiFetch) => {
        seedCache();
        [...otherKeys, ...keptKeys].forEach((key) => window.localStorage.setItem(key, "[]"));
        const { handlers } = buildDeps({ ...clearDeps(), apiFetch: vi.fn(apiFetch) });

        await handlers.onLogout();

        [...scopedKeys, ...otherKeys].forEach((key) =>
          expect(window.localStorage.getItem(key)).toBeNull()
        );
        keptKeys.forEach((key) => expect(window.localStorage.getItem(key)).not.toBeNull());
      });
    });

    // The kept user is different: it is what signs the app in when the server
    // cannot answer (docs/specs/2026-11-06-offline-ready-pwa-design.md), so
    // after a sign-out an offline launch would sign the visitor back in.
    describe("the kept sign-in", () => {
      const keepSession = () =>
        window.localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ user }));

      afterEach(() => {
        window.localStorage.removeItem(SESSION_CACHE_KEY);
      });

      test("onLogout forgets it, whether or not the server answers", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => {
            throw new TypeError("Failed to fetch");
          })
        });

        await handlers.onLogout();

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
      });

      test("a successful deletion forgets it", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
        });

        await handlers.deleteAccount("old-pass");

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
      });

      test("a rejected password keeps it", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false))
        });

        await handlers.deleteAccount("wrong");

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).not.toBeNull();
      });
    });
  });
});

// Each log says how to send it again, so a failed send can be kept on the
// device (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("each log's outbox", () => {
  describe.each(
    /** @type {const} */ ([
      ["a workout", "submitWorkout", "/api/dashboard/workout-sessions", {}],
      ["calories", "submitCalories", "/api/dashboard/calories", {}],
      [
        "a meal",
        "submitMealLog",
        "/api/dashboard/meal-logs",
        {
          mealLogForm: {
            date: "2026-03-01",
            mealType: "lunch",
            name: "Rice bowl",
            calories: "600"
          },
          setMealLogForm: () => {}
        }
      ]
    ])
  )("%s", (_label, method, url, extraDeps) => {
    test("names its replay key, its path and the body it sends", async () => {
      const { deps, handlers } = buildDeps(extraDeps);
      await handlers[method](submitEvent());

      const { outbox, request } = deps.queueOptimisticLogCommit.mock.calls[0][0];
      await request();
      const sent = JSON.parse(deps.apiFetch.mock.calls[0][1].body);

      expect(outbox).toEqual({ clientId: sent.id, url, body: sent });
    });
  });
});

// Entries that never reached the server are lost on sign-out, so it asks
// first (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("signing out with entries not yet sent", () => {
  const user = { email: "person@example.com" };
  /** @param {string} clientId */
  const keepEntry = (clientId) =>
    addToOutbox(user, {
      clientId,
      type: "workout",
      url: "/api/dashboard/workout-sessions",
      body: { id: clientId },
      item: { id: `op-${clientId}` },
      queuedAt: 1
    });
  /** @returns {{ [K in keyof AppEventDeps]?: unknown }} */
  const signOutDeps = () => ({
    user,
    go: vi.fn(),
    setUser: vi.fn(),
    setSignOutUnfinished: vi.fn(),
    setSignOutConfirmCount: vi.fn(),
    clearOptimisticOperations: vi.fn(),
    clearDashboardDataState: vi.fn(),
    clearDashboardToast: vi.fn(),
    resetPersonalFlow: vi.fn(),
    apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  test("asks first, naming how many, and signs nobody out yet", async () => {
    keepEntry("k1");
    keepEntry("k2");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(2);
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.apiFetch).not.toHaveBeenCalled();
    expect(readOutbox(user)).toHaveLength(2);
  });

  test("sends what it can first, and asks only about what is still unsent", async () => {
    const deps = signOutDeps();
    deps.flushOptimisticOperations = vi.fn(async () => {
      keepEntry("k1");
    });
    const { handlers } = buildDeps(deps);

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(1);
  });

  test("signs out at once when nothing is waiting", async () => {
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(deps.setUser).toHaveBeenCalledWith(null);
  });

  test("Sign out anyway signs out and lets the entries go", async () => {
    keepEntry("k1");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.confirmSignOut();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(0);
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(readOutbox(user)).toEqual([]);
  });

  test("account deletion lets them go without asking", async () => {
    keepEntry("k1");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.deleteAccount("old-pass");

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(readOutbox(user)).toEqual([]);
  });
});

// Finish in the in-gym session queues the same save the Log workout form does,
// under the session's own replay key (roadmap B6).
describe("finishing an in-gym session", () => {
  const user = { email: "person@example.com" };
  const NOW = Date.UTC(2026, 10, 9, 17, 0, 0);
  const plannedDay = {
    index: 1,
    weekday: "Tuesday",
    title: "Lower A",
    lines: [],
    prescriptions: [{ name: "Squat", restSeconds: 120 }]
  };
  const finished = () => {
    const started = sessionFromPlanDay({
      day: plannedDay,
      cards: [newCard({ name: "Squat", targets: { amount: "5", rpe: "", load: "100" } })],
      planId: "plan-1",
      system: "metric",
      now: NOW
    });
    return logSet(started, { amount: 5, loadKg: 100, rpe: 8 }, NOW + 60 * 1000);
  };

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW + 40 * 60 * 1000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  test("queues the session's body under its own key and opens the Logs", async () => {
    const session = finished();
    writeActiveSession(user, session);
    const { deps, handlers } = buildDeps({ user, go: vi.fn() });

    handlers.finishSession(session);

    const { request, outbox, type } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    expect(type).toBe("workout");
    await request();
    const [url, options] = deps.apiFetch.mock.calls[0];
    expect(url).toBe("/api/dashboard/workout-sessions");
    expect(JSON.parse(options.body)).toEqual({
      id: session.clientId,
      date: session.date,
      focus: "Lower A",
      duration: 40,
      notes: "",
      exercises: ["Squat"],
      exerciseSets: [{ name: "Squat", sets: [{ reps: 5, seconds: null, loadKg: 100, rpe: 8 }] }],
      planId: "plan-1",
      planDayIndex: 1
    });
    // A session finished while signed in is kept for a replay.
    expect(/** @type {NonNullable<typeof outbox>} */ (outbox).clientId).toBe(session.clientId);
    expect(deps.go).toHaveBeenCalledWith("/dashboard/workouts");
  });

  // Until then the device copy is the only one: the save waits out the undo
  // window, so a closed app would otherwise lose every set.
  test("keeps the session on the device until its workout is secured", () => {
    const session = finished();
    writeActiveSession(user, session);
    const { deps, handlers } = buildDeps({ user, go: vi.fn() });

    handlers.finishSession(session);

    expect(readActiveSession(user)).toEqual(session);
    const { onSecured } = deps.queueOptimisticLogCommit.mock.calls[0][0];
    /** @type {() => void} */ (onSecured)();
    expect(readActiveSession(user)).toBeNull();
  });

  test("a session gone from the device since is not an error once secured", () => {
    const session = finished();
    writeActiveSession(user, session);
    const { deps, handlers } = buildDeps({ user, go: vi.fn() });
    handlers.finishSession(session);
    clearActiveSession(user);

    /** @type {() => void} */ (deps.queueOptimisticLogCommit.mock.calls[0][0].onSecured)();

    expect(readActiveSession(user)).toBeNull();
  });

  test("a session started since is left alone once the finished one is secured", () => {
    const session = finished();
    writeActiveSession(user, session);
    const { deps, handlers } = buildDeps({ user, go: vi.fn() });
    handlers.finishSession(session);
    const next = { ...finished(), clientId: "next-session" };
    writeActiveSession(user, next);

    /** @type {() => void} */ (deps.queueOptimisticLogCommit.mock.calls[0][0].onSecured)();

    expect(readActiveSession(user)).toEqual(next);
  });

  // A metric region, so the form's typed "100" is 100 kg, as the session's is.
  test("sends the same sets the Log workout form sends for the same workout", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
    const card = newCard({ name: "Squat" });
    const form = {
      date: "2026-11-09",
      focus: "Lower A",
      duration: "40",
      notes: "",
      exerciseSets: [{ ...card, sets: [{ ...card.sets[0], amount: "5", load: "100", rpe: "8" }] }],
      planId: "plan-1",
      planDayIndex: 1
    };
    const fromForm = buildDeps({ user, workoutForm: form });
    await fromForm.handlers.submitWorkout(submitEvent());
    await fromForm.deps.queueOptimisticLogCommit.mock.calls[0][0].request();
    const fromSession = buildDeps({ user, go: vi.fn() });
    fromSession.handlers.finishSession(finished());
    await fromSession.deps.queueOptimisticLogCommit.mock.calls[0][0].request();

    const formBody = JSON.parse(fromForm.deps.apiFetch.mock.calls[0][1].body);
    const sessionBody = JSON.parse(fromSession.deps.apiFetch.mock.calls[0][1].body);
    for (const field of ["exercises", "exerciseSets", "planId", "planDayIndex", "focus"]) {
      expect(sessionBody[field]).toEqual(formBody[field]);
    }
  });

  test("account deletion clears an open session", async () => {
    writeActiveSession(user, finished());
    const { handlers } = buildDeps({
      user,
      go: vi.fn(),
      setUser: vi.fn(),
      setSignOutUnfinished: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn(),
      apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
    });

    await handlers.deleteAccount("old-pass");

    expect(readActiveSession(user)).toBeNull();
  });
});

// Starting, resolving and leaving an in-gym session (roadmap B6). Only one is
// open at a time, so starting another while one is open asks first.
describe("starting an in-gym session", () => {
  const user = { email: "person@example.com" };
  const draft = blankSession({ now: Date.UTC(2026, 10, 9, 17, 0, 0) });
  const open = () =>
    logSet(
      addExercise(blankSession({ now: 1 }), { name: "Squat", kind: "reps" }),
      { amount: 1, loadKg: null, rpe: null },
      1
    );

  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  test("keeps the session on the device and opens /workout", () => {
    const { deps, handlers } = buildDeps({ user, go: vi.fn(), setPendingSession: vi.fn() });

    handlers.startSession(draft);

    expect(readActiveSession(user)).toEqual(draft);
    expect(deps.go).toHaveBeenCalledWith("/workout");
  });

  test("with one already open, asks instead of replacing it", () => {
    const current = open();
    writeActiveSession(user, current);
    const { deps, handlers } = buildDeps({ user, go: vi.fn(), setPendingSession: vi.fn() });

    handlers.startSession(draft);

    expect(deps.setPendingSession).toHaveBeenCalledWith(draft);
    expect(readActiveSession(user)).toEqual(current);
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("says so, and stays put, when the device will not store it", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    const { deps, handlers } = buildDeps({ user, go: vi.fn(), setPendingSession: vi.fn() });

    handlers.startSession(draft);

    expect(deps.setDashError).toHaveBeenCalledWith(
      "This device can't keep a workout in progress, so it can't start one."
    );
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("Resume keeps the open session and opens it", () => {
    const current = open();
    writeActiveSession(user, current);
    const { deps, handlers } = buildDeps({
      user,
      go: vi.fn(),
      pendingSession: draft,
      setPendingSession: vi.fn()
    });

    handlers.resolveSessionConflict("resume");

    expect(deps.setPendingSession).toHaveBeenCalledWith(null);
    expect(readActiveSession(user)).toEqual(current);
    expect(deps.go).toHaveBeenCalledWith("/workout");
  });

  test("Discard and start replaces it with the new one", () => {
    writeActiveSession(user, open());
    const { deps, handlers } = buildDeps({
      user,
      go: vi.fn(),
      pendingSession: draft,
      setPendingSession: vi.fn()
    });

    handlers.resolveSessionConflict("replace");

    expect(readActiveSession(user)).toEqual(draft);
    expect(deps.setPendingSession).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/workout");
  });

  test("Cancel workout discards the session and opens the Logs", () => {
    writeActiveSession(user, open());
    const { deps, handlers } = buildDeps({ user, go: vi.fn() });

    handlers.discardSession();

    expect(readActiveSession(user)).toBeNull();
    expect(deps.go).toHaveBeenCalledWith("/dashboard/workouts");
  });
});

// An open session with logged sets is unsent work like a queued entry, so
// sign-out counts it; sign-out always clears it (roadmap B6).
describe("signing out with a workout in progress", () => {
  const user = { email: "person@example.com" };
  const signOutDeps = () => ({
    user,
    go: vi.fn(),
    setUser: vi.fn(),
    setSignOutUnfinished: vi.fn(),
    setSignOutConfirmCount: vi.fn(),
    clearOptimisticOperations: vi.fn(),
    clearDashboardDataState: vi.fn(),
    clearDashboardToast: vi.fn(),
    resetPersonalFlow: vi.fn(),
    apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  test("counts a session with logged sets, and asks", async () => {
    writeActiveSession(
      user,
      logSet(
        addExercise(blankSession({ now: 1 }), { name: "Squat", kind: "reps" }),
        { amount: 1, loadKg: null, rpe: null },
        1
      )
    );
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(1);
    expect(deps.setUser).not.toHaveBeenCalled();
  });

  test("does not count one with no sets, and clears it on the way out", async () => {
    writeActiveSession(user, blankSession({ now: 1 }));
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(readActiveSession(user)).toBeNull();
  });

  test("Sign out anyway clears it", async () => {
    writeActiveSession(
      user,
      logSet(
        addExercise(blankSession({ now: 1 }), { name: "Squat", kind: "reps" }),
        { amount: 1, loadKg: null, rpe: null },
        1
      )
    );
    const { handlers } = buildDeps(signOutDeps());

    await handlers.confirmSignOut();

    expect(readActiveSession(user)).toBeNull();
  });
});

// Roadmap C4: the plan a swap or an undo answers takes the place of the plan
// with its id, and no other.
describe("replacePlan", () => {
  test("puts the plan in place of the one with its id, leaving the rest", () => {
    const { deps, handlers } = buildDeps();
    const swapped = { id: "plan-2", plan: "swapped" };

    handlers.replacePlan(swapped);

    // The swap is merged in through an updater.
    const update = /** @type {(previous: object | null) => object | null} */ (
      deps.setDashboard.mock.calls[0][0]
    );
    const plans = [
      { id: "plan-1", plan: "newer" },
      { id: "plan-2", plan: "as generated" }
    ];
    expect(update({ goals: {}, plans })).toEqual({
      goals: {},
      plans: [{ id: "plan-1", plan: "newer" }, swapped]
    });
    expect(update(null)).toBeNull();
    expect(update({ goals: {} })).toEqual({ goals: {}, plans: [] });
  });
});
