import request from "supertest";
import { describe, expect, test, vi } from "vitest";
import { app } from "../index.js";

// The CSP had no test at all, which is how it came to block the application's
// own bundle. `default-src 'none'` was right while this process served JSON;
// once it began serving the SPA from its own origin it blocked the script and
// the stylesheet, and the page rendered empty while /api/ready still answered
// 200 -- so every automated check, including the container smoke test, passed.
//
// These are the cheap guard. e2e/deployable.spec.js is the one that proves the
// page actually runs; a header can be well-formed and still wrong.

const getCsp = async () => {
  const response = await request(app).get("/api/health");
  return String(response.headers["content-security-policy"] || "");
};

/**
 * Reads one directive's value out of the policy string.
 * @param {string} policy
 * @param {string} name
 */
const directive = (policy, name) => {
  const found = policy
    .split(";")
    .map((part) => part.trim())
    .find((part) => part === name || part.startsWith(`${name} `));
  return found ? found.slice(name.length).trim() : "";
};

describe("the content security policy", () => {
  test("is sent at all", async () => {
    expect(await getCsp()).not.toBe("");
  });

  test("still denies everything by default", async () => {
    // The allowances below are additions to a closed default, not a relaxation
    // of it. If this ever becomes 'self' the rest of the policy stops meaning
    // what it appears to mean.
    expect(directive(await getCsp(), "default-src")).toBe("'none'");
  });

  test("allows the bundle's own script and stylesheet", async () => {
    const policy = await getCsp();

    // Without these two the application renders a blank page. That is not a
    // hypothetical: it is the defect this file exists for.
    expect(directive(policy, "script-src")).toContain("'self'");
    expect(directive(policy, "style-src")).toContain("'self'");
  });

  test("allows the Google Fonts chain the stylesheet depends on", async () => {
    const policy = await getCsp();

    // The built CSS @imports googleapis, whose response then points at
    // gstatic. Allowing one without the other loads a stylesheet that cannot
    // fetch its own fonts, so both are named.
    expect(directive(policy, "style-src")).toContain("https://fonts.googleapis.com");
    expect(directive(policy, "font-src")).toContain("https://fonts.gstatic.com");
  });

  test("allows the app to call its own API", async () => {
    // connect-src falls back to default-src when absent, so omitting it means
    // every fetch is refused -- including the /api/auth/me the client issues
    // on load.
    expect(directive(await getCsp(), "connect-src")).toContain("'self'");
  });

  test("allows the browser to ask Open-Meteo for the weather, and nothing else", async () => {
    expect(directive(await getCsp(), "connect-src")).toBe("'self' https://api.open-meteo.com");
  });

  test("allows the app's own web app manifest", async () => {
    // manifest-src falls back to default-src when absent, so without it the
    // browser refuses manifest.webmanifest and the app cannot be installed.
    expect(directive(await getCsp(), "manifest-src")).toBe("'self'");
  });

  test("allows the image hosts the app actually renders from", async () => {
    const imgSrc = directive(await getCsp(), "img-src");

    expect(imgSrc).toContain("'self'");
    // wger serves exercise imagery, placehold.co stands in when it has none,
    // themealdb the meal thumbnails. data:/blob: are the PDF export path.
    expect(imgSrc).toContain("https://wger.de");
    expect(imgSrc).toContain("https://placehold.co");
    expect(imgSrc).toContain("https://www.themealdb.com");
    expect(imgSrc).toContain("data:");
    expect(imgSrc).toContain("blob:");
  });

  test("does not reach for 'unsafe-inline'", async () => {
    // The usual reflex when a stylesheet is blocked, and it was not needed
    // here: React applies its style prop through the CSSOM, which style-src
    // does not govern. Verified in a browser with zero violations. Adding it
    // later should be a deliberate decision, not a debugging leftover.
    expect(await getCsp()).not.toContain("unsafe-inline");
  });

  test("keeps the framing and object protections", async () => {
    const policy = await getCsp();

    expect(directive(policy, "frame-ancestors")).toBe("'none'");
    expect(directive(policy, "object-src")).toBe("'none'");
  });
});

// helmet sets no Permissions-Policy, so the app sends its own: the two
// features it uses stay on for its own origin, and the rest are off.
describe("the permissions policy", () => {
  const getPolicy = async () => {
    const response = await request(app).get("/api/health");
    return String(response.headers["permissions-policy"] || "");
  };

  /**
   * One feature's allowlist as the header writes it, or null when absent.
   * @param {string} policy
   * @param {string} feature
   */
  const allowlist = (policy, feature) =>
    policy
      .split(",")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${feature}=`))
      ?.slice(feature.length + 1) ?? null;

  test("is sent", async () => {
    expect(await getPolicy()).not.toBe("");
  });

  test("keeps the two features the app uses for its own origin", async () => {
    const policy = await getPolicy();

    // The dashboard's weather reads the location; in-gym mode keeps the screen on.
    expect(allowlist(policy, "geolocation")).toBe("(self)");
    expect(allowlist(policy, "screen-wake-lock")).toBe("(self)");
  });

  test.each(["camera", "microphone", "payment", "usb", "display-capture"])(
    "switches %s off",
    async (feature) => {
      expect(allowlist(await getPolicy(), feature)).toBe("()");
    }
  );

  // Chromium on Linux does not know `bluetooth` and logs an error for the whole
  // header (CI's E2E run, 2026-12-15). Left out, it keeps the browser default:
  // the app's own pages only, and the CSP lets no one frame the app.
  test("names no feature Chromium on Linux rejects", async () => {
    expect(allowlist(await getPolicy(), "bluetooth")).toBeNull();
  });
});

describe("the policy's Sentry allowances", () => {
  // The client's DSN is read once at import, so each case gets a freshly
  // imported app. The key is always assigned, never deleted: index.js calls
  // dotenv.config() at module scope and dotenv fills in absent keys, so a
  // deleted one would hand the app whatever server/.env says.
  /**
   * @param {string} value
   */
  const cspWithClientDsn = async (value) => {
    vi.resetModules();
    const previous = process.env.VITE_SENTRY_DSN;
    process.env.VITE_SENTRY_DSN = value;
    try {
      const { app: freshApp } = await import("../index.js");
      const response = await request(freshApp).get("/api/health");
      return String(response.headers["content-security-policy"] || "");
    } finally {
      // Assigning undefined stores the string "undefined", so an absent key
      // has to be deleted rather than assigned back.
      if (previous === undefined) delete process.env.VITE_SENTRY_DSN;
      else process.env.VITE_SENTRY_DSN = previous;
    }
  };

  test("name the one ingest host the client was built to report to", async () => {
    const policy = await cspWithClientDsn("https://publickey@o123.ingest.us.sentry.io/456");

    // Exactly that origin: not a sentry.io wildcard, which would let an
    // injected script report into any project, and not the key or the path.
    expect(directive(policy, "connect-src")).toBe(
      "'self' https://api.open-meteo.com https://o123.ingest.us.sentry.io"
    );
    expect(policy).not.toContain("publickey");
    // Replay's compression worker is started from a blob: URL.
    expect(directive(policy, "worker-src")).toBe("'self' blob:");
  });

  test.each([
    ["unset", ""],
    ["not a URL", "not a dsn"],
    // Parses, but its origin is the string "null" -- which must not reach
    // the policy as a source.
    ["not http(s)", "javascript:alert(1)"]
  ])("add nothing when the DSN is %s", async (_label, value) => {
    const policy = await cspWithClientDsn(value);

    expect(directive(policy, "connect-src")).toBe("'self' https://api.open-meteo.com");
    expect(directive(policy, "worker-src")).toBe("");
  });
});

// NODE_ENV is read once at import, so each request under a given value goes to a
// freshly imported app; the key is always assigned back, never deleted, for the
// dotenv reason above.
/**
 * @param {string} nodeEnv
 * @param {string} path
 */
const getUnder = async (nodeEnv, path) => {
  vi.resetModules();
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    const { app: freshApp } = await import("../index.js");
    return await request(freshApp).get(path);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
};

// HSTS keeps browsers on HTTPS for a year once they have seen the site over it,
// and covers every response, the SPA's pages included. It is off outside
// production, where it would hold the browser to HTTPS on localhost. There is
// no preload: that needs a domain of the app's own (D4).
describe("the HSTS header", () => {
  /**
   * @param {string} nodeEnv
   * @param {string} path
   */
  const hstsIn = async (nodeEnv, path) =>
    (await getUnder(nodeEnv, path)).headers["strict-transport-security"];

  test.each(["/api/health", "/", "/api/no-such-route"])(
    "is sent in production on %s, for a year and every subdomain",
    async (path) => {
      expect(await hstsIn("production", path)).toBe("max-age=31536000; includeSubDomains");
    }
  );

  test.each(["development", "test"])("is not sent when NODE_ENV is %s", async (nodeEnv) => {
    expect(await hstsIn(nodeEnv, "/api/health")).toBeUndefined();
  });
});

// The session and CSRF cookies take their Secure flag from one setting, read
// from NODE_ENV. Without it a browser also sends them over plain HTTP.
describe("the cookies' Secure flag", () => {
  test.each([
    ["production", true],
    ["development", false]
  ])("under NODE_ENV=%s, is set: %s", async (nodeEnv, secure) => {
    const response = await getUnder(nodeEnv, "/api/csrf-token");
    const cookie = String(response.headers["set-cookie"]);

    expect(cookie).toContain("SameSite=Lax");
    expect(cookie.includes("; Secure")).toBe(secure);
  });
});

// An /api answer can hold the account's email, workouts and meals, and the
// browser would otherwise keep it in its HTTP cache after sign-out. Nothing
// reads /api from that cache: the service worker caches no API answer, and
// the offline copy is in localStorage.
describe("the API's cache policy", () => {
  test.each([
    ["a public answer", "get", "/api/health"],
    ["a signed-out answer", "get", "/api/auth/me"],
    ["an unknown API path", "get", "/api/no-such-route"],
    ["a write refused by the CSRF check", "post", "/api/profile"]
  ])("keeps %s out of every cache", async (_label, method, path) => {
    const response = await request(app)[/** @type {"get" | "post"} */ (method)](path);

    expect(response.headers["cache-control"]).toBe("no-store");
  });
});
