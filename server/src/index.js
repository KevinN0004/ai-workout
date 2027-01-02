/**
 * The API server's bootstrap: reads the environment, builds the Express app and
 * wires every repository and service into the routes. Exports `app` for the
 * test suites; the guard at the bottom runs `startServer` only outside them.
 */
import { existsSync } from "fs";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import pino from "pino";
import { closePostgres, connectPostgres, getPostgresStatus } from "./db/postgres.js";
import { connectPrisma, disconnectPrisma, prisma } from "./db/prisma.js";
import { createShutdownHandler } from "./shutdown.js";
import { createErrorHandler } from "./middleware/errorHandler.js";
import { createRequestContextMiddleware } from "./middleware/requestContext.js";
import { createRateLimiters } from "./middleware/rateLimiters.js";
import { registerSecurityHeaders } from "./middleware/securityHeaders.js";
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
  defaultDashboard,
  defaultProfile,
  isCompleteSignupProfile
} from "./services/dashboard/dashboardDataBuildersService.js";
import {
  cleanText,
  toCleanArray,
  toNullableNumber,
  toPositiveInt
} from "./services/http/inputCoercion.js";
import {
  createSessionService,
  parseCookies,
  parseEnvBoolean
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

registerSecurityHeaders(app, process.env);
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

const { buildExternalCacheKey, readThroughExternalCache, mergeCacheStatuses } =
  createHttpCacheService({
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

const {
  apiLimiter,
  authLimiter,
  loginEmailLimiter,
  signupExistingLimiter,
  credentialLimiter,
  credentialAccountLimiter,
  writeIpLimiter,
  writeAccountLimiter,
  upstreamIpLimiter,
  generateLimiter,
  anonGenerateLimiter,
  generateDailyLimiter,
  stravaWebhookLimiter,
  shellRateLimit
} = createRateLimiters({ env: process.env, metrics, makeStore: rateLimitStore });
registerStravaWebhook(app, {
  getStravaConfig,
  stravaService,
  stravaWebhookLimiter,
  // After the response: Strava allows two seconds for the 200.
  scheduleStravaEvent: (task) => setImmediate(task)
});

// ---- Limits and CSRF on /api ------------------------------------------------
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
// The routes that call OpenAQ, wger or TheMealDB for a request.
const upstreamPaths = ["/api/air-quality", "/api/wger", "/api/mealdb"];

app.use("/api", apiLimiter);
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/signup", authLimiter);
// Bound by method rather than by path: GET /api/auth/me is the session check
// the client calls on every page load and must never share this budget, so
// this is applied to the POST and DELETE routes individually instead of with
// app.use("/api/auth/me", ...), which would also throttle that GET.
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
  // The Docker image sets it; a release check reads it back from /api/health.
  commit: cleanText(process.env.APP_COMMIT || "", 40),
  isUpstreamFailureStatus,
  toNullableNumber,
  toFiniteNumber,
  cleanText,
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
  shellRateLimit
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

// ---- Entry point ------------------------------------------------------------
if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  startServer();
}
