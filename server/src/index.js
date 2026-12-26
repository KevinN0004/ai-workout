/**
 * The API server's bootstrap: reads the environment, builds the Express app and
 * wires every repository and service into the routes. Exports `app` for the
 * test suites; the guard at the bottom runs `startServer` only outside them.
 */
import { existsSync } from "fs";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { rateLimit } from "express-rate-limit";
import { createHash } from "crypto";
import pino from "pino";
import { closePostgres, connectPostgres, getPostgresStatus } from "./db/postgres.js";
import { connectPrisma, disconnectPrisma, prisma } from "./db/prisma.js";
import { createShutdownHandler } from "./shutdown.js";
import { createErrorHandler } from "./middleware/errorHandler.js";
import { createRequestContextMiddleware } from "./middleware/requestContext.js";
import { reviveRequestText, refuseNulInUrl } from "./middleware/requestText.js";
import { registerApiRoutes } from "./routes/registerApiRoutes.js";
import { registerStravaWebhook } from "./routes/integrations/registerStravaWebhook.js";
import { registerClientStatic, resolveClientDistPath } from "./staticClient.js";
import { createAuthUserService } from "./services/auth/authUserService.js";
import {
  accountDeleteBodySchema,
  caloriesBodySchema,
  generatePlanBodySchema,
  goalsBodySchema,
  loginBodySchema,
  mealLogBodySchema,
  passwordChangeBodySchema,
  profileBodySchema,
  progressMetricBodySchema,
  savedExerciseBodySchema,
  signupBodySchema,
  validateBody,
  workoutSessionBodySchema
} from "./services/http/apiSchemaService.js";
import { setErrorResponseTracker } from "./services/http/errorResponseService.js";
import { requestLogPath } from "./services/http/requestLogPath.js";
import { createExternalDataService } from "./services/external/externalDataService.js";
import { initErrorTracking } from "./services/platform/errorTrackingService.js";
import {
  createExternalApiLatencyRecorder,
  createMetrics
} from "./services/platform/metricsService.js";
import { createCorsPolicy, requestOrigin } from "./corsPolicy.js";
import { createHttpCacheService } from "./services/external/httpCacheService.js";
import { isUpstreamFailureStatus } from "./services/platform/platformHealthService.js";
import { createDashboardCollectionService } from "./services/dashboard/dashboardCollectionService.js";
import { createUserReadRepository } from "./repositories/userReadRepository.js";
import { createProgressMetricRepository } from "./repositories/progressMetricRepository.js";
import { createWorkoutSessionRepository } from "./repositories/workoutSessionRepository.js";
import { createMealLogRepository } from "./repositories/mealLogRepository.js";
import { createDashboardCollectionRepository } from "./repositories/dashboardCollectionRepository.js";
import { createSavedExerciseRepository } from "./repositories/savedExerciseRepository.js";
import { createProgressionDecisionRepository } from "./repositories/progressionDecisionRepository.js";
import { createUserRepository } from "./repositories/userRepository.js";
import { createGeneratedPlanRepository } from "./repositories/generatedPlanRepository.js";
import { createStravaConnectionRepository } from "./repositories/stravaConnectionRepository.js";
import { createStravaImportRepository } from "./repositories/stravaImportRepository.js";
import { readStravaConfig } from "./services/integrations/stravaConfig.js";
import { createStravaService } from "./services/integrations/stravaService.js";
import {
  buildDashboard,
  buildMealLogEntry,
  buildProfile,
  buildProgressMetricEntry,
  buildSavedExerciseEntry,
  buildWorkoutSessionEntry,
  cleanText,
  defaultDashboard,
  defaultGoals,
  defaultProfile,
  isCompleteSignupProfile,
  toCleanArray,
  toCleanNameArray,
  toNullableNumber,
  toPositiveInt
} from "./services/dashboard/dashboardDataBuildersService.js";
import {
  createSessionService,
  parseCookies,
  parseEnvBoolean,
  parseRedisPort
} from "./services/auth/sessionService.js";
import { validateEnv } from "./services/platform/envValidationService.js";
import { createRateLimitStore } from "./services/platform/rateLimitStore.js";
import { createReadGate } from "./services/platform/readGate.js";

// ---- Environment ------------------------------------------------------------
// quiet: dotenv 17+ prints "injected env (N) from .env" to stderr on every
// call, as an unstructured line beside pino's JSON. prisma.js, the migration
// script and vitest.setup.js pass it for the same reason.
dotenv.config({ quiet: true });

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  // Must run before any other module-scope code reads process.env below
  // (the pino logger, argon2 options, the port, and every base URL, rate limit
  // and cache TTL) -- a check that runs after those reads is not a preflight,
  // it is a report filed after the crash. Kept in its own guard so the suite,
  // which imports `app` from this module, never trips a fatal env check.
  const envErrors = validateEnv(process.env);
  if (envErrors.length > 0) {
    // process.stderr rather than the pino logger: the logger is not yet
    // constructed at this point, and even once it exists, LOG_LEVEL=silent
    // would swallow a logger.fatal here with no output at all.
    process.stderr.write(
      `Environment validation failed:\n${envErrors.map((line) => `  - ${line}`).join("\n")}\n`
    );
    process.exit(1);
  }
}

// ---- App, logging and metrics -----------------------------------------------
const app = express();
const port = process.env.PORT || 5000;
const serverBootAtMs = Date.now();
let postgresLastError = "";

/**
 * @param {unknown} value
 * @param {number} [maxLen]
 */
const toShortText = (value, maxLen = 160) =>
  typeof value === "string" ? value.trim().slice(0, maxLen) : "";

/** @param {unknown} value */
const parseCsvEnv = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const { corsOptionsDelegate, isEmpty: corsAllowlistIsEmpty } = createCorsPolicy(
  parseCsvEnv(process.env.CLIENT_ORIGIN || process.env.CLIENT_ORIGINS),
  { development: process.env.NODE_ENV !== "production" }
);
const logLevel = toShortText(process.env.LOG_LEVEL || "info", 20).toLowerCase() || "info";
const defaultRedactedLogPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers.x-csrf-token",
  // The /api/metrics token: a credential like the three headers above, so it is
  // redacted with them.
  "req.headers.x-metrics-token",
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "hash",
  "salt",
  "redisPassword",
  "token"
];
const redactedLogPaths = Array.from(
  new Set([...defaultRedactedLogPaths, ...parseCsvEnv(process.env.LOG_REDACT_PATHS)])
);
const logger = pino({
  level: logLevel,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: redactedLogPaths,
    censor: "[Redacted]"
  }
});

// info, not warn: an unset list is a supported production configuration.
if (corsAllowlistIsEmpty) {
  logger.info(
    { event: "cors_allowlist_missing" },
    "CLIENT_ORIGIN is not set. Allowing this server's own origin in production, and loopback origins outside it."
  );
}

const metrics = createMetrics();
/** @type {import("./services/platform/errorTrackingService.js").ErrorTracker} */
let errorTracker = {
  enabled: false,
  configured: false,
  captureException: () => {},
  flush: async () => {}
};

// ---- Request pipeline -------------------------------------------------------
// Render's proxy is the one hop in front of the app: requests reach it with a
// single X-Forwarded-For entry (read from the live service's logs). Trusting
// one hop makes req.ip, which keys every per-IP limit, the entry that proxy
// wrote, so an address a caller adds on the left is ignored.
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(
  createRequestContextMiddleware({
    metrics,
    logger,
    toShortText
  })
);

// The client reports to Sentry when it is built with VITE_SENTRY_DSN (see
// client/src/app/errorTracking.js). Render hands a service's variables to both
// the Docker build and this process, so the policy derives the one ingest
// origin from the same value instead of allowing every sentry.io host.
// connect-src is where an injected script would exfiltrate to; a wildcard
// would let it report into anyone's project. `.origin` also drops the key the
// DSN carries as userinfo. Anything that does not parse as http(s) adds
// nothing -- the client's SDK rejects the same value, so both sides stay off.
const sentryIngestOrigin = (() => {
  const dsn = process.env.VITE_SENTRY_DSN;
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
})();

// helmet does not set a Permissions-Policy. The app uses two of these
// features, the location for the dashboard's weather and the screen wake lock
// for in-gym mode, both for its own origin only; the rest are off. Every name
// here must be one Chromium knows on every platform: an unknown one makes it
// log an error, which e2e/deployable.spec.js fails on. `bluetooth` is left out
// for that reason, since Chromium on Linux does not know it.
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=(self)",
  "screen-wake-lock=(self)",
  "payment=()",
  "usb=()",
  "serial=()",
  "hid=()",
  "display-capture=()"
].join(", ");

app.use(
  helmet({
    // This process serves the SPA as well as the API, so the document needs to
    // be able to load its own bundle. `default-src 'none'` alone blocked the
    // script and the stylesheet and rendered a blank page.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'none'"],
        "script-src": ["'self'"],
        // The built CSS @imports Google Fonts, which then loads the font files
        // from fonts.gstatic.com.
        "style-src": ["'self'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
        // wger and placehold.co serve exercise imagery, themealdb the meal
        // thumbnails; blob:/data: are the PDF export path.
        "img-src": [
          "'self'",
          "data:",
          "blob:",
          "https://wger.de",
          "https://placehold.co",
          "https://www.themealdb.com"
        ],
        // The browser asks Open-Meteo for the weather itself (client/src/lib/weather.js).
        "connect-src": [
          "'self'",
          "https://api.open-meteo.com",
          ...(sentryIngestOrigin ? [sentryIngestOrigin] : [])
        ],
        // Session Replay compresses in a worker it starts from a blob: URL.
        // Only needed, so only allowed, when the client reports at all.
        ...(sentryIngestOrigin ? { "worker-src": ["'self'", "blob:"] } : {}),
        // The web app manifest (vite-plugin-pwa) is fetched under manifest-src,
        // which falls back to default-src 'none'.
        "manifest-src": ["'self'"],
        "frame-ancestors": ["'none'"],
        "base-uri": ["'self'"],
        "form-action": ["'self'"],
        "object-src": ["'none'"]
      }
    },
    // The SPA is served from its own origin, so the default same-origin CORP
    // would block it from reading these responses.
    crossOriginResourcePolicy: { policy: "cross-origin" },
    referrerPolicy: { policy: "no-referrer" },
    hsts:
      process.env.NODE_ENV === "production" ? { maxAge: 31536000, includeSubDomains: true } : false
  })
);
// Sets the permissions policy on every response, the SPA's pages included.
app.use((req, res, next) => {
  res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
  next();
});
// Keeps every /api answer, a limiter's or the CSRF check's included, out of the
// browser's HTTP cache, where an account's data would outlive its sign-out.
// The service worker caches no API answer, so nothing reads one from there.
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use(cors(corsOptionsDelegate));
// Postgres text cannot hold a NUL character, so one in the URL or a JSON body is
// refused here with a 400, ahead of every route, rather than failing in a query;
// a lone surrogate in a JSON string, which a json column refuses, becomes U+FFFD.
app.use(refuseNulInUrl);
app.use(express.json({ limit: "1mb", reviver: reviveRequestText }));

// ---- Configuration ----------------------------------------------------------
// Built only when a key is configured. The key is optional by design, and the
// SDK console.warns on every keyless construction, bypassing pino. With no
// client, /api/generate still builds the plan and writes its notes by rule.
const gemini = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;
// Session keys hold the token's SHA-256, never the token (sessionService.js).
const redisSessionKeyPrefix = "session:sha256:";
const csrfCookieName = "csrfToken";
const csrfHeaderName = "x-csrf-token";
const csrfUnsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// How long the server keeps a session: seven days with "Remember me", whose
// cookie lasts as long, and 12 hours without it, whose cookie ends with the
// browser session but can come back when a browser restores its tabs.
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const BROWSER_SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const cookieSecure = process.env.NODE_ENV === "production" ? "; Secure" : "";

const recordExternalApiLatency = createExternalApiLatencyRecorder({ metrics, cleanText });

const apiRateLimitWindowMs = toPositiveInt(process.env.API_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
const apiRateLimitMax = toPositiveInt(process.env.API_RATE_LIMIT_MAX, 300);
const authRateLimitWindowMs = toPositiveInt(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000);
const authRateLimitMax = toPositiveInt(process.env.AUTH_RATE_LIMIT_MAX, 25);
// Failed logins for one email, from any IP. The per-IP limit above cannot stop
// guesses at one account spread across many addresses; this can.
const loginEmailRateLimitWindowMs = toPositiveInt(
  process.env.LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS,
  15 * 60 * 1000
);
const loginEmailRateLimitMax = toPositiveInt(process.env.LOGIN_EMAIL_RATE_LIMIT_MAX, 10);
// Sign-ups one IP is told hit an existing email. Each such 409 reveals that an
// account exists, so this bounds how many emails one address can check.
const signupExistingRateLimitWindowMs = toPositiveInt(
  process.env.SIGNUP_EXISTING_RATE_LIMIT_WINDOW_MS,
  60 * 60 * 1000
);
const signupExistingRateLimitMax = toPositiveInt(process.env.SIGNUP_EXISTING_RATE_LIMIT_MAX, 5);
// Guards the two routes that re-verify a signed-in caller's own password.
// Those requests arrive with a valid session already in hand, so the shared
// login/signup budget above does not apply to them, and the global /api
// limiter alone is far too loose a bound on a per-guess argon2id verify.
const credentialRateLimitWindowMs = toPositiveInt(
  process.env.CREDENTIAL_RATE_LIMIT_WINDOW_MS,
  10 * 60 * 1000
);
const credentialRateLimitMax = toPositiveInt(process.env.CREDENTIAL_RATE_LIMIT_MAX, 10);
// Wrong passwords on those two routes for one account, from any IP. The per-IP
// limit above cannot stop a stolen session guessing from many addresses.
const credentialAccountRateLimitWindowMs = toPositiveInt(
  process.env.CREDENTIAL_ACCOUNT_RATE_LIMIT_WINDOW_MS,
  15 * 60 * 1000
);
const credentialAccountRateLimitMax = toPositiveInt(
  process.env.CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX,
  10
);
// Saves that add a row, per account and per IP, in a day. Each request's size is
// capped, but nothing else bounds how much one caller stores: a largest workout
// takes about 121 KiB on disk, so the /api limit alone lets one IP add over
// 3 GiB a day. The IP cap stops fresh sign-ups escaping the account cap.
const writeAccountRateLimitWindowMs = toPositiveInt(
  process.env.WRITE_ACCOUNT_RATE_LIMIT_WINDOW_MS,
  24 * 60 * 60 * 1000
);
const writeAccountRateLimitMax = toPositiveInt(process.env.WRITE_ACCOUNT_RATE_LIMIT_MAX, 200);
const writeIpRateLimitWindowMs = toPositiveInt(
  process.env.WRITE_IP_RATE_LIMIT_WINDOW_MS,
  24 * 60 * 60 * 1000
);
const writeIpRateLimitMax = toPositiveInt(process.env.WRITE_IP_RATE_LIMIT_MAX, 1000);
// Requests to the routes that call an outside service, per IP, in an hour. The
// quotas are the app's own: Open-Meteo allows its callers 10,000 a day and
// OpenAQ 60 a minute, so the /api limit alone lets one IP spend Open-Meteo's
// day in about eight hours. A dashboard visit takes two.
const upstreamIpRateLimitWindowMs = toPositiveInt(
  process.env.UPSTREAM_IP_RATE_LIMIT_WINDOW_MS,
  60 * 60 * 1000
);
const upstreamIpRateLimitMax = toPositiveInt(process.env.UPSTREAM_IP_RATE_LIMIT_MAX, 60);
const generateRateLimitWindowMs = toPositiveInt(
  process.env.GENERATE_RATE_LIMIT_WINDOW_MS,
  10 * 60 * 1000
);
const generateRateLimitMax = toPositiveInt(process.env.GENERATE_RATE_LIMIT_MAX, 20);
// Anonymous callers may still try the generator, but on a much tighter budget so
// an unauthenticated visitor cannot drain the Gemini quota.
const anonGenerateRateLimitWindowMs = toPositiveInt(
  process.env.ANON_GENERATE_RATE_LIMIT_WINDOW_MS,
  24 * 60 * 60 * 1000
);
const anonGenerateRateLimitMax = toPositiveInt(process.env.ANON_GENERATE_RATE_LIMIT_MAX, 3);
// One budget for every caller together. The per-IP limits above cannot bound
// the Gemini bill, because free sign-ups from many addresses each get their own.
const generateDailyLimit = toPositiveInt(process.env.GENERATE_DAILY_LIMIT, 200);
// Bounds the SPA fallback in staticClient.js, which reads index.html from disk
// on every page request. A browser fetches the shell once per full page load
// and calls /api on each one, so with this above the /api budget the /api
// limiter answers a real visitor first; this one only meets a caller that
// requests pages and nothing else.
const spaRateLimitWindowMs = toPositiveInt(process.env.SPA_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000);
const spaRateLimitMax = toPositiveInt(process.env.SPA_RATE_LIMIT_MAX, 600);
const dashboardCollectionDefaultLimit = toPositiveInt(
  process.env.DASHBOARD_COLLECTION_DEFAULT_LIMIT,
  50
);
const dashboardCollectionMaxLimit = toPositiveInt(process.env.DASHBOARD_COLLECTION_MAX_LIMIT, 200);
const externalApiRetries = toPositiveInt(process.env.EXTERNAL_API_RETRIES, 2);
const externalApiRetryBaseDelayMs = toPositiveInt(
  process.env.EXTERNAL_API_RETRY_BASE_DELAY_MS,
  250
);
const externalCacheMaxEntries = toPositiveInt(process.env.EXTERNAL_CACHE_MAX_ENTRIES, 500);
const externalCacheDefaultStaleTtlSec = toPositiveInt(
  process.env.EXTERNAL_CACHE_STALE_TTL_SEC,
  60 * 60 * 6
);
const openMeteoCacheTtlSec = toPositiveInt(process.env.OPEN_METEO_CACHE_TTL_SEC, 300);
const openAqCacheTtlSec = toPositiveInt(process.env.OPENAQ_CACHE_TTL_SEC, 180);
const wgerCacheTtlSec = toPositiveInt(process.env.WGER_CACHE_TTL_SEC, 900);
const mealDbCacheTtlSec = toPositiveInt(process.env.MEALDB_CACHE_TTL_SEC, 900);
const sentryShutdownTimeoutMs = toPositiveInt(process.env.SENTRY_SHUTDOWN_TIMEOUT_MS, 2000);
const redisConnectTimeoutMs = toPositiveInt(process.env.REDIS_CONNECT_TIMEOUT_MS, 10000);
const shutdownTimeoutMs = toPositiveInt(process.env.SHUTDOWN_TIMEOUT_MS, 10000);
const argon2TimeCost = toPositiveInt(process.env.ARGON2_TIME_COST, 3);
const argon2MemoryCost = toPositiveInt(process.env.ARGON2_MEMORY_COST, 19456);
const argon2Parallelism = toPositiveInt(process.env.ARGON2_PARALLELISM, 1);
const argon2HashLength = toPositiveInt(process.env.ARGON2_HASH_LENGTH, 32);

const openMeteoBaseUrl = cleanText(
  process.env.OPEN_METEO_BASE_URL || "https://api.open-meteo.com/v1/forecast",
  240
);
const openMeteoTimeoutMs = 10000;
const openAqBaseUrl = cleanText(process.env.OPENAQ_BASE_URL || "https://api.openaq.org/v3", 240);
const openAqApiKey = cleanText(process.env.OPENAQ_API_KEY || "", 240);
const openAqTimeoutMs = 12000;
const wgerBaseUrl = cleanText(process.env.WGER_BASE_URL || "https://wger.de/api/v2", 240);
const wgerApiToken = cleanText(process.env.WGER_API_TOKEN || "", 240);
const wgerDefaultLanguage = toNullableNumber(process.env.WGER_DEFAULT_LANGUAGE, 1, 100) ?? 2;
const wgerTimeoutMs = 12000;
const mealDbBaseUrl = cleanText(
  process.env.MEALDB_BASE_URL || "https://www.themealdb.com/api/json/v1/1",
  240
);
const mealDbTimeoutMs = 12000;

// ---- Repositories -----------------------------------------------------------
const { findUserRow, findUserRowByEmail, createUserWithDashboard, ...userReads } =
  createUserReadRepository({ prisma });
const { saveProgressMetric } = createProgressMetricRepository({ prisma });
const { saveWorkoutSession, ...sessionReads } = createWorkoutSessionRepository({ prisma });
const { saveMealLogWithDailySync } = createMealLogRepository({ prisma });
const collectionReads = createDashboardCollectionRepository({ prisma });
const { saveExercise, removeExercise } = createSavedExerciseRepository({ prisma });
const { listWeekDecisions, saveDecision, removeDecision } = createProgressionDecisionRepository({
  prisma
});
const { updateProfile, updateGoals, updatePasswordHash, saveCalorieEntry, deleteUser } =
  createUserRepository({
    prisma
  });
const { saveGeneratedPlan, pruneGeneratedPlans, findPlanForUser, findNewestPlan, rewritePlan } =
  createGeneratedPlanRepository({ prisma });

// The reads that load workouts with their sets, the largest things the server
// holds in memory. Three run at once, and one for each user: a few full accounts
// loaded side by side would otherwise use up a 512 MB instance.
const runHeavyRead = createReadGate(3);
/** @type {typeof userReads.findUserWithDashboard} */
const findUserWithDashboard = (userId) =>
  runHeavyRead(String(userId), () => userReads.findUserWithDashboard(userId));
/** @type {typeof collectionReads.loadCollectionPage} */
const loadCollectionPage = (args) =>
  runHeavyRead(String(args.userId), () => collectionReads.loadCollectionPage(args));
/** @type {typeof sessionReads.listProgressionHistory} */
const listProgressionHistory = (args) =>
  runHeavyRead(args.userId, () => sessionReads.listProgressionHistory(args));

// Strava import (roadmap C2). The settings are read on every call, so a server
// without them answers Strava's routes with 404 and is otherwise unchanged.
// fetch is looked up at call time, so a test that stubs the global reaches it.
const getStravaConfig = () => readStravaConfig(process.env);
const stravaImports = createStravaImportRepository({ prisma });
const stravaService = createStravaService({
  connections: createStravaConnectionRepository({ prisma }),
  imports: stravaImports,
  getConfig: getStravaConfig,
  fetchImpl: (...args) => fetch(...args),
  now: () => new Date()
});

// ---- Services ---------------------------------------------------------------
// The cache is built here but sessionService, which owns the Redis client, is not
// created until further down. This indirection is set once that happens; reaching
// for `sessionService` directly from here would be a temporal dead zone hazard.
/** @type {import("./services/platform/rateLimitStore.js").GetRedisClient} */
let getSessionRedisClient = () => null;

const {
  serializeCacheKeyPart,
  buildExternalCacheKey,
  readThroughExternalCache,
  mergeCacheStatuses
} = createHttpCacheService({
  metrics,
  logger,
  toShortText,
  toPositiveInt,
  maxEntries: externalCacheMaxEntries,
  defaultStaleTtlSec: externalCacheDefaultStaleTtlSec,
  getRedisClient: () => getSessionRedisClient()
});

const externalDataService = createExternalDataService({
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
});
const {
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
} = externalDataService;

const authUserService = createAuthUserService({
  findUserRow,
  findUserRowByEmail,
  createUserWithDashboard,
  cleanText,
  argon2Options: {
    timeCost: argon2TimeCost,
    memoryCost: argon2MemoryCost,
    parallelism: argon2Parallelism,
    hashLength: argon2HashLength
  },
  updatePasswordHash
});
const {
  mapDbDocToUser,
  findUserById,
  findUserByEmail,
  createUser,
  hashPassword,
  getDummyPasswordRecord,
  verifyPassword,
  shouldUpgradePasswordToArgon2id,
  upgradeUserPasswordToArgon2id
} = authUserService;
const sessionService = createSessionService({
  cleanText,
  logger,
  toShortText,
  findUserById,
  sessionTtlMs: SESSION_TTL_MS,
  browserSessionTtlMs: BROWSER_SESSION_TTL_MS,
  cookieSecure,
  csrfCookieName,
  csrfHeaderName,
  csrfUnsafeMethods,
  redisSessionKeyPrefix,
  redisConnectTimeoutMs
});

const {
  initSessionStore,
  setSessionCookie,
  clearSessionCookie,
  setCsrfCookie,
  clearCsrfCookie,
  createSession,
  deleteSession,
  getSessionUser,
  requireAuth,
  attachOptionalUser,
  ensureCsrfTokenCookie,
  requireCsrfToken
} = sessionService;

// Hand the external-response cache the same Redis client the sessions use, now
// that it exists. Until this runs the cache stays in memory, which is also what
// it falls back to whenever Redis is unavailable.
getSessionRedisClient = sessionService.getRedisClient;

const dashboardCollectionService = createDashboardCollectionService({
  cleanText,
  toNullableNumber,
  defaultLimit: dashboardCollectionDefaultLimit,
  maxLimit: dashboardCollectionMaxLimit,
  loadCollectionPage,
  buildDashboard
});
const { parseDashboardPagination, getDashboardCollection, buildDashboardResponse } =
  dashboardCollectionService;

// ---- Rate limiters ----------------------------------------------------------
// Counters live in Redis when it is up, so they survive a restart or the free
// tier's 15-minute idle spin-down -- which is also why sessions are kept there.
// Each limiter gets its own store and prefix so their counts stay separate, and
// each falls back to memory on its own if Redis is unavailable.
/** @param {string} scope The limiter's name, in its key prefix. */
const rateLimitStore = (scope) =>
  createRateLimitStore({
    getClient: sessionService.getRedisClient,
    prefix: `rl:${scope}:`,
    logger
  });

const apiLimiter = rateLimit({
  windowMs: apiRateLimitWindowMs,
  limit: apiRateLimitMax,
  store: rateLimitStore("api_global"),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "api_global",
        method: req.method,
        path: requestLogPath(req)
      },
      "Request rate limited."
    );
    res.status(429).json({ error: "Too many requests. Please try again shortly." });
  }
});

const authLimiter = rateLimit({
  windowMs: authRateLimitWindowMs,
  limit: authRateLimitMax,
  store: rateLimitStore("auth"),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "auth",
        method: req.method,
        path: requestLogPath(req)
      },
      "Auth request rate limited."
    );
    res.status(429).json({ error: "Too many sign-in attempts. Please try again later." });
  }
});

// Keyed on a hash of the email, normalised as the login route normalises it,
// so case variants share a count and the store never holds the address.
// Successful logins give their count back, so only failures are limited. Every
// email is limited alike and answered as authLimiter answers, so the limit
// does not tell a caller whether an account exists.
/** @param {import("express").Request} req */
const loginEmailKey = (req) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  return email ? createHash("sha256").update(email).digest("hex") : "";
};

const loginEmailLimiter = rateLimit({
  windowMs: loginEmailRateLimitWindowMs,
  limit: loginEmailRateLimitMax,
  store: rateLimitStore("login_email"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  // No usable email: the route answers 400, and there is nothing to key on.
  skip: (req) => !loginEmailKey(req),
  keyGenerator: loginEmailKey,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    // The email is left out of the log, and so is its hash.
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "login_email",
        method: req.method,
        path: requestLogPath(req)
      },
      "Login rate limited for one email."
    );
    res.status(429).json({ error: "Too many sign-in attempts. Please try again later." });
  }
});

// Keyed per IP, and only a sign-up the route answers 409 is counted: every
// other answer gives its count back, so new accounts and refused passwords
// spend nothing. Answered as authLimiter answers, and with no RateLimit
// headers, which would overwrite authLimiter's.
const signupExistingLimiter = rateLimit({
  windowMs: signupExistingRateLimitWindowMs,
  limit: signupExistingRateLimitMax,
  store: rateLimitStore("signup_existing"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 409,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    // The email is left out of the log.
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "signup_existing",
        method: req.method,
        path: requestLogPath(req)
      },
      "Signup rate limited after existing-email answers."
    );
    res.status(429).json({ error: "Too many sign-in attempts. Please try again later." });
  }
});

// Bound by method rather than by path: GET /api/auth/me is the session check
// the client calls on every page load and must never share this budget, so
// this is applied to the POST and DELETE routes individually below instead of
// with app.use("/api/auth/me", ...), which would also throttle that GET.
const credentialLimiter = rateLimit({
  windowMs: credentialRateLimitWindowMs,
  limit: credentialRateLimitMax,
  store: rateLimitStore("credential"),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "credential",
        method: req.method,
        path: requestLogPath(req)
      },
      "Credential verification rate limited."
    );
    res.status(429).json({ error: "Too many attempts. Please try again later." });
  }
});

// The key of the per-account limiters: the signed-in user's id, which
// attachOptionalUser sets ahead of them, or "" with no session.
/** @param {import("express").Request} req */
const signedInUserKey = (req) =>
  String(/** @type {{ id?: unknown } | null | undefined} */ (req.user)?.id ?? "");

// Keyed on the signed-in user, and only a wrong password (the routes' 401) is
// counted: a change that succeeds, or a new password the policy refuses, gives
// its count back. One budget for both routes, answered as credentialLimiter
// answers, and with no RateLimit headers, which would overwrite
// credentialLimiter's. With no session there is nothing to key on, and the
// route's requireAuth answers 401.
const credentialAccountLimiter = rateLimit({
  windowMs: credentialAccountRateLimitWindowMs,
  limit: credentialAccountRateLimitMax,
  store: rateLimitStore("credential_account"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 401,
  skip: (req) => !signedInUserKey(req),
  keyGenerator: signedInUserKey,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    // The account is left out of the log.
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "credential_account",
        method: req.method,
        path: requestLogPath(req)
      },
      "Credential verification rate limited for one account."
    );
    res.status(429).json({ error: "Too many attempts. Please try again later." });
  }
});

// The routes that add a row: a workout (under either path), a calorie entry, a
// meal, a metric or a saved exercise. The others update a row the user has.
const rowAddingSavePaths = [
  "/api/dashboard/workouts",
  "/api/dashboard/workout-sessions",
  "/api/dashboard/calories",
  "/api/dashboard/meal-logs",
  "/api/dashboard/progress-metrics",
  "/api/dashboard/saved-exercises"
];

// Both daily save limits answer alike, so a caller cannot tell which one it
// met, and give back the count of a save the route refuses, which adds no row.
// No RateLimit headers, which would overwrite apiLimiter's. A 429 keeps an
// offline entry in the outbox to be sent again (classifySendFailure).
/**
 * @param {string} scope
 * @returns {import("express").RequestHandler}
 */
const saveLimitHandler = (scope) => (req, res) => {
  metrics.rateLimited += 1;
  // The account and the address are left out of the log.
  req.log?.warn(
    { event: "rate_limited", scope, method: req.method, path: requestLogPath(req) },
    "Daily save limit reached."
  );
  res.status(429).json({ error: "Too many saves today. Please try again tomorrow." });
};

// Whether a save was refused, for both daily limits. The library asks only once
// an answer is sent, so a caller who hangs up mid-save, whose row is stored all
// the same, stays counted. Its skipFailedRequests would give that count back.
/** @type {import("express-rate-limit").ValueDeterminingMiddleware<boolean>} */
const saveWasRefused = (_req, res) => res.statusCode >= 400;

// Keyed on the address, as apiLimiter is. "Successful" is the library's word for
// a request whose count is given back.
const writeIpLimiter = rateLimit({
  windowMs: writeIpRateLimitWindowMs,
  limit: writeIpRateLimitMax,
  store: rateLimitStore("write_ip"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: saveWasRefused,
  handler: saveLimitHandler("write_ip")
});

// Keyed on the signed-in user, which attachOptionalUser sets ahead of it. A
// request with no session is answered 401 by the route's requireAuth, which,
// like any refusal, gives its count back.
const writeAccountLimiter = rateLimit({
  windowMs: writeAccountRateLimitWindowMs,
  limit: writeAccountRateLimitMax,
  store: rateLimitStore("write_account"),
  standardHeaders: false,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: saveWasRefused,
  keyGenerator: signedInUserKey,
  handler: saveLimitHandler("write_account")
});

// The routes that call Open-Meteo, OpenAQ, wger or TheMealDB for a request.
const upstreamPaths = ["/api/weather", "/api/air-quality", "/api/wger", "/api/mealdb"];

// Keyed on the address, as apiLimiter is, so fresh sign-ups share one budget,
// and with no RateLimit headers, which would overwrite apiLimiter's.
const upstreamIpLimiter = rateLimit({
  windowMs: upstreamIpRateLimitWindowMs,
  limit: upstreamIpRateLimitMax,
  store: rateLimitStore("upstream_ip"),
  standardHeaders: false,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "upstream_ip",
        method: req.method,
        path: requestLogPath(req)
      },
      "Outside-service requests rate limited."
    );
    res.status(429).json({ error: "Too many requests. Please try again later." });
  }
});

const generateLimiter = rateLimit({
  windowMs: generateRateLimitWindowMs,
  limit: generateRateLimitMax,
  store: rateLimitStore("generate"),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "generate",
        method: req.method,
        path: requestLogPath(req)
      },
      "Generate request rate limited."
    );
    res
      .status(429)
      .json({ error: "Workout generation rate limit reached. Please wait and retry." });
  }
});

// Applies only to callers without a session. Uses the library's default IP key
// generator so IPv6 clients are bucketed by prefix rather than by single address.
const anonGenerateLimiter = rateLimit({
  windowMs: anonGenerateRateLimitWindowMs,
  limit: anonGenerateRateLimitMax,
  store: rateLimitStore("generate_anonymous"),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => Boolean(req.user),
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      {
        event: "rate_limited",
        scope: "generate_anonymous",
        method: req.method,
        path: requestLogPath(req)
      },
      "Anonymous generate quota reached."
    );
    res.status(429).json({
      error: "Free plan limit reached. Sign in to keep generating workout plans.",
      requiresAuth: true
    });
  }
});

// The day's Gemini budget. The constant key makes it one budget shared by every
// caller. Every request that reaches it counts, failures included, because a
// Gemini call whose notes are cut off or refused has still been paid for. Past
// it the request goes on with geminiBudgetSpent set, and the route answers the
// plan with the rule-written notes: plans cost nothing to build, so refusing
// them would only let one caller switch plan generation off for everyone for a
// day. Standard headers are off so a caller is not told how much is left.
const generateDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: generateDailyLimit,
  store: rateLimitStore("generate_daily"),
  keyGenerator: () => "all",
  standardHeaders: false,
  legacyHeaders: false,
  handler: (req, _res, next) => {
    req.geminiBudgetSpent = true;
    next();
  }
});

// Strava's webhook, a server-to-server call that carries no CSRF token, so it is
// mounted ahead of /api with its own limit. Strava sends a handful of events a
// day per athlete, and every event is checked with Strava before anything
// changes, so a flood costs only API calls, which this caps.
const stravaWebhookLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  store: rateLimitStore("strava_webhook"),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    metrics.rateLimited += 1;
    req.log.warn(
      {
        event: "rate_limited",
        scope: "strava_webhook",
        method: req.method,
        path: requestLogPath(req)
      },
      "Strava webhook rate limited."
    );
    res.status(429).json({ error: "Too many requests." });
  }
});
registerStravaWebhook(app, {
  getStravaConfig,
  stravaService,
  stravaWebhookLimiter,
  // After the response: Strava allows two seconds for the 200.
  scheduleStravaEvent: (task) => setImmediate(task)
});

// ---- Limits and CSRF on /api ------------------------------------------------
app.use("/api", apiLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/signup", authLimiter);
app.post("/api/auth/password", credentialLimiter);
app.delete("/api/auth/me", credentialLimiter);
app.use("/api/generate", attachOptionalUser, anonGenerateLimiter, generateLimiter);
app.use("/api", ensureCsrfTokenCookie);
app.use("/api", requireCsrfToken);
// After the CSRF check and on POST alone, so only a request the route will run
// can spend the shared budget, and nobody can exhaust it with free ones.
app.post("/api/generate", generateDailyLimiter);
// After the CSRF check, so only a login the route will run is counted, and a
// forged cross-site post cannot spend a victim's allowance.
app.post("/api/auth/login", loginEmailLimiter);
// After the CSRF check for the same reason: a forged post cannot spend it.
app.post("/api/auth/signup", signupExistingLimiter);
// After the CSRF check too, so a forged post cannot spend an account's budget.
app.post("/api/auth/password", attachOptionalUser, credentialAccountLimiter);
app.delete("/api/auth/me", attachOptionalUser, credentialAccountLimiter);
// After the CSRF check as well, so a forged post cannot spend a victim's saves.
app.post(rowAddingSavePaths, writeIpLimiter, attachOptionalUser, writeAccountLimiter);
// Only a signed-in caller can spend the app's outside-service quotas, and a
// request with no session is refused before it is counted.
app.use(upstreamPaths, requireAuth, upstreamIpLimiter);

// ---- API routes -------------------------------------------------------------
registerApiRoutes(app, {
  findUserWithDashboard,
  metrics,
  serverBootAtMs,
  redisConfigured: sessionService.isRedisConfigured,
  redisSessionsEnabled: sessionService.isRedisSessionsEnabled,
  redisClient: sessionService.getRedisClient,
  postgresStatusRef: getPostgresStatus,
  errorTrackingConfigured: () => Boolean(cleanText(process.env.SENTRY_DSN || "", 500)),
  errorTrackingEnabled: () => Boolean(errorTracker?.enabled),
  // Gate for /api/metrics. Absent in production closes the endpoint rather
  // than opening it -- see the note on metricsGuard in systemRoutes.js.
  metricsToken: cleanText(process.env.METRICS_TOKEN || "", 200),
  isProduction: process.env.NODE_ENV === "production",
  isUpstreamFailureStatus,
  toNullableNumber,
  fetchOpenMeteo,
  toFiniteNumber,
  cleanText,
  weatherCodeToText,
  buildWorkoutRecommendation,
  openAqRequest,
  extractOpenAqMeasurement,
  pm25ToUsAqi,
  pm25NowCast,
  nowCastHoursQuery,
  rankFreshPm25Stations,
  isFreshReading,
  openAqResultsTruncated,
  projectOpenAqStations,
  openAqReturnedCount,
  // The air-quality route warns when OpenAQ's station list arrives cut short.
  logger,
  isPm25Code,
  aqiBand,
  mergeCacheStatuses,
  openAqParameterLabel,
  wgerRequest,
  mapWgerExercise,
  parseMultiNumberQuery,
  wgerDefaultLanguage,
  mealDbRequest,
  mapMealDbMeal,
  getSessionUser,
  defaultProfile,
  requireAuth,
  validateBody,
  profileBodySchema,
  buildProfile,
  mapDbDocToUser,
  signupBodySchema,
  findUserByEmail,
  isCompleteSignupProfile,
  hashPassword,
  defaultDashboard,
  createUser,
  createSession,
  setSessionCookie,
  setCsrfCookie,
  loginBodySchema,
  getDummyPasswordRecord,
  verifyPassword,
  shouldUpgradePasswordToArgon2id,
  upgradeUserPasswordToArgon2id,
  toShortText,
  parseCookies,
  deleteSession,
  clearSessionCookie,
  clearCsrfCookie,
  buildDashboardResponse,
  parseDashboardPagination,
  getDashboardCollection,
  workoutSessionBodySchema,
  buildWorkoutSessionEntry,
  saveWorkoutSession,
  caloriesBodySchema,
  goalsBodySchema,
  mealLogBodySchema,
  buildMealLogEntry,
  saveMealLogWithDailySync,
  progressMetricBodySchema,
  buildProgressMetricEntry,
  saveProgressMetric,
  savedExerciseBodySchema,
  buildSavedExerciseEntry,
  saveExercise,
  removeExercise,
  findUserRow,
  findNewestPlan,
  listWeekDecisions,
  listProgressionHistory,
  saveDecision,
  removeDecision,
  updateProfile,
  updateGoals,
  saveCalorieEntry,
  passwordChangeBodySchema,
  accountDeleteBodySchema,
  updatePasswordHash,
  deleteUser,
  attachOptionalUser,
  cookieSecure,
  getStravaConfig,
  requestOrigin,
  stravaService,
  revokeStravaAccess: stravaService.revokeAccess,
  deleteImportById: stravaImports.deleteImportById,
  removeImportsOn: stravaImports.removeImportsOn,
  gemini,
  generatePlanBodySchema,
  saveGeneratedPlan,
  pruneGeneratedPlans,
  findPlanForUser,
  rewritePlan,
  toCleanArray,
  toPositiveInt
});

// ---- Static client and error handler ----------------------------------------
// After the API routes so /api keeps its own 404s, and before the error
// handler so a sendFile failure still reaches it. See staticClient.js for why
// the client must be served from this origin rather than deployed separately.
registerClientStatic(app, {
  express,
  existsSync,
  distPath: resolveClientDistPath(process.env.CLIENT_DIST_PATH),
  logger,
  metrics,
  shellRateLimit: {
    windowMs: spaRateLimitWindowMs,
    limit: spaRateLimitMax,
    store: rateLimitStore("spa_fallback")
  }
});

// An /api path no route matched, whatever the method: the client reads every
// /api answer as JSON, and Express's default 404 is an HTML page. After the
// shell's fallback, which passes /api paths on rather than serve the page.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found." });
});

// The one path to error tracking, for the error middleware and for routes that
// answer their own 5xx through sendErrorResponse. It reads errorTracker when
// called, because startServer replaces it after this module has run.
/**
 * @param {unknown} error
 * @param {import("./services/platform/errorTrackingService.js").ErrorContext} [context]
 */
const reportToErrorTracker = (error, context = {}) => {
  errorTracker.captureException(error, context);
};
setErrorResponseTracker(reportToErrorTracker);

app.use(
  createErrorHandler({
    logger,
    toShortText,
    captureException: reportToErrorTracker
  })
);

// ---- Startup ----------------------------------------------------------------
const startServer = async () => {
  try {
    errorTracker = await initErrorTracking({ logger, toShortText });
    const postgresStartupRequired = parseEnvBoolean(
      process.env.POSTGRES_STARTUP_REQUIRED,
      process.env.NODE_ENV === "production"
    );
    try {
      const postgresStatus = await connectPostgres({ logger, metrics });
      await connectPrisma();
      postgresLastError = "";
      if (postgresStatus.configured) {
        logger.info(
          { event: "postgres_connected", databaseUrl: postgresStatus.databaseUrl },
          "Postgres connected."
        );
      }
    } catch (/** @type {any} */ postgresErr) {
      // connectPostgres threw it, a pg or URL error, possibly a non-Error.
      postgresLastError = toShortText(postgresErr?.message || String(postgresErr), 300);
      if (postgresStartupRequired) throw postgresErr;
      logger.warn(
        {
          event: "postgres_startup_skipped",
          error: postgresLastError
        },
        "Postgres connection failed. Starting API in degraded local mode."
      );
    }
    const sessionStoreStatus = await initSessionStore();
    // In-memory sessions do not survive a restart and are not shared between
    // replicas, so a multi-instance deployment can opt into failing loudly rather
    // than silently degrading to them.
    const redisStartupRequired = parseEnvBoolean(process.env.REDIS_STARTUP_REQUIRED, false);
    if (redisStartupRequired && sessionStoreStatus.configured && !sessionStoreStatus.connected) {
      throw new Error(
        `Redis is configured but unreachable and REDIS_STARTUP_REQUIRED is set. ${sessionStoreStatus.lastError}`.trim()
      );
    }
    const httpServer = app.listen(port, () => {
      // The port, not a URL. This binds every interface, and in a container
      // "localhost" names the container rather than anything reachable -- a
      // deploy log inviting you to open a host that is not the one serving.
      logger.info({ event: "server_started", port }, `Server listening on port ${port}`);
    });

    const handleShutdown = createShutdownHandler({
      logger,
      toShortText,
      getHttpServer: () => httpServer,
      closeSessionStore: sessionService.closeSessionStore,
      disconnectPrisma,
      closePostgres,
      flushErrorTracker: () => errorTracker.flush(sentryShutdownTimeoutMs),
      shutdownTimeoutMs
    });
    // Registered here rather than at module scope so importing `app` in tests
    // does not attach process-wide handlers.
    process.on("SIGTERM", () => handleShutdown("SIGTERM"));
    process.on("SIGINT", () => handleShutdown("SIGINT"));
  } catch (/** @type {any} */ err) {
    // A startup step threw it: Redis, Postgres, Prisma or listen, possibly a non-Error.
    logger.fatal(
      { event: "server_start_failed", error: toShortText(err?.message || String(err), 300) },
      "Failed to start server."
    );
    try {
      await errorTracker.flush(sentryShutdownTimeoutMs);
    } catch {
      // Ignore tracking flush failures during startup failure.
    }
    process.exit(1);
  }
};

// ---- Exports ----------------------------------------------------------------
export { app, startServer };

export const __testables = {
  defaultProfile,
  defaultGoals,
  defaultDashboard,
  buildDashboard,
  cleanText,
  toNullableNumber,
  toPositiveInt,
  toCleanArray,
  toCleanNameArray,
  buildWorkoutSessionEntry,
  buildMealLogEntry,
  buildProgressMetricEntry,
  buildSavedExerciseEntry,
  buildProfile,
  isCompleteSignupProfile,
  toFiniteNumber,
  weatherCodeToText,
  isSevereWeatherCode,
  isOutdoorFriendlyNow,
  buildWorkoutRecommendation,
  normalizePlainText,
  serializeCacheKeyPart,
  buildExternalCacheKey,
  mergeCacheStatuses,
  parseMultiNumberQuery,
  parseCookies,
  parseRedisPort,
  parseEnvBoolean
};

// ---- Entry point ------------------------------------------------------------
if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  startServer();
}
