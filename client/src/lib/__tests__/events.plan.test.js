// The handlers of lib/events.js that make and replace a plan.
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

// The app's main feature: send the planner form to Gemini and route the user to
// the plan that comes back.
describe("onSubmit", () => {
  /** @param {Record<string, unknown>} [overrides] */
  const generated = (overrides = {}) =>
    jsonResponse({ plan: "Monday - Push\nBench press", ...overrides });

  test("posts the planner form to the generate endpoint", async () => {
    deps.apiFetch.mockResolvedValue(generated());
    const event = submitEvent();

    await build({ form: { goal: "build muscle", days: 4 } }).onSubmit(event);

    expect(event.preventDefault).toHaveBeenCalled();
    const [url, options] = deps.apiFetch.mock.calls[0];
    expect(url).toBe("/api/generate");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({ goal: "build muscle", days: 4 });
  });

  // The server gives Gemini's notes 8 s by default (GEMINI_TIMEOUT_MS) and then
  // writes them by rule, so 20 s covers that deadline, the save and the network.
  test("waits longer than the server's own notes deadline", async () => {
    deps.apiFetch.mockResolvedValue(generated());

    await build().onSubmit(submitEvent());

    expect(deps.apiFetch.mock.calls[0][1].timeoutMs).toBe(20000);
  });

  test("clears the previous result and error before starting", async () => {
    deps.apiFetch.mockResolvedValue(generated());

    await build().onSubmit(submitEvent());

    expect(deps.setError).toHaveBeenNthCalledWith(1, "");
    expect(deps.setResult).toHaveBeenNthCalledWith(1, "");
    expect(deps.setResultPayload).toHaveBeenNthCalledWith(1, null);
  });

  test("stores the generated plan", async () => {
    deps.apiFetch.mockResolvedValue(generated());

    await build().onSubmit(submitEvent());

    expect(deps.setResult).toHaveBeenLastCalledWith("Monday - Push\nBench press");
  });

  test("stores the structure the server parsed from it", async () => {
    const payload = { version: 1, days: [], notes: ["Sleep well"] };
    deps.apiFetch.mockResolvedValue(generated({ payload }));

    await build().onSubmit(submitEvent());

    expect(deps.setResultPayload).toHaveBeenLastCalledWith(payload);
  });

  // An answer that carries no structure is read from its text instead.
  test("stores no structure when the answer has none", async () => {
    deps.apiFetch.mockResolvedValue(generated());

    await build().onSubmit(submitEvent());

    expect(deps.setResultPayload).toHaveBeenLastCalledWith(null);
  });

  // Generation takes long enough that the spinner is the only thing telling a
  // user anything is happening.
  test.each([
    ["success", async () => jsonResponse({ plan: "Monday" })],
    ["rejection", async () => jsonResponse({ error: "no" }, false)],
    [
      "network failure",
      async () => {
        throw new Error("network down");
      }
    ]
  ])("clears the loading flag after a %s", async (_label, apiFetch) => {
    await build({ apiFetch: vi.fn(apiFetch) }).onSubmit(submitEvent());

    expect(deps.setLoading).toHaveBeenNthCalledWith(1, true);
    expect(deps.setLoading).toHaveBeenLastCalledWith(false);
  });

  describe("the saved plan", () => {
    const savedPlan = { id: "p-new", plan: "Monday - Push" };

    test("is put at the front of the dashboard's plans", async () => {
      deps.apiFetch.mockResolvedValue(generated({ savedPlan }));

      await build().onSubmit(submitEvent());

      // A saved plan is merged in through an updater.
      const updater = /** @type {(previous: object | null) => { plans?: unknown }} */ (
        deps.setDashboard.mock.calls[0][0]
      );
      expect(updater({ plans: [{ id: "p-old" }] }).plans).toEqual([savedPlan, { id: "p-old" }]);
    });

    test("becomes the only plan when there were none", async () => {
      deps.apiFetch.mockResolvedValue(generated({ savedPlan }));

      await build().onSubmit(submitEvent());

      // A saved plan is merged in through an updater.
      const updater = /** @type {(previous: object | null) => { plans?: unknown }} */ (
        deps.setDashboard.mock.calls[0][0]
      );
      expect(updater({}).plans).toEqual([savedPlan]);
    });

    // Generating a plan while signed out leaves nothing to merge into.
    test("does not invent a dashboard when there is none", async () => {
      deps.apiFetch.mockResolvedValue(generated({ savedPlan }));

      await build().onSubmit(submitEvent());

      // A saved plan is merged in through an updater.
      const updater = /** @type {(previous: object | null) => { plans?: unknown } | null} */ (
        deps.setDashboard.mock.calls[0][0]
      );
      expect(updater(null)).toBeNull();
    });

    test("is not merged when the server saved nothing", async () => {
      deps.apiFetch.mockResolvedValue(generated());

      await build().onSubmit(submitEvent());

      expect(deps.setDashboard).not.toHaveBeenCalled();
    });
  });

  describe("where it sends the user", () => {
    test("stays on the dashboard when that is where the request came from", async () => {
      deps.apiFetch.mockResolvedValue(generated());

      await build({ isDashboardRoute: true }).onSubmit(submitEvent());

      expect(deps.setDashView).toHaveBeenCalledWith("summary");
      expect(deps.go).toHaveBeenCalledWith("/dashboard");
    });

    test("opens the plan page otherwise", async () => {
      deps.apiFetch.mockResolvedValue(generated());

      await build({ isDashboardRoute: false }).onSubmit(submitEvent());

      expect(deps.go).toHaveBeenCalledWith("/plan");
      expect(deps.setDashView).not.toHaveBeenCalled();
    });

    test("closes the planner either way", async () => {
      deps.apiFetch.mockResolvedValue(generated());

      await build().onSubmit(submitEvent());

      expect(deps.closePlanner).toHaveBeenCalledTimes(1);
    });
  });

  describe("when generation fails", () => {
    test("surfaces the server's message", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "The model is overloaded." }, false));

      await build().onSubmit(submitEvent());

      expect(deps.setError).toHaveBeenLastCalledWith("The model is overloaded.");
    });

    test("falls back to a generic message when the body is unreadable", async () => {
      deps.apiFetch.mockResolvedValue({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      });

      await build().onSubmit(submitEvent());

      expect(deps.setError).toHaveBeenLastCalledWith("Something went wrong.");
    });

    test("shows Something went wrong. when a success's body cannot be read", async () => {
      deps.apiFetch.mockResolvedValue({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      });

      await build().onSubmit(submitEvent());

      expect(deps.setError).toHaveBeenLastCalledWith("Something went wrong.");
    });

    test("reports a network failure rather than throwing at the caller", async () => {
      deps.apiFetch.mockRejectedValue(new Error("network down"));

      await expect(build().onSubmit(submitEvent())).resolves.toBeUndefined();
      expect(deps.setError).toHaveBeenLastCalledWith("network down");
    });

    // A failed generation must not navigate away from the form the user just
    // filled in.
    test("leaves the user where they were", async () => {
      deps.apiFetch.mockResolvedValue(jsonResponse({ error: "no" }, false));

      await build().onSubmit(submitEvent());

      expect(deps.go).not.toHaveBeenCalled();
      expect(deps.closePlanner).not.toHaveBeenCalled();
      expect(deps.setResult).toHaveBeenCalledTimes(1);
    });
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

// The `|| default` side of the plan's fallback message.
describe("fallbacks when the other side is missing", () => {
  test("a plan failure with no message still says something", async () => {
    // An aborted or timed-out request rejects with an empty message, and an
    // empty error banner tells the visitor nothing.
    deps.apiFetch.mockImplementation(async () => {
      throw new Error("");
    });

    await build().onSubmit(submitEvent());

    expect(deps.setError).toHaveBeenCalledWith("Unable to generate plan.");
  });
});
