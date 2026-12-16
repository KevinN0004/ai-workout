/**
 * The four upstream APIs -- Open-Meteo, OpenAQ, wger and TheMealDB -- each behind
 * one cached, retrying request, plus the helpers that turn their payloads into
 * this API's readings and advice. Built once in index.js.
 */
import { cleanHttpUrl } from "../dashboard/dashboardDataBuildersService.js";

/**
 * One request through readThroughExternalCache, as this service makes it.
 * @typedef {object} CachedRequest
 * @property {string} serviceName
 * @property {string} cacheKey
 * @property {number} ttlSec
 * @property {() => Promise<unknown>} requestFn
 */

/**
 * What readThroughExternalCache resolves with: the payload, and whether it came
 * fresh from the cache, from the upstream, or stale after the upstream failed.
 * @typedef {object} CachedRead
 * @property {unknown} data
 * @property {"hit" | "miss" | "stale"} cache
 */

/**
 * The counters this service adds to, per upstream, in metricsService's metrics.
 * @typedef {object} ExternalApiCounters
 * @property {Record<string, number>} externalApiRetries
 * @property {Record<string, number>} externalApiFailures
 */

/**
 * What createExternalDataService is given. Its summary says what the settings
 * mean and where the cache and latency helpers come from.
 * @typedef {object} ExternalDataDeps
 * @property {(value: unknown, maxLen?: number) => string} cleanText
 * @property {(value: unknown, min: number, max: number) => number | null} toNullableNumber
 * @property {(request: CachedRequest) => Promise<CachedRead>} readThroughExternalCache
 * @property {(serviceName: string, parts?: object) => string} buildExternalCacheKey
 * @property {ExternalApiCounters} metrics
 * @property {{ warn: (entry: object) => void }} logger
 * @property {(value: unknown, maxLen?: number) => string} toShortText
 * @property {(serviceName: string, durationMs: number) => void} recordExternalApiLatency
 * @property {number} externalApiRetries
 * @property {number} externalApiRetryBaseDelayMs
 * @property {string} openMeteoBaseUrl
 * @property {number} openMeteoTimeoutMs
 * @property {number} openMeteoCacheTtlSec
 * @property {string} openAqBaseUrl
 * @property {string} openAqApiKey
 * @property {number} openAqTimeoutMs
 * @property {number} openAqCacheTtlSec
 * @property {string} wgerBaseUrl
 * @property {string} wgerApiToken
 * @property {number} wgerDefaultLanguage
 * @property {number} wgerTimeoutMs
 * @property {number} wgerCacheTtlSec
 * @property {string} mealDbBaseUrl
 * @property {number} mealDbTimeoutMs
 * @property {number} mealDbCacheTtlSec
 */

/**
 * An Error carrying the HTTP status a route answers with.
 * @typedef {Error & { status?: number }} StatusError
 */

/**
 * Whatever a request threw: a StatusError from this file, fetch's TypeError, or
 * the AbortError a timeout raises. Any field may be absent.
 * @typedef {{ name?: unknown, message?: unknown, status?: unknown } | null | undefined} Thrown
 */

// Upstream answers are typed as objects whose fields may each be absent and are
// `unknown`, so the checker refuses a reading used directly as a number or a
// string: it goes through toFiniteNumber, cleanText or a typeof check first.
// Number() accepts anything, so it is no such check. Where an answer gives a
// bare value (a code, an id) in place of an object, reading a field from it
// finds nothing, as from an object without that field.

/**
 * An upstream answer, as far as this file reads one: the fields an error is
 * explained in.
 * @typedef {object} UpstreamBody
 * @property {unknown} [reason]
 * @property {unknown} [message]
 * @property {unknown} [detail]
 * @property {unknown} [error]
 */

/**
 * Open-Meteo's `current` block, in its default units: degrees C, km/h and mm.
 * @typedef {object} OpenMeteoCurrent
 * @property {unknown} [temperature_2m]
 * @property {unknown} [wind_speed_10m]
 * @property {unknown} [precipitation]
 * @property {unknown} [weather_code]
 */

/**
 * A point as given: either part may be absent or not a number.
 * @typedef {object} LatLon
 * @property {unknown} [latitude]
 * @property {unknown} [longitude]
 */

/**
 * A point on the globe, as toPosition returns one.
 * @typedef {{ latitude: number, longitude: number }} Position
 */

/**
 * An OpenAQ parameter: the pollutant a sensor measures.
 * @typedef {object} OpenAqParameter
 * @property {unknown} [name]
 * @property {unknown} [units]
 * @property {unknown} [unit]
 * @property {unknown} [displayName]
 * @property {unknown} [display_name]
 */

/**
 * A time as OpenAQ writes one, in UTC and local.
 * @typedef {object} OpenAqTime
 * @property {unknown} [utc]
 * @property {unknown} [local]
 */

/**
 * An OpenAQ sensor, as a station lists it.
 * @typedef {object} OpenAqSensor
 * @property {unknown} [id]
 * @property {OpenAqParameter} [parameter]
 */

/**
 * A value OpenAQ nests under `summary`, `latest`, `measurement` or `measurements`.
 * @typedef {object} OpenAqValue
 * @property {unknown} [value]
 * @property {unknown} [unit]
 * @property {OpenAqParameter} [parameter]
 * @property {OpenAqTime} [datetime]
 */

/**
 * One reading, as extractOpenAqMeasurement is given it. `parameter` may be an
 * object or a bare code such as "pm25".
 * @typedef {object} OpenAqItem
 * @property {OpenAqParameter} [parameter]
 * @property {OpenAqSensor} [sensor]
 * @property {OpenAqSensor[]} [sensors]
 * @property {OpenAqValue} [measurement]
 * @property {OpenAqValue[]} [measurements]
 * @property {OpenAqValue} [summary]
 * @property {OpenAqValue} [latest]
 * @property {unknown} [name]
 * @property {unknown} [sensorName]
 * @property {unknown} [value]
 * @property {unknown} [unit]
 * @property {OpenAqTime} [datetime]
 * @property {OpenAqTime} [date]
 */

/**
 * A station from OpenAQ's /locations answer, as the ranking and the air-quality
 * route read it, and as projectOpenAqStations keeps it.
 * @typedef {object} OpenAqStation
 * @property {unknown} [id]
 * @property {unknown} [name]
 * @property {unknown} [city]
 * @property {unknown} [locality]
 * @property {{ name?: unknown, code?: unknown }} [country]
 * @property {OpenAqTime} [datetimeLast]
 * @property {OpenAqSensor[]} [sensors]
 * @property {unknown} [distance]
 * @property {LatLon} [coordinates]
 */

/**
 * The `meta` block of an OpenAQ answer: `found` is OpenAQ's count, `returned`
 * this service's own, which projectOpenAqStations adds.
 * @typedef {object} OpenAqMeta
 * @property {unknown} [found]
 * @property {unknown} [returned]
 */

/**
 * OpenAQ's /locations answer, and the copy of it projectOpenAqStations caches.
 * @typedef {object} OpenAqLocations
 * @property {OpenAqMeta} [meta]
 * @property {unknown} [results]
 */

/**
 * One of a wger exercise's translations.
 * @typedef {object} WgerTranslation
 * @property {unknown} [language]
 * @property {unknown} [name]
 * @property {unknown} [description]
 */

/**
 * A wger category, muscle or piece of equipment, which an answer may give as a
 * bare id instead.
 * @typedef {object} WgerRef
 * @property {unknown} [id]
 * @property {unknown} [name]
 * @property {unknown} [name_en]
 */

/**
 * A wger exercise image or video.
 * @typedef {object} WgerMedia
 * @property {unknown} [id]
 * @property {unknown} [image]
 * @property {unknown} [video]
 * @property {unknown} [url]
 * @property {unknown} [is_main]
 * @property {unknown} [isMain]
 */

/**
 * A wger exercise, as an exerciseinfo answer gives one.
 * @typedef {object} WgerExercise
 * @property {unknown} [id]
 * @property {unknown} [uuid]
 * @property {WgerTranslation[]} [translations]
 * @property {WgerMedia[]} [images]
 * @property {WgerMedia[]} [videos]
 * @property {WgerRef} [category]
 * @property {WgerRef[]} [muscles]
 * @property {WgerRef[]} [muscles_secondary]
 * @property {WgerRef[]} [equipment]
 */

/**
 * A TheMealDB meal. Its ingredients and measures are numbered fields,
 * strIngredient1 to strIngredient20 and strMeasure1 to strMeasure20.
 * @typedef {Record<string, unknown>} MealDbMeal
 */

/**
 * A field pickFields copies: its name, or its name and a function its value is
 * projected through.
 * @typedef {string | [string, (value: unknown) => unknown]} PickField
 */

/**
 * Builds the service and returns its requests and helpers, which index.js hands
 * to the external routes.
 *
 * @param {ExternalDataDeps} deps `readThroughExternalCache` and `buildExternalCacheKey` come from
 *   httpCacheService, and `recordExternalApiLatency` from metricsService. Each
 *   upstream takes a base URL, a timeout in ms and a cache TTL in seconds.
 *   `openAqApiKey` is required for OpenAQ, `wgerApiToken` is optional, and
 *   `wgerDefaultLanguage` is the wger language id used when none is asked for.
 *   A request that times out, fails on the network or fails with a 5xx status
 *   is retried up to `externalApiRetries` times, the wait doubling each time
 *   from `externalApiRetryBaseDelayMs`. A missing OpenAQ key fails at once.
 */
export const createExternalDataService = ({
  cleanText,
  toNullableNumber,
  readThroughExternalCache,
  buildExternalCacheKey,
  metrics,
  logger,
  toShortText,
  recordExternalApiLatency,
  externalApiRetries,
  externalApiRetryBaseDelayMs,
  openMeteoBaseUrl,
  openMeteoTimeoutMs,
  openMeteoCacheTtlSec,
  openAqBaseUrl,
  openAqApiKey,
  openAqTimeoutMs,
  openAqCacheTtlSec,
  wgerBaseUrl,
  wgerApiToken,
  wgerDefaultLanguage,
  wgerTimeoutMs,
  wgerCacheTtlSec,
  mealDbBaseUrl,
  mealDbTimeoutMs,
  mealDbCacheTtlSec
}) => {
  // Absent input is rejected before conversion, because Number(null) and
  // Number("") are both 0. Callers read null as "no reading" --
  // isOutdoorFriendlyNow gates every check on `!== null`, and
  // buildWorkoutRecommendation maps null to "Unknown" -- so converting an
  // absent value to 0 would make those guards unreachable for the input they
  // are written for: a null weather code would read as code 0, "Clear sky", and
  // a null temperature as 0C, too cold to train outdoors.
  /** @param {unknown} value */
  const toFiniteNumber = (value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  };

  // Absent input is rejected before Number(), for the same reason toFiniteNumber
  // does it: Number(null) and Number("") are both 0, and 0 is "Clear sky". The
  // weather routes build weatherCode with toFiniteNumber but pass the raw
  // upstream value here for weatherText, so without this guard a response could
  // carry weatherCode null beside weatherText "Clear sky" -- and the text is the
  // half a user reads. A real code 0 is still a clear sky.
  /** @param {unknown} code */
  const weatherCodeToText = (code) => {
    if (code === null || code === undefined) return "Unknown";
    if (typeof code === "string" && code.trim() === "") return "Unknown";
    const value = Number(code);
    if (value === 0) return "Clear sky";
    if ([1, 2, 3].includes(value)) return "Partly cloudy";
    if ([45, 48].includes(value)) return "Fog";
    if ([51, 53, 55, 56, 57].includes(value)) return "Drizzle";
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(value)) return "Rain";
    if ([71, 73, 75, 77, 85, 86].includes(value)) return "Snow";
    if ([95, 96, 99].includes(value)) return "Thunderstorm";
    return "Unknown";
  };

  /** @param {unknown} code */
  const isSevereWeatherCode = (code) => [95, 96, 99].includes(Number(code));

  // The thresholds here and in buildWorkoutRecommendation are in Open-Meteo's
  // default units, which the requests keep: degrees C, km/h and mm.
  /** @param {OpenMeteoCurrent} [current] */
  const isOutdoorFriendlyNow = (current = {}) => {
    const temperature = toFiniteNumber(current.temperature_2m);
    const wind = toFiniteNumber(current.wind_speed_10m);
    const precipitation = toFiniteNumber(current.precipitation);
    const weatherCode = toFiniteNumber(current.weather_code);

    if (weatherCode !== null && isSevereWeatherCode(weatherCode)) return false;
    if (temperature !== null && (temperature < 3 || temperature > 34)) return false;
    if (wind !== null && wind > 32) return false;
    if (precipitation !== null && precipitation >= 1.0) return false;
    return true;
  };

  /** @param {OpenMeteoCurrent} [current] */
  const buildWorkoutRecommendation = (current = {}) => {
    /** @type {string[]} */
    const reasons = [];
    const weatherCode = toFiniteNumber(current.weather_code);
    const weatherText = weatherCode === null ? "Unknown" : weatherCodeToText(weatherCode);
    const temperature = toFiniteNumber(current.temperature_2m);
    const wind = toFiniteNumber(current.wind_speed_10m);
    const precipitation = toFiniteNumber(current.precipitation);
    const outdoorFriendly = isOutdoorFriendlyNow(current);

    if (temperature !== null && (temperature < 8 || temperature > 30)) {
      reasons.push("Temperature is outside a comfortable outdoor training range.");
    }
    if (wind !== null && wind > 25) {
      reasons.push("Wind is high, which can make runs and cycling harder.");
    }
    if (precipitation !== null && precipitation >= 0.5) {
      reasons.push("Precipitation is present.");
    }
    if (weatherCode !== null && isSevereWeatherCode(weatherCode)) {
      reasons.push("Storm conditions detected.");
    }
    if (!reasons.length) {
      reasons.push("Weather looks suitable for outdoor training.");
    }

    return {
      workoutType: outdoorFriendly ? "outdoor" : "indoor",
      summary: outdoorFriendly
        ? "Outdoor session is recommended today."
        : "Indoor session is recommended today.",
      reasons,
      weatherText
    };
  };

  /** @param {number} ms */
  const delayMs = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    });

  /** @param {Thrown} err */
  const isRetriableExternalError = (err) => {
    const status = Number(err?.status);
    if (err?.name === "AbortError") return true;
    if (!Number.isInteger(status)) return true;
    return status >= 500;
  };

  /**
   * @param {string} serviceName
   * @param {() => Promise<unknown>} requestFn
   */
  const runExternalRequestWithRetry = async (serviceName, requestFn) => {
    let attempt = 0;
    /** @type {unknown} */
    let lastError = null;
    while (attempt <= externalApiRetries) {
      const startedAt = Date.now();
      try {
        const result = await requestFn();
        recordExternalApiLatency(serviceName, Date.now() - startedAt);
        return result;
      } catch (err) {
        recordExternalApiLatency(serviceName, Date.now() - startedAt);
        lastError = err;
        const canRetry =
          attempt < externalApiRetries && isRetriableExternalError(/** @type {Thrown} */ (err));
        if (!canRetry) break;
        metrics.externalApiRetries[serviceName] =
          (metrics.externalApiRetries[serviceName] || 0) + 1;
        const waitTime = externalApiRetryBaseDelayMs * 2 ** attempt;
        logger.warn({
          event: "external_api_retry",
          service: serviceName,
          attempt: attempt + 1,
          waitTimeMs: waitTime,
          status: Number.isInteger(/** @type {Thrown} */ (err)?.status)
            ? /** @type {StatusError} */ (err).status
            : null,
          message: toShortText(/** @type {Thrown} */ (err)?.message, 220)
        });
        await delayMs(waitTime);
        attempt += 1;
      }
    }
    metrics.externalApiFailures[serviceName] = (metrics.externalApiFailures[serviceName] || 0) + 1;
    throw lastError || new Error("External request failed.");
  };

  /** @param {Record<string, unknown>} [query] */
  const fetchOpenMeteo = async (query) => {
    const cacheKey = buildExternalCacheKey("openMeteo", {
      baseUrl: openMeteoBaseUrl,
      query
    });
    return readThroughExternalCache({
      serviceName: "openMeteo",
      cacheKey,
      ttlSec: openMeteoCacheTtlSec,
      requestFn: async () =>
        runExternalRequestWithRetry("openMeteo", async () => {
          if (typeof fetch !== "function") {
            /** @type {StatusError} */
            const err = new Error("This Node runtime does not support fetch.");
            err.status = 500;
            throw err;
          }

          // Build the URL. Absent query values are left off, and times come back
          // in the location's own timezone.
          const url = new URL(openMeteoBaseUrl);
          for (const [key, value] of Object.entries(query || {})) {
            if (value === undefined || value === null || value === "") continue;
            url.searchParams.set(key, String(value));
          }
          url.searchParams.set("timezone", "auto");

          // Fetch, aborting at the timeout. An upstream 4xx keeps its status, with
          // Open-Meteo's `reason` as the message; a 5xx becomes 502 and a
          // timeout 504.
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), openMeteoTimeoutMs);
          try {
            const response = await fetch(url, { signal: controller.signal });
            const data = /** @type {UpstreamBody} */ (await response.json().catch(() => ({})));
            if (!response.ok) {
              /** @type {StatusError} */
              const err = new Error(cleanText(data?.reason || "Open-Meteo request failed.", 200));
              err.status = response.status >= 500 ? 502 : response.status;
              throw err;
            }
            return data;
          } catch (err) {
            if (/** @type {Thrown} */ (err)?.name === "AbortError") {
              /** @type {StatusError} */
              const timeoutErr = new Error("Open-Meteo request timed out.");
              timeoutErr.status = 504;
              throw timeoutErr;
            }
            throw err;
          } finally {
            clearTimeout(timeout);
          }
        })
    });
  };

  // `project`, when given, maps the parsed body before it is returned and
  // cached, so a large answer can be cached trimmed to the fields its caller
  // reads. The cache key is unchanged, so an entry cached whole still answers.
  /**
   * @param {string} endpoint
   * @param {Record<string, unknown>} [query]
   * @param {{ project?: (data: unknown) => unknown }} [options]
   */
  const openAqRequest = async (endpoint, query = {}, { project } = {}) => {
    const cacheKey = buildExternalCacheKey("openAq", {
      baseUrl: openAqBaseUrl,
      endpoint,
      query
    });
    return readThroughExternalCache({
      serviceName: "openAq",
      cacheKey,
      ttlSec: openAqCacheTtlSec,
      requestFn: async () => {
        // Checked before the retry wrapper, because no retry can supply a key:
        // the 503 reaches the route's fallback at once, and this warning is
        // the one place the cause shows.
        if (!openAqApiKey) {
          const message = "OpenAQ API key is not configured. Set OPENAQ_API_KEY.";
          logger.warn({ event: "openaq_api_key_missing", message });
          /** @type {StatusError} */
          const err = new Error(message);
          err.status = 503;
          throw err;
        }
        const data = await runExternalRequestWithRetry("openAq", async () => {
          if (typeof fetch !== "function") {
            /** @type {StatusError} */
            const err = new Error("This Node runtime does not support fetch.");
            err.status = 500;
            throw err;
          }

          // Build the URL: base and endpoint joined by exactly one slash, and
          // absent query values left off.
          const base = openAqBaseUrl.replace(/\/+$/, "");
          const path = String(endpoint || "").replace(/^\/+/, "");
          const url = new URL(`${base}/${path}`);
          for (const [key, value] of Object.entries(query || {})) {
            if (value === undefined || value === null || value === "") continue;
            url.searchParams.set(key, String(value));
          }

          // Fetch, aborting at the timeout. The body is read as text first because
          // an error can arrive as a JSON object, a JSON array of validation
          // errors or plain text; the message comes from whichever arrived. An
          // upstream 4xx keeps its status; a 5xx becomes 502 and a timeout 504.
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), openAqTimeoutMs);
          try {
            const response = await fetch(url, {
              headers: {
                "X-API-Key": openAqApiKey
              },
              signal: controller.signal
            });
            const rawBody = await response.text();
            /** @type {UpstreamBody | string} */
            let data = {};
            try {
              data = rawBody ? JSON.parse(rawBody) : {};
            } catch {
              data = rawBody;
            }
            if (!response.ok) {
              const stringBody = cleanText(typeof data === "string" ? data : "", 220);
              const firstError =
                Array.isArray(data) && data.length
                  ? cleanText(data[0]?.msg || data[0]?.message || data[0]?.detail, 220)
                  : "";
              /** @type {StatusError} */
              const err = new Error(
                cleanText(
                  firstError ||
                    (typeof data === "object" && data
                      ? data?.message || data?.detail || data?.error
                      : "") ||
                    stringBody ||
                    "OpenAQ request failed.",
                  220
                )
              );
              err.status = response.status >= 500 ? 502 : response.status;
              throw err;
            }
            return data;
          } catch (err) {
            if (/** @type {Thrown} */ (err)?.name === "AbortError") {
              /** @type {StatusError} */
              const timeoutErr = new Error("OpenAQ request timed out.");
              timeoutErr.status = 504;
              throw timeoutErr;
            }
            throw err;
          } finally {
            clearTimeout(timeout);
          }
        });
        return project ? project(data) : data;
      }
    });
  };

  /** @param {unknown} [code] */
  const openAqParameterLabel = (code = "") => {
    const key = cleanText(code, 40).toLowerCase();
    /** @type {Record<string, string>} */
    const labels = {
      pm25: "PM2.5",
      "pm2.5": "PM2.5",
      pm10: "PM10",
      o3: "Ozone",
      no2: "Nitrogen dioxide",
      so2: "Sulfur dioxide",
      co: "Carbon monoxide"
    };
    return labels[key] || (key ? key.toUpperCase() : "");
  };

  // Walks the shapes an upstream might use until one carries a value. This
  // depends on toFiniteNumber rejecting absent input: if it converted null to
  // 0, a null first candidate would end the search at 0 and the later shapes
  // would never be tried. A real 0 is still a measurement.
  /** @param {unknown[]} values */
  const firstFinite = (values) => {
    for (const value of values) {
      const num = toFiniteNumber(value);
      if (num !== null) return num;
    }
    return null;
  };

  /** @param {unknown[]} values */
  const firstClean = (values, maxLen = 80) => {
    for (const value of values) {
      const text = cleanText(value, maxLen);
      if (text) return text;
    }
    return "";
  };

  /** @param {OpenAqItem | null} [item] */
  const extractOpenAqMeasurement = (item = {}) => {
    // The parameter, value, unit and time can each sit in several places in an
    // OpenAQ item, so each is taken from the first candidate that carries one.
    const parameterObj =
      item?.parameter ||
      item?.sensor?.parameter ||
      item?.sensors?.[0]?.parameter ||
      item?.measurement?.parameter ||
      {};
    const code = cleanText(
      parameterObj?.name || item?.parameter || item?.name || item?.sensorName,
      40
    ).toLowerCase();
    const value = firstFinite([
      item?.value,
      item?.summary?.value,
      item?.latest?.value,
      item?.measurement?.value,
      item?.measurements?.[0]?.value
    ]);
    const unit = firstClean(
      [
        item?.unit,
        parameterObj?.units,
        parameterObj?.unit,
        item?.summary?.unit,
        item?.latest?.unit
      ],
      24
    );
    const measuredAt = firstClean(
      [
        item?.datetime?.utc,
        item?.datetime?.local,
        item?.date?.utc,
        item?.date?.local,
        item?.latest?.datetime?.utc,
        item?.latest?.datetime?.local
      ],
      50
    );
    const label =
      firstClean([parameterObj?.displayName, parameterObj?.display_name, parameterObj?.name], 80) ||
      openAqParameterLabel(code);

    return { code, label, value, unit, measuredAt };
  };

  /** @param {unknown} pm25 */
  const pm25ToUsAqi = (pm25) => {
    if (pm25 === null || pm25 === undefined || pm25 === "") return null;
    const value = Number(pm25);
    if (!Number.isFinite(value) || value < 0) return null;
    // The US EPA's PM2.5 breakpoints from its 2024 revision. Each band maps a
    // concentration range in ug/m3 linearly onto an AQI range. The EPA
    // truncates a reading to one decimal before the lookup, which is what puts
    // a value between two bands' published edges into the lower band, and it
    // extends the top band's slope past its last breakpoint rather than
    // capping the index.
    const truncated = Math.floor(value * 10) / 10;
    const points = [
      { cLow: 0.0, cHigh: 9.0, iLow: 0, iHigh: 50 },
      { cLow: 9.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
      { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
      { cLow: 55.5, cHigh: 125.4, iLow: 151, iHigh: 200 },
      { cLow: 125.5, cHigh: 225.4, iLow: 201, iHigh: 300 },
      { cLow: 225.5, cHigh: 325.4, iLow: 301, iHigh: 500 }
    ];
    /** @param {{ cLow: number, cHigh: number, iLow: number, iHigh: number }} band */
    const interpolate = ({ cLow, cHigh, iLow, iHigh }) =>
      Math.round(iLow + ((truncated - cLow) / (cHigh - cLow)) * (iHigh - iLow));
    const band = points.find((point) => truncated <= point.cHigh);
    return interpolate(band || points[points.length - 1]);
  };

  const HOUR_MS = 60 * 60 * 1000;
  const NOWCAST_HOURS = 12;
  // How old a report may be: the window for a station's datetimeLast, for its
  // PM2.5 reading's own time (both through isFreshReading) and for the
  // NowCast's hour 0. OpenAQ's hourly means arrive late, so the newest hour the
  // station reported stands in for the current one, as long as it ended within
  // this window.
  const NOWCAST_MAX_AGE_HOURS = 4;
  // Absorbs float error in the weighted mean before truncating: twelve hours of
  // 12.1 average to 12.099999999999996, which a bare floor would make 12.0.
  const TRUNCATE_EPSILON = 1e-9;

  // The EPA's NowCast for PM2.5, as AirNow publishes it ("PM NowCast" fact
  // sheet, EPA/AirNow, STI-6079, Dec. 2014; "The NowCast for PM2.5 and PM10",
  // AirNow-Tech forum, 2016). Over the last twelve hourly means, newest first,
  // the weight is min / max of the hours present (1 minus the range scaled by
  // the max), floored at 0.5; the NowCast is sum(c_i * w^i) / sum(w^i) over the
  // hours present, i the hours before the newest, truncated to 0.1 ug/m3. It is
  // valid only when two of the three newest hours are present. One deviation:
  // hour 0 is the newest hour the station reported, not the clock hour, and it
  // must have ended within NOWCAST_MAX_AGE_HOURS. An hour whose value is
  // absent (null, "", missing), non-numeric or negative, or that has no
  // readable end time, is a missing hour, never a zero one; a measured 0 is
  // clean air. Returns null when the NowCast is not valid.
  /** @param {unknown} hours */
  const pm25NowCast = (hours, nowMs = Date.now()) => {
    const byHour = new Map();
    let newestEndMs = -Infinity;
    for (const item of Array.isArray(hours) ? hours : []) {
      const value = toFiniteNumber(item?.value);
      // Date.parse reads a missing or null end time as NaN.
      const endMs = Date.parse(item?.period?.datetimeTo?.utc);
      if (value === null || value < 0 || !Number.isFinite(endMs)) continue;
      byHour.set(Math.floor(endMs / HOUR_MS), value);
      newestEndMs = Math.max(newestEndMs, endMs);
    }
    // Also the guard for no usable hour at all: newestEndMs is still -Infinity.
    if (nowMs - newestEndMs > NOWCAST_MAX_AGE_HOURS * HOUR_MS) return null;
    const newest = Math.floor(newestEndMs / HOUR_MS);
    const series = Array.from({ length: NOWCAST_HOURS }, (_, i) => byHour.get(newest - i) ?? null);
    if (series.slice(0, 3).filter((value) => value !== null).length < 2) return null;
    const present = series.filter((value) => value !== null);
    const max = Math.max(...present);
    // Every hour measured 0 is steady air: w = 1, not 0 / 0.
    const weight = max > 0 ? Math.max(Math.min(...present) / max, 0.5) : 1;
    let weighted = 0;
    let total = 0;
    series.forEach((value, i) => {
      if (value === null) return;
      weighted += value * weight ** i;
      total += weight ** i;
    });
    return Math.floor((weighted / total) * 10 + TRUNCATE_EPSILON) / 10;
  };

  // The hours pm25NowCast reads: twelve behind a newest hour that may be
  // NOWCAST_MAX_AGE_HOURS old, from the start of the current hour, so every
  // lookup within one hour asks the same thing and shares one cache entry.
  const nowCastHoursQuery = (nowMs = Date.now()) => ({
    datetime_from: new Date(
      (Math.floor(nowMs / HOUR_MS) - NOWCAST_HOURS - NOWCAST_MAX_AGE_HOURS) * HOUR_MS
    ).toISOString(),
    limit: 24
  });

  // OpenAQ spells the PM2.5 parameter several ways; each is PM2.5.
  const PM25_CODES = ["pm25", "pm2.5", "pm2_5", "pm2p5"];
  /** @param {unknown} code */
  const isPm25Code = (code) => PM25_CODES.includes(cleanText(code, 40).toLowerCase());

  const EARTH_MEAN_RADIUS_M = 6371008.8;
  /** @param {number} degrees */
  const toRadians = (degrees) => (degrees * Math.PI) / 180;

  // A point's latitude and longitude, or null when either is absent, not a
  // number, or off the globe: a null must not read as 0, a real position.
  /** @param {LatLon | null | undefined} point */
  const toPosition = (point) => {
    const latitude = toFiniteNumber(point?.latitude);
    const longitude = toFiniteNumber(point?.longitude);
    if (latitude === null || longitude === null) return null;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
    return { latitude, longitude };
  };

  // The great-circle (haversine) distance between two positions, in metres.
  /**
   * @param {Position} from
   * @param {Position} to
   */
  const haversineM = (from, to) => {
    const dLat = toRadians(to.latitude - from.latitude);
    const dLon = toRadians(to.longitude - from.longitude);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRadians(from.latitude)) *
        Math.cos(toRadians(to.latitude)) *
        Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_MEAN_RADIUS_M * Math.asin(Math.sqrt(h));
  };

  // Whether a UTC time ended within NOWCAST_MAX_AGE_HOURS of `nowMs`: the one
  // freshness rule, for a station's datetimeLast and for a reading's own
  // datetime. A missing, null or unparseable time is stale, never fresh
  // (Date.parse reads it as NaN). The isFinite check states that outright
  // rather than leaving it to NaN comparing false, which a rewrite as
  // !(age > window) would silently invert.
  /** @param {unknown} utc */
  const isFreshReading = (utc, nowMs = Date.now()) => {
    const ms = Date.parse(/** @type {string} */ (utc));
    return Number.isFinite(ms) && nowMs - ms <= NOWCAST_MAX_AGE_HOURS * HOUR_MS;
  };

  // Whether OpenAQ says it holds more results than it sent: `meta.found` is a
  // count, or a string such as ">100" when it stopped counting at the limit. An
  // absent or unreadable count says nothing either way, so it reads as false;
  // the null check keeps that from resting on returnedCount being 0 or more.
  /**
   * @param {OpenAqMeta | null | undefined} meta
   * @param {number} returnedCount
   */
  const openAqResultsTruncated = (meta, returnedCount) => {
    const found = meta?.found;
    if (typeof found === "string" && /^>\s*\d+$/.test(found.trim())) return true;
    const count = toFiniteNumber(found);
    return count !== null && count > returnedCount;
  };

  /**
   * @param {unknown} value
   * @returns {value is Record<string, unknown>}
   */
  const isPlainObject = (value) =>
    Boolean(value) && typeof value === "object" && !Array.isArray(value);

  // A copy of `source` holding only those of `fields` it actually has. A field
  // given as [name, project] has its value projected too. Values are copied,
  // never coerced: a missing field stays missing and a null stays null, never 0
  // or "". Anything that is not a plain object is returned as it came.
  /**
   * @template T
   * @param {T} source
   * @param {PickField[]} fields
   */
  const pickFields = (source, fields) => {
    if (!isPlainObject(source)) return source;
    /** @type {Record<string, unknown>} */
    const picked = {};
    for (const field of fields) {
      const [key, project] = Array.isArray(field) ? field : [field];
      if (!Object.hasOwn(source, key)) continue;
      picked[key] = project ? project(source[key]) : source[key];
    }
    return picked;
  };

  /** @param {unknown} parameter */
  const projectParameter = (parameter) =>
    pickFields(parameter, ["name", "units", "unit", "displayName", "display_name"]);
  /** @param {unknown} sensor */
  const projectSensor = (sensor) => pickFields(sensor, ["id", ["parameter", projectParameter]]);
  /** @param {unknown} station */
  const projectStation = (station) =>
    pickFields(station, [
      "id",
      "name",
      "city",
      "locality",
      ["country", (country) => pickFields(country, ["name", "code"])],
      ["coordinates", (coordinates) => pickFields(coordinates, ["latitude", "longitude"])],
      "distance",
      ["datetimeLast", (datetimeLast) => pickFields(datetimeLast, ["utc"])],
      // Always a list here: projectOpenAqStations keeps only stations
      // rankFreshPm25Stations kept, whose isReadableStation needs a PM2.5
      // sensor in one.
      ["sensors", (sensors) => /** @type {unknown[]} */ (sensors).map(projectSensor)]
    ]);

  // Whether the route could read a station at `nowMs`: it has a PM2.5 sensor and
  // its datetimeLast is fresh (isFreshReading; absent or unparseable is stale).
  // The rule rankFreshPm25Stations applies, and so projectOpenAqStations, which
  // ranks through it.
  /**
   * @param {OpenAqStation} station
   * @param {number} nowMs
   * @returns {station is OpenAqStation & { datetimeLast: OpenAqTime }}
   */
  const isReadableStation = (station, nowMs) =>
    isFreshReading(station?.datetimeLast?.utc, nowMs) &&
    (Array.isArray(station?.sensors) ? station.sensors : []).some((sensor) =>
      isPm25Code(sensor?.parameter?.name)
    );

  // How many stations a cached /locations list keeps. The route asks /latest of
  // at most three (MAX_LATEST_ATTEMPTS in registerAirQualityRoutes.js); the
  // other seven cover stations going stale while a stale copy is served, for up
  // to EXTERNAL_CACHE_STALE_TTL_SEC (6 h by default) during an OpenAQ failure,
  // when /latest is failing too anyway.
  const CACHED_STATION_LIMIT = 10;

  // Trims OpenAQ's /locations answer before it is cached, to the nearest
  // CACHED_STATION_LIMIT stations the route could read, ranked from `origin` at
  // `nowMs` by rankFreshPm25Stations itself so the two cannot disagree, and to
  // the fields the route reads: per station its id, name, city or locality,
  // country name and code, coordinates, distance, datetimeLast.utc and each
  // sensor's id and parameter name, unit and label, plus meta.found, and
  // meta.returned, the number of stations OpenAQ sent before any was dropped.
  // `origin` is the point the list was asked for, which is part of its cache
  // key. The cache is keyed per requested point: untrimmed the page ran to
  // 383,705 bytes for Los Angeles live, and filtered but uncapped to 139,519,
  // with 206 of its 287 stations fresh that hour.
  //
  // Dropping stations is safe because the route ranks the cached list again at
  // read time, re-checking freshness, so a cached station that has since gone
  // stale is still passed over. A station that was stale when fetched and
  // revives is missed until the entry is refetched: within OPENAQ_CACHE_TTL_SEC
  // (180 s by default), or, while OpenAQ is failing and the stale copy is served
  // (up to EXTERNAL_CACHE_STALE_TTL_SEC, 6 h by default), for as long as that
  // lasts; the copy can lack a revived station but never offer a dead one.
  // Values are copied, never coerced, so absent stays absent.
  /**
   * @param {OpenAqLocations} data
   * @param {LatLon} [origin]
   */
  const projectOpenAqStations = (data, origin, nowMs = Date.now()) => {
    const projected = pickFields(data, [
      ["meta", (meta) => pickFields(meta, ["found"])],
      [
        "results",
        (results) =>
          Array.isArray(results)
            ? rankFreshPm25Stations(results, origin, nowMs)
                .slice(0, CACHED_STATION_LIMIT)
                .map(({ station }) => projectStation(station))
            : results
      ]
    ]);
    if (Array.isArray(data?.results)) {
      const meta = isPlainObject(projected.meta) ? projected.meta : {};
      projected.meta = { ...meta, returned: data.results.length };
    }
    return projected;
  };

  // How many stations OpenAQ sent for a /locations answer, before
  // projectOpenAqStations dropped the ones the route could not read: what the
  // 404 ("no station at all") and the truncation check are about. A list cached
  // before the projection counted carries no meta.returned, so its own length
  // is the count; an unreadable count (absent, null, not a whole number of 0 or
  // more) is no count, never 0.
  /** @param {OpenAqLocations | null | undefined} data */
  const openAqReturnedCount = (data) => {
    const recorded = data?.meta?.returned;
    if (Number.isInteger(recorded) && /** @type {number} */ (recorded) >= 0)
      return /** @type {number} */ (recorded);
    return Array.isArray(data?.results) ? data.results.length : 0;
  };

  // Ranks, from OpenAQ's /locations answer, the stations worth reading: those
  // with a PM2.5 sensor whose datetimeLast is fresh (isFreshReading), nearest
  // first. OpenAQ lists stations in id order, not by distance, and keeps ones
  // that stopped years ago, so its first result is no answer. Distance is
  // OpenAQ's `distance` when it gives a number of 0 or more, else the haversine
  // distance from `origin` to the station's coordinates; a station with neither
  // sorts after every station with one. Equal distances go to the more recent
  // report, then to list order. A station's datetimeLast covers all its sensors,
  // so its PM2.5 reading's own time is still to be checked; the route does that.
  // Returns [{ station, distanceM }] (distanceM null when unknown), maybe empty.
  /**
   * @param {unknown} locations
   * @param {LatLon} [origin]
   */
  const rankFreshPm25Stations = (locations, origin, nowMs = Date.now()) => {
    const from = toPosition(origin);
    const fresh = [];
    for (const station of Array.isArray(locations) ? locations : []) {
      if (!isReadableStation(station, nowMs)) continue;
      const lastMs = Date.parse(/** @type {string} */ (station.datetimeLast.utc));
      const given = toFiniteNumber(station?.distance);
      const at = toPosition(station?.coordinates);
      /** @type {number | null} */
      let distanceM = null;
      if (given !== null && given >= 0) distanceM = given;
      else if (from && at) distanceM = Math.round(haversineM(from, at));
      fresh.push({ station, distanceM, lastMs });
    }
    // Array.prototype.sort is stable, so full ties keep OpenAQ's order.
    fresh.sort(
      (a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) || b.lastMs - a.lastMs
    );
    return fresh.map(({ station, distanceM }) => ({ station, distanceM }));
  };

  /** @param {unknown} aqi */
  const aqiBand = (aqi) => {
    // No reading, or an unreadable one: the advice errs indoors.
    if (aqi === null || aqi === undefined || aqi === "") {
      return {
        level: "Unknown",
        workoutType: "indoor",
        guidance: "Air quality data is limited. Prefer flexible indoor options."
      };
    }
    const value = Number(aqi);
    if (!Number.isFinite(value)) {
      return {
        level: "Unknown",
        workoutType: "indoor",
        guidance: "Air quality data is limited. Prefer flexible indoor options."
      };
    }
    // The US AQI categories, each with its training advice.
    if (value <= 50) {
      return {
        level: "Good",
        workoutType: "outdoor",
        guidance: "Air quality is good for outdoor sessions."
      };
    }
    if (value <= 100) {
      return {
        level: "Moderate",
        workoutType: "outdoor",
        guidance: "Outdoor training is usually fine; sensitive groups should monitor symptoms."
      };
    }
    if (value <= 150) {
      return {
        level: "Unhealthy for sensitive groups",
        workoutType: "indoor",
        guidance: "Reduce outdoor intensity, especially for cardio-heavy sessions."
      };
    }
    if (value <= 200) {
      return {
        level: "Unhealthy",
        workoutType: "indoor",
        guidance: "Indoor sessions are recommended today."
      };
    }
    if (value <= 300) {
      return {
        level: "Very unhealthy",
        workoutType: "indoor",
        guidance: "Avoid outdoor exertion and prioritize indoor training."
      };
    }
    return {
      level: "Hazardous",
      workoutType: "indoor",
      guidance: "Avoid outdoor training."
    };
  };

  /** @param {unknown} value */
  const normalizePlainText = (value, maxLen = 500) => {
    if (typeof value !== "string") return "";
    const stripped = value
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return stripped.slice(0, maxLen);
  };

  /**
   * @param {unknown} input
   * @param {number} min
   * @param {number} max
   */
  const parseMultiNumberQuery = (input, min, max, maxItems = 8) => {
    if (input === undefined || input === null || input === "") return [];
    const list = Array.isArray(input) ? input : String(input).split(",");
    const values = [];
    for (const raw of list) {
      const num = toNullableNumber(String(raw).trim(), min, max);
      if (num === null) continue;
      values.push(Math.trunc(num));
      if (values.length >= maxItems) break;
    }
    return values;
  };

  /**
   * @param {string} endpoint
   * @param {{ query?: Record<string, unknown> }} [options]
   */
  const wgerRequest = async (endpoint, options = {}) => {
    const query = options?.query || {};
    const cacheKey = buildExternalCacheKey("wger", {
      baseUrl: wgerBaseUrl,
      endpoint,
      query
    });
    return readThroughExternalCache({
      serviceName: "wger",
      cacheKey,
      ttlSec: wgerCacheTtlSec,
      requestFn: async () =>
        runExternalRequestWithRetry("wger", async () => {
          if (typeof fetch !== "function") {
            /** @type {StatusError} */
            const err = new Error("This Node runtime does not support fetch.");
            err.status = 500;
            throw err;
          }

          // Build the URL. Absent query values are left off, and an array value
          // becomes the same parameter repeated once per item.
          const base = wgerBaseUrl.replace(/\/+$/, "");
          const path = String(endpoint || "").replace(/^\/+/, "");
          const url = new URL(`${base}/${path}`);

          for (const [key, value] of Object.entries(query || {})) {
            if (value === undefined || value === null || value === "") continue;
            if (Array.isArray(value)) {
              for (const item of value) {
                if (item === undefined || item === null || item === "") continue;
                url.searchParams.append(key, String(item));
              }
              continue;
            }
            url.searchParams.set(key, String(value));
          }

          // Fetch, aborting at the timeout, with the API token when one is set.
          // An upstream 4xx keeps its status and its own message; a 5xx becomes
          // 502 and a timeout 504.
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), wgerTimeoutMs);
          try {
            const response = await fetch(url, {
              headers: wgerApiToken ? { Authorization: `Token ${wgerApiToken}` } : undefined,
              signal: controller.signal
            });
            const data = /** @type {UpstreamBody} */ (await response.json().catch(() => ({})));
            if (!response.ok) {
              const message = cleanText(
                data?.detail || data?.reason || data?.message || "Wger request failed.",
                220
              );
              /** @type {StatusError} */
              const err = new Error(message);
              err.status = response.status >= 500 ? 502 : response.status;
              throw err;
            }
            return data;
          } catch (err) {
            if (/** @type {Thrown} */ (err)?.name === "AbortError") {
              /** @type {StatusError} */
              const timeoutErr = new Error("Wger request timed out.");
              timeoutErr.status = 504;
              throw timeoutErr;
            }
            throw err;
          } finally {
            clearTimeout(timeout);
          }
        })
    });
  };

  /**
   * @param {string} endpoint
   * @param {Record<string, unknown>} [query]
   */
  const mealDbRequest = async (endpoint, query = {}) => {
    const cacheKey = buildExternalCacheKey("mealDb", {
      baseUrl: mealDbBaseUrl,
      endpoint,
      query
    });
    return readThroughExternalCache({
      serviceName: "mealDb",
      cacheKey,
      ttlSec: mealDbCacheTtlSec,
      requestFn: async () =>
        runExternalRequestWithRetry("mealDb", async () => {
          if (typeof fetch !== "function") {
            /** @type {StatusError} */
            const err = new Error("This Node runtime does not support fetch.");
            err.status = 500;
            throw err;
          }

          const base = mealDbBaseUrl.replace(/\/+$/, "");
          const path = String(endpoint || "").replace(/^\/+/, "");
          const url = new URL(`${base}/${path}`);
          for (const [key, value] of Object.entries(query || {})) {
            if (value === undefined || value === null || value === "") continue;
            url.searchParams.set(key, String(value));
          }

          // Fetch, aborting at the timeout. A body that is not JSON reads as {},
          // so its error falls back to the fixed message. An upstream 4xx keeps
          // its status; a 5xx becomes 502 and a timeout 504.
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), mealDbTimeoutMs);
          try {
            const response = await fetch(url, { signal: controller.signal });
            const rawBody = await response.text();
            /** @type {UpstreamBody} */
            let data = {};
            try {
              data = rawBody ? JSON.parse(rawBody) : {};
            } catch {
              data = {};
            }

            if (!response.ok) {
              /** @type {StatusError} */
              const err = new Error(
                cleanText(
                  data?.message || data?.detail || data?.error || "MealDB request failed.",
                  220
                )
              );
              err.status = response.status >= 500 ? 502 : response.status;
              throw err;
            }

            return data;
          } catch (err) {
            if (/** @type {Thrown} */ (err)?.name === "AbortError") {
              /** @type {StatusError} */
              const timeoutErr = new Error("MealDB request timed out.");
              timeoutErr.status = 504;
              throw timeoutErr;
            }
            throw err;
          } finally {
            clearTimeout(timeout);
          }
        })
    });
  };

  /** @param {MealDbMeal | null} [meal] */
  const mapMealDbIngredients = (meal = {}) => {
    /** @type {string[]} */
    const ingredients = [];
    for (let i = 1; i <= 20; i += 1) {
      const ingredient = cleanText(meal?.[`strIngredient${i}`], 100);
      if (!ingredient) continue;
      const measure = cleanText(meal?.[`strMeasure${i}`], 80);
      ingredients.push(cleanText(`${measure ? `${measure} ` : ""}${ingredient}`, 140));
    }
    return ingredients;
  };

  /** @param {MealDbMeal | null} [meal] */
  const mapMealDbMeal = (meal = {}) => {
    // Rendered as links, so only http and https are kept.
    const source = cleanHttpUrl(meal?.strSource, 320);
    const youtube = cleanHttpUrl(meal?.strYoutube, 320);
    const instructions = normalizePlainText(meal?.strInstructions || "", 2200);
    const category = cleanText(meal?.strCategory, 80);
    const area = cleanText(meal?.strArea, 80);
    const metaLine = [category, area].filter(Boolean).join(" | ");
    const blurb = cleanText(
      instructions.slice(0, 180) || metaLine || "Recipe from TheMealDB.",
      260
    );
    /** @type {Array<{ label: string, url: string }>} */
    const recipes = [];
    if (source) recipes.push({ label: "Source", url: source });
    if (youtube) recipes.push({ label: "YouTube", url: youtube });

    return {
      id: cleanText(meal?.idMeal, 40) ? `mealdb-${cleanText(meal?.idMeal, 40)}` : "",
      sourceId: cleanText(meal?.idMeal, 40),
      title: cleanText(meal?.strMeal, 180),
      image: cleanText(meal?.strMealThumb, 320),
      blurb,
      calories: null,
      category,
      area,
      instructions,
      ingredients: mapMealDbIngredients(meal),
      recipes,
      source: "mealdb"
    };
  };

  /**
   * @param {WgerTranslation[] | undefined} translations
   * @param {number} preferredLanguage
   */
  const pickWgerTranslation = (translations, preferredLanguage) => {
    const list = Array.isArray(translations) ? translations : [];
    if (!list.length) return null;

    const exact = list.find(
      (item) => Number(item?.language) === Number(preferredLanguage) && cleanText(item?.name, 200)
    );
    if (exact) return exact;

    const english = list.find((item) => Number(item?.language) === 2 && cleanText(item?.name, 200));
    if (english) return english;

    return list.find((item) => cleanText(item?.name, 200)) || list[0] || null;
  };

  /** @param {WgerExercise | null | undefined} exercise */
  const mapWgerExercise = (exercise, preferredLanguage = wgerDefaultLanguage) => {
    // The name and description come from one translation: the requested
    // language, else English, else the first with a name, else the first.
    const translation = pickWgerTranslation(exercise?.translations, preferredLanguage);
    const images = (Array.isArray(exercise?.images) ? exercise.images : [])
      .map((item) => ({
        id: item?.id ?? null,
        url: cleanText(item?.image || item?.url, 240),
        isMain: Boolean(item?.is_main || item?.isMain)
      }))
      .filter((item) => item.url);
    const videos = (Array.isArray(exercise?.videos) ? exercise.videos : [])
      .map((item) => ({
        id: item?.id ?? null,
        url: cleanText(item?.video || item?.url, 240)
      }))
      .filter((item) => item.url);

    return {
      id: exercise?.id ?? null,
      uuid: cleanText(exercise?.uuid, 80),
      name: cleanText(translation?.name, 180),
      description: normalizePlainText(translation?.description || "", 2200),
      language: toFiniteNumber(translation?.language),
      // The category, muscles and equipment may each arrive as an object or as
      // a bare id.
      category: {
        id: exercise?.category?.id ?? toFiniteNumber(exercise?.category),
        name: cleanText(exercise?.category?.name, 120)
      },
      muscles: (Array.isArray(exercise?.muscles) ? exercise.muscles : []).map((item) => ({
        id: item?.id ?? toFiniteNumber(item),
        name: cleanText(item?.name_en || item?.name, 120)
      })),
      secondaryMuscles: (Array.isArray(exercise?.muscles_secondary)
        ? exercise.muscles_secondary
        : []
      ).map((item) => ({
        id: item?.id ?? toFiniteNumber(item),
        name: cleanText(item?.name_en || item?.name, 120)
      })),
      equipment: (Array.isArray(exercise?.equipment) ? exercise.equipment : []).map((item) => ({
        id: item?.id ?? toFiniteNumber(item),
        name: cleanText(item?.name, 120)
      })),
      images,
      videos
    };
  };

  return {
    toFiniteNumber,
    weatherCodeToText,
    isSevereWeatherCode,
    isOutdoorFriendlyNow,
    buildWorkoutRecommendation,
    fetchOpenMeteo,
    openAqRequest,
    openAqParameterLabel,
    extractOpenAqMeasurement,
    pm25ToUsAqi,
    pm25NowCast,
    nowCastHoursQuery,
    rankFreshPm25Stations,
    isFreshReading,
    openAqResultsTruncated,
    projectOpenAqStations,
    openAqReturnedCount,
    isPm25Code,
    aqiBand,
    normalizePlainText,
    parseMultiNumberQuery,
    wgerRequest,
    mealDbRequest,
    mapMealDbMeal,
    mapWgerExercise
  };
};
