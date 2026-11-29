/**
 * Playwright config for the e2e/ suites, read by `npm run test:e2e` and
 * `npm run test:e2e:ui`. It starts the API and `vite preview` itself (outside
 * CI it reuses any already running), and preview serves client/dist, so build
 * the client first.
 */
import { defineConfig, devices } from "@playwright/test";

// Everything else in this repo tests one side of the wire: the client suite
// mocks fetch, the server suite drives express with supertest. Neither sees the
// wiring between them -- the CSRF token round trip, the session cookie, the
// Vite proxy, or whether a write is actually readable afterwards -- nor what a
// browser makes of the rendered pages, which the axe scans and the deployable
// checks look at. These suites cover that, and stay small. They run against
// the built bundle, not the dev server, so a failure that only appears in the
// shipped artifact is in scope.

// `vite preview`'s origin. The port has to match `preview.port` in
// client/vite.config.js, which is what actually binds it.
const PORT = 4173;
const baseURL = `http://localhost:${PORT}`;

// The express origin. `vite preview` above is the shipped bundle; this is the
// shipped *server*, which serves that same bundle itself in production. The
// two do not send the same headers (preview has no helmet), so the deployable
// project needs its own base URL rather than the proxy's. The port has to
// match the target of the preview proxy in client/vite.config.js, which is how
// the chromium project reaches this same server.
const SERVER_PORT = 5000;
const serverURL = `http://localhost:${SERVER_PORT}`;

// The fake Strava (e2e/fakeStrava.js) that strava.spec.js connects to. The
// server's STRAVA_BASE_URL points at it, so the browser's trip to "Strava"
// lands here, and so do the server's own calls. Its webhook settings are the
// fake's too, so the spec can deliver an event as Strava would.
const FAKE_STRAVA_PORT = 5099;
const fakeStravaURL = `http://127.0.0.1:${FAKE_STRAVA_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  // These share one database and one account namespace, so they run in order.
  fullyParallel: false,
  workers: 1,
  // A smoke suite that needs retries to pass is telling you something, but a
  // single CI retry keeps an infrastructure hiccup from blocking a merge.
  retries: process.env.CI ? 1 : 0,
  // Fail the run rather than pass silently if someone leaves a .only behind.
  forbidOnly: Boolean(process.env.CI),
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],

  use: {
    baseURL,
    // Sign-up and the home flow start in the region's units (preferredUnits), and
    // the specs type into the ft and lb fields, so the locale is pinned to en-US.
    locale: "en-US",
    trace: "on-first-retry",
    // Geolocation is left denied on purpose. The dashboard asks for coordinates
    // to fetch weather and air quality; denying it keeps the suite off two live
    // upstreams and exercises the app's own "location unavailable" path.
    permissions: []
  },

  // Chromium only. This suite checks wiring, accessibility and response
  // headers, not how each engine paints a page, so a browser matrix would
  // triple the CI time for very little extra signal. Add one if a
  // browser-specific defect ever actually shows up.
  //
  // Two projects, because they point at two different origins. Everything
  // except deployable.spec.js runs against `vite preview`, which is the
  // shipped bundle but NOT the shipped server -- preview has no helmet, so a
  // response header set by express is invisible to it. `deployable` closes
  // that by pointing a browser at the express origin, which is the thing
  // actually deployed. See e2e/deployable.spec.js.
  projects: [
    {
      name: "chromium",
      testIgnore: /(deployable|offline|strava)\.spec\.js/,
      // vite preview serves the built bundle, worker included. Blocking it
      // keeps every request on the network, where these specs and page.route
      // see it; the worker's own specs run in "deployable".
      use: { ...devices["Desktop Chrome"], serviceWorkers: "block" }
    },
    {
      name: "deployable",
      // offline.spec.js reloads with no network, which only the worker answers.
      // strava.spec.js follows a redirect to the fake Strava and back to the
      // server's callback, which is the server's own origin, as in production.
      testMatch: /(deployable|offline|strava)\.spec\.js/,
      use: { ...devices["Desktop Chrome"], baseURL: serverURL }
    }
  ],

  webServer: [
    {
      command: "npm run start -w server",
      url: `${serverURL}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        // Deliberately NOT NODE_ENV=test. index.js guards its `startServer()`
        // call with `NODE_ENV !== "test" && !VITEST` so the unit suite can
        // import `app` without binding a port -- set it here and the process
        // loads, exports, and exits 0 with no output at all.
        //
        // Without it the env preflight runs, which is the point: it needs
        // DATABASE_URL, and `npm run -w server` is what puts the CWD in
        // server/ so dotenv finds server/.env.
        PORT: String(SERVER_PORT),
        // The preview origin. The chromium project reaches the API through the
        // preview proxy, which passes the browser's Origin header through
        // unchanged, so express sees the preview origin on its POSTs and
        // DELETEs. The deployable project talks to the server from the
        // server's own origin, which corsPolicy.js allows without being
        // listed (outside production, because localhost is loopback): leaving
        // it out here is what proves that. CORS itself is
        // covered by index.cors.test.js and corsPolicy.test.js.
        CLIENT_ORIGIN: baseURL,
        LOG_LEVEL: "warn",
        // Empty, not absent: dotenv fills only absent keys, so this keeps a
        // key in server/.env from reaching Gemini. Plans are built by rule and
        // their notes written by rule, so plan.spec.js is deterministic.
        GEMINI_API_KEY: "",
        // Strava (roadmap C2), pointed at the fake. Fixture values: the key is
        // 32 zero bytes, as the server's own tests use.
        STRAVA_CLIENT_ID: "e2e",
        STRAVA_CLIENT_SECRET: "e2e-secret",
        STRAVA_TOKEN_KEY: Buffer.alloc(32).toString("base64"),
        STRAVA_BASE_URL: fakeStravaURL,
        STRAVA_WEBHOOK_VERIFY_TOKEN: "e2e-verify",
        STRAVA_WEBHOOK_SUBSCRIPTION_ID: "4242"
      }
    },
    {
      command: "node e2e/fakeStrava.js",
      url: `${fakeStravaURL}/__control`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: { FAKE_STRAVA_PORT: String(FAKE_STRAVA_PORT) }
    },
    {
      command: "npm run preview -w client",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000
    }
  ]
});
