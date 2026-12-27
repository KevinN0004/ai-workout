import { expect, test } from "@playwright/test";

// The only browser coverage of the thing that actually deploys.
//
// Every other test here talks to `vite preview`, which serves the shipped
// bundle but is not the shipped server: it has no helmet, so no response
// header express sets is visible to it, and it proxies only /api. The CI
// container job does smoke the express origin, but with
// `curl | grep 'id="root"'` -- and curl does not enforce CSP, so it passes
// against a page that cannot run.
//
// That combination shipped a blank page. `default-src 'none'` was correct
// while this process served JSON only; once it began serving the SPA it
// blocked the bundle's own script and stylesheet, and #root stayed empty.
// `/api/ready` answered 200 throughout, so the deploy reported success.
//
// This project points a browser at the express origin. If it passes, the
// deployable renders.

/**
 * Collects the two independent signals a CSP violation produces: the console
 * report, and the request failing with errorText "csp". Either alone can miss
 * a case, and the console text is what makes a failure readable.
 */
const watchForCspViolations = (page) => {
  const consoleViolations = [];
  const blockedRequests = [];

  page.on("console", (message) => {
    const text = message.text();
    if (/Content Security Policy|violates the following/i.test(text)) {
      consoleViolations.push(text);
    }
  });
  page.on("requestfailed", (request) => {
    if (request.failure()?.errorText === "csp") blockedRequests.push(request.url());
  });

  return { consoleViolations, blockedRequests };
};

test.describe("the express-served deployable", () => {
  test("renders the app, with no CSP violations", async ({ page }) => {
    const { consoleViolations, blockedRequests } = watchForCspViolations(page);
    // Chromium reports a feature it does not know as an error with the header.
    /** @type {string[]} */
    const policyWarnings = [];
    page.on("console", (message) => {
      if (/Permissions-Policy|Unrecognized feature/i.test(message.text())) {
        policyWarnings.push(message.text());
      }
    });

    const response = await page.goto("/", { waitUntil: "networkidle" });

    // Assert on the violations before the render, so a failure names the
    // directive that broke rather than only reporting an empty page.
    expect(consoleViolations).toEqual([]);
    expect(blockedRequests).toEqual([]);
    // Only this project sees the headers express sets.
    expect(response?.headers()["permissions-policy"]).toContain("geolocation=(self)");
    expect(policyWarnings).toEqual([]);

    // The bundle executed. An empty #root is exactly what the CSP defect
    // produced, and it is indistinguishable from a served shell by curl.
    const rootContent = await page.locator("#root").innerHTML();
    expect(rootContent.length).toBeGreaterThan(0);
    await expect(page.locator("#root")).toContainText(/\S/);
  });

  test("loads the font chain the stylesheet asks for", async ({ page }) => {
    const { consoleViolations } = watchForCspViolations(page);

    await page.goto("/", { waitUntil: "networkidle" });

    // The built CSS @imports fonts.googleapis.com, which then resolves font
    // files from fonts.gstatic.com -- two directives, style-src and font-src.
    // Asserting the computed family alone would pass on the system fallback,
    // so check that faces actually loaded too.
    const loadedFaces = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.fonts.size;
    });
    expect(loadedFaces).toBeGreaterThan(0);

    const fontFamily = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(fontFamily).toContain("Space Grotesk");

    expect(consoleViolations).toEqual([]);
  });

  test("reaches its own API from its own origin", async ({ page }) => {
    const { consoleViolations, blockedRequests } = watchForCspViolations(page);

    const responses = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/")) responses.push(response.url());
    });

    await page.goto("/", { waitUntil: "networkidle" });

    // connect-src. The app calls /api/auth/me on load; a 401 for an anonymous
    // visitor is the expected answer, and what matters is that the request was
    // made at all rather than refused by the policy.
    expect(responses.length).toBeGreaterThan(0);
    expect(consoleViolations).toEqual([]);
    expect(blockedRequests).toEqual([]);
  });

  test("serves a client route from the shell but still 404s an unknown /api path", async ({
    page
  }) => {
    // The SPA fallback and its /api guard, exercised through the same origin
    // that serves them rather than through the preview proxy.
    const clientRoute = await page.goto("/dashboard/settings");
    expect(clientRoute.status()).toBe(200);
    expect(clientRoute.headers()["content-type"]).toContain("text/html");

    const missingApi = await page.request.get("/api/definitely-not-a-route");
    expect(missingApi.status()).toBe(404);
    expect(await missingApi.text()).not.toContain('id="root"');
    // JSON, as every /api answer is, so the client can read the error.
    expect(missingApi.headers()["content-type"]).toContain("application/json");
    expect(await missingApi.json()).toEqual({ error: "Not found." });
  });

  test("caches hashed assets immutably and the shell not at all", async ({ page }) => {
    // Vite's filenames are content-addressed precisely so they can be cached
    // forever. The shell must not be, or a visitor keeps a cached page
    // pointing at a bundle that no longer exists.
    const shell = await page.request.get("/");
    expect(shell.headers()["cache-control"]).toContain("no-cache");

    await page.goto("/", { waitUntil: "networkidle" });
    const assetUrl = await page.evaluate(() => {
      const script = document.querySelector('script[src*="/assets/"]');
      return script ? script.getAttribute("src") : "";
    });
    expect(assetUrl).toContain("/assets/");

    const asset = await page.request.get(assetUrl);
    expect(asset.headers()["cache-control"]).toContain("immutable");
    expect(asset.headers()["cache-control"]).toContain("max-age=31536000");
  });
});

// The installable shell (docs/specs/2026-11-06-offline-ready-pwa-design.md).
// Only this project lets the worker run, and only the express origin sends the
// CSP that has to allow the manifest.
test.describe("the installable shell", () => {
  /** Loads the page and waits until the worker controls it. */
  const loadControlled = async (page) => {
    await page.goto("/", { waitUntil: "networkidle" });
    await page.evaluate(() => navigator.serviceWorker.ready);
    // A first install controls the next load, not the one that installed it.
    await page.reload({ waitUntil: "networkidle" });
    await expect
      .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
      .toBe(true);
  };

  test("installs its worker, which then controls the page, with no CSP violation", async ({
    page
  }) => {
    const { consoleViolations, blockedRequests } = watchForCspViolations(page);

    await loadControlled(page);

    expect(consoleViolations).toEqual([]);
    expect(blockedRequests).toEqual([]);
  });

  test("serves the manifest as a manifest, revalidated on every load", async ({ page }) => {
    const manifest = await page.request.get("/manifest.webmanifest");

    expect(manifest.status()).toBe(200);
    expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
    expect(manifest.headers()["cache-control"]).toContain("no-cache");
    expect(await manifest.json()).toMatchObject({ short_name: "PATH", start_url: "/dashboard" });

    await page.goto("/", { waitUntil: "networkidle" });
    expect(await page.locator('link[rel="manifest"]').getAttribute("href")).toBe(
      "/manifest.webmanifest"
    );
  });

  test("leaves an /api path to the server, never the cached shell", async ({ page }) => {
    await loadControlled(page);

    const missing = await page.goto("/api/definitely-not-a-route");

    expect(missing.status()).toBe(404);
    expect(await missing.text()).not.toContain('id="root"');
    // The server's own JSON 404 reached the page, not a copy the worker made.
    expect(missing.headers()["content-type"]).toContain("application/json");
  });

  test("opens with no network, from the worker's cache", async ({ page, context }) => {
    await loadControlled(page);

    await context.setOffline(true);
    try {
      // The network really is gone: a request the worker does not answer fails.
      const reached = await page.evaluate(() =>
        fetch("/api/health").then(
          () => "reached",
          () => "failed"
        )
      );
      expect(reached).toBe("failed");

      const shell = await page.reload();
      expect(shell.fromServiceWorker()).toBe(true);
      await expect(page.locator("#root")).toContainText(/\S/);
    } finally {
      await context.setOffline(false);
    }
  });
});

// The dashboard's weather is the one request the browser makes to another origin's API
// (docs/specs/2026-12-26-browser-direct-weather-design.md), and only this project sends the
// policy that has to allow it. Open-Meteo itself is stubbed.
test.describe("the dashboard's weather", () => {
  test.use({
    // So page.route sees the request.
    serviceWorkers: "block",
    permissions: ["geolocation"],
    geolocation: { latitude: 51.5074, longitude: -0.1278 }
  });

  test("asks Open-Meteo from the browser, which the policy allows", async ({ page }) => {
    const { consoleViolations, blockedRequests } = watchForCspViolations(page);
    /** @type {URL[]} */
    const asked = [];
    await page.route("https://api.open-meteo.com/**", (route) => {
      asked.push(new URL(route.request().url()));
      return route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: { current: { temperature_2m: 12.5, weather_code: 0 } }
      });
    });
    // Air quality stays on the server, whose upstream this suite keeps off.
    await page.route("**/api/air-quality/**", (route) => route.fulfill({ json: {} }));

    const password = "weather-password-123";
    const csrfHeader = async () => {
      const cookie = (await page.context().cookies()).find(({ name }) => name === "csrfToken");
      return { "x-csrf-token": decodeURIComponent(cookie?.value || "") };
    };
    await page.request.get("/api/csrf-token");
    const signup = await page.request.post("/api/auth/signup", {
      headers: await csrfHeader(),
      data: {
        email: `weather-${Date.now()}@example.test`,
        password,
        rememberMe: false,
        profile: {
          firstName: "Jordan",
          lastName: "Lee",
          age: 28,
          heightCm: 175,
          weightKg: 72,
          sex: "Female"
        }
      }
    });
    expect(signup.ok()).toBe(true);

    try {
      await page.goto("/dashboard");

      // The weather card alone: "Today at a glance" repeats its summary.
      const card = page.locator("article", { has: page.locator(".weather-credit") });
      await expect(card.getByText("Outdoor session is recommended today.")).toBeVisible();
      await expect(card.getByText("12.5 C, Clear sky")).toBeVisible();
      // Two decimals, about 1 km, is all that leaves the browser.
      expect(asked[0].searchParams.get("latitude")).toBe("51.51");
      expect(asked[0].searchParams.get("longitude")).toBe("-0.13");
      expect(consoleViolations).toEqual([]);
      expect(blockedRequests).toEqual([]);
    } finally {
      const deleted = await page.request.delete("/api/auth/me", {
        headers: await csrfHeader(),
        data: { password }
      });
      expect(deleted.ok()).toBe(true);
    }
  });
});
