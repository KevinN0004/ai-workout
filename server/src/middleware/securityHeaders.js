/**
 * The headers every response carries: helmet's, with a CSP that lets the client
 * load and reach what it uses, the Permissions-Policy helmet does not set, and
 * no-store on /api. index.js mounts them ahead of CORS and the body parser.
 */
import helmet from "helmet";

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

// The client reports to Sentry when it is built with VITE_SENTRY_DSN (see
// client/src/app/errorTracking.js). Render hands a service's variables to both
// the Docker build and this process, so the policy derives the one ingest
// origin from the same value instead of allowing every sentry.io host.
// connect-src is where an injected script would exfiltrate to; a wildcard
// would let it report into anyone's project. `.origin` also drops the key the
// DSN carries as userinfo. Anything that does not parse as http(s) adds
// nothing -- the client's SDK rejects the same value, so both sides stay off.
/** @param {string | undefined} dsn */
const sentryIngestOriginOf = (dsn) => {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
};

/**
 * Mounts the security headers on `app`, in the order responses need them. `env`
 * is read when this is called, so dotenv has run by then.
 *
 * @param {import("express").Express} app
 * @param {NodeJS.ProcessEnv} env
 */
export const registerSecurityHeaders = (app, env) => {
  const sentryIngestOrigin = sentryIngestOriginOf(env.VITE_SENTRY_DSN);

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
      hsts: env.NODE_ENV === "production" ? { maxAge: 31536000, includeSubDomains: true } : false
    })
  );
  // Sets the permissions policy on every response, the SPA's pages included.
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", PERMISSIONS_POLICY);
    next();
  });
  // Keeps every /api answer, a limiter's or the CSRF check's included, out of
  // the browser's HTTP cache, where an account's data would outlive its
  // sign-out. The service worker caches no API answer, so nothing reads one
  // from there.
  app.use("/api", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
};
