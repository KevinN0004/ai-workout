# Browser-direct weather Implementation Plan

Status: **applied** 2026-12-27, in #603 (`e944dd9`) and #604 (`7303a0a`).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The dashboard's weather works on the live site, asked of Open-Meteo by the visitor's browser.

**Architecture:** A new client module, `client/src/lib/weather.js`, makes the request and holds the advice rules the server has today. The server's policy allows that one origin. A second release, after the first is live, removes the server's weather code.

**Tech Stack:** React 19, Vite, Vitest, Express 5 with helmet, Playwright.

Spec: [`docs/specs/2026-12-26-browser-direct-weather-design.md`](../specs/2026-12-26-browser-direct-weather-design.md).

## Global constraints

- Run every command from `D:/ai-workout`, with an uppercase drive letter.
- Server tests and E2E need Postgres: `npm run postgres:local:start -w server`.
- Two pull requests, one at a time. Commit only with the owner's go-ahead; merge a PR only after the owner names it. Merging to `main` deploys.
- A coverage floor is never lowered.
- The CSP gains exactly `https://api.open-meteo.com`.
- Gate each commit on the checks' exit codes, not on a chain of lines.

Every file and diff below was run on 2026-12-26 on top of `main` at `8cb59d0`: release 1 passed every check, and release 2 passed on top of it. The diffs are exact for that commit.

---

## Release 1: the client switches (branch `feat/browser-weather`)

The spec and this plan go on this branch too, as its first commit (`docs: spec and plan for browser-direct weather`), unless the owner wants them in a PR of their own.

### Task 1: The weather module

**Files:**

- Create: `client/src/lib/weather.js`
- Test: `client/src/lib/__tests__/weather.test.js`, `client/src/lib/__tests__/weather.contract.test.js`

**Interfaces:**

- Consumes: `toNumberOrNull` from `client/src/lib/units.js`.
- Produces: `fetchWeatherRecommendation({ latitude: number, longitude: number }): Promise<WeatherRecommendation>`, `toWeatherRecommendation(data): WeatherRecommendation`, and the `WeatherRecommendation` typedef. Both throw `Unable to load weather recommendation.`

The spec asks for rows in the client's numeric-coercion contract test. The new readings all go through `toNumberOrNull`, which has a row there, and `weather.test.js` pins absent and zero for them, so no row is added.

- [ ] **Step 1: Write the tests**

Create `client/src/lib/__tests__/weather.test.js`:

```js
import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchWeatherRecommendation, toWeatherRecommendation } from "../weather";

const FAILED = "Unable to load weather recommendation.";
const mild = { temperature_2m: 18, wind_speed_10m: 8, precipitation: 0, weather_code: 0 };

/** @param {Record<string, unknown>} [current] */
const adviceFor = (current) =>
  toWeatherRecommendation({ current: { ...mild, ...current } }).recommendation;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("fetchWeatherRecommendation", () => {
  test("asks Open-Meteo for the point, without credentials", async () => {
    const fetchMock = vi.fn(
      async (/** @type {string} */ _url, /** @type {RequestInit} */ _init) => ({
        ok: true,
        json: async () => ({ current: mild })
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const reading = await fetchWeatherRecommendation({ latitude: 40.1, longitude: -75.2 });

    const [address, init] = fetchMock.mock.calls[0];
    const url = new URL(address);
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      latitude: "40.1",
      longitude: "-75.2",
      current:
        "temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,relative_humidity_2m,is_day",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum",
      timezone: "auto"
    });
    expect(init.credentials).toBe("omit");
    expect(reading.current.temperatureC).toBe(18);
  });

  test.each([
    ["a refusal", async () => ({ ok: false, status: 429, json: async () => ({}) })],
    [
      "a network failure",
      async () => {
        throw new TypeError("Failed to fetch");
      }
    ],
    [
      "an unreadable body",
      async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token");
        }
      })
    ],
    ["an answer with no readings", async () => ({ ok: true, json: async () => ({}) })]
  ])("throws its own message for %s", async (_label, answer) => {
    vi.stubGlobal("fetch", vi.fn(answer));

    await expect(fetchWeatherRecommendation({ latitude: 1, longitude: 2 })).rejects.toThrow(FAILED);
  });

  test("gives up after 12 seconds, with no numeric code on the error", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (/** @type {string} */ _url, /** @type {RequestInit} */ init) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError"))
            );
          })
      )
    );

    const settled = fetchWeatherRecommendation({ latitude: 1, longitude: 2 }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(12000);
    const error = await settled;

    expect(error.message).toBe(FAILED);
    expect(error.code).toBeUndefined();
  });
});

describe("toWeatherRecommendation", () => {
  test("names the readings and the forecast days", () => {
    const reading = toWeatherRecommendation({
      latitude: 40.1,
      longitude: -75.2,
      timezone: "America/New_York",
      current: {
        ...mild,
        time: "2026-12-26T09:45",
        apparent_temperature: 17,
        relative_humidity_2m: 55,
        is_day: 1
      },
      daily: {
        time: ["2026-12-26"],
        weather_code: [63],
        temperature_2m_max: [21],
        temperature_2m_min: [9],
        precipitation_sum: [2.5]
      }
    });

    expect(reading.location).toEqual({
      latitude: 40.1,
      longitude: -75.2,
      timezone: "America/New_York"
    });
    expect(reading.current).toEqual({
      time: "2026-12-26T09:45",
      temperatureC: 18,
      apparentTemperatureC: 17,
      precipitationMm: 0,
      windSpeedKmh: 8,
      humidityPct: 55,
      isDay: true,
      weatherCode: 0,
      weatherText: "Clear sky"
    });
    expect(reading.daily).toEqual([
      {
        date: "2026-12-26",
        weatherCode: 63,
        weatherText: "Rain",
        tempMaxC: 21,
        tempMinC: 9,
        precipitationMm: 2.5
      }
    ]);
  });

  test("leaves every reading Open-Meteo left out as null", () => {
    const reading = toWeatherRecommendation({
      current: { temperature_2m: 18 },
      daily: { time: ["2026-12-26"] }
    });

    expect(reading.current).toMatchObject({
      apparentTemperatureC: null,
      precipitationMm: null,
      windSpeedKmh: null,
      humidityPct: null,
      isDay: null,
      weatherCode: null,
      weatherText: "Unknown"
    });
    expect(reading.location).toEqual({ latitude: null, longitude: null, timezone: "" });
    expect(reading.daily[0]).toMatchObject({ weatherCode: null, tempMaxC: null, tempMinC: null });
  });

  test("keeps a measured zero", () => {
    const reading = toWeatherRecommendation({
      current: { temperature_2m: 0, is_day: 0 }
    });

    expect(reading.current.temperatureC).toBe(0);
    expect(reading.current.isDay).toBe(false);
    expect(reading.recommendation.workoutType).toBe("indoor");
  });

  test.each([
    [0, "Clear sky"],
    [2, "Partly cloudy"],
    [45, "Fog"],
    [51, "Drizzle"],
    [63, "Rain"],
    [71, "Snow"],
    [95, "Thunderstorm"],
    [4, "Unknown"]
  ])("reads weather code %s as %s", (code, text) => {
    expect(adviceFor({ weather_code: code }).weatherText).toBe(text);
  });

  test.each([
    [{ temperature_2m: 2.9 }, "indoor"],
    [{ temperature_2m: 3 }, "outdoor"],
    [{ temperature_2m: 34 }, "outdoor"],
    [{ temperature_2m: 34.1 }, "indoor"],
    [{ wind_speed_10m: 32 }, "outdoor"],
    [{ wind_speed_10m: 32.1 }, "indoor"],
    [{ precipitation: 0.9 }, "outdoor"],
    [{ precipitation: 1 }, "indoor"],
    [{ weather_code: 96 }, "indoor"]
  ])("advises on %o: %s", (current, workoutType) => {
    expect(adviceFor(current).workoutType).toBe(workoutType);
  });

  test.each([
    [{ temperature_2m: 7.9 }, "Temperature is outside a comfortable outdoor training range."],
    [{ temperature_2m: 30.1 }, "Temperature is outside a comfortable outdoor training range."],
    [{ wind_speed_10m: 25.1 }, "Wind is high, which can make runs and cycling harder."],
    [{ precipitation: 0.5 }, "Precipitation is present."],
    [{ weather_code: 99 }, "Storm conditions detected."]
  ])("gives the reason for %o", (current, reason) => {
    expect(adviceFor(current).reasons).toEqual([reason]);
  });

  test.each([{ temperature_2m: 8 }, { temperature_2m: 30 }, { wind_speed_10m: 25 }])(
    "calls %o suitable",
    (current) => {
      expect(adviceFor(current).reasons).toEqual(["Weather looks suitable for outdoor training."]);
    }
  );
});
```

Create `client/src/lib/__tests__/weather.contract.test.js`:

```js
import { describe, expect, test } from "vitest";
import { createExternalDataService } from "../../../../server/src/services/external/externalDataService.js";
import { toWeatherRecommendation } from "../weather";

// The client's advice is a copy of the server's while both exist. This runs both on the
// same readings, and goes with the server's copy in the second release.

// The builders read none of the service's settings.
const { buildWorkoutRecommendation } = createExternalDataService(
  /** @type {Parameters<typeof createExternalDataService>[0]} */ ({})
);

const temperatures = [null, 2.9, 3, 7.9, 8, 30, 30.1, 34, 34.1];
const winds = [null, 25, 25.1, 32, 32.1];
const precipitations = [null, 0.4, 0.5, 0.9, 1];
const codes = [null, 0, 3, 48, 57, 82, 86, 99, 42];

describe("the weather advice", () => {
  test("matches the server's on every combination of readings", () => {
    let compared = 0;
    for (const temperature_2m of temperatures) {
      for (const wind_speed_10m of winds) {
        for (const precipitation of precipitations) {
          for (const weather_code of codes) {
            const current = { temperature_2m, wind_speed_10m, precipitation, weather_code };
            if (Object.values(current).every((value) => value === null)) continue;
            expect(toWeatherRecommendation({ current }).recommendation).toEqual(
              buildWorkoutRecommendation(current)
            );
            compared += 1;
          }
        }
      }
    }
    expect(compared).toBe(9 * 5 * 5 * 9 - 1);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd client && npx vitest run src/lib/__tests__/weather`
Expected: FAIL, `../weather` cannot be resolved.

- [ ] **Step 3: Write the module**

Create `client/src/lib/weather.js`:

```js
/**
 * The dashboard's weather: asks Open-Meteo from the browser, so each visitor spends their
 * own address's share of its free limit, and turns the answer into the card's advice.
 */
import { toNumberOrNull } from "./units";

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const CURRENT_FIELDS =
  "temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,relative_humidity_2m,is_day";
const DAILY_FIELDS = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum";
const TIMEOUT_MS = 12000;
const FAILED = "Unable to load weather recommendation.";

/** @type {[string, number[]][]} */
const CODE_TEXTS = [
  ["Clear sky", [0]],
  ["Partly cloudy", [1, 2, 3]],
  ["Fog", [45, 48]],
  ["Drizzle", [51, 53, 55, 56, 57]],
  ["Rain", [61, 63, 65, 66, 67, 80, 81, 82]],
  ["Snow", [71, 73, 75, 77, 85, 86]],
  ["Thunderstorm", [95, 96, 99]]
];
const SEVERE_CODES = [95, 96, 99];

/**
 * What the weather card, Tips and the cache read. A reading Open-Meteo left out is
 * null, never 0.
 * @typedef {object} WeatherRecommendation
 * @property {{ latitude: number | null, longitude: number | null, timezone: string }} location
 * @property {{ time: string, temperatureC: number | null, apparentTemperatureC: number | null, precipitationMm: number | null, windSpeedKmh: number | null, humidityPct: number | null, isDay: boolean | null, weatherCode: number | null, weatherText: string }} current
 * @property {{ workoutType: string, summary: string, reasons: string[], weatherText: string }} recommendation
 * @property {{ date: string, weatherCode: number | null, weatherText: string, tempMaxC: number | null, tempMinC: number | null, precipitationMm: number | null }[]} daily
 */

/**
 * The part of Open-Meteo's answer read here, any of it possibly absent.
 * @typedef {object} OpenMeteoAnswer
 * @property {number | null} [latitude]
 * @property {number | null} [longitude]
 * @property {string} [timezone]
 * @property {Record<string, number | string | null>} [current]
 * @property {Record<string, (number | string | null)[]>} [daily]
 */

/** @param {unknown} value */
const toText = (value) => (typeof value === "string" ? value.trim() : "");

// `is_day` is a 0/1 flag. Absent is unknown, not night, so it is guarded first.
/** @param {unknown} value */
const toDayFlag = (value) => {
  const flag = toNumberOrNull(value);
  return flag === null ? null : flag === 1;
};

/** @param {number | null} code */
const textOfCode = (code) =>
  code === null
    ? "Unknown"
    : (CODE_TEXTS.find(([, codes]) => codes.includes(code))?.[0] ?? "Unknown");

// The thresholds are in Open-Meteo's default units, which the request keeps:
// degrees C, km/h and mm. A null reading is not judged.
/** @param {{ temperature: number | null, wind: number | null, precipitation: number | null, code: number | null }} readings */
const adviceFor = ({ temperature, wind, precipitation, code }) => {
  const severe = code !== null && SEVERE_CODES.includes(code);
  const outdoor = !(
    severe ||
    (temperature !== null && (temperature < 3 || temperature > 34)) ||
    (wind !== null && wind > 32) ||
    (precipitation !== null && precipitation >= 1)
  );

  /** @type {string[]} */
  const reasons = [];
  if (temperature !== null && (temperature < 8 || temperature > 30)) {
    reasons.push("Temperature is outside a comfortable outdoor training range.");
  }
  if (wind !== null && wind > 25) {
    reasons.push("Wind is high, which can make runs and cycling harder.");
  }
  if (precipitation !== null && precipitation >= 0.5) reasons.push("Precipitation is present.");
  if (severe) reasons.push("Storm conditions detected.");
  if (!reasons.length) reasons.push("Weather looks suitable for outdoor training.");

  return {
    workoutType: outdoor ? "outdoor" : "indoor",
    summary: outdoor
      ? "Outdoor session is recommended today."
      : "Indoor session is recommended today.",
    reasons,
    weatherText: textOfCode(code)
  };
};

/**
 * Open-Meteo's answer as the card's reading. Throws when it holds none of the four
 * readings the advice is drawn from.
 * @param {any} data The parsed body, any part of which may be absent.
 * @returns {WeatherRecommendation}
 */
export const toWeatherRecommendation = (data) => {
  const current = data?.current || {};
  const temperature = toNumberOrNull(current.temperature_2m);
  const wind = toNumberOrNull(current.wind_speed_10m);
  const precipitation = toNumberOrNull(current.precipitation);
  const code = toNumberOrNull(current.weather_code);
  if ([temperature, wind, precipitation, code].every((reading) => reading === null)) {
    throw new Error(FAILED);
  }

  const days = data?.daily;
  return {
    location: {
      latitude: toNumberOrNull(data?.latitude),
      longitude: toNumberOrNull(data?.longitude),
      timezone: toText(data?.timezone)
    },
    current: {
      time: toText(current.time),
      temperatureC: temperature,
      apparentTemperatureC: toNumberOrNull(current.apparent_temperature),
      precipitationMm: precipitation,
      windSpeedKmh: wind,
      humidityPct: toNumberOrNull(current.relative_humidity_2m),
      isDay: toDayFlag(current.is_day),
      weatherCode: code,
      weatherText: textOfCode(code)
    },
    recommendation: adviceFor({ temperature, wind, precipitation, code }),
    daily: (Array.isArray(days?.time) ? days.time : []).map(
      (/** @type {unknown} */ date, /** @type {number} */ i) => {
        const dayCode = toNumberOrNull(days.weather_code?.[i]);
        return {
          date: toText(date),
          weatherCode: dayCode,
          weatherText: textOfCode(dayCode),
          tempMaxC: toNumberOrNull(days.temperature_2m_max?.[i]),
          tempMinC: toNumberOrNull(days.temperature_2m_min?.[i]),
          precipitationMm: toNumberOrNull(days.precipitation_sum?.[i])
        };
      }
    )
  };
};

/**
 * Current conditions, today's advice and the forecast for a point. Every failure throws
 * the same message: Open-Meteo's own wording would read as the visitor's limit. It uses
 * plain fetch, since fetchWithTimeout reports on whether the app's own server answered.
 * @param {{ latitude: number, longitude: number }} position
 * @returns {Promise<WeatherRecommendation>}
 */
export const fetchWeatherRecommendation = async ({ latitude, longitude }) => {
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: CURRENT_FIELDS,
    daily: DAILY_FIELDS,
    timezone: "auto"
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${FORECAST_URL}?${query.toString()}`, {
      credentials: "omit",
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}.`);
    return toWeatherRecommendation(
      /** @type {import("./network.js").Wire<OpenMeteoAnswer>} */ (await response.json())
    );
  } catch (error) {
    // Wrapped, so an abort's numeric `code` is not read as a geolocation failure.
    throw new Error(FAILED, { cause: error });
  } finally {
    clearTimeout(timer);
  }
};
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd client && npx vitest run src/lib/__tests__/weather`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/lib/weather.js client/src/lib/__tests__/weather.test.js client/src/lib/__tests__/weather.contract.test.js
git commit -m "feat: ask Open-Meteo for the weather from the client"
```

`knip` passes only once Task 2 uses the module.

### Task 2: The loader and the card

**Files:**

- Modify: `client/src/hooks/useDashboardData.js`, `client/src/pages/dashboard/views/SummaryView.jsx`, `client/src/pages/dashboard/views/SummaryView.css`
- Test: `client/src/hooks/__tests__/useDashboardData.test.jsx`

**Interfaces:**

- Consumes: `fetchWeatherRecommendation` and `WeatherRecommendation` from Task 1.
- Produces: `weatherData` with the field names it has today, without `cache`, `fallback`, `service` and `error`.

- [ ] **Step 1: Update the hook's tests**

```diff
diff --git a/client/src/hooks/__tests__/useDashboardData.test.jsx b/client/src/hooks/__tests__/useDashboardData.test.jsx
index 78b1569..a2288ec 100644
--- a/client/src/hooks/__tests__/useDashboardData.test.jsx
+++ b/client/src/hooks/__tests__/useDashboardData.test.jsx
@@ -13,6 +13,8 @@ import useDashboardData from "../useDashboardData";
 const CACHE_KEY = "dashboard:test-user";
 const WEATHER_KEY = "weather:test-user";
 const AIR_KEY = "air:test-user";
+// The least of an Open-Meteo answer that counts as a reading.
+const READING = { temperature_2m: 18, weather_code: 0 };
 const user = { id: "u-1", email: "a@b.com" };
 // Stable across rerenders: setGoalForm is in the load effect deps, so a fresh
 // vi.fn() each render would re-trigger it forever.
@@ -434,7 +436,7 @@ describe("useDashboardData", () => {
       stubGeolocation();
       vi.stubGlobal(
         "fetch",
-        vi.fn(async () => jsonResponse({ recommendation: {} }))
+        vi.fn(async () => jsonResponse({ current: READING }))
       );
       const { result } = render({ weatherCacheKey: WEATHER_KEY });

@@ -537,18 +539,18 @@ describe("ambient data", () => {
     render({ weatherCacheKey: WEATHER_KEY, airCacheKey: AIR_KEY, ...overrides });

   describe("locating the user", () => {
-    test("asks the server for the coordinates it was given", async () => {
+    test("asks Open-Meteo for the coordinates it was given", async () => {
       stubGeolocation();
       /** @type {import("vitest").Mock} */
-      const fetchMock = vi.fn(async () => jsonResponse({ recommendation: {} }));
+      const fetchMock = vi.fn(async () => jsonResponse({ current: READING }));
       vi.stubGlobal("fetch", fetchMock);
       const { result } = ambient();

       await act(async () => result.current.loadWeatherRecommendation());

-      // The load has just asked the route.
+      // The load has just asked Open-Meteo.
       const url = /** @type {[string]} */ (
-        fetchMock.mock.calls.find(([u]) => u.includes("/api/weather"))
+        fetchMock.mock.calls.find(([u]) => u.includes("open-meteo"))
       )[0];
       expect(url).toContain("latitude=40.1");
       expect(url).toContain("longitude=-75.2");
@@ -559,7 +561,7 @@ describe("ambient data", () => {
     // the 25 km air-quality station search need, so nothing finer leaves.
     test.each(
       /** @type {const} */ ([
-        ["loadWeatherRecommendation", "/api/weather/recommendation"],
+        ["loadWeatherRecommendation", "https://api.open-meteo.com/v1/forecast"],
         ["loadAirQuality", "/api/air-quality/current"]
       ])
     )("%s sends the coordinates rounded to two decimal places", async (loader, path) => {
@@ -637,7 +639,7 @@ describe("ambient data", () => {

       await act(async () => result.current.loadWeatherRecommendation());

-      expect(fetchMock.mock.calls.filter(([u]) => u.includes("/api/weather"))).toHaveLength(0);
+      expect(fetchMock.mock.calls.filter(([u]) => u.includes("open-meteo"))).toHaveLength(0);
     });

     // The card reads the error's kind to tell "Unavailable" (no position, so
@@ -660,7 +662,7 @@ describe("ambient data", () => {

         await waitFor(() => expect(result.current.weatherErrorKind).toBe("location"));
         // Nothing was requested, which is what "Unavailable" claims.
-        expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/weather"))).toBe(false);
+        expect(fetchMock.mock.calls.some(([u]) => String(u).includes("open-meteo"))).toBe(false);
       }
     );

@@ -703,11 +705,11 @@ describe("ambient data", () => {
       stubGeolocation();
       vi.stubGlobal(
         "fetch",
-        vi.fn(async () => jsonResponse({ recommendation: {} }))
+        vi.fn(async () => jsonResponse({ current: READING }))
       );
       await act(async () => result.current.loadWeatherRecommendation());

-      expect(result.current.weatherData).toEqual({ recommendation: {} });
+      expect(result.current.weatherData?.current.temperatureC).toBe(18);
       expect(result.current.weatherErrorKind).toBe("");
     });
   });
@@ -715,16 +717,17 @@ describe("ambient data", () => {
   describe("loading weather", () => {
     test("stores the recommendation and stamps when it arrived", async () => {
       stubGeolocation();
-      const recommendation = { workoutType: "outdoor" };
       vi.stubGlobal(
         "fetch",
-        vi.fn(async () => jsonResponse({ recommendation }))
+        vi.fn(async () => jsonResponse({ current: READING }))
       );
       const { result } = ambient();

       await act(async () => result.current.loadWeatherRecommendation());

-      await waitFor(() => expect(result.current.weatherData).toEqual({ recommendation }));
+      await waitFor(() =>
+        expect(result.current.weatherData?.recommendation.workoutType).toBe("outdoor")
+      );
       expect(typeof result.current.weatherLastUpdatedAt).toBe("number");
     });

@@ -732,7 +735,7 @@ describe("ambient data", () => {
       stubGeolocation();
       vi.stubGlobal(
         "fetch",
-        vi.fn(async () => jsonResponse({ recommendation: {} }))
+        vi.fn(async () => jsonResponse({ current: READING }))
       );
       const { result } = ambient();

@@ -741,7 +744,7 @@ describe("ambient data", () => {
       await waitFor(() => expect(result.current.weatherData).toBeTruthy());
       // The load has just stored it.
       const stored = JSON.parse(/** @type {string} */ (window.localStorage.getItem(WEATHER_KEY)));
-      expect(stored.data).toEqual({ recommendation: {} });
+      expect(stored.data.current.temperatureC).toBe(18);
     });

     test("clears the loading flag when it settles", async () => {
@@ -757,19 +760,6 @@ describe("ambient data", () => {
       await waitFor(() => expect(result.current.weatherLoading).toBe(false));
     });

-    test("surfaces the server's message when the request is refused", async () => {
-      stubGeolocation();
-      vi.stubGlobal(
-        "fetch",
-        vi.fn(async () => jsonResponse({ error: "Upstream is down." }, false))
-      );
-      const { result } = ambient();
-
-      await act(async () => result.current.loadWeatherRecommendation());
-
-      await waitFor(() => expect(result.current.weatherError).toBe("Upstream is down."));
-    });
-
     // Once something is on screen, "unable to load" would be wrong -- the user
     // is looking at a real, if older, reading.
     // The hook also loads /api/dashboard, so a call-ordered mock hands the
@@ -781,10 +771,10 @@ describe("ambient data", () => {
       vi.stubGlobal(
         "fetch",
         vi.fn(async (url) => {
-          if (!String(url).includes("/api/weather")) return jsonResponse({ dashboard: {} });
+          if (!String(url).includes("open-meteo")) return jsonResponse({ dashboard: {} });
           return weatherFails
             ? jsonResponse({ error: "Upstream is down." }, false)
-            : jsonResponse({ recommendation: {} });
+            : jsonResponse({ current: READING });
         })
       );
       const { result } = ambient();
@@ -800,80 +790,14 @@ describe("ambient data", () => {
       expect(result.current.weatherData).toBeTruthy();
     });

-    // The mirror of the air-quality block below: these two loaders carry
-    // near-identical response handling, and each had the half the other was
-    // missing. Weather had its geolocation codes covered but not its response
-    // errors; air quality had the reverse.
-    test("surfaces the server's own message when nothing is cached", async () => {
+    // Open-Meteo's own words would read as the visitor's limit, so they never show.
+    test("shows its own message, not Open-Meteo's, when nothing is cached", async () => {
       stubGeolocation();
       vi.stubGlobal(
         "fetch",
         vi.fn(async (url) =>
-          String(url).includes("/api/weather")
-            ? jsonResponse({ error: "Upstream refused." }, false)
-            : jsonResponse({})
-        )
-      );
-      const { result } = ambient();
-
-      await act(async () => result.current.loadWeatherRecommendation());
-
-      await waitFor(() => expect(result.current.weatherError).toBe("Upstream refused."));
-    });
-
-    test("falls back to a generic message when the error body carries none", async () => {
-      stubGeolocation();
-      vi.stubGlobal(
-        "fetch",
-        vi.fn(async (url) =>
-          String(url).includes("/api/weather") ? jsonResponse({}, false) : jsonResponse({})
-        )
-      );
-      const { result } = ambient();
-
-      await act(async () => result.current.loadWeatherRecommendation());
-
-      await waitFor(() =>
-        expect(result.current.weatherError).toMatch(/unable to load weather recommendation/i)
-      );
-    });
-
-    test("falls back when the error body cannot be read at all", async () => {
-      stubGeolocation();
-      vi.stubGlobal(
-        "fetch",
-        vi.fn(async (url) =>
-          String(url).includes("/api/weather")
-            ? {
-                ok: false,
-                json: async () => {
-                  throw new Error("not json");
-                }
-              }
-            : jsonResponse({})
-        )
-      );
-      const { result } = ambient();
-
-      await act(async () => result.current.loadWeatherRecommendation());
-
-      await waitFor(() =>
-        expect(result.current.weatherError).toMatch(/unable to load weather recommendation/i)
-      );
-    });
-
-    test("shows Unable to load weather recommendation. when a success's body cannot be read", async () => {
-      stubGeolocation();
-      vi.stubGlobal(
-        "fetch",
-        vi.fn(async (url) =>
-          String(url).includes("/api/weather")
-            ? {
-                ok: true,
-                json: async () => {
-                  throw new SyntaxError("Unexpected token '<'");
-                }
-              }
+          String(url).includes("open-meteo")
+            ? jsonResponse({ reason: "Daily API request limit exceeded." }, false)
             : jsonResponse({})
         )
       );
@@ -885,19 +809,6 @@ describe("ambient data", () => {
         expect(result.current.weatherError).toBe("Unable to load weather recommendation.")
       );
       expect(result.current.weatherErrorKind).toBe("lookup");
-    });
-
-    test("a null body is stored as no reading rather than as an empty one", async () => {
-      stubGeolocation();
-      vi.stubGlobal(
-        "fetch",
-        vi.fn(async () => jsonResponse(null))
-      );
-      const { result } = ambient();
-
-      await act(async () => result.current.loadWeatherRecommendation());
-
-      await waitFor(() => expect(result.current.weatherLastUpdatedAt).toBeTruthy());
       expect(result.current.weatherData).toBeNull();
     });
   });
@@ -907,9 +818,15 @@ describe("ambient data", () => {
   // taps refresh twice would otherwise watch the newer reading be replaced by
   // the older.
   describe("overlapping requests", () => {
+    // Each answer names its request: air quality passes `marker` through, and the
+    // weather mapping keeps the name as the timezone.
+    /** @param {string} marker */
+    const marked = (marker) => ({ marker, timezone: marker, current: READING });
+    /** @param {any} data */
+    const markerOf = (data) => data.marker ?? data.location.timezone;
     test.each(
       /** @type {const} */ ([
-        ["weather", "loadWeatherRecommendation", "/api/weather", "weatherData"],
+        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData"],
         ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData"]
       ])
     )("a superseded %s response is discarded", async (_label, method, path, key) => {
@@ -937,22 +854,19 @@ describe("ambient data", () => {
       });

       // The second request answers first, then the stale first one arrives.
-      gates[1].resolve(jsonResponse({ marker: "second" }));
-      gates[0].resolve(jsonResponse({ marker: "first" }));
+      gates[1].resolve(jsonResponse(marked("second")));
+      gates[0].resolve(jsonResponse(marked("first")));
       await act(async () => {
         await Promise.all([first, second]);
       });

       await waitFor(() => expect(result.current[key]).toBeTruthy());
-      // Each stubbed answer carries a marker naming the request it answers.
-      expect(
-        /** @type {{ marker: string }} */ (/** @type {unknown} */ (result.current[key])).marker
-      ).toBe("second");
+      expect(markerOf(result.current[key])).toBe("second");
     });

     test.each(
       /** @type {const} */ ([
-        ["weather", "loadWeatherRecommendation", "/api/weather", "weatherData", "weatherError"],
+        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData", "weatherError"],
         ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData", "airQualityError"]
       ])
     )(
@@ -984,17 +898,14 @@ describe("ambient data", () => {
           second = result.current[method]();
         });

-        gates[1].resolve(jsonResponse({ marker: "second" }));
+        gates[1].resolve(jsonResponse(marked("second")));
         gates[0].resolve(jsonResponse({ error: "Stale failure." }, false));
         await act(async () => {
           await Promise.all([first, second]);
         });

         await waitFor(() => expect(result.current[dataKey]).toBeTruthy());
-        expect(
-          /** @type {{ marker: string }} */ (/** @type {unknown} */ (result.current[dataKey]))
-            .marker
-        ).toBe("second");
+        expect(markerOf(result.current[dataKey])).toBe("second");
         expect(result.current[errorKey]).toBe("");
       }
     );
@@ -1004,7 +915,7 @@ describe("ambient data", () => {
     // nor write that account's location into the cache the reset cleared.
     test.each(
       /** @type {const} */ ([
-        ["weather", "loadWeatherRecommendation", "/api/weather", "weatherData", WEATHER_KEY],
+        ["weather", "loadWeatherRecommendation", "open-meteo", "weatherData", WEATHER_KEY],
         ["air quality", "loadAirQuality", "/api/air-quality", "airQualityData", AIR_KEY]
       ])
     )(
@@ -1025,7 +936,7 @@ describe("ambient data", () => {
         });
         act(() => result.current.clearDashboardDataState());

-        gate.resolve(jsonResponse({ marker: "late" }));
+        gate.resolve(jsonResponse(marked("late")));
         await act(async () => {
           await loading;
         });
@@ -1410,7 +1321,7 @@ describe("ambient data", () => {
       ambient({ shouldLoadAmbientData: true });

       await waitFor(() =>
-        expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/weather"))).toBe(true)
+        expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(true)
       );
       await waitFor(() =>
         expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/air-quality"))).toBe(true)
@@ -1426,7 +1337,7 @@ describe("ambient data", () => {
       ambient({ shouldLoadAmbientData: false });

       await waitFor(() => expect(fetchMock).toHaveBeenCalled());
-      expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/weather"))).toBe(false);
+      expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(false);
     });

     test("does not fetch away from the dashboard", async () => {
@@ -1438,7 +1349,7 @@ describe("ambient data", () => {
       ambient({ shouldLoadAmbientData: true, isDashboardRoute: false });

       await new Promise((resolve) => setTimeout(resolve, 20));
-      expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/weather"))).toBe(false);
+      expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(false);
     });

     test("does not fetch without a signed-in user", async () => {
@@ -1473,7 +1384,7 @@ describe("ambient data", () => {
       await waitFor(() => expect(result.current.weatherData).toBeTruthy());

       await waitFor(() =>
-        expect(fetchMock.mock.calls.some(([u]) => u.includes("/api/weather"))).toBe(true)
+        expect(fetchMock.mock.calls.some(([u]) => u.includes("open-meteo"))).toBe(true)
       );
     });

@@ -1484,7 +1395,7 @@ describe("ambient data", () => {
     test("does not refetch when returning to the dashboard in the same session", async () => {
       stubGeolocation();
       /** @type {import("vitest").Mock} */
-      const fetchMock = vi.fn(async () => jsonResponse({ recommendation: {} }));
+      const fetchMock = vi.fn(async () => jsonResponse({ current: READING }));
       vi.stubGlobal("fetch", fetchMock);

       const { result, rerender } = renderHook((props) => useDashboardData(props), {
@@ -1500,7 +1411,7 @@ describe("ambient data", () => {
       });
       await waitFor(() => expect(result.current.weatherData).toBeTruthy());
       const afterFirst = fetchMock.mock.calls.filter(([u]) =>
-        String(u).includes("/api/weather")
+        String(u).includes("open-meteo")
       ).length;

       // Leave, which clears the once-per-visit flag, then come back.
@@ -1525,7 +1436,7 @@ describe("ambient data", () => {

       await new Promise((resolve) => setTimeout(resolve, 20));
       const afterReturn = fetchMock.mock.calls.filter(([u]) =>
-        String(u).includes("/api/weather")
+        String(u).includes("open-meteo")
       ).length;
       expect(afterReturn).toBe(afterFirst);
     });
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd client && npx vitest run src/hooks/__tests__/useDashboardData`
Expected: FAIL, the hook still asks `/api/weather/recommendation`.

- [ ] **Step 3: Change the loader and the card**

The link needs its own style: the browser's default blue fails the axe contrast check on the dashboard.

```diff
diff --git a/client/src/hooks/useDashboardData.js b/client/src/hooks/useDashboardData.js
index d111ba9..e6cda51 100644
--- a/client/src/hooks/useDashboardData.js
+++ b/client/src/hooks/useDashboardData.js
@@ -7,9 +7,11 @@ import { useCallback, useEffect, useRef, useState } from "react";
 import { readJsonCache, writeJsonCache } from "../lib/cache";
 import { fetchWithTimeout, readJson } from "../lib/network";
 import { fromBodyWeightLb, getPreferredMeasurementSystem } from "../lib/units";
+import { fetchWeatherRecommendation } from "../lib/weather";

-// The coordinates go to the server as query parameters, which request logs and
-// proxies keep, so no more precision leaves the browser than the readings use.
+// The coordinates leave the browser as query parameters, to Open-Meteo for the
+// weather and to the server for the air quality, so no more precision goes than the
+// readings use.
 // Two decimal places is about 1.1 km: Open-Meteo answers the rounded point from
 // the same forecast grid cell, with temperatures moved only by its elevation
 // adjustment (a tenth of a degree), and the shift is a small fraction of the
@@ -22,7 +24,7 @@ const roundCoordinate = (value) => Math.round(value * 100) / 100;
  * @template T
  * @typedef {import("../lib/network.js").Wire<T>} Wire
  */
-/** @typedef {import("../../../server/src/routes/external/registerWeatherRoutes.js").WeatherRecommendationResponse} WeatherRecommendationResponse */
+/** @typedef {import("../lib/weather.js").WeatherRecommendation} WeatherRecommendation */
 /** @typedef {import("../../../server/src/routes/external/registerAirQualityRoutes.js").AirQualityResponse} AirQualityResponse */
 /** @typedef {import("../../../server/src/routes/dashboard/registerDashboardReadRoutes.js").DashboardResponse} DashboardResponse */
 /** @typedef {(form: import("../lib/requestBodies.js").GoalsForm) => void} SetGoalForm */
@@ -94,7 +96,7 @@ export default function useDashboardData({
   // Raised by reloadDashboard; the load effect depends on it, so it runs again.
   const [reloadCount, setReloadCount] = useState(0);
   const [weatherData, setWeatherData] = useState(
-    /** @type {Wire<WeatherRecommendationResponse> | null} */ (null)
+    /** @type {WeatherRecommendation | null} */ (null)
   );
   const [weatherLoading, setWeatherLoading] = useState(false);
   const [weatherError, setWeatherError] = useState("");
@@ -115,7 +117,7 @@ export default function useDashboardData({
     /** @type {number | null} */ (null)
   );

-  const weatherDataRef = useRef(/** @type {Wire<WeatherRecommendationResponse> | null} */ (null));
+  const weatherDataRef = useRef(/** @type {WeatherRecommendation | null} */ (null));
   const airQualityDataRef = useRef(/** @type {Wire<AirQualityResponse> | null} */ (null));
   const dashboardRequestRef = useRef(0);
   // The dashboards read back from the cache, which the write-through below
@@ -176,26 +178,15 @@ export default function useDashboardData({
     try {
       // Locate the visitor, fetch for that spot, and cache the reading with
       // the time it arrived.
-      const { latitude, longitude } = await getCurrentCoordinates();
+      const position = await getCurrentCoordinates();
       located = true;
-      const query = new URLSearchParams({
-        latitude: String(latitude),
-        longitude: String(longitude)
-      });
-      const res = await fetchWithTimeout(
-        `/api/weather/recommendation?${query.toString()}`,
-        { credentials: "include" },
-        12000
-      );
-      const data = /** @type {Wire<WeatherRecommendationResponse>} */ (
-        await readJson(res, "Unable to load weather recommendation.")
-      );
+      const data = await fetchWeatherRecommendation(position);
       if (weatherRequestRef.current !== requestId) return;
-      setWeatherData(data || null);
+      setWeatherData(data);
       const now = Date.now();
       setWeatherLastUpdatedAt(now);
       writeJsonCache(weatherCacheKey, {
-        data: data || null,
+        data,
         updatedAt: now
       });
     } catch (/** @type {any} */ err) {
diff --git a/client/src/pages/dashboard/views/SummaryView.css b/client/src/pages/dashboard/views/SummaryView.css
index 902ad18..17e0d00 100644
--- a/client/src/pages/dashboard/views/SummaryView.css
+++ b/client/src/pages/dashboard/views/SummaryView.css
@@ -205,6 +205,12 @@
   margin-top: 0;
 }

+/* Open-Meteo's credit. The browser's own link blue is too faint on the card. */
+.summary-view .weather-credit a {
+  color: inherit;
+  text-decoration: underline;
+}
+
 .summary-view .weather-forecast {
   display: grid;
   gap: 6px;
diff --git a/client/src/pages/dashboard/views/SummaryView.jsx b/client/src/pages/dashboard/views/SummaryView.jsx
index 27795c4..cc17306 100644
--- a/client/src/pages/dashboard/views/SummaryView.jsx
+++ b/client/src/pages/dashboard/views/SummaryView.jsx
@@ -375,6 +375,13 @@ export default function SummaryView({
                 ) : (
                   <p className="muted">No weather recommendation loaded yet.</p>
                 )}
+                <p className="muted weather-credit">
+                  Weather data by{" "}
+                  <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
+                    Open-Meteo
+                  </a>
+                  . Your approximate location is sent to it.
+                </p>
               </div>
             </article>
             <article className="hub-card card-shell">
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd client && npx vitest run src/hooks src/lib src/pages/dashboard`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/hooks client/src/pages/dashboard/views
git commit -m "fix: load the weather from the browser"
```

### Task 3: The security policy and the browser test

**Files:**

- Modify: `server/src/index.js`, `e2e/README.md`, `CLAUDE.md`
- Test: `server/src/__tests__/index.securityHeaders.test.js`, `e2e/deployable.spec.js`

- [ ] **Step 1: Write the tests**

```diff
diff --git a/e2e/deployable.spec.js b/e2e/deployable.spec.js
index 28578ee..5b592cf 100644
--- a/e2e/deployable.spec.js
+++ b/e2e/deployable.spec.js
@@ -217,3 +217,72 @@ test.describe("the installable shell", () => {
     }
   });
 });
+
+// The dashboard's weather is the one request the browser makes to another origin's API
+// (docs/specs/2026-12-26-browser-direct-weather-design.md), and only this project sends the
+// policy that has to allow it. Open-Meteo itself is stubbed.
+test.describe("the dashboard's weather", () => {
+  test.use({
+    // So page.route sees the request.
+    serviceWorkers: "block",
+    permissions: ["geolocation"],
+    geolocation: { latitude: 51.5074, longitude: -0.1278 }
+  });
+
+  test("asks Open-Meteo from the browser, which the policy allows", async ({ page }) => {
+    const { consoleViolations, blockedRequests } = watchForCspViolations(page);
+    /** @type {URL[]} */
+    const asked = [];
+    await page.route("https://api.open-meteo.com/**", (route) => {
+      asked.push(new URL(route.request().url()));
+      return route.fulfill({
+        headers: { "access-control-allow-origin": "*" },
+        json: { current: { temperature_2m: 12.5, weather_code: 0 } }
+      });
+    });
+    // Air quality stays on the server, whose upstream this suite keeps off.
+    await page.route("**/api/air-quality/**", (route) => route.fulfill({ json: {} }));
+
+    const password = "weather-password-123";
+    const csrfHeader = async () => {
+      const cookie = (await page.context().cookies()).find(({ name }) => name === "csrfToken");
+      return { "x-csrf-token": decodeURIComponent(cookie?.value || "") };
+    };
+    await page.request.get("/api/csrf-token");
+    const signup = await page.request.post("/api/auth/signup", {
+      headers: await csrfHeader(),
+      data: {
+        email: `weather-${Date.now()}@example.test`,
+        password,
+        rememberMe: false,
+        profile: {
+          firstName: "Jordan",
+          lastName: "Lee",
+          age: 28,
+          heightCm: 175,
+          weightKg: 72,
+          sex: "Female"
+        }
+      }
+    });
+    expect(signup.ok()).toBe(true);
+
+    try {
+      await page.goto("/dashboard");
+
+      await expect(page.getByText("Outdoor session is recommended today.")).toBeVisible();
+      await expect(page.getByText("12.5 C, Clear sky")).toBeVisible();
+      // Two decimals, about 1 km, is all that leaves the browser.
+      expect(asked[0].searchParams.get("latitude")).toBe("51.51");
+      expect(asked[0].searchParams.get("longitude")).toBe("-0.13");
+      expect(consoleViolations).toEqual([]);
+      expect(blockedRequests).toEqual([]);
+    } finally {
+      const deleted = await page.request.delete("/api/auth/me", {
+        headers: await csrfHeader(),
+        data: { password }
+      });
+      expect(deleted.ok()).toBe(true);
+    }
+  });
+});
diff --git a/server/src/__tests__/index.securityHeaders.test.js b/server/src/__tests__/index.securityHeaders.test.js
index 37fd20d..43744fc 100644
--- a/server/src/__tests__/index.securityHeaders.test.js
+++ b/server/src/__tests__/index.securityHeaders.test.js
@@ -67,6 +67,10 @@ describe("the content security policy", () => {
     expect(directive(await getCsp(), "connect-src")).toContain("'self'");
   });

+  test("allows the browser to ask Open-Meteo for the weather, and nothing else", async () => {
+    expect(directive(await getCsp(), "connect-src")).toBe("'self' https://api.open-meteo.com");
+  });
+
   test("allows the app's own web app manifest", async () => {
     // manifest-src falls back to default-src when absent, so without it the
     // browser refuses manifest.webmanifest and the app cannot be installed.
@@ -178,7 +182,9 @@ describe("the policy's Sentry allowances", () => {

     // Exactly that origin: not a sentry.io wildcard, which would let an
     // injected script report into any project, and not the key or the path.
-    expect(directive(policy, "connect-src")).toBe("'self' https://o123.ingest.us.sentry.io");
+    expect(directive(policy, "connect-src")).toBe(
+      "'self' https://api.open-meteo.com https://o123.ingest.us.sentry.io"
+    );
     expect(policy).not.toContain("publickey");
     // Replay's compression worker is started from a blob: URL.
     expect(directive(policy, "worker-src")).toBe("'self' blob:");
@@ -193,7 +199,7 @@ describe("the policy's Sentry allowances", () => {
   ])("add nothing when the DSN is %s", async (_label, value) => {
     const policy = await cspWithClientDsn(value);

-    expect(directive(policy, "connect-src")).toBe("'self'");
+    expect(directive(policy, "connect-src")).toBe("'self' https://api.open-meteo.com");
     expect(directive(policy, "worker-src")).toBe("");
   });
 });
```

- [ ] **Step 2: See the browser test fail**

Run: `npm run build`, then `npx playwright test --project=deployable e2e/deployable.spec.js -g "weather"`
Expected: FAIL, "Outdoor session is recommended today." is not found.

- [ ] **Step 3: Allow the origin, and note the one test that grants geolocation**

```diff
diff --git a/CLAUDE.md b/CLAUDE.md
index 77213c5..6e3b6f9 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -242,7 +242,7 @@ before touching it ([0005](docs/adr/0005-testing-across-the-wire.md) has the his
   service worker; the worker's specs run in `deployable`.
 - **Do not set `NODE_ENV=test` for the server it starts.** The process then loads,
   exports, and exits 0 with no output at all — which reads exactly like a crash.
-- **Geolocation is left denied**, so the dashboard never reaches the live weather and
+- **Geolocation is left denied** (the weather test, which stubs both readings, aside), so the dashboard never reaches the live weather and
   air-quality upstreams. Plan generation needs no key, and the config sets
   `GEMINI_API_KEY` empty so the notes are always the rule-written ones.
 - **Each run creates an account and deletes it** before the file ends. A run that fails
diff --git a/e2e/README.md b/e2e/README.md
index 842385e..50a84f4 100644
--- a/e2e/README.md
+++ b/e2e/README.md
@@ -33,7 +33,7 @@ npm run test:e2e        # or npm run test:e2e:ui for Playwright's UI mode
 - **Postgres must be running.** Each run creates its own accounts (`e2e-<timestamp>@example.test`, `plan-<timestamp>@example.test`, `a11y-<timestamp>@example.test`, `strava-<timestamp>@example.test`) and deletes them at the end. A run that fails midway leaves its account behind.
 - **A fake Strava runs on 5099.** `playwright.config.js` starts `e2e/fakeStrava.js` and gives the server Strava's settings, pointed at it, so every suite sees the Strava panel's Connect button and every dashboard visit runs a sync that finds no connection. The fake is reset by `strava.spec.js`, which picks a new athlete each run, so an account a failed run left behind never holds the next run's athlete.
 - **Do not set `NODE_ENV=test`** for the server it starts. The server then loads and exits with no output, which looks exactly like a crash.
-- **Geolocation stays denied**, so the dashboard never calls the live weather and air-quality APIs. Plan generation needs no key: the rules build the plan and write its notes, and `playwright.config.js` sets `GEMINI_API_KEY` empty so a key in `server/.env` never reaches Gemini.
+- **Geolocation stays denied**, so the dashboard never calls the live weather and air-quality APIs. The one test that grants it, the weather test in `deployable.spec.js`, stubs both. Plan generation needs no key: the rules build the plan and write its notes, and `playwright.config.js` sets `GEMINI_API_KEY` empty so a key in `server/.env` never reaches Gemini.
 - **The server reads `server/.env`, including `REDIS_URL`.** To keep a shared Redis untouched, run with `REDIS_URL=` set in the shell. dotenv leaves a variable that is present but empty alone, so sessions stay in memory.

 CI runs these suites in their own `E2E smoke` job, so a flaky browser run cannot muddy the unit signal. Decision records [0005](../docs/adr/0005-testing-across-the-wire.md) and [0006](../docs/adr/0006-accessibility-by-axe.md) record how each suite was verified by mutation.
diff --git a/server/src/index.js b/server/src/index.js
index 33b8bbc..9eccfbf 100644
--- a/server/src/index.js
+++ b/server/src/index.js
@@ -262,7 +262,12 @@ app.use(
           "https://placehold.co",
           "https://www.themealdb.com"
         ],
-        "connect-src": ["'self'", ...(sentryIngestOrigin ? [sentryIngestOrigin] : [])],
+        // The browser asks Open-Meteo for the weather itself (client/src/lib/weather.js).
+        "connect-src": [
+          "'self'",
+          "https://api.open-meteo.com",
+          ...(sentryIngestOrigin ? [sentryIngestOrigin] : [])
+        ],
         // Session Replay compresses in a worker it starts from a blob: URL.
         // Only needed, so only allowed, when the client reports at all.
         ...(sentryIngestOrigin ? { "worker-src": ["'self'", "blob:"] } : {}),
```

- [ ] **Step 4: See both tests pass**

Run: `npm run test -w server -- src/__tests__/index.securityHeaders.test.js`, then the Playwright command above.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src e2e CLAUDE.md
git commit -m "fix: let the policy reach Open-Meteo"
```

### Task 4: Gates, pull request, live check

- [ ] **Step 1: Run every gate**

`npm run test:coverage`, `npm run lint`, `npm run typecheck`, `npm run knip`, `npm run format:check`, `npm run build`, `npx playwright test e2e/a11y.spec.js`. Expected: each exits 0. Measured while planning: client 3865 tests at 99.32 / 95.96 / 99.6 / 99.69, server 3514 at 97.6 / 94.11 / 98.19 / 98.09.

- [ ] **Step 2: Look at the card** at 1280px and 390px wide.

Sentry needs no change: the installed SDK applies `urlQueryParams: false` to breadcrumb and trace URLs of any origin (`filterCollectedUrl`). Replay's recording was not traced, so if Replay is on for the live site, check one recording for coordinates after the release.

- [ ] **Step 3: Push and open the PR** with the owner's go-ahead. The description says that Open-Meteo now receives visitors' IP addresses with their rounded position.

- [ ] **Step 4: After the owner names the PR, merge it**, watch CI and Deploy on `main`, then check the live card in a browser with location allowed: a reading shows, and the console has no policy error.

---

## Release 2: the server code goes (branch `chore/remove-server-weather`)

Start only after release 1's live check passes.

### Task 5: Remove the server's weather code

**Files:**

- Delete: `server/src/routes/external/registerWeatherRoutes.js`, its test, `client/src/lib/__tests__/weather.contract.test.js`
- Modify: the server's external service, routes, settings, metrics and their tests, `README.md`, `server/README.md`, `env.example`, `CLAUDE.md`

The change is mostly deletion, so it is a script rather than a diff. It stops at the first piece of text it cannot find, which means `main` has moved: read that file, and fix the script.

- [ ] **Step 1: Write this script to a temporary folder outside the repository** (`remove-server-weather.cjs`)

```js
// Release 2: removes the server's weather code. Run from the repository root.
const fs = require("fs");

const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const edit = (file, from, to) => {
  const text = read(file);
  if (!text.includes(from)) throw new Error(`missing in ${file}: ${from.slice(0, 70)}`);
  fs.writeFileSync(
    file,
    text.replace(from, () => to)
  );
};
// Removes the text from `from` up to, not including, `until` (or to the end of the file).
const cut = (file, from, until, put = "") => {
  const text = read(file);
  const start = text.indexOf(from);
  const end = until === null ? text.length : text.indexOf(until, start + from.length);
  if (start < 0 || end < 0) throw new Error(`cannot cut in ${file}: ${from.slice(0, 70)}`);
  fs.writeFileSync(file, text.slice(0, start) + put + text.slice(end));
};
const dropLines = (file, ...parts) => {
  let lines = read(file).split("\n");
  for (const part of parts) {
    const kept = lines.filter((line) => !line.includes(part));
    if (kept.length === lines.length) throw new Error(`no line in ${file}: ${part}`);
    lines = kept;
  }
  fs.writeFileSync(file, lines.join("\n"));
};

// ---- Whole files ----------------------------------------------------------
for (const file of [
  "server/src/routes/external/registerWeatherRoutes.js",
  "server/src/routes/external/__tests__/weatherRoutes.test.js",
  "client/src/lib/__tests__/weather.contract.test.js"
]) {
  fs.rmSync(file);
}

// ---- Routes ---------------------------------------------------------------
const routes = "server/src/routes/externalRoutes.js";
dropLines(routes, "import { registerWeatherRoutes }", "  registerWeatherRoutes(app, deps);");
edit(
  routes,
  "Registers the weather, air-quality, wger and TheMealDB routes.",
  "Registers the air-quality, wger and TheMealDB routes."
);
edit(routes, "ahead of all four,", "ahead of all three,");
edit(routes, "Parameters<typeof registerWeatherRoutes>[1] & ", "");
edit(routes, "What each of the four reads.", "What each of the three reads.");

const validation = "server/src/routes/external/validation.js";
edit(
  validation,
  "(weather, air quality,\n * wger and TheMealDB)",
  "(air quality,\n * wger and TheMealDB)"
);

// ---- The data service -----------------------------------------------------
const service = "server/src/services/external/externalDataService.js";
edit(
  service,
  "The four upstream APIs -- Open-Meteo, OpenAQ, wger and TheMealDB -- each behind",
  "The three upstream APIs -- OpenAQ, wger and TheMealDB -- each behind"
);
cut(service, "/**\n * Open-Meteo's `current` block", "/**\n * A point as given");
dropLines(service, "openMeteoBaseUrl", "openMeteoTimeoutMs", "openMeteoCacheTtlSec");
// The weather builders, between toFiniteNumber and the retry helpers.
cut(
  service,
  "  // Absent input is rejected before Number(), for the same reason toFiniteNumber",
  "  /** @param {number} ms */\n  const delayMs"
);
cut(
  service,
  "  /** @param {Record<string, unknown>} [query] */\n  const fetchOpenMeteo",
  "  // `project`, when given,"
);
dropLines(
  service,
  "    weatherCodeToText,",
  "    isSevereWeatherCode,",
  "    isOutdoorFriendlyNow,",
  "    buildWorkoutRecommendation,",
  "    fetchOpenMeteo,"
);
cut(
  service,
  "  // Absent input is rejected before conversion, because Number(null) and",
  "  /** @param {unknown} value */\n  const toFiniteNumber",
  `  // Absent input is rejected before conversion, because Number(null) and
  // Number("") are both 0. Callers read null as "no reading", so converting an
  // absent value to 0 would publish a measurement nobody took.
`
);

// ---- index.js -------------------------------------------------------------
const index = "server/src/index.js";
dropLines(index, "const openMeteoCacheTtlSec =", "const openMeteoTimeoutMs =");
cut(index, "const openMeteoBaseUrl = cleanText(", "const openAqBaseUrl");
dropLines(
  index,
  "openMeteoBaseUrl,",
  "openMeteoTimeoutMs,",
  "openMeteoCacheTtlSec,",
  "  weatherCodeToText,",
  "  isSevereWeatherCode,",
  "  isOutdoorFriendlyNow,",
  "  buildWorkoutRecommendation,",
  "  fetchOpenMeteo,"
);
edit(
  index,
  `const upstreamPaths = ["/api/weather", "/api/air-quality",`,
  `const upstreamPaths = ["/api/air-quality",`
);

// ---- Settings and metrics -------------------------------------------------
dropLines(
  "server/src/services/platform/envValidationService.js",
  "OPEN_METEO_CACHE_TTL_SEC",
  `"OPEN_METEO_BASE_URL",`
);
dropLines("server/src/services/platform/metricsService.js", "openMeteo:");

// ---- Server tests ---------------------------------------------------------
dropLines("server/src/services/external/__tests__/externalDeps.js", "openMeteo");

const airQuality = "server/src/services/external/__tests__/airQuality.test.js";
dropLines(
  airQuality,
  "  isSevereWeatherCode,",
  "  isOutdoorFriendlyNow,",
  "  weatherCodeToText,",
  "  buildWorkoutRecommendation"
);
edit(
  airQuality,
  "  aqiBand,\n} = createExternalDataService",
  "  aqiBand\n} = createExternalDataService"
);
cut(airQuality, `describe("weather safety helpers"`, null);

const requests = "server/src/services/external/__tests__/externalRequests.test.js";
dropLines(requests, "openMeteoBaseUrl", "openMeteoTimeoutMs", "openMeteoCacheTtlSec");
cut(requests, "// externalRetry.test.js drives fetchOpenMeteo's happy path", null);
edit(
  requests,
  "externalRetry.test.js drives fetchOpenMeteo's happy and retry paths; its",
  "externalRetry.test.js drives openAqRequest's happy and retry paths; its"
);

// The retry layer is shared, so its tests move to OpenAQ's request.
const retry = "server/src/services/external/__tests__/externalRetry.test.js";
let text = read(retry)
  .split("fetchOpenMeteo(")
  .join('openAqRequest("locations", ')
  .split("Driven through fetchOpenMeteo")
  .join("Driven through openAqRequest")
  .split("metrics.externalApiRetries.openMeteo")
  .join("metrics.externalApiRetries.openAq")
  .split('"openMeteo"')
  .join('"openAq"');
text = text.replace(
  /      openMeteoBaseUrl: "[^"]*",\n      openMeteoTimeoutMs: 50,\n      openMeteoCacheTtlSec: 60,\n/,
  '      openAqBaseUrl: "https://example.invalid/v3",\n      openAqApiKey: "test-key",\n      openAqTimeoutMs: 50,\n      openAqCacheTtlSec: 60,\n'
);
text = text.replace(
  /    \/\/ Always requested so upstream timestamps[^\n]*\n    expect\(url\.searchParams\.get\("timezone"\)\)\.toBe\("auto"\);\n/,
  ""
);
// OpenAQ's request reads the body as text.
for (const name of [
  "okResponse = (body) => ({ ok: true, status: 200,",
  "failResponse = (status, body = {}) => ({ ok: false, status,"
]) {
  if (!text.includes(name)) throw new Error("missing " + name);
  text = text.replace(name, () => `${name} text: async () => JSON.stringify(body),`);
}
fs.writeFileSync(retry, text);

dropLines("server/src/services/platform/__tests__/metricsService.test.js", `      "openMeteo",`);
const metricsTest = "server/src/services/platform/__tests__/metricsService.test.js";
fs.writeFileSync(metricsTest, read(metricsTest).split("openMeteo").join("openAq"));

const limit = "server/src/__tests__/index.rateLimit.test.js";
dropLines(limit, '"/api/weather/current?latitude', '"/api/weather/recommendation?latitude');
edit(limit, "(Open-Meteo, OpenAQ, wger and", "(OpenAQ, wger and");
edit(
  limit,
  '// No coordinates, so the route answers 400 without asking Open-Meteo.\nconst REFUSED_WEATHER = "/api/weather/current";',
  '// No coordinates, so the route answers 400 without asking OpenAQ.\nconst REFUSED_UPSTREAM = "/api/air-quality/current";'
);
fs.writeFileSync(limit, read(limit).split("REFUSED_WEATHER").join("REFUSED_UPSTREAM"));

const logging = "server/src/__tests__/index.requestLogging.test.js";
edit(
  logging,
  'const WEATHER_PATH = "/api/weather/recommendation";',
  'const WEATHER_PATH = "/api/air-quality/current";'
);
edit(
  logging,
  "for a weather request that carries the",
  "for an air-quality request that carries the"
);
edit(logging, "never reaches Open-Meteo;", "never reaches OpenAQ;");
edit(
  logging,
  "coordinates a weather request carries",
  "coordinates an air-quality request carries"
);
fs.writeFileSync(logging, read(logging).split("WEATHER_").join("AIR_"));

const indexTest = "server/src/__tests__/index.test.js";
dropLines(
  indexTest,
  "@typedef {{ fallback?: boolean, service: string, cache: string }} CurrentWeatherBody",
  "  weatherCodeToText"
);
// The destructured list's new last name takes no comma.
edit(indexTest, "  toNullableNumber,\n} = __testables;", "  toNullableNumber\n} = __testables;");
cut(
  indexTest,
  `  test("weatherCodeToText maps known weather codes"`,
  '});\n\ndescribe("server routes"'
);
cut(
  indexTest,
  `  test("GET /api/weather/current validates coordinates"`,
  `  test("POST /api/auth/logout rejects request with missing CSRF token"`
);
cut(
  indexTest,
  `  test("weather current returns fallback payload`,
  `  test("generate endpoint is rate-limited`
);
edit(indexTest, 'toHaveProperty("openMeteo")', 'toHaveProperty("openAq")');

const integration = "server/src/__tests__/integration.api.test.js";
edit(
  integration,
  `const weatherBad = await agent.get("/api/weather/current?latitude=200&longitude=10");
    expect(weatherBad.status).toBe(400);
    expect(String(weatherBad.body?.error || "")).toMatch(/latitude and longitude/i);`,
  `const airBad = await agent.get("/api/air-quality/current?latitude=200&longitude=10");
    expect(airBad.status).toBe(400);
    expect(String(airBad.body?.error || "")).toMatch(/latitude and longitude/i);`
);
cut(integration, `  test("weather endpoint serves stale cached result`, null, "});\n");

// Helpers only the removed tests used.
cut(indexTest, "/**\n * @param {string | URL | Request} input", "afterEach(() => {");
cut(indexTest, "/**\n * Signs up a fresh account and answers", "const clearPostgresTestData");
cut(integration, "/**\n * @param {string | URL | Request} input", "/**\n * A supertest agent");

// ---- Docs -----------------------------------------------------------------
edit(
  "README.md",
  "cached integrations with fitness, meal, weather, and air-quality APIs.",
  "cached integrations with fitness, meal and air-quality APIs. The dashboard's weather comes straight from Open-Meteo to the browser."
);
dropLines("README.md", "`OPEN_METEO_CACHE_TTL_SEC`", "`OPEN_METEO_BASE_URL`");
edit(
  "README.md",
  "(weather, air quality, wger and TheMealDB)",
  "(air quality, wger and TheMealDB)"
);
edit("README.md", "External data: weather, air quality, wger", "External data: air quality, wger");
edit(
  "env.example",
  "(weather, air quality,\n# wger and TheMealDB)",
  "(air quality,\n# wger and TheMealDB)"
);
dropLines("env.example", "OPEN_METEO_BASE_URL=", "OPEN_METEO_CACHE_TTL_SEC=");
edit(
  "server/README.md",
  "Cached integrations for weather, air quality,",
  "Cached integrations for air quality,"
);
dropLines(
  "server/README.md",
  "- `GET /api/weather/current`",
  "- `GET /api/weather/recommendation`"
);
edit(
  "server/README.md",
  "Air quality,\n  both weather routes, all three wger routes",
  "Air quality,\n  all three wger routes"
);
edit(
  "CLAUDE.md",
  "cached fitness, meal, weather, and air-quality APIs;",
  "cached fitness, meal and air-quality APIs (the browser asks Open-Meteo for the weather);"
);
edit(
  "CLAUDE.md",
  "`toFiniteNumber` and\n`weatherCodeToText` in `externalDataService.js`, and",
  "`toFiniteNumber` in\n`externalDataService.js`, `toDayFlag` in `client/src/lib/weather.js`, and"
);

// Logging tests that only need some path carrying coordinates.
for (const file of [
  "server/src/middleware/__tests__/errorHandler.test.js",
  "server/src/middleware/__tests__/requestContext.test.js",
  "server/src/services/http/__tests__/requestLogPath.test.js"
]) {
  fs.writeFileSync(
    file,
    read(file)
      .split("/api/weather/recommendation")
      .join("/api/air-quality/current")
      .split("a weather request's path")
      .join("an air-quality request's path")
  );
}
edit(
  "server/src/routes/external/__tests__/airQualityRoutes.test.js",
  "/api/weather/current did.",
  "the weather routes did."
);
```

- [ ] **Step 2: Run it from the repository root and format**

```bash
node <temporary folder>/remove-server-weather.cjs
npx prettier --write server/src client/src CLAUDE.md README.md server/README.md
```

- [ ] **Step 3: Check nothing is left**

Search `server/src`, `client/src`, `env.example`, the READMEs and `CLAUDE.md` for `openMeteo`, `OPEN_METEO`, `api/weather`, `buildWorkoutRecommendation` and `weatherCodeToText`. Expected: no matches.

- [ ] **Step 4: Run every gate** as in Task 4, step 1. Measured while planning: server 3375 tests at 97.51 / 93.9 / 98.16 / 97.98, over floors of 97.3 / 93.4 / 98.0 / 97.9. If a floor fails, stop and ask the owner; do not lower it.

- [ ] **Step 5: Commit**

```bash
git add -A server/src client/src CLAUDE.md README.md server/README.md env.example
git commit -m "chore: remove the server's weather routes"
```

### Task 6: Pull request and live check

- [ ] **Step 1: Push and open the PR** with the owner's go-ahead.
- [ ] **Step 2: After the owner names it, merge**, watch CI and Deploy, and check the live card again. The host may still hold `OPEN_METEO_*` settings; nothing reads them, and the owner can remove them.
