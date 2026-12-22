/**
 * Startup preflight for the process environment: index.js runs validateEnv
 * (outside the test suites) before its own module-scope reads of process.env,
 * and exits on any error. Imported modules such as prisma.js read it earlier.
 */
import { parseSubscriptionId } from "../integrations/stravaConfig.js";
import { parseTokenKey } from "../integrations/tokenCipher.js";

// Every min/max here is meant to match what the corresponding reader in
// index.js / sessionService.js / generateRoutes.js actually accepts, not just
// what sounds reasonable in isolation -- a floor the reader silently discards
// (falling back to its default) is worse than no floor: it tells the operator
// their setting took effect when it did not. Check the call site before
// changing a bound. For the same reason every value must be a whole number:
// toPositiveInt and parseRedisPort replace anything else with their default.
// WGER_DEFAULT_LANGUAGE's reader would take a fraction, but a language id is
// a whole number. ARGON2_TIME_COST and ARGON2_MEMORY_COST carry floors stricter than
// toPositiveInt's. They are this app's floors, not limits argon2 enforces (the
// library accepts lower costs), so lowering one is a security decision, not a
// compatibility one.
const NUMERIC_VARS = [
  { name: "PORT", min: 1, max: 65535 },
  { name: "SHUTDOWN_TIMEOUT_MS", min: 1 },
  { name: "REDIS_CONNECT_TIMEOUT_MS", min: 1 },
  { name: "REDIS_PORT", min: 1, max: 65535 },
  { name: "API_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "API_RATE_LIMIT_MAX", min: 1 },
  { name: "AUTH_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "AUTH_RATE_LIMIT_MAX", min: 1 },
  { name: "LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "LOGIN_EMAIL_RATE_LIMIT_MAX", min: 1 },
  { name: "SIGNUP_EXISTING_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "SIGNUP_EXISTING_RATE_LIMIT_MAX", min: 1 },
  { name: "CREDENTIAL_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "CREDENTIAL_RATE_LIMIT_MAX", min: 1 },
  { name: "CREDENTIAL_ACCOUNT_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX", min: 1 },
  { name: "GENERATE_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "GENERATE_RATE_LIMIT_MAX", min: 1 },
  { name: "ANON_GENERATE_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "ANON_GENERATE_RATE_LIMIT_MAX", min: 1 },
  { name: "GENERATE_DAILY_LIMIT", min: 1 },
  { name: "WRITE_ACCOUNT_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "WRITE_ACCOUNT_RATE_LIMIT_MAX", min: 1 },
  { name: "WRITE_IP_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "WRITE_IP_RATE_LIMIT_MAX", min: 1 },
  { name: "UPSTREAM_IP_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "UPSTREAM_IP_RATE_LIMIT_MAX", min: 1 },
  { name: "SPA_RATE_LIMIT_WINDOW_MS", min: 1000 },
  { name: "SPA_RATE_LIMIT_MAX", min: 1 },
  { name: "ARGON2_TIME_COST", min: 2 },
  { name: "ARGON2_MEMORY_COST", min: 1024 },
  { name: "ARGON2_PARALLELISM", min: 1 },
  { name: "ARGON2_HASH_LENGTH", min: 4 },
  { name: "DASHBOARD_COLLECTION_DEFAULT_LIMIT", min: 1 },
  { name: "DASHBOARD_COLLECTION_MAX_LIMIT", min: 1 },
  { name: "EXTERNAL_API_RETRIES", min: 1 },
  { name: "EXTERNAL_API_RETRY_BASE_DELAY_MS", min: 1 },
  { name: "EXTERNAL_CACHE_MAX_ENTRIES", min: 1 },
  { name: "EXTERNAL_CACHE_STALE_TTL_SEC", min: 1 },
  { name: "OPEN_METEO_CACHE_TTL_SEC", min: 1 },
  { name: "OPENAQ_CACHE_TTL_SEC", min: 1 },
  { name: "WGER_CACHE_TTL_SEC", min: 1 },
  { name: "MEALDB_CACHE_TTL_SEC", min: 1 },
  { name: "WGER_DEFAULT_LANGUAGE", min: 1, max: 100 },
  { name: "SENTRY_SHUTDOWN_TIMEOUT_MS", min: 1 },
  { name: "GEMINI_MAX_OUTPUT_TOKENS", min: 1 },
  { name: "GEMINI_TIMEOUT_MS", min: 1 }
];

// Only HTTP endpoints are parsed. Postgres and Redis connection strings are
// checked for presence alone -- passwords routinely contain characters that
// make new URL() throw on a perfectly valid DSN.
const URL_VARS = [
  "OPEN_METEO_BASE_URL",
  "OPENAQ_BASE_URL",
  "WGER_BASE_URL",
  "MEALDB_BASE_URL",
  "STRAVA_BASE_URL"
];

// Strava runs on all three or none (readStravaConfig): a server given only some
// would show Connect and then fail every exchange.
const STRAVA_REQUIRED = ["STRAVA_CLIENT_ID", "STRAVA_CLIENT_SECRET", "STRAVA_TOKEN_KEY"];

/** @param {unknown} value */
const isBlank = (value) => value === undefined || value === null || String(value).trim() === "";

/**
 * Checks `env` and returns one message per problem, or [] when there is none.
 *
 * This validates and reports; it does NOT capture or freeze values. Callers keep
 * reading process.env live, because index.test.js mutates GEMINI_API_KEY at
 * runtime and generateRoutes.js reads it per request.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export const validateEnv = (env = {}) => {
  const errors = [];

  if (isBlank(env.DATABASE_URL) && isBlank(env.POSTGRES_URL)) {
    errors.push("DATABASE_URL (or POSTGRES_URL) is required.");
  }

  // Optional settings, checked only when set: numbers against their bounds,
  // then the URLs, then the Sentry sample rate.
  for (const { name, min, max } of NUMERIC_VARS) {
    if (isBlank(env[name])) continue;
    const value = Number(env[name]);
    if (!Number.isFinite(value)) {
      errors.push(`${name} must be a number (received "${env[name]}").`);
      continue;
    }
    if (!Number.isInteger(value)) {
      errors.push(`${name} must be a whole number (received ${value}).`);
      continue;
    }
    if (min !== undefined && value < min) {
      errors.push(`${name} must be >= ${min} (received ${value}).`);
    }
    if (max !== undefined && value > max) {
      errors.push(`${name} must be <= ${max} (received ${value}).`);
    }
  }

  for (const name of URL_VARS) {
    if (isBlank(env[name])) continue;
    try {
      new URL(String(env[name]).trim());
    } catch {
      errors.push(`${name} must be a valid URL (received "${env[name]}").`);
    }
  }

  if (!isBlank(env.SENTRY_TRACES_SAMPLE_RATE)) {
    const rate = Number(env.SENTRY_TRACES_SAMPLE_RATE);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      errors.push(
        `SENTRY_TRACES_SAMPLE_RATE must be between 0 and 1 (received "${env.SENTRY_TRACES_SAMPLE_RATE}").`
      );
    }
  }

  // Strava: the three together, a key the cipher can use, a subscription id the
  // reader keeps, and the E2E fake's base URL never in production.
  const stravaSet = STRAVA_REQUIRED.filter((name) => !isBlank(env[name]));
  if (stravaSet.length && stravaSet.length < STRAVA_REQUIRED.length) {
    errors.push(
      "STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET and STRAVA_TOKEN_KEY must be set together."
    );
  } else if (stravaSet.length && !parseTokenKey(env.STRAVA_TOKEN_KEY)) {
    errors.push("STRAVA_TOKEN_KEY must be 32 bytes in base64.");
  }
  const subscription = env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
  if (!isBlank(subscription) && parseSubscriptionId(subscription) === null) {
    errors.push(
      `STRAVA_WEBHOOK_SUBSCRIPTION_ID must be a whole number above 0 (received "${subscription}").`
    );
  }
  if (!isBlank(env.STRAVA_BASE_URL) && env.NODE_ENV === "production") {
    errors.push("STRAVA_BASE_URL is for tests and cannot be set in production.");
  }

  return errors;
};
