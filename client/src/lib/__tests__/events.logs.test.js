// The handlers of lib/events.js that log work: the optimistic entries and their
// requests, the outbox they survive in, and the in-gym session.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { clearActiveSession, readActiveSession, writeActiveSession } from "../activeSession.js";
import { addExercise, blankSession, logSet, sessionFromPlanDay } from "../workoutSession.js";
import { newCard } from "../exerciseSets";
import { NO_PLAN_LINK } from "../plans";
import { buildDeps, freshDeps, handlersFor } from "../../test/eventDeps";
import { jsonResponse, submitEvent } from "../../test/helpers";

/** @typedef {import("../../test/eventDeps").FakeDeps} FakeDeps */
/** @typedef {import("../events.js").AppEventDeps} AppEventDeps */

/** @type {import("../../test/eventDeps").FakeDeps} */
let deps;
/** @param {import("../../test/eventDeps").DepsOverrides} [overrides] */
const build = (overrides = {}) => handlersFor(deps, overrides);

beforeEach(() => {
  deps = freshDeps();
});

// Restores the navigator locale spies a test installs.
afterEach(() => {
  vi.restoreAllMocks();
});

// The three handlers that go through the optimistic queue covered in
// useOptimisticLogs. They build the entry shown before anything is sent and
// the request closure that eventually sends it, so this is where a form value
// turns into what the API receives.
describe("optimistic submissions", () => {
  const queued = () => deps.queueOptimisticLogCommit.mock.calls[0][0];

  describe("submitWorkout", () => {
    // A card per name, each with one set of six reps at RPE 8; a blank name
    // makes a wholly blank card.
    /** @param {...string} names */
    const cards = (...names) =>
      names.map((name) => {
        const card = newCard({ name });
        return name ? { ...card, sets: [{ ...card.sets[0], amount: "6", rpe: "8" }] } : card;
      });
    /** @param {Record<string, unknown>} [overrides] */
    const workoutForm = (overrides = {}) => ({
      date: "2026-03-02",
      focus: "Push",
      duration: "45",
      exerciseSets: cards("Bench press", "Overhead press"),
      notes: "felt strong",
      ...overrides
    });

    test("queues an optimistic workout rather than posting straight away", async () => {
      await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());

      expect(deps.queueOptimisticLogCommit).toHaveBeenCalledTimes(1);
      expect(deps.apiFetch).not.toHaveBeenCalled();
      expect(queued().type).toBe("workout");
    });

    test("names the exercises from the cards, trimmed, leaving out a blank card", async () => {
      await build({
        workoutForm: workoutForm({ exerciseSets: cards(" Bench press ", "", "Squat") })
      }).submitWorkout(submitEvent());

      expect(queued().item.exercises).toEqual(["Bench press", "Squat"]);
    });

    test("turns the numeric fields into numbers", async () => {
      await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());

      expect(queued().item.duration).toBe(45);
      expect(queued().item.exerciseSets[0].sets).toEqual([
        { reps: 6, seconds: null, loadKg: null, rpe: 8 }
      ]);
    });

    // An empty field is absent, not zero. A workout logged with no duration
    // must not read as a zero-minute session in the totals, and a set with no
    // load is not a 0 kg set.
    test("leaves an empty numeric field null rather than zero", async () => {
      await build({ workoutForm: workoutForm({ duration: "" }) }).submitWorkout(submitEvent());

      expect(queued().item.duration).toBeNull();
      expect(queued().item.exerciseSets[0].sets[0].loadKg).toBeNull();
      expect(queued().item).toMatchObject({ sets: null, reps: null, intensityRpe: null });
    });

    test("falls back to today and a general focus", async () => {
      await build({
        workoutForm: workoutForm({ date: "", focus: "" })
      }).submitWorkout(submitEvent());

      expect(queued().item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(queued().item.focus).toBe("General");
    });

    test("clears the form and closes the modal without waiting for the save", async () => {
      await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());

      expect(deps.setWorkoutModalOpen).toHaveBeenCalledWith(false);
      expect(deps.setWorkoutForm).toHaveBeenCalledWith(
        expect.objectContaining({ focus: "", duration: "", exerciseSets: expect.any(Array) })
      );
    });

    // A workout logged from a plan day carries the link, so the plan hub can
    // mark the day logged while the entry is still inside its undo window.
    describe("against a plan day", () => {
      const linked = () =>
        workoutForm({ planId: "plan-1", planDayIndex: 0, planDayLabel: "Monday" });

      test("puts the link on the entry shown at once", async () => {
        await build({ workoutForm: linked() }).submitWorkout(submitEvent());

        expect(queued().item).toMatchObject({ planId: "plan-1", planDayIndex: 0 });
      });

      test("sends the link, and not the label, which is only for display", async () => {
        await build({ workoutForm: linked() }).submitWorkout(submitEvent());
        deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard: {} }));

        await queued().request();

        const sent = JSON.parse(deps.apiFetch.mock.calls[0][1].body);
        expect(sent).toMatchObject({ planId: "plan-1", planDayIndex: 0 });
        expect("planDayLabel" in sent).toBe(false);
      });

      test("clears the link with the rest of the form", async () => {
        await build({ workoutForm: linked() }).submitWorkout(submitEvent());

        expect(deps.setWorkoutForm).toHaveBeenCalledWith(
          expect.objectContaining({ planId: null, planDayIndex: null, planDayLabel: "" })
        );
      });

      // The server accepts an absent planId but refuses a null one, so an
      // ordinary workout leaves the link out of the body altogether.
      test("leaves the link out of an ordinary workout", async () => {
        await build({ workoutForm: workoutForm({ ...NO_PLAN_LINK }) }).submitWorkout(submitEvent());
        deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard: {} }));

        await queued().request();

        const sent = JSON.parse(deps.apiFetch.mock.calls[0][1].body);
        expect("planId" in sent || "planDayIndex" in sent || "planDayLabel" in sent).toBe(false);
        expect(queued().item).toMatchObject({ planId: null, planDayIndex: null });
      });
    });

    describe("the queued request", () => {
      test("posts the normalised payload", async () => {
        await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());
        deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard: {} }));

        await queued().request();

        const [url, options] = deps.apiFetch.mock.calls[0];
        expect(url).toBe("/api/dashboard/workout-sessions");
        expect(options.method).toBe("POST");
        expect(JSON.parse(options.body).exercises).toEqual(["Bench press", "Overhead press"]);
      });

      test("returns the parsed body on success", async () => {
        await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());
        const dashboard = { workouts: [{ id: "w1" }] };
        deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard }));

        await expect(queued().request()).resolves.toEqual({ dashboard });
      });

      test("throws the server's message when the save is refused", async () => {
        await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());
        deps.apiFetch.mockResolvedValue(jsonResponse({ error: "Duration is required." }, false));

        await expect(queued().request()).rejects.toThrow("Duration is required.");
      });

      test("throws a generic message when the body is unreadable", async () => {
        await build({ workoutForm: workoutForm() }).submitWorkout(submitEvent());
        deps.apiFetch.mockResolvedValue({
          ok: false,
          json: async () => {
            throw new Error("not json");
          }
        });

        await expect(queued().request()).rejects.toThrow("Unable to save workout.");
      });
    });
  });

  describe("submitCalories", () => {
    test("queues an entry dated today", async () => {
      await build({ calorieForm: { calories: "2200" } }).submitCalories(submitEvent());

      expect(queued().type).toBe("calorie");
      expect(queued().item.calories).toBe(2200);
      expect(queued().item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    // Recorded as it behaves: an empty field becomes 0 here rather than null,
    // unlike the workout numbers above.
    test("treats an empty field as zero calories", async () => {
      await build({ calorieForm: { calories: "" } }).submitCalories(submitEvent());

      expect(queued().item.calories).toBe(0);
    });

    test("clears the form", async () => {
      await build({ calorieForm: { calories: "2200" } }).submitCalories(submitEvent());

      expect(deps.setCalorieForm).toHaveBeenCalledWith({ calories: "" });
    });

    test("posts to the calories endpoint", async () => {
      await build({ calorieForm: { calories: "2200" } }).submitCalories(submitEvent());
      deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard: {} }));

      await queued().request();

      expect(deps.apiFetch.mock.calls[0][0]).toBe("/api/dashboard/calories");
    });
  });

  describe("submitMealLog", () => {
    /** @param {Record<string, unknown>} [overrides] */
    const mealLogForm = (overrides = {}) => ({
      date: "2026-03-02",
      mealType: "lunch",
      name: "Porridge",
      calories: "420",
      proteinG: "18",
      carbsG: "60",
      fatG: "9",
      notes: "",
      ...overrides
    });

    test("queues the meal with its macros as numbers", async () => {
      await build({ mealLogForm: mealLogForm() }).submitMealLog(submitEvent());

      expect(queued().type).toBe("meal");
      expect(queued().item).toMatchObject({
        name: "Porridge",
        mealType: "lunch",
        calories: 420,
        proteinG: 18,
        carbsG: 60,
        fatG: 9
      });
    });

    // A macro nobody filled in is unknown, not zero -- averaging it as zero
    // would drag the daily figures down.
    test("leaves an unfilled macro null", async () => {
      await build({
        mealLogForm: mealLogForm({ calories: "", proteinG: "", carbsG: "", fatG: "" })
      }).submitMealLog(submitEvent());

      expect(queued().item).toMatchObject({
        calories: null,
        proteinG: null,
        carbsG: null,
        fatG: null
      });
    });

    test("falls back to today and an other meal type", async () => {
      await build({
        mealLogForm: mealLogForm({ date: "", mealType: "" })
      }).submitMealLog(submitEvent());

      expect(queued().item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(queued().item.mealType).toBe("other");
    });

    test("resets the form to breakfast and today", async () => {
      await build({ mealLogForm: mealLogForm() }).submitMealLog(submitEvent());

      expect(deps.setMealLogForm).toHaveBeenCalledWith(
        expect.objectContaining({ mealType: "breakfast", name: "", calories: "" })
      );
    });

    test("posts to the meal-logs endpoint", async () => {
      await build({ mealLogForm: mealLogForm() }).submitMealLog(submitEvent());
      deps.apiFetch.mockResolvedValue(jsonResponse({ dashboard: {} }));

      await queued().request();

      expect(deps.apiFetch.mock.calls[0][0]).toBe("/api/dashboard/meal-logs");
    });
  });

  // Each queued entry needs its own id, or two logs in the same second would
  // collide in the operation map and one would never commit.
  test("gives every queued entry a distinct id", async () => {
    const handlers = build({ calorieForm: { calories: "100" } });

    await handlers.submitCalories(submitEvent());
    await handlers.submitCalories(submitEvent());

    const ids = deps.queueOptimisticLogCommit.mock.calls.map(([o]) => o.item.id);
    expect(ids[0]).not.toBe(ids[1]);
  });
});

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
    // Left to the browser, the submit would reload the page with the form.
    test("stops the browser submitting the form", async () => {
      const { handlers } = buildDeps(extraDeps);
      const event = submitEvent();

      await handlers[method](event);

      expect(event.preventDefault).toHaveBeenCalled();
    });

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
