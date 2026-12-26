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
