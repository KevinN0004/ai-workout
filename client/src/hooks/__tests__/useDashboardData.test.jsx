// useDashboardData's dashboard load: hydrating from the cache, the fetch, the
// error the visitor sees, and clearing it all. The ambient half has its own file.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import useDashboardData from "../useDashboardData";
import {
  AIR_KEY,
  CACHE_KEY,
  READING,
  WEATHER_KEY,
  renderDashboardData as render,
  setGoalForm,
  stubGeolocation,
  user
} from "../../test/dashboardData";
import { deferred, jsonResponse } from "../../test/helpers";

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useDashboardData", () => {
  test("loads the dashboard on a dashboard route", async () => {
    const dashboard = { workouts: [{ id: "w1" }], goals: {} };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ dashboard }))
    );

    const { result } = render();

    await waitFor(() => expect(result.current.dashboard).toEqual(dashboard));
    expect(result.current.dashError).toBe("");
  });

  // The goals form is filled from the loaded goals. A target the user never
  // saved stays blank, so saving only the calories cannot save a default target
  // with them: the server leaves a blank target as it was.
  describe("filling the goals form", () => {
    /** @param {unknown} goals */
    const loadGoals = async (goals) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals } }))
      );
      const fillGoalForm = vi.fn();
      render({ setGoalForm: fillGoalForm });
      await waitFor(() => expect(fillGoalForm).toHaveBeenCalled());
      // The load has just filled the form.
      return /** @type {unknown[]} */ (fillGoalForm.mock.calls.at(-1))[0];
    };

    test("leaves the target blank when none is saved", async () => {
      expect(
        await loadGoals({ targetWeight: null, targetCalories: 2300, weeklyWorkouts: 4 })
      ).toEqual({ targetWeight: "", targetCalories: "2300", weeklyWorkouts: "4" });
    });

    test("fills a saved target", async () => {
      expect(
        await loadGoals({ targetWeight: 172.5, targetCalories: 2300, weeklyWorkouts: 4 })
      ).toEqual({ targetWeight: "172.5", targetCalories: "2300", weeklyWorkouts: "4" });
    });

    // The form holds the region's unit, and the target is stored in pounds.
    test("fills a saved target in kg in a metric region", async () => {
      vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
      vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");

      expect(
        await loadGoals({ targetWeight: 176.37, targetCalories: 2300, weeklyWorkouts: 4 })
      ).toEqual({ targetWeight: "80", targetCalories: "2300", weeklyWorkouts: "4" });
    });

    test("still fills the other goals' defaults", async () => {
      expect(await loadGoals({})).toEqual({
        targetWeight: "",
        targetCalories: "2200",
        weeklyWorkouts: "3"
      });
    });
  });

  test("does not fetch without a signed-in user", async () => {
    /** @type {import("vitest").Mock} */
    const fetchMock = vi.fn(async () => jsonResponse({ dashboard: {} }));
    vi.stubGlobal("fetch", fetchMock);

    render({ user: null });

    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
  });

  test("does not fetch away from a dashboard route", async () => {
    /** @type {import("vitest").Mock} */
    const fetchMock = vi.fn(async () => jsonResponse({ dashboard: {} }));
    vi.stubGlobal("fetch", fetchMock);

    render({ isDashboardRoute: false });

    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
  });

  test("clears loading once the request settles", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ dashboard: { goals: {} } }))
    );

    const { result } = render();

    await waitFor(() => expect(result.current.dashLoading).toBe(false));
  });

  test("a superseded failure neither reports nor ends the newer load", async () => {
    // The loader is an effect, so it is superseded by a change of key --
    // switching accounts, say -- rather than by a second call. The old request
    // fails while the new one is still in flight: the catch guard keeps its
    // error off the screen, and the finally guard keeps it from clearing a
    // loading flag that now belongs to the new request. Before this test those
    // guards were reached only when timing happened to line up, which made
    // client coverage vary between runs of the same code.
    const gates = [deferred(), deferred()];
    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const gate = gates[Math.min(call, 1)];
        call += 1;
        return gate.promise;
      })
    );
    /** @param {string} dashboardCacheKey */
    const props = (dashboardCacheKey) => ({
      user,
      isDashboardRoute: true,
      shouldLoadAmbientData: false,
      dashboardCacheKey,
      weatherCacheKey: "",
      airCacheKey: "",
      setGoalForm
    });
    const { result, rerender } = renderHook((p) => useDashboardData(p), {
      initialProps: props("dashboard:first-account")
    });
    rerender(props("dashboard:second-account"));
    await waitFor(() => expect(call).toBe(2));

    await act(async () => {
      gates[0].resolve(jsonResponse({ error: "Stale failure." }, false));
    });
    expect(result.current.dashError).toBe("");
    expect(result.current.dashLoading).toBe(true);

    await act(async () => {
      gates[1].resolve(jsonResponse({ dashboard: { marker: "second" } }));
    });
    await waitFor(() => expect(result.current.dashLoading).toBe(false));
    expect(
      /** @type {{ marker?: string }} */ (/** @type {unknown} */ (result.current.dashboard)).marker
    ).toBe("second");
    expect(result.current.dashError).toBe("");
  });

  // Kept, it would show to whoever signs in next in the same tab.
  test("drops an answer that arrives after sign-out", async () => {
    const answer = deferred();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => answer.promise)
    );
    /** @param {typeof user | null} signedIn */
    const props = (signedIn) => ({
      user: signedIn,
      isDashboardRoute: true,
      shouldLoadAmbientData: false,
      dashboardCacheKey: signedIn ? CACHE_KEY : "",
      weatherCacheKey: "",
      airCacheKey: "",
      setGoalForm
    });
    const { result, rerender } = renderHook((p) => useDashboardData(p), {
      initialProps: props(user)
    });
    // Sign-out drops the user and clears the dashboard state.
    rerender(props(null));
    act(() => result.current.clearDashboardDataState());

    await act(async () => {
      answer.resolve(jsonResponse({ dashboard: { goals: {} } }));
    });

    expect(result.current.dashboard).toBeNull();
  });

  describe("cache", () => {
    test("shows cached data before the network responds", async () => {
      const cached = { workouts: [{ id: "cached" }], goals: {} };
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ dashboard: cached, updatedAt: Date.now() })
      );
      // Never resolves, so only the cached value can be on screen.
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {}))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashboard).toEqual(cached));
    });

    test("writes the loaded dashboard back to the cache", async () => {
      const dashboard = { workouts: [{ id: "fresh" }], goals: {} };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashboard).toEqual(dashboard));
      // The load has just stored it.
      const stored = JSON.parse(/** @type {string} */ (window.localStorage.getItem(CACHE_KEY)));
      expect(stored.dashboard).toEqual(dashboard);
    });

    // The cache's updatedAt is the age App's offline notice reports
    // (docs/specs/2026-11-06-offline-ready-pwa-design.md). Writing a restored
    // copy back with a new time would report hours-old data as fresh.
    test("keeps the cached copy's age when it is shown, until the server's copy arrives", async () => {
      const cached = { workouts: [{ id: "cached" }], goals: {} };
      const savedAt = Date.now() - 2 * 60 * 60 * 1000;
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ dashboard: cached, updatedAt: savedAt })
      );
      const answer = deferred();
      vi.stubGlobal(
        "fetch",
        vi.fn(() => answer.promise)
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashboard).toEqual(cached));
      expect(
        JSON.parse(/** @type {string} */ (window.localStorage.getItem(CACHE_KEY))).updatedAt
      ).toBe(savedAt);

      const fresh = { workouts: [{ id: "fresh" }], goals: {} };
      await act(async () => {
        answer.resolve(jsonResponse({ dashboard: fresh }));
      });

      await waitFor(() => expect(result.current.dashboard).toEqual(fresh));
      expect(
        JSON.parse(/** @type {string} */ (window.localStorage.getItem(CACHE_KEY))).updatedAt
      ).toBeGreaterThan(savedAt);
    });

    // The restore runs for any signed-in visitor, so the dashboard and the goals
    // form are there before anyone opens a dashboard route.
    test("restores the dashboard and the goals form away from the dashboard", async () => {
      const cached = { workouts: [{ id: "cached" }], goals: { targetCalories: 2300 } };
      window.localStorage.setItem(CACHE_KEY, JSON.stringify({ dashboard: cached, updatedAt: 1 }));
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      const fillGoalForm = vi.fn();

      const { result } = render({ isDashboardRoute: false, setGoalForm: fillGoalForm });

      await waitFor(() => expect(result.current.dashboard).toEqual(cached));
      expect(fillGoalForm).toHaveBeenCalledWith({
        targetWeight: "",
        targetCalories: "2300",
        weeklyWorkouts: "3"
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    // A profile save replaces `user`, which runs the restore again. The cache may
    // by then hold another tab's copy, which must not replace what is on screen.
    test("keeps the dashboard in state when the user is replaced", async () => {
      /** @param {string} id */
      const copy = (id) => ({ workouts: [{ id }], goals: {} });
      /** @param {string} id */
      const store = (id) =>
        window.localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ dashboard: copy(id), updatedAt: 1 })
        );
      store("first");
      /** @param {typeof user} signedIn */
      const props = (signedIn) => ({
        user: signedIn,
        isDashboardRoute: false,
        shouldLoadAmbientData: false,
        dashboardCacheKey: CACHE_KEY,
        weatherCacheKey: "",
        airCacheKey: "",
        setGoalForm
      });
      const { result, rerender } = renderHook((p) => useDashboardData(p), {
        initialProps: props(user)
      });
      await waitFor(() => expect(result.current.dashboard).toEqual(copy("first")));

      store("other-tab");
      rerender(props({ ...user }));

      expect(result.current.dashboard).toEqual(copy("first"));
    });

    test("survives unparseable cached JSON", async () => {
      window.localStorage.setItem(CACHE_KEY, "{not json");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals: {} } }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashLoading).toBe(false));
      expect(result.current.dashError).toBe("");
    });

    test("still loads when the browser blocks site data", async () => {
      // Every cache effect reads window.localStorage as soon as there is a
      // user, and with site data blocked that read throws a SecurityError.
      // Restored here rather than by the beforeEach, which clears storage
      // before it restores mocks.
      const getter = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      });
      try {
        const dashboard = { workouts: [{ id: "w1" }], goals: {} };
        vi.stubGlobal(
          "fetch",
          vi.fn(async () => jsonResponse({ dashboard }))
        );

        const { result } = render({ weatherCacheKey: WEATHER_KEY, airCacheKey: AIR_KEY });

        await waitFor(() => expect(result.current.dashboard).toEqual(dashboard));
        expect(result.current.dashError).toBe("");
      } finally {
        getter.mockRestore();
      }
    });
  });

  describe("errors", () => {
    // The distinction that matters: with cached data on screen, telling the
    // user "unable to load" would be wrong -- they are looking at something.
    test("says data is stale when a cached dashboard is showing", async () => {
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ dashboard: { workouts: [], goals: {} }, updatedAt: Date.now() })
      );
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ error: "boom" }, false))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashError).toMatch(/saved data/i));
    });

    test("surfaces the server's message when nothing is cached", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ error: "server exploded" }, false))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashError).toBe("server exploded"));
    });

    test("falls back to a generic message when the error body is unreadable", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: false,
          json: async () => {
            throw new Error("not json");
          }
        }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashError).toMatch(/unable to load dashboard/i));
    });

    test("shows Unable to load dashboard. when a success's body cannot be read", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => {
            throw new SyntaxError("Unexpected token '<'");
          }
        }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashError).toBe("Unable to load dashboard."));
    });

    test("reports a rejected request rather than hanging", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          throw new Error("network down");
        })
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashError).toBe("network down"));
      expect(result.current.dashLoading).toBe(false);
    });
  });

  describe("clearDashboardDataState", () => {
    test("drops the dashboard and its error", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals: {} } }))
      );

      const { result } = render();
      await waitFor(() => expect(result.current.dashboard).toBeTruthy());

      act(() => result.current.clearDashboardDataState());

      expect(result.current.dashboard).toBeNull();
      expect(result.current.dashError).toBe("");
    });

    test("drops the ambient data too", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ current: READING }))
      );
      const { result } = render({ weatherCacheKey: WEATHER_KEY });

      await act(async () => result.current.loadWeatherRecommendation());
      await waitFor(() => expect(result.current.weatherData).toBeTruthy());

      act(() => result.current.clearDashboardDataState());

      await waitFor(() => expect(result.current.weatherData).toBeNull());
      expect(result.current.weatherLastUpdatedAt).toBeNull();
      expect(result.current.weatherError).toBe("");
      expect(result.current.airQualityData).toBeNull();
    });
  });

  // The dashboard response carries each collection's total. The Logs view
  // reads it to know whether there is a page past the first.
  // A Strava sync or disconnect changes the workouts on the server (roadmap C2),
  // and the hook fetches the dashboard again for them.
  describe("reloadDashboard", () => {
    test("fetches the dashboard again, and shows the new one", async () => {
      const first = { workouts: [{ id: "w1" }], goals: {} };
      const second = { workouts: [{ id: "w1" }, { id: "w2" }], goals: {} };
      const answers = [first, second];
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ dashboard: answers.shift() }));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = render();
      await waitFor(() => expect(result.current.dashboard).toEqual(first));

      act(() => result.current.reloadDashboard());

      await waitFor(() => expect(result.current.dashboard).toEqual(second));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    test("keeps the load's own guards: off the dashboard it fetches nothing", async () => {
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ dashboard: {} }));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = render({ isDashboardRoute: false });

      act(() => result.current.reloadDashboard());
      await act(async () => {});

      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("pagination", () => {
    const pagination = { mealLogs: { total: 120, limit: 50, offset: 0, source: "collection" } };

    test("keeps the totals the dashboard response carries", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals: {} }, pagination }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashboardPagination).toEqual(pagination));
    });

    test("has none until a response carries them", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals: {} } }))
      );

      const { result } = render();

      await waitFor(() => expect(result.current.dashLoading).toBe(false));
      expect(result.current.dashboardPagination).toBeNull();
    });

    test("drops them with the rest of the dashboard state", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ dashboard: { goals: {} }, pagination }))
      );
      const { result } = render();
      await waitFor(() => expect(result.current.dashboardPagination).toEqual(pagination));

      act(() => result.current.clearDashboardDataState());

      expect(result.current.dashboardPagination).toBeNull();
    });
  });
});
