/**
 * The operational endpoints, none of which needs a session: liveness,
 * readiness, request, cache and upstream metrics (never public in production;
 * see metricsGuard), and the CSRF token for a client with no cookie to read it
 * from. Registered by registerApiRoutes.
 */
import crypto from "crypto";

/**
 * Constant-time comparison, so a wrong token cannot be narrowed by timing.
 * Length is compared first because timingSafeEqual throws on a mismatch, and
 * the length of a secret is not the part worth protecting.
 */
/**
 * @param {unknown} provided
 * @param {unknown} expected
 */
const tokenMatches = (provided, expected) => {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

/**
 * What index.js hands the system routes; one property per member they read.
 * @typedef {object} SystemDeps
 * @property {import("../services/platform/metricsService.js").Metrics} metrics
 * @property {number} serverBootAtMs
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["isRedisConfigured"]} redisConfigured
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["isRedisSessionsEnabled"]} redisSessionsEnabled
 * @property {ReturnType<typeof import("../services/auth/sessionService.js").createSessionService>["getRedisClient"]} redisClient
 * @property {typeof import("../db/postgres.js").getPostgresStatus} postgresStatusRef
 * @property {() => boolean} errorTrackingConfigured
 * @property {() => boolean} errorTrackingEnabled
 * @property {string} [metricsToken]
 * @property {boolean} [isProduction]
 * @property {string} [commit] The commit this build is, "" when none was named.
 */

/**
 * What GET /api/csrf-token answers: this session's CSRF token, for a client
 * with no cookie to read it from.
 * @typedef {{ csrfToken: string }} CsrfTokenResponse
 */

/**
 * Registers GET /api/health, /api/ready, /api/metrics and /api/csrf-token.
 *
 * @param {import("express").Express} app
 * @param {SystemDeps} deps `metrics` and `serverBootAtMs` come from index.js. `redisConfigured`,
 *   `redisSessionsEnabled`, `redisClient`, `postgresStatusRef`,
 *   `errorTrackingConfigured` and `errorTrackingEnabled` are functions called
 *   per request: the Redis and Postgres state, and whether error tracking is
 *   enabled, are only set once startServer runs, after the routes are
 *   registered. `metricsToken` and `isProduction` decide whether /api/metrics
 *   answers at all.
 */
export const registerSystemRoutes = (app, deps) => {
  const {
    metrics,
    serverBootAtMs,
    redisConfigured,
    redisSessionsEnabled,
    redisClient,
    postgresStatusRef,
    errorTrackingConfigured,
    errorTrackingEnabled,
    metricsToken = "",
    isProduction = false,
    commit = ""
  } = deps;
  /**
   * @param {number} totalMs
   * @param {number} count
   */
  const toAvg = (totalMs, count) => (count > 0 ? Number((totalMs / count).toFixed(2)) : 0);
  /** @param {Partial<import("../services/platform/metricsService.js").LatencyStats>} [bucket] */
  const summarizeLatencyBucket = (bucket = {}) => ({
    count: bucket.count || 0,
    avgMs: toAvg(bucket.totalMs || 0, bucket.count || 0),
    maxMs: Number((bucket.maxMs || 0).toFixed(2)),
    lastMs: Number((bucket.lastMs || 0).toFixed(2))
  });

  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      requestId: req.requestId || "",
      commit,
      uptimeSec: Math.round((Date.now() - serverBootAtMs) / 1000)
    });
  });

  app.get("/api/ready", (req, res) => {
    // isOpen stays true while the client is merely reconnecting; isReady is only
    // true when the connection can actually serve commands.
    const redisConnected = redisSessionsEnabled() && Boolean(redisClient()?.isReady);
    // "unavailable" while Redis is the store but cannot serve commands: sessions
    // then answer 503 rather than fall back. Memory holds them only when Redis
    // was never configured or did not connect at startup.
    const redisMode = redisConnected
      ? "redis"
      : redisSessionsEnabled()
        ? "unavailable"
        : "in_memory_fallback";
    const postgresStatus = postgresStatusRef?.() || {
      configured: false,
      connected: false,
      lastError: ""
    };
    const postgresReady = Boolean(postgresStatus.configured && postgresStatus.connected);
    const ready = postgresReady && (!redisConfigured() || redisConnected);
    // This endpoint is unauthenticated so load balancers and uptime probes can
    // reach it. It therefore reports liveness booleans only: connection strings
    // and driver error text name internal hosts, so they stay in the logs.
    //
    // Note the asymmetry, which is deliberate. Redis is live -- `isReady` is
    // the client's own current state -- while postgres is a BOOT SNAPSHOT,
    // written once by connectPostgres() and never re-probed. So this answers
    // "did this instance start against a reachable database", not "is the
    // database reachable now".
    //
    // That is the right question for a deploy gate, and re-probing here would
    // be actively harmful on the free stack: the host polls this path
    // continuously, so a query per poll would hold Neon awake permanently,
    // defeating its scale-to-zero and burning the compute allowance. If you
    // ever want live dependency state, add it somewhere nothing polls.
    const payload = {
      status: ready ? "ready" : "not_ready",
      requestId: req.requestId || "",
      commit,
      dependencies: {
        postgres: {
          configured: Boolean(postgresStatus.configured),
          connected: Boolean(postgresStatus.connected),
          healthy: postgresReady
        },
        redis: {
          configured: redisConfigured(),
          connected: redisConnected,
          mode: redisMode
        },
        errorTracking: {
          configured: errorTrackingConfigured(),
          enabled: errorTrackingEnabled(),
          provider: errorTrackingConfigured() ? "sentry" : "none"
        }
      },
      uptimeSec: Math.round((Date.now() - serverBootAtMs) / 1000)
    };
    if (ready) return res.json(payload);
    return res.status(503).json(payload);
  });

  // The payload maps the route surface (per-route latency and request totals)
  // and counts rate-limited requests and failed password checks live, so it is
  // not for the open internet.
  //
  // Secure by default rather than opt-in: with no METRICS_TOKEN set it stays
  // open in development, where it is a debugging convenience and the process is
  // on loopback, and is refused in production, where it is exposed to the
  // internet. Getting the deployment wrong therefore closes the endpoint rather
  // than opening it.
  //
  // 404 rather than 401, so an unconfigured deployment does not advertise that
  // the endpoint exists and is merely locked.
  /** @type {import("express").RequestHandler} */
  const metricsGuard = (req, res, next) => {
    if (metricsToken) {
      if (tokenMatches(req.get("x-metrics-token"), metricsToken)) return next();
      return res.status(404).json({ error: "Not found." });
    }
    if (isProduction) return res.status(404).json({ error: "Not found." });
    return next();
  };

  app.get("/api/metrics", metricsGuard, (req, res) => {
    const cacheLookups = (metrics.externalCache?.hits || 0) + (metrics.externalCache?.misses || 0);
    const cacheHitRatio =
      cacheLookups > 0
        ? Number(((metrics.externalCache?.hits || 0) / cacheLookups).toFixed(4))
        : null;
    const routeLatency = Object.fromEntries(
      Object.entries(metrics.routeLatencyMs || {}).map(([routeKey, bucket]) => [
        routeKey,
        summarizeLatencyBucket(bucket)
      ])
    );
    const externalApiLatency = Object.fromEntries(
      Object.entries(metrics.externalApiLatencyMs || {}).map(([serviceName, bucket]) => [
        serviceName,
        summarizeLatencyBucket(bucket)
      ])
    );

    res.json({
      requestId: req.requestId || "",
      uptimeSec: Math.round((Date.now() - serverBootAtMs) / 1000),
      requestsTotal: metrics.requestsTotal,
      rateLimited: metrics.rateLimited,
      authFailures: metrics.authFailures,
      postgresPoolErrors: metrics.postgresPoolErrors,
      requestLatencyMs: {
        ...summarizeLatencyBucket(metrics.requestLatencyMs),
        byRoute: routeLatency
      },
      externalCache: {
        ...metrics.externalCache,
        lookups: cacheLookups,
        hitRatio: cacheHitRatio
      },
      externalApiFailures: { ...metrics.externalApiFailures },
      externalApiRetries: { ...metrics.externalApiRetries },
      externalApiLatencyMs: externalApiLatency
    });
  });

  app.get("/api/csrf-token", (req, res) => {
    res.json(/** @satisfies {CsrfTokenResponse} */ ({ csrfToken: req.csrfToken || "" }));
  });
};
