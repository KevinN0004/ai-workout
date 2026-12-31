/**
 * The server's rate limiters: each one's window, cap, key and answer, read from
 * the environment. index.js mounts them, and the order it mounts them in matters.
 */
import { createHash } from "crypto";
import { rateLimit } from "express-rate-limit";
import { cleanText, toPositiveInt } from "../services/http/inputCoercion.js";
import { requestLogPath } from "../services/http/requestLogPath.js";

// The key of the per-account limiters: the signed-in user's id, which
// attachOptionalUser sets ahead of them, or "" with no session.
/** @param {import("express").Request} req */
const signedInUserKey = (req) =>
  String(/** @type {{ id?: unknown } | null | undefined} */ (req.user)?.id ?? "");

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

// Whether a save was refused, for both daily limits. The library asks only once
// an answer is sent, so a caller who hangs up mid-save, whose row is stored all
// the same, stays counted. Its skipFailedRequests would give that count back.
/** @type {import("express-rate-limit").ValueDeterminingMiddleware<boolean>} */
const saveWasRefused = (_req, res) => res.statusCode >= 400;

const SIGN_IN_REFUSED = { error: "Too many sign-in attempts. Please try again later." };
const PASSWORD_REFUSED = { error: "Too many attempts. Please try again later." };
// Both daily save limits answer alike, so a caller cannot tell which one it met.
// A 429 keeps an offline entry in the outbox to be sent again
// (classifySendFailure).
const SAVES_REFUSED = { error: "Too many saves today. Please try again tomorrow." };

/**
 * Builds every limiter index.js mounts, and the settings of the SPA fallback's,
 * each with a store of its own so their counts stay apart.
 *
 * @param {object} deps
 * @param {NodeJS.ProcessEnv} deps.env Read here, so dotenv has run by now.
 * @param {{ rateLimited: number }} deps.metrics
 * @param {(scope: string) => import("express-rate-limit").Store} deps.makeStore
 */
export const createRateLimiters = ({ env, metrics, makeStore }) => {
  /**
   * The handler of a limiter that refuses: counted, logged without the account,
   * the address or the email, and answered with a 429 and `body`.
   *
   * @param {string} scope
   * @param {string} logMessage
   * @param {Record<string, unknown>} body
   * @returns {import("express").RequestHandler}
   */
  const refuse = (scope, logMessage, body) => (req, res) => {
    metrics.rateLimited += 1;
    req.log?.warn(
      { event: "rate_limited", scope, method: req.method, path: requestLogPath(req) },
      logMessage
    );
    res.status(429).json(body);
  };

  const apiLimiter = rateLimit({
    windowMs: toPositiveInt(env.API_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.API_RATE_LIMIT_MAX, 300),
    store: makeStore("api_global"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("api_global", "Request rate limited.", {
      error: "Too many requests. Please try again shortly."
    })
  });

  const authLimiter = rateLimit({
    windowMs: toPositiveInt(env.AUTH_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.AUTH_RATE_LIMIT_MAX, 25),
    store: makeStore("auth"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("auth", "Auth request rate limited.", SIGN_IN_REFUSED)
  });

  // Failed logins for one email, from any IP. The per-IP limit above cannot stop
  // guesses at one account spread across many addresses; this can.
  const loginEmailLimiter = rateLimit({
    windowMs: toPositiveInt(env.LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.LOGIN_EMAIL_RATE_LIMIT_MAX, 10),
    store: makeStore("login_email"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    // No usable email: the route answers 400, and there is nothing to key on.
    skip: (req) => !loginEmailKey(req),
    keyGenerator: loginEmailKey,
    handler: refuse("login_email", "Login rate limited for one email.", SIGN_IN_REFUSED)
  });

  // Sign-ups one IP is told hit an existing email. Each such 409 reveals that an
  // account exists, so this bounds how many emails one address can check. Only a
  // 409 is counted: every other answer gives its count back, so new accounts and
  // refused passwords spend nothing. No RateLimit headers, which would
  // overwrite authLimiter's.
  const signupExistingLimiter = rateLimit({
    windowMs: toPositiveInt(env.SIGNUP_EXISTING_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
    limit: toPositiveInt(env.SIGNUP_EXISTING_RATE_LIMIT_MAX, 5),
    store: makeStore("signup_existing"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 409,
    handler: refuse(
      "signup_existing",
      "Signup rate limited after existing-email answers.",
      SIGN_IN_REFUSED
    )
  });

  // Guards the two routes that re-verify a signed-in caller's own password.
  // Those requests arrive with a valid session already in hand, so the shared
  // login/signup budget above does not apply to them, and the global /api
  // limiter alone is far too loose a bound on a per-guess argon2id verify.
  const credentialLimiter = rateLimit({
    windowMs: toPositiveInt(env.CREDENTIAL_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.CREDENTIAL_RATE_LIMIT_MAX, 10),
    store: makeStore("credential"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("credential", "Credential verification rate limited.", PASSWORD_REFUSED)
  });

  // Wrong passwords on those two routes for one account, from any IP. The per-IP
  // limit above cannot stop a stolen session guessing from many addresses. Only
  // a wrong password (the routes' 401) is counted: a change that succeeds, or a
  // new password the policy refuses, gives its count back. One budget for both
  // routes, with no RateLimit headers, which would overwrite
  // credentialLimiter's. With no session there is nothing to key on, and the
  // route's requireAuth answers 401.
  const credentialAccountLimiter = rateLimit({
    windowMs: toPositiveInt(env.CREDENTIAL_ACCOUNT_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    limit: toPositiveInt(env.CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX, 10),
    store: makeStore("credential_account"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    skip: (req) => !signedInUserKey(req),
    keyGenerator: signedInUserKey,
    handler: refuse(
      "credential_account",
      "Credential verification rate limited for one account.",
      PASSWORD_REFUSED
    )
  });

  // Saves that add a row, per account and per IP, in a day. Each request's size
  // is capped, but nothing else bounds how much one caller stores: a largest
  // workout takes about 121 KiB on disk, so the /api limit alone lets one IP add
  // over 3 GiB a day. The IP cap stops fresh sign-ups escaping the account cap.
  // Both give back the count of a save the route refuses, which adds no row, and
  // set no RateLimit headers, which would overwrite apiLimiter's. This one is
  // keyed on the address, as apiLimiter is. "Successful" is the library's word
  // for a request whose count is given back.
  const writeIpLimiter = rateLimit({
    windowMs: toPositiveInt(env.WRITE_IP_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.WRITE_IP_RATE_LIMIT_MAX, 1000),
    store: makeStore("write_ip"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: saveWasRefused,
    handler: refuse("write_ip", "Daily save limit reached.", SAVES_REFUSED)
  });

  // Keyed on the signed-in user, which attachOptionalUser sets ahead of it. A
  // request with no session is answered 401 by the route's requireAuth, which,
  // like any refusal, gives its count back.
  const writeAccountLimiter = rateLimit({
    windowMs: toPositiveInt(env.WRITE_ACCOUNT_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.WRITE_ACCOUNT_RATE_LIMIT_MAX, 200),
    store: makeStore("write_account"),
    standardHeaders: false,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: saveWasRefused,
    keyGenerator: signedInUserKey,
    handler: refuse("write_account", "Daily save limit reached.", SAVES_REFUSED)
  });

  // Requests to the routes that call an outside service, per IP, in an hour. The
  // quotas are the app's own: OpenAQ allows its callers 60 a minute, so the /api
  // limit alone lets one IP use up that allowance for every visitor. A dashboard
  // load takes one, for the air quality. Keyed on the address, so fresh sign-ups
  // share one budget, and with no RateLimit headers, which would overwrite
  // apiLimiter's.
  const upstreamIpLimiter = rateLimit({
    windowMs: toPositiveInt(env.UPSTREAM_IP_RATE_LIMIT_WINDOW_MS, 60 * 60 * 1000),
    limit: toPositiveInt(env.UPSTREAM_IP_RATE_LIMIT_MAX, 60),
    store: makeStore("upstream_ip"),
    standardHeaders: false,
    legacyHeaders: false,
    handler: refuse("upstream_ip", "Outside-service requests rate limited.", {
      error: "Too many requests. Please try again later."
    })
  });

  const generateLimiter = rateLimit({
    windowMs: toPositiveInt(env.GENERATE_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
    limit: toPositiveInt(env.GENERATE_RATE_LIMIT_MAX, 20),
    store: makeStore("generate"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("generate", "Generate request rate limited.", {
      error: "Workout generation rate limit reached. Please wait and retry."
    })
  });

  // Anonymous callers may still try the generator, but on a much tighter budget
  // so an unauthenticated visitor cannot drain the Gemini quota. Only callers
  // without a session are counted. Uses the library's default IP key generator
  // so IPv6 clients are bucketed by prefix rather than by single address.
  const anonGenerateLimiter = rateLimit({
    windowMs: toPositiveInt(env.ANON_GENERATE_RATE_LIMIT_WINDOW_MS, 24 * 60 * 60 * 1000),
    limit: toPositiveInt(env.ANON_GENERATE_RATE_LIMIT_MAX, 3),
    store: makeStore("generate_anonymous"),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => Boolean(req.user),
    handler: refuse("generate_anonymous", "Anonymous generate quota reached.", {
      error: "Free plan limit reached. Sign in to keep generating workout plans.",
      requiresAuth: true
    })
  });

  // The day's Gemini budget, one for every caller together: the per-IP limits
  // above cannot bound the Gemini bill, because free sign-ups from many
  // addresses each get their own. Every request that reaches it counts, failures
  // included, because a Gemini call whose notes are cut off or refused has still
  // been paid for. Past it the request goes on with geminiBudgetSpent set, and
  // the route answers the plan with the rule-written notes: plans cost nothing
  // to build, so refusing them would only let one caller switch plan generation
  // off for everyone for a day. Standard headers are off so a caller is not told
  // how much is left.
  const generateDailyLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    limit: toPositiveInt(env.GENERATE_DAILY_LIMIT, 200),
    store: makeStore("generate_daily"),
    keyGenerator: () => "all",
    standardHeaders: false,
    legacyHeaders: false,
    handler: (req, _res, next) => {
      req.geminiBudgetSpent = true;
      next();
    }
  });

  // Strava's webhook, a server-to-server call that carries no CSRF token, so it
  // is mounted ahead of /api with its own limit. Strava sends a handful of
  // events a day per athlete, and every event is checked with Strava before
  // anything changes, so a flood costs only API calls, which this caps.
  const stravaWebhookLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    store: makeStore("strava_webhook"),
    standardHeaders: true,
    legacyHeaders: false,
    handler: refuse("strava_webhook", "Strava webhook rate limited.", {
      error: "Too many requests."
    })
  });

  return {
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
    // staticClient.js builds the SPA fallback's limiter from these. It bounds
    // the fallback, which reads index.html from disk on every page request. A
    // browser fetches the shell once per full page load and calls /api on each
    // one, so with this above the /api budget the /api limiter answers a real
    // visitor first; this one only meets a caller that requests pages alone.
    shellRateLimit: {
      windowMs: toPositiveInt(env.SPA_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
      limit: toPositiveInt(env.SPA_RATE_LIMIT_MAX, 600),
      store: makeStore("spa_fallback")
    }
  };
};
