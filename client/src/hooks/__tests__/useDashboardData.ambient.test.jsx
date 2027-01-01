// useDashboardData's ambient half: the weather and air-quality loads, which
// ask for the browser's location before they can ask anyone else.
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

// The weather and air-quality half of the hook, which was the uncovered part.
// Both go through the browser's geolocation before they can ask the server, so
// most of what can go wrong happens before the request does.
describe("ambient data", () => {
  /** @param {number} code */
  const geoError = (code) => ({ code, message: `geo ${code}` });

  /** @param {Record<string, unknown>} [overrides] */
  const ambient = (overrides = {}) =>
    render({ weatherCacheKey: WEATHER_KEY, airCacheKey: AIR_KEY, ...overrides });

  describe("locating the user", () => {
    test("asks Open-Meteo for the coordinates it was given", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ current: READING }));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      // The load has just asked Open-Meteo.
      const url = /** @type {[string]} */ (
        fetchMock.mock.calls.find(([u]) => u.includes("open-meteo"))
      )[0];
      expect(url).toContain("latitude=40.1");
      expect(url).toContain("longitude=-75.2");
    });

    // The coordinates travel in the query string, which ends up in server and
    // proxy logs. Two decimal places (about 1.1 km) is all the weather grid and
    // the 25 km air-quality station search need, so nothing finer leaves.
    test.each(
      /** @type {const} */ ([
        ["loadWeatherRecommendation", "https://api.open-meteo.com/v1/forecast"],
        ["loadAirQuality", "/api/air-quality/current"]
      ])
    )("%s sends the coordinates rounded to two decimal places", async (loader, path) => {
      stubGeolocation({ position: { coords: { latitude: 40.712776, longitude: -74.005974 } } });
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ summary: {}, recommendation: {} }));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = ambient();

      await act(async () => result.current[loader]());

      // The load has just asked the route.
      const url = /** @type {[string]} */ (
        fetchMock.mock.calls.find(([u]) => String(u).startsWith(path))
      )[0];
      const query = new URL(url, "http://localhost").searchParams;
      expect(query.get("latitude")).toBe("40.71");
      expect(query.get("longitude")).toBe("-74.01");
    });

    // The browser reports why it refused, and each reason means something
    // different to a user: one is fixable in settings, one is not.
    test.each([
      [1, /permission was denied/i],
      [2, /unavailable/i],
      [3, /timed out/i],
      [99, /unable to access location/i]
    ])("turns geolocation error code %i into its own message", async (code, pattern) => {
      stubGeolocation({ error: geoError(code) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherError).toMatch(pattern));
    });

    test("says so when the browser has no geolocation at all", async () => {
      vi.stubGlobal("navigator", {});
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherError).toMatch(/not available/i));
    });

    test("rejects coordinates that are not numbers", async () => {
      stubGeolocation({ position: { coords: { latitude: "north", longitude: null } } });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() =>
        expect(result.current.weatherError).toMatch(/determine location coordinates/i)
      );
    });

    test("does not call the server when locating fails", async () => {
      stubGeolocation({ error: geoError(1) });
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({}));
      vi.stubGlobal("fetch", fetchMock);
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      expect(fetchMock.mock.calls.filter(([u]) => u.includes("open-meteo"))).toHaveLength(0);
    });

    // The card reads the error's kind to tell "Unavailable" (no position, so
    // nothing was asked of the server) from "Couldn't load" (the request failed).
    test.each([
      ["denied", { error: geoError(1) }],
      ["unavailable", { error: geoError(2) }],
      ["timed out", { error: geoError(3) }],
      ["gave without usable coordinates", { position: { coords: { latitude: "north" } } }]
    ])(
      "a position the browser %s is a location failure, not a failed lookup",
      async (_label, geo) => {
        stubGeolocation(geo);
        /** @type {import("vitest").Mock} */
        const fetchMock = vi.fn(async () => jsonResponse({}));
        vi.stubGlobal("fetch", fetchMock);
        const { result } = ambient();

        await act(async () => result.current.loadWeatherRecommendation());

        await waitFor(() => expect(result.current.weatherErrorKind).toBe("location"));
        // Nothing was requested, which is what "Unavailable" claims.
        expect(fetchMock.mock.calls.some(([u]) => String(u).includes("open-meteo"))).toBe(false);
      }
    );

    test("no geolocation API at all is a location failure", async () => {
      vi.stubGlobal("navigator", {});
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherErrorKind).toBe("location"));
    });

    test("a request the server refuses is a failed lookup", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ error: "down" }, false))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherErrorKind).toBe("lookup"));
    });

    test("a new load clears the last error's kind", async () => {
      stubGeolocation({ error: geoError(1) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();
      await act(async () => result.current.loadWeatherRecommendation());
      await waitFor(() => expect(result.current.weatherErrorKind).toBe("location"));

      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ current: READING }))
      );
      await act(async () => result.current.loadWeatherRecommendation());

      expect(result.current.weatherData?.current.temperatureC).toBe(18);
      expect(result.current.weatherErrorKind).toBe("");
    });
  });

  describe("loading weather", () => {
    test("stores the recommendation and stamps when it arrived", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ current: READING }))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() =>
        expect(result.current.weatherData?.recommendation.workoutType).toBe("outdoor")
      );
      expect(typeof result.current.weatherLastUpdatedAt).toBe("number");
    });

    test("writes it to the cache for the next visit", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ current: READING }))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherData).toBeTruthy());
      // The load has just stored it.
      const stored = JSON.parse(/** @type {string} */ (window.localStorage.getItem(WEATHER_KEY)));
      expect(stored.data.current.temperatureC).toBe(18);
    });

    test("clears the loading flag when it settles", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherLoading).toBe(false));
    });

    // Once something is on screen, "unable to load" would be wrong -- the user
    // is looking at a real, if older, reading.
    // The hook also loads /api/dashboard, so a call-ordered mock hands the
    // first response to whichever request happens to go first. Keyed on the
    // url instead.
    test("says the reading is stale rather than missing when it already has one", async () => {
      stubGeolocation();
      let weatherFails = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
          if (!String(url).includes("open-meteo")) return jsonResponse({ dashboard: {} });
          return weatherFails
            ? jsonResponse({ error: "Upstream is down." }, false)
            : jsonResponse({ current: READING });
        })
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());
      await waitFor(() => expect(result.current.weatherData).toBeTruthy());

      weatherFails = true;
      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() => expect(result.current.weatherError).toMatch(/last update/i));
      // The old reading stays on screen.
      expect(result.current.weatherData).toBeTruthy();
    });

    // Open-Meteo's own words would read as the visitor's limit, so they never show.
    test("shows its own message, not Open-Meteo's, when nothing is cached", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
          String(url).includes("open-meteo")
            ? jsonResponse({ reason: "Daily API request limit exceeded." }, false)
            : jsonResponse({})
        )
      );
      const { result } = ambient();

      await act(async () => result.current.loadWeatherRecommendation());

      await waitFor(() =>
        expect(result.current.weatherError).toBe("Unable to load weather recommendation.")
      );
      expect(result.current.weatherErrorKind).toBe("lookup");
      expect(result.current.weatherData).toBeNull();
    });
  });

  // Each loader stamps its request and checks the stamp before writing, so a
  // slow first answer cannot land on top of a fast second one. A visitor who
  // taps refresh twice would otherwise watch the newer reading be replaced by
  // the older.
  describe("overlapping requests", () => {
    // Each answer names its request: air quality passes `marker` through, and the
    // weather mapping keeps the name as the timezone.
    /** @param {string} marker */
    const marked = (marker) => ({ marker, timezone: marker, current: READING });
    /** @param {any} data */
    const markerOf = (data) => data.marker ?? data.location.timezone;
    test.each(
      /** @type {const} */ ([
        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData"],
        ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData"]
      ])
    )("a superseded %s response is discarded", async (_label, method, path, key) => {
      stubGeolocation();
      const gates = [deferred(), deferred()];
      let call = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
          if (!String(url).includes(path)) return jsonResponse({});
          const gate = gates[Math.min(call, 1)];
          call += 1;
          return gate.promise;
        })
      );
      const { result } = ambient();

      /** @type {Promise<unknown> | undefined} */
      let first;
      /** @type {Promise<unknown> | undefined} */
      let second;
      await act(async () => {
        first = result.current[method]();
        second = result.current[method]();
      });

      // The second request answers first, then the stale first one arrives.
      gates[1].resolve(jsonResponse(marked("second")));
      gates[0].resolve(jsonResponse(marked("first")));
      await act(async () => {
        await Promise.all([first, second]);
      });

      await waitFor(() => expect(result.current[key]).toBeTruthy());
      expect(markerOf(result.current[key])).toBe("second");
    });

    test.each(
      /** @type {const} */ ([
        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData", "weatherError"],
        ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData", "airQualityError"]
      ])
    )(
      "a superseded %s failure does not report over a fresh success",
      async (_label, method, path, dataKey, errorKey) => {
        // The guard in the catch block, not the one in the success path. A
        // slow request that fails after a newer one succeeded would otherwise
        // put an error banner over a reading that is perfectly good.
        stubGeolocation();
        const gates = [deferred(), deferred()];
        let call = 0;
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url) => {
            if (!String(url).includes(path)) return jsonResponse({});
            const gate = gates[Math.min(call, 1)];
            call += 1;
            return gate.promise;
          })
        );
        const { result } = ambient();

        /** @type {Promise<unknown> | undefined} */
        let first;
        /** @type {Promise<unknown> | undefined} */
        let second;
        await act(async () => {
          first = result.current[method]();
          second = result.current[method]();
        });

        gates[1].resolve(jsonResponse(marked("second")));
        gates[0].resolve(jsonResponse({ error: "Stale failure." }, false));
        await act(async () => {
          await Promise.all([first, second]);
        });

        await waitFor(() => expect(result.current[dataKey]).toBeTruthy());
        expect(markerOf(result.current[dataKey])).toBe("second");
        expect(result.current[errorKey]).toBe("");
      }
    );

    // The reset runs at sign-out and account deletion. An answer still out
    // then belongs to the account that left: it must not come back on screen,
    // nor write that account's location into the cache the reset cleared.
    test.each(
      /** @type {const} */ ([
        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData", WEATHER_KEY],
        ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData", AIR_KEY]
      ])
    )(
      "the %s answer that arrives after the reset is discarded",
      async (_label, method, path, key, cacheKey) => {
        stubGeolocation();
        const gate = deferred();
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url) => (String(url).includes(path) ? gate.promise : jsonResponse({})))
        );
        const { result } = ambient();

        /** @type {Promise<unknown> | undefined} */
        let loading;
        await act(async () => {
          loading = result.current[method]();
        });
        act(() => result.current.clearDashboardDataState());

        gate.resolve(jsonResponse(marked("late")));
        await act(async () => {
          await loading;
        });

        expect(result.current[key]).toBeNull();
        expect(window.localStorage.getItem(cacheKey)).toBeNull();
      }
    );
  });

  describe("loading air quality", () => {
    test("stores the reading", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ summary: { aqiUs: 42 } }))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityData).toBeTruthy());
      expect(typeof result.current.airQualityLastUpdatedAt).toBe("number");
    });

    test("reports a geolocation refusal the same way weather does", async () => {
      stubGeolocation({ error: geoError(1) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityError).toMatch(/permission was denied/i));
    });

    test("says the reading is stale rather than missing when it already has one", async () => {
      stubGeolocation();
      let airFails = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
          if (!String(url).includes("/api/air-quality")) return jsonResponse({ dashboard: {} });
          return airFails
            ? jsonResponse({ error: "Upstream is down." }, false)
            : jsonResponse({ summary: {} });
        })
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());
      await waitFor(() => expect(result.current.airQualityData).toBeTruthy());

      airFails = true;
      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityError).toMatch(/last update/i));
    });

    // Weather and air quality each carry their own copy of the geolocation
    // error handling -- the same four codes, the same four messages, written
    // out twice. Only the weather copy was covered, so the two could drift
    // apart without anything noticing. These drive the air-quality copy
    // directly and then assert the pair agree.
    test.each([
      [1, /permission was denied/i],
      [2, /unavailable/i],
      [3, /timed out/i],
      [99, /unable to access location/i]
    ])("turns geolocation error code %i into its own message", async (code, pattern) => {
      stubGeolocation({ error: geoError(code) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityError).toMatch(pattern));
    });

    test.each([[1], [2], [3], [99]])(
      "code %i reads identically whichever reading asked for the location",
      async (code) => {
        // The visitor is refused once and told twice; two wordings for one
        // refusal reads as two separate faults.
        stubGeolocation({ error: geoError(code) });
        vi.stubGlobal(
          "fetch",
          vi.fn(async () => jsonResponse({}))
        );
        const { result } = ambient();

        await act(async () => result.current.loadWeatherRecommendation());
        await act(async () => result.current.loadAirQuality());

        await waitFor(() => expect(result.current.airQualityError).toBeTruthy());
        expect(result.current.airQualityError).toBe(result.current.weatherError);
      }
    );

    test("says so when the browser has no geolocation at all", async () => {
      vi.stubGlobal("navigator", {});
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() =>
        expect(result.current.airQualityError).toMatch(/not available in this browser/i)
      );
    });

    // The air card reads its own kind, set by its own copy of the catch.
    test.each([
      ["denied", { error: geoError(1) }],
      ["unavailable", { error: geoError(2) }],
      ["timed out", { error: geoError(3) }],
      ["gave without usable coordinates", { position: { coords: { latitude: "north" } } }]
    ])(
      "a position the browser %s is a location failure, not a failed lookup",
      async (_label, geo) => {
        stubGeolocation(geo);
        /** @type {import("vitest").Mock} */
        const fetchMock = vi.fn(async () => jsonResponse({}));
        vi.stubGlobal("fetch", fetchMock);
        const { result } = ambient();

        await act(async () => result.current.loadAirQuality());

        await waitFor(() => expect(result.current.airQualityErrorKind).toBe("location"));
        expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/air-quality"))).toBe(
          false
        );
      }
    );

    test("no geolocation API at all is a location failure", async () => {
      vi.stubGlobal("navigator", {});
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityErrorKind).toBe("location"));
    });

    test("a request the server refuses is a failed lookup", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ error: "down" }, false))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityErrorKind).toBe("lookup"));
    });

    test("a new load clears the last error's kind", async () => {
      stubGeolocation({ error: geoError(1) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();
      await act(async () => result.current.loadAirQuality());
      await waitFor(() => expect(result.current.airQualityErrorKind).toBe("location"));

      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ summary: {} }))
      );
      await act(async () => result.current.loadAirQuality());

      expect(result.current.airQualityData).toEqual({ summary: {} });
      expect(result.current.airQualityErrorKind).toBe("");
    });

    test("clearDashboardDataState resets both error kinds", async () => {
      stubGeolocation({ error: geoError(1) });
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({}))
      );
      const { result } = ambient();
      await act(async () => result.current.loadWeatherRecommendation());
      await act(async () => result.current.loadAirQuality());
      await waitFor(() => expect(result.current.airQualityErrorKind).toBe("location"));
      expect(result.current.weatherErrorKind).toBe("location");

      act(() => result.current.clearDashboardDataState());

      expect(result.current.weatherErrorKind).toBe("");
      expect(result.current.airQualityErrorKind).toBe("");
    });

    test("and still says so once a reading is already on screen", async () => {
      // With no reading, the dedicated GEO_NOT_AVAILABLE branch and the
      // general fallback produce the same sentence, so the branch cannot be
      // told apart. With a reading present the fallback would instead say the
      // data is stale -- which is wrong, since nothing was refreshed and
      // nothing will be until the browser gains geolocation.
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse({ summary: { aqiUs: 42 } }))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());
      await waitFor(() => expect(result.current.airQualityData).toBeTruthy());

      vi.stubGlobal("navigator", {});
      await act(async () => result.current.loadAirQuality());

      await waitFor(() =>
        expect(result.current.airQualityError).toMatch(/not available in this browser/i)
      );
      expect(result.current.airQualityError).not.toMatch(/last update/i);
    });

    test("surfaces the server's own message when nothing is cached", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
          String(url).includes("/api/air-quality")
            ? jsonResponse({ error: "Sensor offline." }, false)
            : jsonResponse({})
        )
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityError).toBe("Sensor offline."));
    });

    test("falls back to a generic message when the error body carries none", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
          String(url).includes("/api/air-quality") ? jsonResponse({}, false) : jsonResponse({})
        )
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() =>
        expect(result.current.airQualityError).toMatch(/unable to load air quality/i)
      );
    });

    test("falls back when the error body cannot be read at all", async () => {
      // A proxy timeout returns an error status with an HTML body.
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
          String(url).includes("/api/air-quality")
            ? {
                ok: false,
                json: async () => {
                  throw new Error("not json");
                }
              }
            : jsonResponse({})
        )
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() =>
        expect(result.current.airQualityError).toMatch(/unable to load air quality/i)
      );
    });

    test("shows Unable to load air quality. when a success's body cannot be read", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) =>
          String(url).includes("/api/air-quality")
            ? {
                ok: true,
                json: async () => {
                  throw new SyntaxError("Unexpected token '<'");
                }
              }
            : jsonResponse({})
        )
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() =>
        expect(result.current.airQualityError).toBe("Unable to load air quality.")
      );
      expect(result.current.airQualityErrorKind).toBe("lookup");
    });

    test("a null body is stored as no reading rather than as an empty one", async () => {
      stubGeolocation();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse(null))
      );
      const { result } = ambient();

      await act(async () => result.current.loadAirQuality());

      await waitFor(() => expect(result.current.airQualityLastUpdatedAt).toBeTruthy());
      expect(result.current.airQualityData).toBeNull();
    });
  });

  describe("cached readings", () => {
    test("shows a cached weather reading before anything is requested", async () => {
      const cached = { recommendation: { workoutType: "indoor" } };
      window.localStorage.setItem(WEATHER_KEY, JSON.stringify({ data: cached, updatedAt: 1234 }));
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {}))
      );

      const { result } = ambient();

      await waitFor(() => expect(result.current.weatherData).toEqual(cached));
      expect(result.current.weatherLastUpdatedAt).toBe(1234);
    });

    test("shows a cached air quality reading too", async () => {
      const cached = { summary: { aqiUs: 42 } };
      window.localStorage.setItem(AIR_KEY, JSON.stringify({ data: cached, updatedAt: 1234 }));
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {}))
      );

      const { result } = ambient();

      await waitFor(() => expect(result.current.airQualityData).toEqual(cached));
    });

    test("ignores an unparseable cached reading", async () => {
      window.localStorage.setItem(WEATHER_KEY, "{not json");
      vi.stubGlobal(
        "fetch",
        vi.fn(() => new Promise(() => {}))
      );

      const { result } = ambient();

      await waitFor(() => expect(result.current.weatherData).toBeNull());
      expect(result.current.weatherError).toBe("");
    });
  });

  describe("loading on arrival", () => {
    test("fetches both readings when the dashboard opens", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({}));
      vi.stubGlobal("fetch", fetchMock);

      ambient({ shouldLoadAmbientData: true });

      await waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(true)
      );
      await waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/air-quality"))).toBe(true)
      );
    });

    test("does not fetch when ambient data was not asked for", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ dashboard: {} }));
      vi.stubGlobal("fetch", fetchMock);

      ambient({ shouldLoadAmbientData: false });

      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(false);
    });

    test("does not fetch away from the dashboard", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({}));
      vi.stubGlobal("fetch", fetchMock);

      ambient({ shouldLoadAmbientData: true, isDashboardRoute: false });

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(false);
    });

    test("does not fetch without a signed-in user", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({}));
      vi.stubGlobal("fetch", fetchMock);

      ambient({ shouldLoadAmbientData: true, user: null });

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    // The auto-load is guarded by `if (!weatherDataRef.current)`, but on a cold
    // mount that ref is still null when the guard runs: the effect syncing it
    // is declared first and sees the initial null, the cache-hydration effects
    // set state further down, and the auto-load effect reads the ref in the
    // same pass. So a cached reading does not prevent the request, and the user
    // is prompted for their location anyway. Recorded as it behaves.
    test("still refetches on a cold mount even with a cached reading", async () => {
      window.localStorage.setItem(
        WEATHER_KEY,
        JSON.stringify({ data: { recommendation: {} }, updatedAt: 1 })
      );
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({}));
      vi.stubGlobal("fetch", fetchMock);

      const { result } = ambient({ shouldLoadAmbientData: true });
      await waitFor(() => expect(result.current.weatherData).toBeTruthy());

      await waitFor(() =>
        expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(true)
      );
    });

    // The guard is not dead, though: it is written for the case where the user
    // leaves the dashboard and comes back without the hook unmounting. The
    // once-per-visit flag is cleared on the way out, and by then the ref does
    // hold the reading loaded earlier.
    test("does not refetch when returning to the dashboard in the same session", async () => {
      stubGeolocation();
      /** @type {import("vitest").Mock} */
      const fetchMock = vi.fn(async () => jsonResponse({ current: READING }));
      vi.stubGlobal("fetch", fetchMock);

      const { result, rerender } = renderHook((props) => useDashboardData(props), {
        initialProps: {
          user,
          isDashboardRoute: true,
          shouldLoadAmbientData: true,
          dashboardCacheKey: CACHE_KEY,
          weatherCacheKey: WEATHER_KEY,
          airCacheKey: AIR_KEY,
          setGoalForm
        }
      });
      await waitFor(() => expect(result.current.weatherData).toBeTruthy());
      const afterFirst = fetchMock.mock.calls.filter(([u]) =>
        String(u).includes("open-meteo")
      ).length;

      // Leave, which clears the once-per-visit flag, then come back.
      rerender({
        user,
        isDashboardRoute: false,
        shouldLoadAmbientData: true,
        dashboardCacheKey: CACHE_KEY,
        weatherCacheKey: WEATHER_KEY,
        airCacheKey: AIR_KEY,
        setGoalForm
      });
      rerender({
        user,
        isDashboardRoute: true,
        shouldLoadAmbientData: true,
        dashboardCacheKey: CACHE_KEY,
        weatherCacheKey: WEATHER_KEY,
        airCacheKey: AIR_KEY,
        setGoalForm
      });

      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      const afterReturn = fetchMock.mock.calls.filter(([u]) =>
        String(u).includes("open-meteo")
      ).length;
      expect(afterReturn).toBe(afterFirst);
    });
  });
});
