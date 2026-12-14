import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import useMealDbSearch from "../useMealDbSearch";
import { MEALDB_RECOMMENDATION_QUERIES } from "../data";

// The meal search and its goal-based suggestions, previously at 0%. Two
// effects, both hitting /api/mealdb/search, both abortable -- and the abort
// handling is the part worth having: switching query quickly cancels the
// in-flight request, and a cancelled request must not surface as an error the
// user sees.
//
// The casts give the hook a track read as a plain string, including one no
// goal has, and a submit event with only the preventDefault it calls.
// `render` fixes the track at mount, so a test that changes the track calls
// `renderHook` with the track as a prop.
/** @typedef {import("../../lib/planUtils.js").Track} Track */

/**
 * @param {string} id
 * @param {string} [title]
 */
const meal = (id, title = `Meal ${id}`) => ({ id, title, image: "https://example.com/a.jpg" });

/** @param {unknown[]} meals */
const mealsResponse = (meals) => ({ ok: true, json: async () => ({ meals }) });
// A success whose body is not JSON, as a proxy's HTML page would be.
const unreadable = () => ({
  ok: true,
  json: async () => {
    throw new SyntaxError("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON");
  }
});
/** @param {string} error */
const refusedWith = (error) => ({ ok: false, json: async () => ({ error }) });

/** @param {Track} track */
const sectionsFor = (track) =>
  MEALDB_RECOMMENDATION_QUERIES[track] || MEALDB_RECOMMENDATION_QUERIES.lean_strength;

/** @type {import("vitest").Mock} */
let fetchMock;

// Requests the search effect made, as opposed to the recommendation ones.
/** @param {string} query */
const searchCalls = (query) =>
  fetchMock.mock.calls.filter(([url]) => url.includes(`query=${query}`));

/** @param {string} [track] */
const render = (track = "lean_strength") =>
  renderHook(() => useMealDbSearch(/** @type {Track} */ (track)));

beforeEach(() => {
  fetchMock = vi.fn(async () => mealsResponse([]));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("goal recommendations", () => {
  test("loads one section per query for the track", async () => {
    const { result } = render("lean_strength");

    await waitFor(() =>
      expect(result.current.mealDbRecommendations).toHaveLength(sectionsFor("lean_strength").length)
    );
  });

  test("falls back to the lean_strength queries for an unknown track", async () => {
    const { result } = render("nonsense");

    await waitFor(() =>
      expect(result.current.mealDbRecommendations).toHaveLength(sectionsFor("lean_strength").length)
    );
  });

  test("asks for six meals per section", async () => {
    render();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toContain("limit=6");
  });

  test("sends credentials so the proxy sees the session", async () => {
    render();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][1].credentials).toBe("include");
  });

  test("carries the section titles through", async () => {
    const { result } = render("lean_strength");

    await waitFor(() => expect(result.current.mealDbRecommendations.length).toBeGreaterThan(0));
    const expected = sectionsFor("lean_strength")[0];
    expect(result.current.mealDbRecommendations[0]).toMatchObject({
      key: `recommend-${expected.key}`,
      title: expected.title,
      subtitle: expected.subtitle
    });
  });

  test("normalises the meals it gets back", async () => {
    fetchMock.mockResolvedValue(mealsResponse([{ id: " 1 ", title: " Penne " }]));
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendations.length).toBeGreaterThan(0));
    expect(result.current.mealDbRecommendations[0].meals[0]).toMatchObject({
      id: "1",
      title: "Penne"
    });
  });

  test("drops a meal with no id or title", async () => {
    fetchMock.mockResolvedValue(mealsResponse([{ id: "", title: "" }, meal("1")]));
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendations.length).toBeGreaterThan(0));
    expect(result.current.mealDbRecommendations[0].meals.map((m) => m.id)).toEqual(["1"]);
  });

  // The sections share one seen set, so a recipe matching two queries is shown
  // once rather than filling the page with the same card.
  test("does not repeat a meal across sections", async () => {
    fetchMock.mockResolvedValue(mealsResponse([meal("1"), meal("2")]));
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendations.length).toBeGreaterThan(1));
    const ids = result.current.mealDbRecommendations.flatMap((s) => s.meals.map((m) => m.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("caps a section at six meals", async () => {
    fetchMock.mockResolvedValue(
      mealsResponse(Array.from({ length: 20 }, (_, i) => meal(String(i))))
    );
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendations.length).toBeGreaterThan(0));
    expect(result.current.mealDbRecommendations[0].meals).toHaveLength(6);
  });

  test("clears the loading flag when it finishes", async () => {
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
  });

  describe("when the proxy fails", () => {
    test("reports an error and shows nothing", async () => {
      fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
      const { result } = render();

      await waitFor(() =>
        expect(result.current.mealDbRecommendationsError).toMatch(/meal suggestions/i)
      );
      expect(result.current.mealDbRecommendations).toEqual([]);
    });

    test("clears the previous track's sections when the new track's load fails", async () => {
      fetchMock.mockImplementation(
        /** @param {string} url */
        async (url) =>
          url.includes("query=pasta")
            ? { ok: false, json: async () => ({}) }
            : mealsResponse([meal("1")])
      );
      const { result, rerender } = renderHook(
        /** @param {{ track: string }} props */
        ({ track }) => useMealDbSearch(/** @type {Track} */ (track)),
        { initialProps: { track: "lean_strength" } }
      );
      await waitFor(() =>
        expect(result.current.mealDbRecommendations).toHaveLength(
          sectionsFor("lean_strength").length
        )
      );

      rerender({ track: "endurance" });

      await waitFor(() =>
        expect(result.current.mealDbRecommendationsError).toMatch(/meal suggestions/i)
      );
      expect(result.current.mealDbRecommendations).toEqual([]);
    });

    test("reports a network failure too", async () => {
      fetchMock.mockRejectedValue(new Error("network down"));
      const { result } = render();

      await waitFor(() => expect(result.current.mealDbRecommendationsError).toBe("network down"));
    });

    test("reports its own message, not the parser's, for a success it cannot read", async () => {
      fetchMock.mockResolvedValue(unreadable());
      const { result } = render();

      await waitFor(() =>
        expect(result.current.mealDbRecommendationsError).toBe(
          "Couldn't load meal suggestions right now."
        )
      );
    });

    test("reports its own message, not the server's, for a refusal", async () => {
      fetchMock.mockResolvedValue(refusedWith("Meal search unavailable."));
      const { result } = render();

      await waitFor(() =>
        expect(result.current.mealDbRecommendationsError).toBe(
          "Couldn't load meal suggestions right now."
        )
      );
    });

    test("still clears the loading flag", async () => {
      fetchMock.mockRejectedValue(new Error("network down"));
      const { result } = render();

      await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
    });
  });

  // Leaving the page mid-load must not leave a request running or push state
  // into an unmounted hook.
  test("aborts the in-flight requests when unmounted", async () => {
    const { unmount } = render();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const signal = fetchMock.mock.calls[0][1].signal;

    unmount();

    expect(signal.aborted).toBe(true);
  });

  // Switching to another track's sections aborts the previous track's
  // requests, and the mock rejects an aborted fetch with an AbortError, as the
  // browser does. The new track's requests never settle, so only the aborted
  // ones can write the error.
  test("says nothing when a track change aborts the previous track's load", async () => {
    fetchMock.mockImplementation(
      /**
       * @param {string} _url
       * @param {RequestInit} init
       */
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The user aborted a request.", "AbortError"))
          );
        })
    );
    const { result, rerender } = renderHook(
      /** @param {{ track: string }} props */
      ({ track }) => useMealDbSearch(/** @type {Track} */ (track)),
      { initialProps: { track: "lean_strength" } }
    );
    const firstCount = sectionsFor("lean_strength").length;
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(firstCount));

    rerender({ track: "endurance" });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledTimes(firstCount + sectionsFor("endurance").length)
    );
    // An act-wrapped tick lets a stray catch's update render.
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    for (const [, init] of fetchMock.mock.calls.slice(0, firstCount)) {
      expect(init.signal.aborted).toBe(true);
    }
    expect(result.current.mealDbRecommendationsError).toBe("");
  });
});

describe("searching", () => {
  test("does nothing until a query is set", async () => {
    const { result } = render();

    await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
    expect(result.current.mealDbMeals).toEqual([]);
    expect(result.current.mealDbLoading).toBe(false);
  });

  test("fetches the query and stores the normalised meals", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1", "Penne")]));

    act(() => result.current.runMealDbSearch("penne"));

    await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));
    expect(result.current.mealDbMeals[0].title).toBe("Penne");
    expect(searchCalls("penne")[0][0]).toContain("limit=8");
  });

  test("clears the results and the error when the query is emptied", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

    act(() => result.current.setMealDbQuery(""));

    await waitFor(() => expect(result.current.mealDbMeals).toEqual([]));
    expect(result.current.mealDbError).toBe("");
  });

  test("treats a whitespace-only query as empty", async () => {
    const { result } = render();
    await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
    const before = fetchMock.mock.calls.length;

    act(() => result.current.setMealDbQuery("   "));

    await waitFor(() => expect(result.current.mealDbLoading).toBe(false));
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  describe("when the search fails", () => {
    test("reports the error and clears the list", async () => {
      const { result } = render();
      fetchMock.mockResolvedValue(mealsResponse([meal("1")]));
      act(() => result.current.runMealDbSearch("penne"));
      await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

      fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
      act(() => result.current.runMealDbSearch("risotto"));

      await waitFor(() => expect(result.current.mealDbError).toMatch(/recipes/i));
      expect(result.current.mealDbMeals).toEqual([]);
    });

    test("reports its own message, not the parser's, for a success it cannot read", async () => {
      const { result } = render();
      fetchMock.mockResolvedValue(mealsResponse([meal("1")]));
      act(() => result.current.runMealDbSearch("penne"));
      await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

      fetchMock.mockResolvedValue(unreadable());
      act(() => result.current.runMealDbSearch("risotto"));

      await waitFor(() =>
        expect(result.current.mealDbError).toBe("Couldn't load recipes right now.")
      );
      expect(result.current.mealDbMeals).toEqual([]);
    });

    test("reports its own message, not the server's, for a refusal", async () => {
      const { result } = render();
      fetchMock.mockResolvedValue(refusedWith("Meal search unavailable."));

      act(() => result.current.runMealDbSearch("penne"));

      await waitFor(() =>
        expect(result.current.mealDbError).toBe("Couldn't load recipes right now.")
      );
    });

    test("clears the loading flag", async () => {
      const { result } = render();
      fetchMock.mockRejectedValue(new Error("network down"));

      act(() => result.current.runMealDbSearch("penne"));

      await waitFor(() => expect(result.current.mealDbLoading).toBe(false));
      expect(result.current.mealDbError).toBe("network down");
    });

    // A request cancelled because a newer search replaced it is not a failure,
    // and showing it as one would flash an error each time a search replaces
    // another. A second search's cleanup aborts the first request, and the mock
    // rejects an aborted fetch with an AbortError, as the browser does. The
    // second request never settles, so only the aborted first one can write the
    // error.
    test("says nothing when a newer search aborts the request", async () => {
      const { result } = render();
      await waitFor(() => expect(result.current.mealDbRecommendationsLoading).toBe(false));
      fetchMock.mockImplementation(
        /**
         * @param {string} _url
         * @param {RequestInit} init
         */
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("The user aborted a request.", "AbortError"))
            );
          })
      );

      act(() => result.current.runMealDbSearch("penne"));
      await waitFor(() => expect(searchCalls("penne")).toHaveLength(1));
      act(() => result.current.runMealDbSearch("risotto"));
      await waitFor(() => expect(searchCalls("risotto")).toHaveLength(1));
      // An act-wrapped tick lets a stray catch's update render.
      await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

      expect(searchCalls("penne")[0][1].signal.aborted).toBe(true);
      expect(result.current.mealDbError).toBe("");
    });
  });

  test("aborts the previous search when the query changes", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([]));

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(searchCalls("penne")).toHaveLength(1));
    const firstSignal = searchCalls("penne")[0][1].signal;

    act(() => result.current.runMealDbSearch("risotto"));
    await waitFor(() => expect(searchCalls("risotto")).toHaveLength(1));

    expect(firstSignal.aborted).toBe(true);
  });
});

describe("submitMealDbSearch", () => {
  const submitEvent = () =>
    /** @type {import("react").FormEvent & { preventDefault: import("vitest").Mock }} */ (
      /** @type {unknown} */ ({ preventDefault: vi.fn() })
    );

  test("promotes the typed input to the active query and empties the box", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));

    act(() => result.current.setMealDbInput("  penne  "));
    const event = submitEvent();
    act(() => result.current.submitMealDbSearch(event));

    expect(event.preventDefault).toHaveBeenCalled();
    await waitFor(() => expect(result.current.mealDbQuery).toBe("penne"));
    expect(result.current.mealDbInput).toBe("");
  });

  test("clears the results when submitted empty", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

    act(() => result.current.setMealDbInput("   "));
    act(() => result.current.submitMealDbSearch(submitEvent()));

    await waitFor(() => expect(result.current.mealDbQuery).toBe(""));
    expect(result.current.mealDbMeals).toEqual([]);
  });
});

describe("runMealDbSearch", () => {
  test("fills the box as well as running the search, so the term is visible", async () => {
    const { result } = render();

    act(() => result.current.runMealDbSearch("  risotto  "));

    await waitFor(() => expect(result.current.mealDbQuery).toBe("risotto"));
    expect(result.current.mealDbInput).toBe("risotto");
  });

  test("ignores an empty term rather than clearing the current results", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(result.current.mealDbMeals).toHaveLength(1));

    act(() => result.current.runMealDbSearch("   "));

    expect(result.current.mealDbQuery).toBe("penne");
    expect(result.current.mealDbMeals).toHaveLength(1);
  });

  test("clears a standing error when a new search starts", async () => {
    const { result } = render();
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });

    act(() => result.current.runMealDbSearch("penne"));
    await waitFor(() => expect(result.current.mealDbError).not.toBe(""));

    fetchMock.mockResolvedValue(mealsResponse([meal("1")]));
    act(() => result.current.runMealDbSearch("risotto"));

    await waitFor(() => expect(result.current.mealDbError).toBe(""));
  });
});
