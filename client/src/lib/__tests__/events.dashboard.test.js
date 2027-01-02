// The handlers of lib/events.js that write straight to the dashboard: goals,
// progress, saved exercises and imported workouts.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildDeps, freshDeps, handlersFor } from "../../test/eventDeps";
import { jsonResponse, submitEvent } from "../../test/helpers";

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

// The handlers that write directly, without the undo window.
describe("direct submissions", () => {
  /** @param {unknown} [dashboard] */
  const ok = (dashboard = { workouts: [] }) => jsonResponse({ dashboard });

  // Left to the browser, the submit would reload the page with the form.
  test.each(/** @type {const} */ (["submitGoals", "submitProgressMetric"]))(
    "%s stops the browser submitting the form",
    async (method) => {
      deps.apiFetch.mockResolvedValue(ok());
      const event = submitEvent();

      await build()[method](event);

      expect(event.preventDefault).toHaveBeenCalled();
    }
  );

  describe("submitGoals", () => {
    test("posts the goal form and stores the returned dashboard", async () => {
      const dashboard = { goals: { weeklyWorkouts: 4 } };
      deps.apiFetch.mockResolvedValue(ok(dashboard));

      // The form as blankGoalsForm builds it: every key, as strings.
      const goalForm = { targetWeight: "", targetCalories: "2200", weeklyWorkouts: "4" };
      await build({ goalForm }).submitGoals(submitEvent());

      const [url, options] = deps.apiFetch.mock.calls[0];
      expect(url).toBe("/api/dashboard/goals");
      expect(JSON.parse(options.body)).toEqual(goalForm);
      expect(deps.setDashboard).toHaveBeenCalledWith(dashboard);
      expect(deps.showDashboardToast).toHaveBeenCalledWith("Goals updated.");
    });

    test("clears any standing error first", async () => {
      deps.apiFetch.mockResolvedValue(ok());

      await build().submitGoals(submitEvent());

      expect(deps.setDashError).toHaveBeenNthCalledWith(1, "");
    });

    test("reports the server's message on a rejection", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "Goal must be positive." }, false));

      await build().submitGoals(submitEvent());

      expect(deps.setDashError).toHaveBeenLastCalledWith("Goal must be positive.");
      expect(deps.showDashboardToast).toHaveBeenCalledWith("Goal must be positive.", "error");
      expect(deps.setDashboard).not.toHaveBeenCalled();
    });

    test("reports a network failure rather than throwing at the caller", async () => {
      deps.apiFetch.mockRejectedValue(new Error("network down"));

      await expect(build().submitGoals(submitEvent())).resolves.toBeUndefined();
      expect(deps.setDashError).toHaveBeenLastCalledWith("network down");
    });
  });

  describe("submitProgressMetric", () => {
    test("posts the form and stores the returned dashboard", async () => {
      const dashboard = { progressMetrics: [{ id: "p1" }] };
      deps.apiFetch.mockResolvedValue(ok(dashboard));

      await build({ progressForm: { weightLb: "168" } }).submitProgressMetric(submitEvent());

      expect(deps.apiFetch.mock.calls[0][0]).toBe("/api/dashboard/progress-metrics");
      expect(deps.setDashboard).toHaveBeenCalledWith(dashboard);
    });

    // The form is only emptied once the write has actually landed, unlike the
    // optimistic handlers above.
    test("clears the form only on success", async () => {
      deps.apiFetch.mockResolvedValue(ok());

      await build().submitProgressMetric(submitEvent());

      expect(deps.setProgressForm).toHaveBeenCalledWith(
        expect.objectContaining({ weightLb: "", bodyFatPct: "" })
      );
    });

    test("keeps the form when the save is refused", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "Weight is required." }, false));

      await build().submitProgressMetric(submitEvent());

      expect(deps.setProgressForm).not.toHaveBeenCalled();
      expect(deps.setDashError).toHaveBeenLastCalledWith("Weight is required.");
    });
  });

  describe("saveExerciseToPlan", () => {
    test("reports success to its caller", async () => {
      const dashboard = { savedExercises: [{ id: "s1" }] };
      deps.apiFetch.mockResolvedValue(ok(dashboard));

      const result = await build().saveExerciseToPlan({ name: "Bench press" });

      expect(deps.apiFetch.mock.calls[0][0]).toBe("/api/dashboard/saved-exercises");
      expect(result).toEqual({ ok: true, data: { dashboard } });
      expect(deps.setDashboard).toHaveBeenCalledWith(dashboard);
    });

    // Returns rather than throws, because the caller is a button that needs to
    // know whether to change its own label.
    test("reports failure to its caller instead of throwing", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "Already saved." }, false));

      const result = await build().saveExerciseToPlan({ name: "Bench press" });

      expect(result).toEqual({ ok: false, error: "Already saved." });
      expect(deps.showDashboardToast).toHaveBeenCalledWith("Already saved.", "error");
    });

    test("sends an empty object when given nothing", async () => {
      deps.apiFetch.mockResolvedValue(ok());

      // Nothing at all, which the save must survive.
      await build().saveExerciseToPlan(
        /** @type {Parameters<ReturnType<typeof build>["saveExerciseToPlan"]>[0]} */ (
          /** @type {unknown} */ (undefined)
        )
      );

      expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body)).toEqual({});
    });
  });

  describe("removeSavedExercise", () => {
    test("deletes by id and stores the returned dashboard", async () => {
      const dashboard = { savedExercises: [] };
      deps.apiFetch.mockResolvedValue(ok(dashboard));

      const result = await build().removeSavedExercise("s1");

      const [url, options] = deps.apiFetch.mock.calls[0];
      expect(url).toBe("/api/dashboard/saved-exercises/s1");
      expect(options.method).toBe("DELETE");
      expect(result).toEqual({ ok: true, data: { dashboard } });
    });

    test("reports failure to its caller instead of throwing", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "Not found." }, false));

      const result = await build().removeSavedExercise("missing");

      expect(result).toEqual({ ok: false, error: "Not found." });
      expect(deps.setDashboard).not.toHaveBeenCalled();
    });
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

// Each direct write action states its default message twice, once where it
// throws and once where it catches, so either copy can go with these still
// green; deleting both fails.
describe("the direct write actions' fallback messages", () => {
  const goalForm = { targetWeight: "170", targetCalories: "2200", weeklyWorkouts: "4" };
  const progressForm = { date: "2026-03-01", weightLb: "170" };

  // Each row holds the arguments its own method takes, so the call is cast to take them.
  /** @type {[keyof ReturnType<typeof import("../events.js").createAppEventHandlers>, string, Record<string, unknown>, unknown[]][]} */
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
