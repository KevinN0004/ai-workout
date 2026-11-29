/**
 * The dashboard and the weather and air-quality readings: loading each, caching
 * them per account, and keeping a stale response from overwriting a newer one.
 * Called once, by App.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { readJsonCache, writeJsonCache } from "../cache";
import { fetchWithTimeout } from "../network";
import { fromBodyWeightLb, getPreferredMeasurementSystem } from "../units";

// The coordinates go to the server as query parameters, which request logs and
// proxies keep, so no more precision leaves the browser than the readings use.
// Two decimal places is about 1.1 km: Open-Meteo answers the rounded point from
// the same forecast grid cell, with temperatures moved only by its elevation
// adjustment (a tenth of a degree), and the shift is a small fraction of the
// radius the air-quality route searches for a station.
/** @param {number} value */
const roundCoordinate = (value) => Math.round(value * 100) / 100;

/** @typedef {import("../dashboard.js").Dashboard} Dashboard */
/** @typedef {import("../../../../server/src/services/http/errorResponseService.js").ErrorBody} ErrorBody */
/**
 * @template T
 * @typedef {import("../network.js").Wire<T>} Wire
 */
/** @typedef {import("../../../../server/src/routes/external/registerWeatherRoutes.js").WeatherRecommendationResponse} WeatherRecommendationResponse */
/** @typedef {import("../../../../server/src/routes/external/registerAirQualityRoutes.js").AirQualityResponse} AirQualityResponse */
/** @typedef {import("../../../../server/src/routes/dashboard/registerDashboardReadRoutes.js").DashboardResponse} DashboardResponse */
/** @typedef {(form: import("../requestBodies.js").GoalsForm) => void} SetGoalForm */

// A target weight the user never saved fills the form blank, not with a
// default: the server leaves a blank target unset, so saving only the calories
// cannot save a target with them.
/**
 * @param {Dashboard | null | undefined} dashboardValue
 * @param {SetGoalForm} setGoalForm
 */
const applyGoalFormFromDashboard = (dashboardValue, setGoalForm) => {
  if (!dashboardValue?.goals) return;
  // The target is stored in pounds and the form holds the region's unit.
  const targetWeight = fromBodyWeightLb(
    dashboardValue.goals.targetWeight,
    getPreferredMeasurementSystem()
  );
  setGoalForm({
    targetWeight: targetWeight === null ? "" : String(targetWeight),
    targetCalories: String(dashboardValue.goals.targetCalories || 2200),
    weeklyWorkouts: String(dashboardValue.goals.weeklyWorkouts || 3)
  });
};

/**
 * @typedef {object} DashboardDataOptions
 * @property {import("../cache.js").CacheUser} user
 * @property {boolean} isDashboardRoute
 * @property {boolean} shouldLoadAmbientData
 * @property {string} dashboardCacheKey
 * @property {string} weatherCacheKey
 * @property {string} airCacheKey
 * @property {SetGoalForm} setGoalForm
 */

/**
 * Owns the dashboard, weather and air-quality state, each with its loading flag
 * and error; the weather and air errors also carry their kind (`"location"`
 * when the browser gave no position, `"lookup"` when the request failed). Also
 * `dashboardPagination`, the collection totals the last
 * dashboard load carried (null until one does), for the Logs view. It returns
 * them with `setDashboard` and `setDashError` for the
 * handlers that write, the two location-based loaders, `reloadDashboard`, which
 * fetches the dashboard again after a change made elsewhere (a Strava sync), and
 * `clearDashboardDataState` for logout and account deletion. Expects from App
 * the three cache keys (empty while signed out), `isDashboardRoute`,
 * `shouldLoadAmbientData` (true on the summary view) and `setGoalForm`, which
 * each dashboard it loads, cached or fetched, seeds the goals form through.
 * @param {DashboardDataOptions} options
 */
export default function useDashboardData({
  user,
  isDashboardRoute,
  shouldLoadAmbientData,
  dashboardCacheKey,
  weatherCacheKey,
  airCacheKey,
  setGoalForm
}) {
  // ---- State and refs -------------------------------------------------------
  // The dashboard, its pagination and the two readings, as the server answers them.
  const [dashboard, setDashboard] = useState(/** @type {Dashboard | null} */ (null));
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState("");
  const [dashboardPagination, setDashboardPagination] = useState(
    /** @type {import("../dashboard.js").DashboardPagination | null} */ (null)
  );
  // Raised by reloadDashboard; the load effect depends on it, so it runs again.
  const [reloadCount, setReloadCount] = useState(0);
  const [weatherData, setWeatherData] = useState(
    /** @type {Wire<WeatherRecommendationResponse> | null} */ (null)
  );
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  // "location" when the browser gave no position, so nothing was requested;
  // "lookup" when the request failed. Empty while there is no error.
  const [weatherErrorKind, setWeatherErrorKind] = useState("");
  const [weatherLastUpdatedAt, setWeatherLastUpdatedAt] = useState(
    /** @type {number | null} */ (null)
  );
  const [airQualityData, setAirQualityData] = useState(
    /** @type {Wire<AirQualityResponse> | null} */ (null)
  );
  const [airQualityLoading, setAirQualityLoading] = useState(false);
  const [airQualityError, setAirQualityError] = useState("");
  // The same two kinds as weatherErrorKind, for the air-quality load.
  const [airQualityErrorKind, setAirQualityErrorKind] = useState("");
  const [airQualityLastUpdatedAt, setAirQualityLastUpdatedAt] = useState(
    /** @type {number | null} */ (null)
  );

  const weatherDataRef = useRef(/** @type {Wire<WeatherRecommendationResponse> | null} */ (null));
  const airQualityDataRef = useRef(/** @type {Wire<AirQualityResponse> | null} */ (null));
  const dashboardRequestRef = useRef(0);
  // The dashboards read back from the cache, which the write-through below
  // leaves alone so the cache keeps the time the server's copy arrived.
  const restoredDashboardsRef = useRef(new WeakSet());
  const weatherRequestRef = useRef(0);
  const airRequestRef = useRef(0);
  const hasAutoLoadedEnvironmentRef = useRef(false);

  // ---- Weather and air quality ----------------------------------------------

  // Mirrored into a ref, so the weather loader's error path and the auto-load
  // below can read the latest reading without depending on it.
  useEffect(() => {
    weatherDataRef.current = weatherData;
  }, [weatherData]);

  // The same mirror for air quality, read by loadAirQuality's error path and
  // by the auto-load.
  useEffect(() => {
    airQualityDataRef.current = airQualityData;
  }, [airQualityData]);

  const getCurrentCoordinates = useCallback(async () => {
    if (!navigator?.geolocation) {
      // The code lets loadAirQuality name this failure rather than a lookup's.
      const err = /** @type {Error & { code?: string }} */ (
        new Error("Location is not available in this browser.")
      );
      err.code = "GEO_NOT_AVAILABLE";
      throw err;
    }
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 1000 * 60 * 10
      });
    });
    const latitude = Number(position?.coords?.latitude);
    const longitude = Number(position?.coords?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error("Unable to determine location coordinates.");
    }
    return { latitude: roundCoordinate(latitude), longitude: roundCoordinate(longitude) };
  }, []);

  const loadWeatherRecommendation = useCallback(async () => {
    // Only the latest call may write state; an older call's result is dropped.
    const requestId = weatherRequestRef.current + 1;
    weatherRequestRef.current = requestId;
    setWeatherLoading(true);
    setWeatherError("");
    setWeatherErrorKind("");
    // Set once a position is in hand: a failure before it is the browser's,
    // after it the request's.
    let located = false;
    try {
      // Locate the visitor, fetch for that spot, and cache the reading with
      // the time it arrived.
      const { latitude, longitude } = await getCurrentCoordinates();
      located = true;
      const query = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude)
      });
      const res = await fetchWithTimeout(
        `/api/weather/recommendation?${query.toString()}`,
        { credentials: "include" },
        12000
      );
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to load weather recommendation.");
      }
      const data = /** @type {Wire<WeatherRecommendationResponse>} */ (await res.json());
      if (weatherRequestRef.current !== requestId) return;
      setWeatherData(data || null);
      const now = Date.now();
      setWeatherLastUpdatedAt(now);
      writeJsonCache(weatherCacheKey, {
        data: data || null,
        updatedAt: now
      });
    } catch (/** @type {any} */ err) {
      // `err` is a GeolocationPositionError, with a numeric code;
      // getCurrentCoordinates' GEO_NOT_AVAILABLE Error; or an Error from the
      // request. It is typed any: a catch variable takes no narrower type.
      if (weatherRequestRef.current !== requestId) return;
      setWeatherErrorKind(located ? "lookup" : "location");
      // A numeric code is a GeolocationPositionError. Every other failure,
      // GEO_NOT_AVAILABLE included (loadAirQuality reports that one by name),
      // says the last reading is still showing, when there is one.
      if (typeof err?.code === "number") {
        if (err.code === 1) {
          setWeatherError("Location permission was denied.");
        } else if (err.code === 2) {
          setWeatherError("Location information is unavailable.");
        } else if (err.code === 3) {
          setWeatherError("Location request timed out.");
        } else {
          setWeatherError("Unable to access location.");
        }
      } else {
        setWeatherError(
          weatherDataRef.current
            ? "Unable to refresh weather. Showing the last update."
            : err?.message || "Unable to load weather recommendation."
        );
      }
    } finally {
      // Guarded rather than early-returned: a `return` inside `finally`
      // overrides any in-flight throw or return from the try/catch above.
      if (weatherRequestRef.current === requestId) setWeatherLoading(false);
    }
  }, [getCurrentCoordinates, weatherCacheKey]);

  const loadAirQuality = useCallback(async () => {
    // Only the latest call may write state; an older call's result is dropped.
    const requestId = airRequestRef.current + 1;
    airRequestRef.current = requestId;
    setAirQualityLoading(true);
    setAirQualityError("");
    setAirQualityErrorKind("");
    // Set once a position is in hand, as in the weather loader.
    let located = false;
    try {
      // Locate the visitor, fetch for that spot, and cache the reading with
      // the time it arrived.
      const { latitude, longitude } = await getCurrentCoordinates();
      located = true;
      const query = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude)
      });
      const res = await fetchWithTimeout(
        `/api/air-quality/current?${query.toString()}`,
        { credentials: "include" },
        12000
      );
      if (!res.ok) {
        const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
        throw new Error(payload?.error || "Unable to load air quality.");
      }
      const data = /** @type {Wire<AirQualityResponse>} */ (await res.json());
      if (airRequestRef.current !== requestId) return;
      setAirQualityData(data || null);
      const now = Date.now();
      setAirQualityLastUpdatedAt(now);
      writeJsonCache(airCacheKey, {
        data: data || null,
        updatedAt: now
      });
    } catch (/** @type {any} */ err) {
      // `err` is one of the three the weather loader's can be, typed any too.
      if (airRequestRef.current !== requestId) return;
      setAirQualityErrorKind(located ? "lookup" : "location");
      // A numeric code is a GeolocationPositionError, and GEO_NOT_AVAILABLE is
      // getCurrentCoordinates' own. No failure clears the last reading; only the
      // last branch says it is still showing, when there is one.
      if (typeof err?.code === "number") {
        if (err.code === 1) {
          setAirQualityError("Location permission was denied.");
        } else if (err.code === 2) {
          setAirQualityError("Location information is unavailable.");
        } else if (err.code === 3) {
          setAirQualityError("Location request timed out.");
        } else {
          setAirQualityError("Unable to access location.");
        }
      } else if (err?.code === "GEO_NOT_AVAILABLE") {
        setAirQualityError(err.message);
      } else {
        setAirQualityError(
          airQualityDataRef.current
            ? "Unable to refresh air quality. Showing the last update."
            : err?.message || "Unable to load air quality."
        );
      }
    } finally {
      // Guarded, not early-returned, as in the weather loader's finally.
      if (airRequestRef.current === requestId) setAirQualityLoading(false);
    }
  }, [airCacheKey, getCurrentCoordinates]);

  // ---- Caches ---------------------------------------------------------------

  // The cached dashboard fills in as soon as there is a user, on any route and
  // before any request, without replacing a dashboard already in state; the
  // goals form is reseeded from the cache either way. It re-runs whenever
  // `user` is replaced, a profile save included.
  useEffect(() => {
    if (!user || !dashboardCacheKey) return;
    const cached = readJsonCache(dashboardCacheKey);
    const cachedDashboard = cached?.dashboard;
    if (!cachedDashboard) return;
    restoredDashboardsRef.current.add(cachedDashboard);
    setDashboard((/** @type {Dashboard | null} */ current) => current || cachedDashboard);
    applyGoalFormFromDashboard(cachedDashboard, setGoalForm);
  }, [dashboardCacheKey, setGoalForm, user]);

  // The cached weather and the time it arrived fill in the same way, so the card
  // has something to show before a fresh reading, or in place of one when the
  // auto-load below skips it.
  useEffect(() => {
    if (!user || !weatherCacheKey) return;
    const cached = readJsonCache(weatherCacheKey);
    if (!cached?.data) return;
    setWeatherData((/** @type {any} */ current) => current || cached.data);
    if (cached.updatedAt) {
      setWeatherLastUpdatedAt((current) => current || cached.updatedAt);
    }
  }, [user, weatherCacheKey]);

  // Air quality gets the same head start from its own cache entry.
  useEffect(() => {
    if (!user || !airCacheKey) return;
    const cached = readJsonCache(airCacheKey);
    if (!cached?.data) return;
    setAirQualityData((/** @type {any} */ current) => current || cached.data);
    if (cached.updatedAt) {
      setAirQualityLastUpdatedAt((current) => current || cached.updatedAt);
    }
  }, [airCacheKey, user]);

  // Every new dashboard is written through to the cache. A cleared one (logout)
  // is not, which is what keeps the cache for the same account's return, and
  // neither is one read back from the cache: its updatedAt is the age App's
  // offline notice reports, and a restored copy is not new.
  useEffect(() => {
    if (!dashboardCacheKey || !dashboard || restoredDashboardsRef.current.has(dashboard)) return;
    writeJsonCache(dashboardCacheKey, {
      dashboard,
      updatedAt: Date.now()
    });
  }, [dashboard, dashboardCacheKey]);

  // ---- Dashboard load -------------------------------------------------------

  // Fetches the dashboard when a signed-in visitor enters the dashboard routes,
  // or `user` is replaced while there, or reloadDashboard is called. Moving
  // between dashboard views does not refetch: isDashboardRoute stays true.
  useEffect(() => {
    if (!isDashboardRoute || !user || !dashboardCacheKey) return;
    // Each run takes a new request id. A response to an older run, or one that
    // lands after this run's cleanup, is dropped.
    const requestId = dashboardRequestRef.current + 1;
    dashboardRequestRef.current = requestId;
    let cancelled = false;
    const loadDashboard = async () => {
      // The cached copy first, so a slow or failed request still shows data.
      const cachedDashboard = readJsonCache(dashboardCacheKey)?.dashboard || null;
      const hasCachedFallback = Boolean(cachedDashboard);
      if (cachedDashboard) {
        restoredDashboardsRef.current.add(cachedDashboard);
        setDashboard((/** @type {Dashboard | null} */ current) => current || cachedDashboard);
        applyGoalFormFromDashboard(cachedDashboard, setGoalForm);
      }

      // Then the server's copy replaces it. On failure the cached copy stays on
      // screen, and the error says so.
      setDashLoading(true);
      setDashError("");
      try {
        const res = await fetchWithTimeout("/api/dashboard", { credentials: "include" }, 12000);
        if (!res.ok) {
          const payload = /** @type {ErrorBody} */ (await res.json().catch(() => ({})));
          throw new Error(payload?.error || "Unable to load dashboard.");
        }
        const data = /** @type {Wire<DashboardResponse>} */ (await res.json());
        if (cancelled || dashboardRequestRef.current !== requestId) return;
        setDashboard(data.dashboard);
        setDashboardPagination(data.pagination || null);
        applyGoalFormFromDashboard(data.dashboard, setGoalForm);
        setDashError("");
      } catch (err) {
        if (cancelled || dashboardRequestRef.current !== requestId) return;
        // Everything the load throws is an Error: fetch's DOMException or
        // TypeError, a body that is not JSON, or the refusal thrown above.
        const message = /** @type {Error} */ (err)?.message || "Unable to load dashboard.";
        setDashError(
          hasCachedFallback ? "Unable to refresh dashboard right now. Showing saved data." : message
        );
      } finally {
        if (!cancelled && dashboardRequestRef.current === requestId) {
          setDashLoading(false);
        }
      }
    };
    loadDashboard();
    return () => {
      cancelled = true;
    };
  }, [dashboardCacheKey, isDashboardRoute, reloadCount, setGoalForm, user]);

  const reloadDashboard = useCallback(() => setReloadCount((count) => count + 1), []);

  // ---- One-time weather and air-quality load --------------------------------

  // Leaving the dashboard, or signing out, re-arms the one-time load below for
  // the next visit.
  useEffect(() => {
    if (isDashboardRoute && user) return;
    hasAutoLoadedEnvironmentRef.current = false;
  }, [isDashboardRoute, user]);

  // Loads weather and air quality once per dashboard visit, the first time the
  // summary view shows, skipping either one the refs already hold. A cached
  // reading set in this same commit is not in its ref yet, so opening /dashboard
  // or signing in still loads; one set a render earlier, as when a returning
  // visitor's session check on / or /auth redirects here, is skipped. The ref,
  // not the dependency list, is what keeps it to once.
  useEffect(() => {
    if (!isDashboardRoute || !user || !shouldLoadAmbientData) return;
    if (hasAutoLoadedEnvironmentRef.current) return;
    hasAutoLoadedEnvironmentRef.current = true;
    if (!weatherDataRef.current) {
      loadWeatherRecommendation();
    }
    if (!airQualityDataRef.current) {
      loadAirQuality();
    }
  }, [isDashboardRoute, loadAirQuality, loadWeatherRecommendation, shouldLoadAmbientData, user]);

  // ---- Resets ---------------------------------------------------------------

  // Off the dashboard, or signed out, nothing is loading: a load cut short by
  // the dashboard loader's cleanup never clears dashLoading itself.
  useEffect(() => {
    if (isDashboardRoute && user) return;
    setDashLoading(false);
  }, [isDashboardRoute, user]);

  const clearDashboardDataState = useCallback(() => {
    setDashboard(null);
    setDashLoading(false);
    setDashError("");
    setDashboardPagination(null);
    setWeatherData(null);
    setWeatherLoading(false);
    setWeatherError("");
    setWeatherErrorKind("");
    setWeatherLastUpdatedAt(null);
    setAirQualityData(null);
    setAirQualityLoading(false);
    setAirQualityError("");
    setAirQualityErrorKind("");
    setAirQualityLastUpdatedAt(null);
  }, []);

  return {
    dashboard,
    setDashboard,
    dashLoading,
    dashError,
    setDashError,
    dashboardPagination,
    weatherData,
    weatherLoading,
    weatherError,
    weatherErrorKind,
    weatherLastUpdatedAt,
    airQualityData,
    airQualityLoading,
    airQualityError,
    airQualityErrorKind,
    airQualityLastUpdatedAt,
    loadWeatherRecommendation,
    loadAirQuality,
    reloadDashboard,
    clearDashboardDataState
  };
}
