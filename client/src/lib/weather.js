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
