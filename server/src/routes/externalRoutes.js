/**
 * Groups the routes that serve third-party data, which live in routes/external/.
 * Called by registerApiRoutes.
 */
import { registerAirQualityRoutes } from "./external/registerAirQualityRoutes.js";
import { registerMealDbRoutes } from "./external/registerMealDbRoutes.js";
import { registerWeatherRoutes } from "./external/registerWeatherRoutes.js";
import { registerWgerRoutes } from "./external/registerWgerRoutes.js";

/**
 * Registers the weather, air-quality, wger and TheMealDB routes. index.js puts
 * a session check and an hourly per-IP limit ahead of all four, because the
 * upstream quotas they spend are the app's own. A failure the cache cannot cover with a stale copy goes one of two
 * ways: an outage (an upstream 5xx, a timeout, a missing OpenAQ key, or an
 * error with no status) answers 200 with a fallback payload, and an upstream
 * 4xx, such as a 429, is answered as that error.
 *
 * @param {import("express").Express} app
 * @param {Parameters<typeof registerWeatherRoutes>[1] & Parameters<typeof registerAirQualityRoutes>[1] & Parameters<typeof registerWgerRoutes>[1] & Parameters<typeof registerMealDbRoutes>[1]} deps
 *   What each of the four reads.
 */
export const registerExternalRoutes = (app, deps) => {
  registerWeatherRoutes(app, deps);
  registerAirQualityRoutes(app, deps);
  registerWgerRoutes(app, deps);
  registerMealDbRoutes(app, deps);
};
