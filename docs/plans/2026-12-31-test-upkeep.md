# Test Upkeep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The client suite prints nothing and fails a test that does, its shared setup lives once, its four long files are split by concern, the E2E specs sign up and delete accounts one way, and eight components tell assistive technology which button is chosen.

**Architecture:** `client/src/test/setup.js` records console errors and warnings and fails the test that printed one, once each source is fixed. Shared stand-ins move into `client/src/test/`, and a script builds the split files from whole `describe` blocks, so tests move without being retyped. `e2e/account.js` holds the account steps. The chosen buttons gain `aria-pressed`, `aria-current` or `aria-selected`.

**Tech Stack:** Vitest 5, Testing Library, jest-dom, Playwright, React 19, JavaScript with JSDoc types (`checkJs`).

**Spec:** `docs/specs/2026-12-31-test-upkeep-design.md`

Every change below was applied to a worktree of `0f18cc1` while the plan was written, and the
results each step expects are the ones it gave there. The files and patches were then removed.

## Global constraints

- Run every command from the repository root, with an uppercase drive letter (`D:/...`), in
  Git Bash. A lowercase drive makes Vitest load modules twice. In a new worktree, run
  `npm install` first.
- Logs, reports and the tools at the end go in a folder outside the repository:
  `W="$(cygpath -m "$(mktemp -d)")"`. Write tools and patches with the Write tool, not a
  heredoc.
- Gates before each PR: `npm run lint`, `npm run typecheck`, `npm run format:check`,
  `npm run knip`, `npm test`, `npm run build`, and `npm run test:coverage`.
- Server tests need Postgres. Never read `server/.env` or `.postgres-pw`. In a checkout with
  `server/.env`, `export REDIS_URL= REDIS_HOST= SENTRY_DSN=` first. In a worktree without it,
  use a throwaway cluster, and stop it when done:

```bash
PG="C:/Program Files/PostgreSQL/18/bin"
"$PG/initdb.exe" -A trust -E UTF8 --locale=C -U postgres -D "$W/pgdata" > "$W/initdb.log" 2>&1
"$PG/pg_ctl.exe" start -D "$W/pgdata" -o "-p 55666 -h 127.0.0.1" -l "$W/pg.log" -w > "$W/pg_ctl.log" 2>&1
"$PG/createdb.exe" -h 127.0.0.1 -p 55666 -U postgres ai_workout
export REDIS_URL= REDIS_HOST= SENTRY_DSN= DATABASE_URL=postgres://postgres@127.0.0.1:55666/ai_workout
npm -w server run migrate:postgres
# ... the gates ...
"$PG/pg_ctl.exe" stop -D "$W/pgdata" -m fast
```

- Every new source file opens with a header comment of at most four lines of text, and every
  export has a prose `/** */` summary (`docs/code-readability-sop.md`).
- No coverage floor changes. Tasks 1 to 3 keep `main`'s covered counts, which on `0f18cc1`
  were client 6717/6762 statements, 4354/4536 branches, 1556/1562 functions and 5997/6015
  lines. If `main` has moved, take them from `main`'s own run.
- Commit and push only when the owner asks. Each merge needs the owner to name the PR.
- PRs: the spec and this plan (with `docs/README.md`), then Tasks 1 to 5, one each, then the
  close-out. Each task branches from `main` with the earlier ones merged.

## Files

| File                                                                                   | Change | Task |
| -------------------------------------------------------------------------------------- | ------ | ---- |
| `client/src/test/setup.js`, eight test files                                           | modify | 1    |
| `docs/adr/0021-a-test-that-prints-fails.md`                                            | create | 1    |
| `docs/adr/README.md`, `CLAUDE.md`                                                      | modify | 1, 2 |
| `client/src/test/helpers.js`                                                           | create | 2    |
| 22 client test files                                                                   | modify | 2    |
| `client/src/test/eventDeps.js`, `appMocks.jsx`, `appHarness.jsx`, `dashboardData.js`   | create | 3    |
| `client/src/lib/__tests__/events.{account,auth,dashboard,logs,plan}.test.js`           | create | 3    |
| `client/src/__tests__/App.{dashboard,personal,session}.test.jsx`                       | create | 3    |
| `client/src/hooks/__tests__/useDashboardData.ambient.test.jsx`                         | create | 3    |
| `client/src/lib/__tests__/events.test.js`, `events.handlers.test.js`                   | delete | 3    |
| `client/src/__tests__/App.test.jsx`, `events.pdf.test.js`, `useDashboardData.test.jsx` | modify | 3    |
| `e2e/account.js`                                                                       | create | 4    |
| `e2e/{a11y,offline,plan,session,smoke,strava}.spec.js`, `e2e/README.md`                | modify | 4    |
| eight components and their eight test files                                            | modify | 5    |
| `docs/specs/2026-12-31-test-upkeep-design.md`                                          | modify | 6    |

---

### Task 1: The client suite prints nothing, and a test that prints fails (PR 1)

**Files:**

- Modify: `client/src/test/setup.js`, `App.test.jsx`, `App.settingsProfile.test.jsx`,
  `useDashboardData.test.jsx`, `DashboardPage.test.jsx`, `HealthCard.test.jsx`,
  `MealView.test.jsx`, `usePreviewDerivedData.test.jsx`,
  `usePreviewWeekParticleAnimation.test.jsx`, `docs/adr/README.md`, `CLAUDE.md`
- Create: `docs/adr/0021-a-test-that-prints-fails.md`

- [ ] **Step 1: Branch**

```bash
git switch -c test/quiet-client-suite
```

- [ ] **Step 2: Add the guard**

Apply to `client/src/test/setup.js`:

```diff
diff --git a/client/src/test/setup.js b/client/src/test/setup.js
index 3ab663a..33b584b 100644
--- a/client/src/test/setup.js
+++ b/client/src/test/setup.js
@@ -1,7 +1,29 @@
 import "@testing-library/jest-dom/vitest";
-import { afterEach, vi } from "vitest";
+import { format } from "node:util";
+import { afterAll, afterEach, vi } from "vitest";
 import { markAnswered } from "../lib/connection";

+// A console error or warning fails the test that printed it: React's act()
+// warnings and a library's complaints would otherwise pass unseen, since Vitest
+// hides a passing test's output when an agent runs it (decision record 0021).
+// A test that expects one replaces console.error or console.warn with its own spy.
+/** @type {string[]} */
+const printed = [];
+for (const method of /** @type {const} */ (["error", "warn"])) {
+  const original = console[method].bind(console);
+  console[method] = (...args) => {
+    printed.push(`console.${method}: ${format(...args)}`);
+    original(...args);
+  };
+}
+const failOnConsole = () => {
+  const messages = printed.splice(0);
+  if (messages.length) throw new Error(`Unexpected console output:\n${messages.join("\n")}`);
+};
+// Hooks here run after the test file's own, so its cleanup is checked too.
+afterEach(failOnConsole);
+afterAll(failOnConsole);
+
 // The connection store lives for a whole test file. A test whose request got
 // no answer leaves it offline, so each test hands the next an online page.
 afterEach(() => {
```

- [ ] **Step 3: See it fail**

```bash
(cd client && npx vitest run --sequence.seed=1 > "$W/guard.log" 2>&1); echo "exit=$?"
grep -c "Unexpected console output" "$W/guard.log"
```

Expected: `exit=1`. Tests in `App.test.jsx`, the particle test and others fail with
`Unexpected console output`; which files warn depends on the seed.

- [ ] **Step 4: Fix each source**

Apply (save it as `$W/task1.diff` and `git apply "$W/task1.diff"`, or make the edits by hand if
`main` has moved):

```diff
diff --git a/client/src/__tests__/App.settingsProfile.test.jsx b/client/src/__tests__/App.settingsProfile.test.jsx
index e425835..6b5b417 100644
--- a/client/src/__tests__/App.settingsProfile.test.jsx
+++ b/client/src/__tests__/App.settingsProfile.test.jsx
@@ -1,5 +1,5 @@
-import { fireEvent, render, screen, waitFor } from "@testing-library/react";
-import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
+import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
+import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
 import App from "../App";

 // Drives the assembled feature the way a signed-in visitor does: land on
@@ -84,6 +84,8 @@ const openSettings = async () => {
   window.history.pushState({}, "", "/dashboard/settings");
   render(<App />);
   await waitFor(() => expect(screen.queryByRole("tablist")).toBeTruthy(), { timeout: 5000 });
+  // The dashboard and readings are still on their way; let them arrive inside act.
+  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
 };

 // Reads the value cell beside a row label, distinguishing the label element
@@ -97,6 +99,15 @@ const rowValue = (label) => {
 const profilePost = () =>
   calls.find((c) => c.url.includes("/api/profile") && c.opts?.method === "POST");

+// The dashboard and the settings view are lazy. Loading them once here keeps them
+// from arriving late into whichever test happened to open the page first.
+beforeAll(async () => {
+  stubApi();
+  await openSettings();
+  cleanup();
+  vi.unstubAllGlobals();
+});
+
 beforeEach(() => {
   vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-GB"]);
   vi.spyOn(navigator, "language", "get").mockReturnValue("en-GB");
diff --git a/client/src/__tests__/App.test.jsx b/client/src/__tests__/App.test.jsx
index a49ec34..ed72aeb 100644
--- a/client/src/__tests__/App.test.jsx
+++ b/client/src/__tests__/App.test.jsx
@@ -1,5 +1,5 @@
 import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
-import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
+import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

 // Each holder keeps the props its page was last rendered with, and is read only
 // after that page has rendered; a test that empties one sets it back to null.
@@ -135,6 +135,16 @@ const useLocale = (locale) => {
 };

 describe("App", () => {
+  // React.lazy loads the planner the first time the home page renders it. Loading it
+  // here keeps it from arriving late into whichever test happened to render it first.
+  beforeAll(async () => {
+    stubSession(sessionResponse({}, false));
+    const { unmount } = await renderSettled("/");
+    await screen.findByTestId("planner");
+    unmount();
+    vi.unstubAllGlobals();
+  });
+
   beforeEach(() => {
     home.props = /** @type {HomePageProps} */ (/** @type {unknown} */ (null));
     dash.props = /** @type {DashboardPageProps} */ (/** @type {unknown} */ (null));
@@ -157,18 +167,16 @@ describe("App", () => {
       ["/auth", "auth-page"],
       ["/dashboard", "dashboard-page"],
       ["/plan", "workout-result-page"]
-    ])("%s renders its page", (path, testId) => {
-      setPath(path);
-      render(<App />);
+    ])("%s renders its page", async (path, testId) => {
+      await renderSettled(path);

       expect(screen.getByTestId(testId)).toBeInTheDocument();
     });

-    test("follows the browser's back button", () => {
+    test("follows the browser's back button", async () => {
       // The route is component state, so without the popstate listener the
       // page would stay put while the URL changed underneath it.
-      setPath("/");
-      render(<App />);
+      await renderSettled("/");
       expect(screen.getByTestId("home-page")).toBeInTheDocument();

       act(() => {
@@ -179,22 +187,20 @@ describe("App", () => {
       expect(screen.getByTestId("auth-page")).toBeInTheDocument();
     });

-    test("stops listening once it is gone", () => {
+    test("stops listening once it is gone", async () => {
       // React no longer complains about setting state after unmount, so a
       // leaked listener is invisible from the outside -- the removal itself is
       // what has to be asserted.
       const removed = vi.spyOn(window, "removeEventListener");
-      setPath("/");
-      const { unmount } = render(<App />);
+      const { unmount } = await renderSettled("/");

       unmount();

       expect(removed.mock.calls.some(([type]) => type === "popstate")).toBe(true);
     });

-    test("a trailing slash on the dashboard is normalised away", () => {
-      setPath("/");
-      render(<App />);
+    test("a trailing slash on the dashboard is normalised away", async () => {
+      await renderSettled("/");

       act(() => home.props.go("/dashboard/"));

@@ -202,9 +208,8 @@ describe("App", () => {
       expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
     });

-    test("any other path is navigated to as given", () => {
-      setPath("/");
-      render(<App />);
+    test("any other path is navigated to as given", async () => {
+      await renderSettled("/");

       act(() => home.props.go("/auth"));

@@ -218,35 +223,31 @@ describe("App", () => {
       ["/dashboard/meal", "meal"],
       ["/dashboard/workouts", "workouts"],
       ["/dashboard/settings", "settings"]
-    ])("%s opens the %s view", (path, expected) => {
-      setPath(path);
-      render(<App />);
+    ])("%s opens the %s view", async (path, expected) => {
+      await renderSettled(path);

       expect(dash.props.dashView).toBe(expected);
     });

-    test("a dashboard path it does not recognise leaves the view alone", () => {
+    test("a dashboard path it does not recognise leaves the view alone", async () => {
       // The route still renders the dashboard; only the view selection is
       // skipped, so the visitor keeps whichever view they were on.
-      setPath("/dashboard/not-a-view");
-      render(<App />);
+      await renderSettled("/dashboard/not-a-view");

       expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
       expect(dash.props.dashView).toBe("summary");
     });

-    test("a slug naming an inherited member opens the summary", () => {
+    test("a slug naming an inherited member opens the summary", async () => {
       // As a view, Object itself is a function, and a function as dashView
       // turns off the summary's weather and air-quality load.
-      setPath("/dashboard/constructor");
-      render(<App />);
+      await renderSettled("/dashboard/constructor");

       expect(dash.props.dashView).toBe("summary");
     });

-    test("navigating between dashboard views follows the URL", () => {
-      setPath("/dashboard");
-      render(<App />);
+    test("navigating between dashboard views follows the URL", async () => {
+      await renderSettled("/dashboard");
       expect(dash.props.dashView).toBe("summary");

       act(() => dash.props.go("/dashboard/tips"));
@@ -262,9 +263,8 @@ describe("App", () => {
       vi.useRealTimers();
     });

-    test("the goals form starts with no target weight, 2,200 calories and 3 workouts", () => {
-      setPath("/dashboard/calories");
-      render(<App />);
+    test("the goals form starts with no target weight, 2,200 calories and 3 workouts", async () => {
+      await renderSettled("/dashboard/calories");

       expect(dash.props.goalForm).toEqual({
         targetWeight: "",
@@ -273,11 +273,10 @@ describe("App", () => {
       });
     });

-    test("the progress form starts blank, dated today", () => {
+    test("the progress form starts blank, dated today", async () => {
       vi.useFakeTimers({ toFake: ["Date"] });
       vi.setSystemTime(new Date(2026, 2, 1, 12, 0, 0));
-      setPath("/dashboard/calories");
-      render(<App />);
+      await renderSettled("/dashboard/calories");

       expect(dash.props.progressForm).toEqual({
         date: "2026-03-01",
@@ -1064,10 +1063,9 @@ describe("App", () => {
     test.each([
       ["an imperial visitor", "en-US", "ft", "lb"],
       ["a metric visitor", "en-GB", "cm", "kg"]
-    ])("%s starts in their own units", (_label, locale, heightUnit, weightUnit) => {
+    ])("%s starts in their own units", async (_label, locale, heightUnit, weightUnit) => {
       useLocale(locale);
-      setPath("/");
-      render(<App />);
+      await renderSettled("/");

       expect(home.props.heightUnit).toBe(heightUnit);
       expect(home.props.weightUnit).toBe(weightUnit);
@@ -1084,10 +1082,9 @@ describe("App", () => {
       expect(auth.props.signupWeightUnit).toBe(weightUnit);
     });

-    test("resetting the profile returns to those units rather than the last ones", () => {
+    test("resetting the profile returns to those units rather than the last ones", async () => {
       useLocale("en-US");
-      setPath("/");
-      render(<App />);
+      await renderSettled("/");

       act(() => home.props.setHeightUnit("cm"));
       act(() => home.props.setWeightUnit("kg"));
@@ -1099,10 +1096,9 @@ describe("App", () => {
       expect(home.props.weightUnit).toBe("lb");
     });

-    test("resetting a metric visitor returns them to metric", () => {
+    test("resetting a metric visitor returns them to metric", async () => {
       useLocale("en-GB");
-      setPath("/");
-      render(<App />);
+      await renderSettled("/");

       act(() => home.props.setHeightUnit("ft"));
       act(() => home.props.onResetPersonalFlow());
@@ -1111,9 +1107,8 @@ describe("App", () => {
       expect(home.props.weightUnit).toBe("kg");
     });

-    test("resetting clears what was typed and returns to the basic form", () => {
-      setPath("/");
-      render(<App />);
+    test("resetting clears what was typed and returns to the basic form", async () => {
+      await renderSettled("/");
       act(() =>
         home.props.onPersonalChange(
           /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
@@ -1132,9 +1127,8 @@ describe("App", () => {
   });

   describe("editing the profile", () => {
-    test("each field is set by its own name", () => {
-      setPath("/");
-      render(<App />);
+    test("each field is set by its own name", async () => {
+      await renderSettled("/");

       act(() =>
         home.props.onPersonalChange(
@@ -1155,9 +1149,8 @@ describe("App", () => {
       expect(home.props.personal.sex).toBe("female");
     });

-    test("setting one field leaves the others alone", () => {
-      setPath("/");
-      render(<App />);
+    test("setting one field leaves the others alone", async () => {
+      await renderSettled("/");
       act(() =>
         home.props.onPersonalChange(
           /** @type {import("react").ChangeEvent<HTMLInputElement>} */ (
diff --git a/client/src/hooks/__tests__/useDashboardData.test.jsx b/client/src/hooks/__tests__/useDashboardData.test.jsx
index a2288ec..4a01d3d 100644
--- a/client/src/hooks/__tests__/useDashboardData.test.jsx
+++ b/client/src/hooks/__tests__/useDashboardData.test.jsx
@@ -426,9 +426,9 @@ describe("useDashboardData", () => {
       const { result } = render();
       await waitFor(() => expect(result.current.dashboard).toBeTruthy());

-      result.current.clearDashboardDataState();
+      act(() => result.current.clearDashboardDataState());

-      await waitFor(() => expect(result.current.dashboard).toBeNull());
+      expect(result.current.dashboard).toBeNull();
       expect(result.current.dashError).toBe("");
     });

@@ -1434,7 +1434,7 @@ describe("ambient data", () => {
         setGoalForm
       });

-      await new Promise((resolve) => setTimeout(resolve, 20));
+      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
       const afterReturn = fetchMock.mock.calls.filter(([u]) =>
         String(u).includes("open-meteo")
       ).length;
diff --git a/client/src/pages/dashboard/__tests__/DashboardPage.test.jsx b/client/src/pages/dashboard/__tests__/DashboardPage.test.jsx
index 3919062..d76f4e6 100644
--- a/client/src/pages/dashboard/__tests__/DashboardPage.test.jsx
+++ b/client/src/pages/dashboard/__tests__/DashboardPage.test.jsx
@@ -1,5 +1,5 @@
 import { act, fireEvent, render, screen } from "@testing-library/react";
-import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
+import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

 // The dashboard shell. Most of it is wiring, but three things in it decide
 // what a visitor is told: which session is named as their next one, how long
@@ -249,6 +249,26 @@ afterEach(() => {
   vi.restoreAllMocks();
 });

+// React.lazy loads each view the first time the page renders it. Loading them all here
+// keeps a view from arriving late into whichever test happened to render it first.
+beforeAll(async () => {
+  for (const [dashView, testId] of [
+    ["summary", "summary-view"],
+    ["workouts", "workouts-view"],
+    ["calories", "calories-view"],
+    ["plans", "plans-view"],
+    ["meal", "meal-view"],
+    ["tips", "tips-view"],
+    ["settings", "settings-view"],
+    ["home", "home-view"]
+  ]) {
+    const { unmount } = renderPage({ dashView, workoutModalOpen: true });
+    await screen.findByTestId(testId);
+    await screen.findByTestId("workout-modal");
+    unmount();
+  }
+});
+
 describe("DashboardPage", () => {
   describe("before the account has loaded", () => {
     test("shows the header alone rather than an empty dashboard", () => {
diff --git a/client/src/pages/dashboard/components/__tests__/HealthCard.test.jsx b/client/src/pages/dashboard/components/__tests__/HealthCard.test.jsx
index 356ef7f..379ea8b 100644
--- a/client/src/pages/dashboard/components/__tests__/HealthCard.test.jsx
+++ b/client/src/pages/dashboard/components/__tests__/HealthCard.test.jsx
@@ -1,4 +1,4 @@
-import { fireEvent, render, screen } from "@testing-library/react";
+import { act, fireEvent, render, screen } from "@testing-library/react";
 import { StrictMode } from "react";
 import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
 import HealthCard from "../HealthCard";
@@ -139,8 +139,10 @@ describe("HealthCard", () => {
     health.openHealthConnectSettings.mockRejectedValue(new Error("no settings screen"));
     render(<HealthCard />);
     fireEvent.click(await screen.findByRole("button", { name: "Open Health Connect settings" }));
-    fireEvent(document, new Event("visibilitychange"));
-    await vi.waitFor(() => expect(health.checkAuthorization).toHaveBeenCalledTimes(2));
+    await act(async () => {
+      fireEvent(document, new Event("visibilitychange"));
+    });
+    expect(health.checkAuthorization).toHaveBeenCalledTimes(2);
     expect(health.requestAuthorization).toHaveBeenCalledTimes(1);
     expect(screen.getByRole("button", { name: "Connect" })).toBeTruthy();
     writing.mockRestore();
diff --git a/client/src/pages/dashboard/views/__tests__/MealView.test.jsx b/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
index 7225b63..9cc55ab 100644
--- a/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
+++ b/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
@@ -808,11 +808,11 @@ describe("MealView", () => {
       test("seeds today's date and focuses the name field", async () => {
         // Without the seed the visitor lands on a required date field with no
         // value and has to fill it before anything saves.
-        vi.useFakeTimers();
+        vi.useFakeTimers({ toFake: ["Date"] });
         vi.setSystemTime(new Date("2026-09-10T12:00:00Z"));
         try {
           const { setMealLogForm } = renderView();
-          await vi.waitFor(() => expect(coursePill("All courses")).toBeTruthy());
+          await settled();

           fireEvent.click(screen.getByText("Log first meal"));

@@ -848,11 +848,11 @@ describe("MealView", () => {
         // Angeles (UTC-7), so the UTC date is a day ahead there. The zone is
         // set before the clock, so the instant is the one named.
         process.env.TZ = "America/Los_Angeles";
-        vi.useFakeTimers();
+        vi.useFakeTimers({ toFake: ["Date"] });
         vi.setSystemTime(new Date("2026-09-11T03:00:00Z"));
         try {
           const { setMealLogForm } = renderView();
-          await vi.waitFor(() => expect(coursePill("All courses")).toBeTruthy());
+          await settled();

           fireEvent.click(screen.getByText("Log first meal"));

diff --git a/client/src/pages/home/preview/hooks/__tests__/usePreviewDerivedData.test.jsx b/client/src/pages/home/preview/hooks/__tests__/usePreviewDerivedData.test.jsx
index 31d38a0..a97ae0e 100644
--- a/client/src/pages/home/preview/hooks/__tests__/usePreviewDerivedData.test.jsx
+++ b/client/src/pages/home/preview/hooks/__tests__/usePreviewDerivedData.test.jsx
@@ -1042,7 +1042,8 @@ describe("usePreviewDerivedData", () => {
     test("an environment with no working Intl assumes US rather than throwing", () => {
       vi.spyOn(navigator, "languages", "get").mockReturnValue(["en"]);
       vi.spyOn(navigator, "language", "get").mockReturnValue("en");
-      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
+      // A function, not an arrow: the hook calls it with `new`.
+      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function unavailable() {
         throw new Error("Intl unavailable");
       });

diff --git a/client/src/pages/home/preview/hooks/__tests__/usePreviewWeekParticleAnimation.test.jsx b/client/src/pages/home/preview/hooks/__tests__/usePreviewWeekParticleAnimation.test.jsx
index dfa2a2c..b9649c8 100644
--- a/client/src/pages/home/preview/hooks/__tests__/usePreviewWeekParticleAnimation.test.jsx
+++ b/client/src/pages/home/preview/hooks/__tests__/usePreviewWeekParticleAnimation.test.jsx
@@ -176,6 +176,12 @@ beforeEach(() => {
   // Mid-range, so every randomBetween lands on its midpoint and every
   // `Math.random() > threshold` takes the same side each run.
   vi.spyOn(Math, "random").mockReturnValue(0.5);
+  // Most tables here hold no text, so the text step has nothing to move, and
+  // anime.js says so. Anything else it or React prints still fails the test.
+  const warn = console.warn;
+  vi.spyOn(console, "warn").mockImplementation((message, ...rest) => {
+    if (!String(message).startsWith("No target found")) warn(message, ...rest);
+  });
 });

 afterEach(() => {
```

- [ ] **Step 5: Run twenty seeds**

```bash
for seed in $(seq 1 20); do
  (cd client && npx vitest run --sequence.seed=$seed > "$W/seed-$seed.log" 2>&1); echo "seed=$seed exit=$?"
done
```

Expected: every line `exit=0`. A new warning names its test; fix it at its source.

- [ ] **Step 6: The decision record and the rule**

Create `docs/adr/0021-a-test-that-prints-fails.md`:

```md
# 0021. A test that prints fails

Accepted. Decided on 2026-12-31 in the second phase of the test overhaul
(`docs/specs/2026-12-31-test-upkeep-design.md`).

## Decision

`client/src/test/setup.js` records every `console.error` and `console.warn`, and fails the test,
or the file, that printed one. A test that expects output replaces the method with its own spy.

## Why

Vitest hides a passing test's console output when an agent runs it, so a plain run looked
clean while React warned about updates outside `act()`, a lazy part loading late, and a mock
the hook calls with `new`. Over twelve shuffle seeds, 30 tests in six files warned about
`act()`, and which ones changed from one order to the next.

## Consequences

- A warning fails the run that prints it, and the seed in the log replays it. As with
  shuffling, it can fail a pull request that did not cause it; the fix is at the source, not a
  rerun.
- A file that renders a lazy part loads it once in `beforeAll`.
- `console.log` is left alone: the lint rule keeps it out of the source.
- The server suite is not covered.
```

In `docs/adr/README.md`, add after the 0020 row:

```md
| [0021](0021-a-test-that-prints-fails.md) | Fail a client test that prints a console error or warning |
```

In `CLAUDE.md`, after the "Both suites run in a shuffled order" bullet, add:

```md
- **A client test that prints a console error or warning fails** (`client/src/test/setup.js`).
  Fix it at its source, load a lazy part once in `beforeAll`, and replace the console method
  with a spy only where a test expects the output
  ([0021](docs/adr/0021-a-test-that-prints-fails.md)).
```

Then `npx prettier --write docs/adr/README.md docs/adr/0021-a-test-that-prints-fails.md CLAUDE.md`.

- [ ] **Step 7: Gates and commit**

Run the gates. Coverage counts equal `main`'s. Then, when the owner asks:

```bash
git add client/src CLAUDE.md docs/adr
git commit -m "test: fail a client test that prints a console error or warning" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 2: One copy of each helper (PR 2)

**Files:**

- Create: `client/src/test/helpers.js`
- Modify: the 22 test files `use-helpers.cjs` names, `CLAUDE.md`

**Interfaces produced:** `jsonResponse(body, ok = true, status) -> Response`,
`deferred() -> { promise, resolve, reject }`, `stubMatchMedia(reduced)`,
`submitEvent() -> FormEvent`, `tick(ms)`.

- [ ] **Step 1: Branch, and record the test names**

```bash
git switch -c test/shared-helpers
(cd client && npx vitest run --sequence.seed=1 --reporter=json --outputFile="$W/before.json" > "$W/before.log" 2>&1); echo "exit=$?"
```

- [ ] **Step 2: Create `client/src/test/helpers.js`**

```js
// Stand-ins several client test files share: a fetch answer, a promise the test
// settles, a matchMedia answer, a form event and a fake-clock step.
import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * A fetch answer holding what the code under test reads: `ok`, `json()` and,
 * when a test gives one, `status`.
 * @param {unknown} body
 * @param {boolean} [ok]
 * @param {number} [status]
 */
export const jsonResponse = (body, ok = true, status) =>
  /** @type {Response} */ (/** @type {unknown} */ ({ ok, status, json: async () => body }));

/**
 * A promise the test settles by hand, so two requests can be made to answer in
 * whichever order the test is about.
 */
export const deferred = () => {
  /** @type {((value: unknown) => void) | undefined} */
  let resolve;
  /** @type {((reason: unknown) => void) | undefined} */
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  // The promise runs its executor at once, so both are set by here.
  return {
    promise,
    resolve: /** @type {(value: unknown) => void} */ (resolve),
    reject: /** @type {(reason: unknown) => void} */ (reject)
  };
};

/**
 * Answers every media query with `reduced`, which is how a test turns reduced
 * motion on or off; `vi.unstubAllGlobals` takes it away.
 * @param {boolean} reduced
 */
export const stubMatchMedia = (reduced) => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query) => ({
      matches: reduced,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  );
};

/** A form submit event holding only preventDefault, which is all the handlers read. */
export const submitEvent = () =>
  /** @type {import("react").FormEvent & { preventDefault: import("vitest").Mock }} */ (
    /** @type {unknown} */ ({ preventDefault: vi.fn() })
  );

/**
 * Moves the fake clock on, letting React render what the timers change.
 * @param {number} ms
 */
export const tick = (ms) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
```

- [ ] **Step 3: Replace the local copies**

Save [`use-helpers.cjs`](#use-helperscjs) in `$W`, then:

```bash
node "$W/use-helpers.cjs"
npx prettier --write "client/src/**/*.{js,jsx}"
```

Expected: `22 files now import the shared helpers`. A file whose copy has moved on makes the
script stop and name it; update its entry.

- [ ] **Step 4: Verify**

Save [`compare.cjs`](#comparecjs) in `$W`, then:

```bash
npm run lint && npm run typecheck
(cd client && npx vitest run --sequence.seed=1 --reporter=json --outputFile="$W/after.json" > "$W/after.log" 2>&1); echo "exit=$?"
node "$W/compare.cjs" "$W/before.json" "$W/after.json"
grep -rn "const respond\|const jsonResponse\|const deferred\b\|const submitEvent\|const stubMatchMedia\|const tick\b" client/src --include="*.test.js" --include="*.test.jsx"
```

Expected: the same count before and after, and no test gone or new. The one line the `grep`
finds is `useOlderLogPages.test.jsx`'s two-line wrapper, which adds the status its hook reads.

- [ ] **Step 5: The rule**

In `CLAUDE.md`, at the end of the "Tests live in a `__tests__/` folder" bullet, add:

```md
Code that client test files share is in `client/src/test/`, which coverage skips.
```

- [ ] **Step 6: Gates and commit**

```bash
git add client/src CLAUDE.md
git commit -m "test: share the client test helpers" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 3: Files by concern (PR 3)

**Files:**

- Create: `client/src/test/eventDeps.js`, `appMocks.jsx`, `appHarness.jsx`, `dashboardData.js`,
  and the nine split test files in the Files table
- Delete: `events.test.js`, `events.handlers.test.js`
- Modify: `App.test.jsx`, `events.pdf.test.js`, `useDashboardData.test.jsx`

**Interfaces produced:** `freshDeps()`, `handlersFor(deps, overrides)` and
`buildDeps(overrides) -> { deps, handlers }` (`eventDeps.js`); the page holders and module
stand-ins (`appMocks.jsx`); `renderSettled(path)`, `resetAppBetweenTests()` and the session
stubs (`appHarness.jsx`); `renderDashboardData(overrides)` and its fixtures
(`dashboardData.js`).

- [ ] **Step 1: Branch, and record the test names**

```bash
git switch -c test/split-client-tests
(cd client && npx vitest run --sequence.seed=1 --reporter=json --outputFile="$W/before.json" > "$W/before.log" 2>&1); echo "exit=$?"
```

- [ ] **Step 2: Create the four shared modules**

`client/src/test/eventDeps.js`:

```js
// The fake dependencies the event handler tests hand createAppEventHandlers. They
// hold only the members the handlers read, each function a mock.
import { vi } from "vitest";
import { createAppEventHandlers } from "../lib/events.js";
import { defaultSignupProfileForm } from "../lib/constants";
import { newCard } from "../lib/exerciseSets";
import { toCmFromFeetInches, toFeetInchesFromCm, toKg } from "../lib/units";
import { jsonResponse } from "./helpers.js";

/** @typedef {import("../lib/events.js").AppEventDeps} AppEventDeps */
/** @typedef {Omit<import("vitest").Mocked<AppEventDeps>, "apiFetch"> & { apiFetch: import("vitest").Mock }} FakeDeps */
/** @typedef {{ [K in keyof AppEventDeps]?: unknown }} DepsOverrides */

/**
 * Every dependency, as a signed-out visitor in metric units has them. The unit
 * conversions are the real ones: the sign-up body is built from them, and a stub
 * would prove nothing about what is sent.
 * @returns {FakeDeps}
 */
export const freshDeps = () =>
  /** @type {FakeDeps} */ (
    /** @type {unknown} */ ({
      apiFetch: vi.fn(async () => jsonResponse({ user: { id: "u-1" } })),
      form: {},
      setLoading: vi.fn(),
      setError: vi.fn(),
      setResult: vi.fn(),
      setResultPayload: vi.fn(),
      setDashboard: vi.fn(),
      closePlanner: vi.fn(),
      isDashboardRoute: false,
      setDashView: vi.fn(),
      go: vi.fn(),
      personal: {},
      heightUnit: "cm",
      weightUnit: "kg",
      setAuthForm: vi.fn(),
      setAuthMode: vi.fn(),
      setAuthError: vi.fn(),
      setShowPassword: vi.fn(),
      setAuthAutoSignIn: vi.fn(),
      setSignupHeightUnit: vi.fn(),
      setSignupWeightUnit: vi.fn(),
      setSignupProfileForm: vi.fn(),
      toCmFromFeetInches,
      toFeetInchesFromCm,
      toKg,
      result: "",
      authMode: "login",
      setAuthLoading: vi.fn(),
      signupProfileForm: { ...defaultSignupProfileForm },
      signupHeightUnit: "cm",
      signupWeightUnit: "kg",
      authForm: { email: "person@example.com", password: "StrongPass123!" },
      setUser: vi.fn(),
      setSignOutUnfinished: vi.fn(),
      authAutoSignIn: false,
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn(),
      queueOptimisticLogCommit: vi.fn(),
      workoutForm: { exercises: "" },
      setWorkoutForm: vi.fn(),
      setWorkoutModalOpen: vi.fn(),
      calorieForm: {},
      setCalorieForm: vi.fn(),
      goalForm: {},
      setDashError: vi.fn(),
      showDashboardToast: vi.fn(),
      // The account never changes in these tests unless one says so.
      captureAccount: () => () => true,
      flushOptimisticOperations: vi.fn(async () => {}),
      mealLogForm: {},
      setMealLogForm: vi.fn(),
      progressForm: {},
      setProgressForm: vi.fn()
    })
  );

/**
 * The handlers over the given fakes, an override replacing what one test needs.
 * @param {FakeDeps} deps
 * @param {DepsOverrides} [overrides]
 */
export const handlersFor = (deps, overrides = {}) =>
  createAppEventHandlers(/** @type {AppEventDeps} */ ({ ...deps, ...overrides }));

// The form's exercise cards: two filled, the first typed in pounds, and one
// wholly blank, which a save drops.
const workoutCards = () => {
  const bench = newCard({ name: " Bench press " });
  const squat = newCard({ name: "Squat" });
  return [
    { ...bench, sets: [{ ...bench.sets[0], amount: "10", load: "100", rpe: "7.5" }] },
    { ...squat, sets: [{ ...squat.sets[0], amount: "5" }] },
    newCard()
  ];
};

/**
 * A signed-in dashboard with its workout and calorie forms filled, and the
 * handlers over it.
 * @param {DepsOverrides} [overrides]
 */
export const buildDeps = (overrides = {}) => {
  const deps = /** @type {FakeDeps} */ (
    /** @type {unknown} */ ({
      apiFetch: vi.fn(async () => jsonResponse({ dashboard: { workouts: [] } })),
      queueOptimisticLogCommit: vi.fn(),
      setWorkoutForm: vi.fn(),
      setWorkoutModalOpen: vi.fn(),
      setCalorieForm: vi.fn(),
      setDashboard: vi.fn(),
      setDashError: vi.fn(),
      showDashboardToast: vi.fn(),
      captureAccount: () => () => true,
      flushOptimisticOperations: vi.fn(async () => {}),
      workoutForm: {
        date: "2026-03-01",
        focus: "Push",
        duration: "45",
        exerciseSets: workoutCards(),
        notes: "felt good"
      },
      calorieForm: { calories: "2200" },
      ...overrides
    })
  );
  return {
    deps,
    handlers: createAppEventHandlers(deps)
  };
};
```

`client/src/test/appMocks.jsx`:

```jsx
// Stand-ins for the pages App renders, for the App tests. Each holder keeps the
// props its page was last rendered with, and is read only after that page has
// rendered; a test that empties one sets it back to null.

/** @typedef {import("../pages/home/HomePage.jsx").HomePageProps} HomePageProps */
/** @typedef {import("../pages/dashboard/DashboardPage.jsx").DashboardPageProps} DashboardPageProps */
/** @typedef {import("../app/components/PlannerSetupModal.jsx").PlannerSetupModalProps} PlannerSetupModalProps */
/** @typedef {import("../pages/auth/AuthPage.jsx").AuthPageProps} AuthPageProps */
/** @typedef {import("../pages/workout-result/WorkoutResultPage.jsx").WorkoutResultPageProps} WorkoutResultPageProps */
/** @typedef {import("../pages/workout/WorkoutPage.jsx").WorkoutPageProps} WorkoutPageProps */

export const home = /** @type {{ props: HomePageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const dash = /** @type {{ props: DashboardPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const planner = /** @type {{ props: PlannerSetupModalProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const auth = /** @type {{ props: AuthPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const resultPage = /** @type {{ props: WorkoutResultPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const workoutPage = /** @type {{ props: WorkoutPageProps }} */ (
  /** @type {unknown} */ ({ props: null })
);
export const workerUpdate = /** @type {{ ready: boolean, reload: (() => void) | null }} */ ({
  ready: false,
  reload: null
});

/** The planner setup modal's module, stood in. */
export const plannerModule = {
  default: (/** @type {PlannerSetupModalProps} */ props) => {
    planner.props = props;
    return <div data-testid="planner" />;
  }
};

/** The home page's module, which renders the planner it is handed. */
export const homeModule = {
  default: (/** @type {HomePageProps} */ props) => {
    home.props = props;
    return <div data-testid="home-page">{props.plannerModal}</div>;
  }
};

/** The sign-in page's module, stood in. */
export const authModule = {
  default: (/** @type {AuthPageProps} */ props) => {
    auth.props = props;
    return <div data-testid="auth-page">Auth page</div>;
  }
};

/** The dashboard page's module, stood in. */
export const dashboardModule = {
  default: (/** @type {DashboardPageProps} */ props) => {
    dash.props = props;
    return <div data-testid="dashboard-page">Dashboard page</div>;
  }
};

/** The generated plan page's module, stood in. */
export const resultModule = {
  default: (/** @type {WorkoutResultPageProps} */ props) => {
    resultPage.props = props;
    return <div data-testid="workout-result-page">Workout result page</div>;
  }
};

/** The in-gym session page's module, stood in. */
export const workoutModule = {
  default: (/** @type {WorkoutPageProps} */ props) => {
    workoutPage.props = props;
    return <div data-testid="workout-page">Workout page</div>;
  }
};

/** The update hook's module, which reports what a test sets on workerUpdate. */
export const workerUpdateModule = {
  default: () => ({ ready: workerUpdate.ready, reload: workerUpdate.reload })
};
```

`client/src/test/appHarness.jsx`:

```jsx
// What the App tests share: the session lookup answered from a stub, the app
// rendered once it settles, and each test starting signed out. The pages it
// renders are stood in by appMocks.
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, vi } from "vitest";
import { SESSION_CACHE_KEY } from "../lib/constants";
import { dash, home, planner } from "./appMocks.jsx";

/**
 * Moves the address bar without a navigation.
 * @param {string} path
 */
export const setPath = (path) => {
  window.history.pushState({}, "", path);
};

/**
 * Answers every request from the given implementation. The session lookup fires
 * on mount whatever the route, so every test needs a fetch that settles.
 * @param {(...args: any[]) => unknown} impl
 */
export const stubSession = (impl) => vi.stubGlobal("fetch", vi.fn(impl));

/**
 * A session check's answer. A refusal is a 401 unless the test names another
 * status.
 * @param {unknown} body
 * @param {boolean} [ok]
 * @param {number} [status]
 */
export const sessionResponse =
  (body, ok = true, status = ok ? 200 : 401) =>
  async () => ({ ok, status, json: async () => body });

/** The notice a session check with no answer shows. */
export const SESSION_NOTICE = /can't reach the server to check your sign-in/i;

/** How many session lookups the stubbed fetch has had. */
export const sessionLookups = () =>
  /** @type {import("vitest").Mock} */ (fetch).mock.calls.filter(([url]) => url === "/api/auth/me")
    .length;

/**
 * Renders the app at a path and waits for the session lookup. The session effect
 * is three microtasks deep (fetch, json, setUser). Until it settles, `user` is
 * still its initial null, so asserting "nobody is signed in" without flushing
 * first passes before the lookup has even been read.
 * @param {string} path
 */
export const renderSettled = async (path) => {
  // Imported here, not at the top: App imports the mocked pages, and their
  // factories load modules from this folder.
  const { default: App } = await import("../App");
  setPath(path);
  const utils = render(<App />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return utils;
};

/**
 * Sets the browser's language, which picks the measurement system.
 * @param {string} locale
 */
export const useLocale = (locale) => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue([locale]);
  vi.spyOn(navigator, "language", "get").mockReturnValue(locale);
};

/** Registers the hooks that start every App test from the same signed-out app. */
export const resetAppBetweenTests = () => {
  // React.lazy loads the planner the first time the home page renders it.
  // Loading it here keeps it from arriving late into whichever test happened to
  // render it first.
  beforeAll(async () => {
    stubSession(sessionResponse({}, false));
    const { unmount } = await renderSettled("/");
    await screen.findByTestId("planner");
    unmount();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    home.props = /** @type {typeof home.props} */ (/** @type {unknown} */ (null));
    dash.props = /** @type {typeof dash.props} */ (/** @type {unknown} */ (null));
    planner.props = /** @type {typeof planner.props} */ (/** @type {unknown} */ (null));
    stubSession(sessionResponse({}, false));
    // A signed-in test keeps its user on the device; the next test starts
    // with none, or a session check with no answer would sign that user in.
    localStorage.removeItem(SESSION_CACHE_KEY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setPath("/");
  });
};
```

`client/src/test/dashboardData.js`:

```js
// What the useDashboardData tests share: the storage keys and test user, a
// stubbed geolocation, and the hook rendered with only the props a test gives it.
import { renderHook } from "@testing-library/react";
import { vi } from "vitest";
import useDashboardData from "../hooks/useDashboardData";

/** The key the test user's dashboard is cached under. */
export const CACHE_KEY = "dashboard:test-user";
/** The key the test user's weather reading is cached under. */
export const WEATHER_KEY = "weather:test-user";
/** The key the test user's air-quality reading is cached under. */
export const AIR_KEY = "air:test-user";
/** The least of an Open-Meteo answer that counts as a reading. */
export const READING = { temperature_2m: 18, weather_code: 0 };
/** The signed-in test user. */
export const user = { id: "u-1", email: "a@b.com" };
/** A goal form setter that stays the same across renders, as the load effect needs. */
export const setGoalForm = vi.fn();

/**
 * Stubs geolocation. The ambient loads go through it before they request
 * anything, so most of their failures are reached from here rather than from
 * fetch. Resolving and rejecting are both callback-style.
 * @param {{ position?: unknown, error?: unknown }} [options]
 */
export const stubGeolocation = ({
  position = { coords: { latitude: 40.1, longitude: -75.2 } },
  error
} = {}) => {
  vi.stubGlobal("navigator", {
    geolocation: {
      getCurrentPosition: (
        /** @type {(position: unknown) => void} */ onSuccess,
        /** @type {(error: unknown) => void} */ onError
      ) => {
        if (error) onError(error);
        else onSuccess(position);
      }
    }
  });
};

/**
 * Renders the hook. Props are built once per call, not once per React render:
 * setGoalForm is in the load effect's dependencies, so a fresh mock on every
 * render would restart the effect for ever.
 * @param {Record<string, unknown>} [overrides]
 */
export const renderDashboardData = (overrides = {}) => {
  const props = {
    user,
    isDashboardRoute: true,
    shouldLoadAmbientData: false,
    dashboardCacheKey: CACHE_KEY,
    weatherCacheKey: "",
    airCacheKey: "",
    setGoalForm: vi.fn(),
    ...overrides
  };
  return renderHook(() =>
    useDashboardData(/** @type {Parameters<typeof useDashboardData>[0]} */ (props))
  );
};
```

- [ ] **Step 3: Build the split files**

Save [`split-tests.cjs`](#split-testscjs), [`layout.cjs`](#layoutcjs),
[`add-pdf-tests.cjs`](#add-pdf-testscjs) and [`compare.cjs`](#comparecjs) in `$W`, then:

```bash
(cd client && node "$W/split-tests.cjs" "$W/layout.cjs")
node "$W/add-pdf-tests.cjs"
npx prettier --write "client/src/**/*.{js,jsx}"
```

Expected from the first command, and nothing else:

```text
src/lib/__tests__/events.test.js: 6 test/describe lines not copied
src/__tests__/App.test.jsx: 1 test/describe lines not copied
```

The six are the PDF block, which the second command moves; the one is `App`'s outer
`describe`. Any other line means `main` has a new block: add it to `layout.cjs`.

- [ ] **Step 4: Verify**

```bash
npm run lint && npm run typecheck
git add -N client && npm run test:scripts; git reset -q
(cd client && npx vitest run --sequence.seed=1 --reporter=json --outputFile="$W/after.json" > "$W/after.log" 2>&1); echo "exit=$?"
node "$W/compare.cjs" "$W/before.json" "$W/after.json"
```

`test:scripts` checks only tracked files, so the new ones are listed first. Expected:

```text
before: 3891 tests in 124 files; after: 3891 in 131; failed 0
  gone:  downloadPlanPdf > reports a failure instead of rejecting [passed] x1
  new:   downloadPlanPdf > reports a failed load instead of rejecting [passed] x1
```

Then run seeds 2 to 7 as in Task 1, and the gates: coverage counts equal `main`'s.

- [ ] **Step 5: Commit**

```bash
git add client/src
git commit -m "test: split the long client test files by concern" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 4: One way to sign up and delete an account in E2E (PR 4)

**Files:**

- Create: `e2e/account.js`
- Modify: `e2e/a11y.spec.js`, `offline.spec.js`, `plan.spec.js`, `session.spec.js`,
  `smoke.spec.js`, `strava.spec.js`, `e2e/README.md`

**Interfaces produced:** `signUp(page, account, profile)`,
`submitSignUp(page, account, profile)`, `deleteAccount(page, account)`.

- [ ] **Step 1: Branch**

```bash
git switch -c test/e2e-account-steps
```

- [ ] **Step 2: Create `e2e/account.js`**

```js
// The E2E specs' accounts: each spec signs up its own and deletes it, through
// the same forms a visitor uses.
import { expect } from "@playwright/test";

/** @typedef {{ email: string, password: string }} Account */
/** @typedef {{ firstName: string, lastName: string, age: string, sex: string, feet: string, inches: string, weight: string }} Profile */

/**
 * Fills the open sign-up form and submits it. The form starts in ft and lb, the
 * pinned en-US locale's units.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 * @param {Profile} profile
 */
export const submitSignUp = async (page, account, profile) => {
  await page.getByLabel("First name").fill(profile.firstName);
  await page.getByLabel("Last name").fill(profile.lastName);
  await page.getByLabel("Age").fill(profile.age);
  await page.getByLabel("Sex").selectOption(profile.sex);
  // Placeholders, not labels: the height and weight labels hold the unit toggle,
  // and the password label the show/hide button.
  await page.getByPlaceholder("5", { exact: true }).fill(profile.feet);
  await page.getByPlaceholder("9", { exact: true }).fill(profile.inches);
  await page.getByPlaceholder("160").fill(profile.weight);
  await page.getByLabel("Email").fill(account.email);
  await page.getByPlaceholder("********").fill(account.password);
  await page.getByRole("button", { name: "Create Account" }).click();
};

/**
 * Signs a new account up from the sign-in page and waits for the dashboard.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 * @param {Profile} profile
 */
export const signUp = async (page, account, profile) => {
  await page.goto("/auth");
  await page.getByRole("button", { name: "Sign Up" }).click();
  await submitSignUp(page, account, profile);
  await expect(page).toHaveURL(/\/dashboard/);
};

/**
 * Deletes the signed-in account from Settings and waits for the signed-out home
 * page, so a passing run leaves no row behind.
 * @param {import("@playwright/test").Page} page
 * @param {Account} account
 */
export const deleteAccount = async (page, account) => {
  await page.goto("/dashboard/settings");
  await page.getByRole("tab", { name: /^account/i }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  // Exact: "Current password" and "New password" hold "Password" too.
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
};
```

- [ ] **Step 3: Use it in the specs**

```diff
diff --git a/e2e/a11y.spec.js b/e2e/a11y.spec.js
index f1e5b04..29ccb64 100644
--- a/e2e/a11y.spec.js
+++ b/e2e/a11y.spec.js
@@ -1,5 +1,6 @@
 import AxeBuilder from "@axe-core/playwright";
 import { expect, test } from "@playwright/test";
+import { deleteAccount, submitSignUp } from "./account.js";

 // Accessibility coverage against the real rendered pages. The linter is not a
 // substitute: jsx-a11y's two label rules, which its recommended set already
@@ -47,12 +48,7 @@ test.describe.serial("accessibility", () => {
     // the UI rather than a direct API call so it exercises the same
     // requireAuth + CSRF path the rest of this suite already went through,
     // and does not depend on which test ran last.
-    await page.goto("/dashboard/settings");
-    await page.getByRole("tab", { name: /^account/i }).click();
-    await page.getByRole("button", { name: "Delete account" }).click();
-    await page.getByLabel("Password", { exact: true }).fill(account.password);
-    await page.getByRole("button", { name: "Confirm deletion" }).click();
-    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
+    await deleteAccount(page, account);

     await context?.close();
   });
@@ -70,16 +66,15 @@ test.describe.serial("accessibility", () => {
   });

   test("the dashboard has no violations", async () => {
-    await page.getByLabel("First name").fill("Jordan");
-    await page.getByLabel("Last name").fill("Lee");
-    await page.getByLabel("Age").fill("28");
-    await page.getByLabel("Sex").selectOption("Female");
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("9");
-    await page.getByPlaceholder("160").fill("160");
-    await page.getByLabel("Email").fill(account.email);
-    await page.getByPlaceholder("********").fill(account.password);
-    await page.getByRole("button", { name: "Create Account" }).click();
+    await submitSignUp(page, account, {
+      firstName: "Jordan",
+      lastName: "Lee",
+      age: "28",
+      sex: "Female",
+      feet: "5",
+      inches: "9",
+      weight: "160"
+    });
     await expect(page).toHaveURL(/\/dashboard/);

     expectNoViolations(await analyze(page));
diff --git a/e2e/offline.spec.js b/e2e/offline.spec.js
index 2af42c0..11a748b 100644
--- a/e2e/offline.spec.js
+++ b/e2e/offline.spec.js
@@ -1,4 +1,5 @@
 import { expect, test } from "@playwright/test";
+import { deleteAccount, signUp } from "./account.js";

 // A workout logged with no network, across the wire
 // (docs/specs/2026-11-06-offline-ready-pwa-design.md). It is kept on the
@@ -33,29 +34,20 @@ test.describe.serial("a workout logged offline", () => {
     // Deleted through the UI, as a11y.spec.js does, so a failed run leaves
     // only what a failed run of any spec here leaves.
     await context.setOffline(false);
-    await page.goto("/dashboard/settings");
-    await page.getByRole("tab", { name: /^account/i }).click();
-    await page.getByRole("button", { name: "Delete account" }).click();
-    await page.getByLabel("Password", { exact: true }).fill(account.password);
-    await page.getByRole("button", { name: "Confirm deletion" }).click();
-    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
+    await deleteAccount(page, account);
     await context.close();
   });

   test("signs up, and the worker takes control of the page", async () => {
-    await page.goto("/auth");
-    await page.getByRole("button", { name: "Sign Up" }).click();
-    await page.getByLabel("First name").fill("Jordan");
-    await page.getByLabel("Last name").fill("Lee");
-    await page.getByLabel("Age").fill("28");
-    await page.getByLabel("Sex").selectOption("Female");
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("9");
-    await page.getByPlaceholder("160").fill("160");
-    await page.getByLabel("Email").fill(account.email);
-    await page.getByPlaceholder("********").fill(account.password);
-    await page.getByRole("button", { name: "Create Account" }).click();
-    await expect(page).toHaveURL(/\/dashboard/);
+    await signUp(page, account, {
+      firstName: "Jordan",
+      lastName: "Lee",
+      age: "28",
+      sex: "Female",
+      feet: "5",
+      inches: "9",
+      weight: "160"
+    });

     await page.evaluate(() => navigator.serviceWorker.ready);
     await page.goto("/dashboard/workouts", { waitUntil: "networkidle" });
diff --git a/e2e/plan.spec.js b/e2e/plan.spec.js
index 4bc7411..5e3d2a2 100644
--- a/e2e/plan.spec.js
+++ b/e2e/plan.spec.js
@@ -1,5 +1,6 @@
 import AxeBuilder from "@axe-core/playwright";
 import { expect, test } from "@playwright/test";
+import { deleteAccount, signUp } from "./account.js";

 // Plan generation end to end: the planner's four steps, the rule-based
 // generator behind /api/generate, the saved plan on the plan hub, and logging
@@ -30,33 +31,21 @@ test.describe.serial("generate a plan and log a day of it", () => {
   test.afterAll(async () => {
     // Deleted through the UI, as a11y.spec.js does, so a passing run leaves no
     // account behind.
-    await page.goto("/dashboard/settings");
-    await page.getByRole("tab", { name: /^account/i }).click();
-    await page.getByRole("button", { name: "Delete account" }).click();
-    await page.getByLabel("Password", { exact: true }).fill(account.password);
-    await page.getByRole("button", { name: "Confirm deletion" }).click();
-    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
+    await deleteAccount(page, account);

     await context?.close();
   });

   test("a new account signs up", async () => {
-    await page.goto("/auth");
-    await page.getByRole("button", { name: "Sign Up" }).click();
-    await page.getByLabel("First name").fill("Riley");
-    await page.getByLabel("Last name").fill("Park");
-    await page.getByLabel("Age").fill("34");
-    await page.getByLabel("Sex").selectOption("Male");
-    // As in smoke.spec.js: the height and weight labels hold the unit toggle,
-    // and the password label holds the show/hide button.
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("10");
-    await page.getByPlaceholder("160").fill("180");
-    await page.getByLabel("Email").fill(account.email);
-    await page.getByPlaceholder("********").fill(account.password);
-    await page.getByRole("button", { name: "Create Account" }).click();
-
-    await expect(page).toHaveURL(/\/dashboard/);
+    await signUp(page, account, {
+      firstName: "Riley",
+      lastName: "Park",
+      age: "34",
+      sex: "Male",
+      feet: "5",
+      inches: "10",
+      weight: "180"
+    });
   });

   test("the planner's four steps generate a rule-built plan", async () => {
diff --git a/e2e/session.spec.js b/e2e/session.spec.js
index 33d4029..f0dada2 100644
--- a/e2e/session.spec.js
+++ b/e2e/session.spec.js
@@ -1,4 +1,5 @@
 import { expect, test } from "@playwright/test";
+import { deleteAccount, signUp } from "./account.js";

 // The in-gym session end to end (roadmap B6): a plan day started as a session,
 // sets logged with Done and one undone, a rest run to its end and one skipped,
@@ -30,32 +31,21 @@ test.describe.serial("start a plan day as a session and finish it", () => {
   test.afterAll(async () => {
     // Deleted through the UI, as plan.spec.js does, so a passing run leaves no
     // account behind.
-    await page.goto("/dashboard/settings");
-    await page.getByRole("tab", { name: /^account/i }).click();
-    await page.getByRole("button", { name: "Delete account" }).click();
-    await page.getByLabel("Password", { exact: true }).fill(account.password);
-    await page.getByRole("button", { name: "Confirm deletion" }).click();
-    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
+    await deleteAccount(page, account);

     await context?.close();
   });

   test("a new account signs up and generates a plan", async () => {
-    await page.goto("/auth");
-    await page.getByRole("button", { name: "Sign Up" }).click();
-    await page.getByLabel("First name").fill("Sam");
-    await page.getByLabel("Last name").fill("Ortiz");
-    await page.getByLabel("Age").fill("31");
-    await page.getByLabel("Sex").selectOption("Female");
-    // As in smoke.spec.js: the height and weight labels hold the unit toggle,
-    // and the password label holds the show/hide button.
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("6");
-    await page.getByPlaceholder("160").fill("150");
-    await page.getByLabel("Email").fill(account.email);
-    await page.getByPlaceholder("********").fill(account.password);
-    await page.getByRole("button", { name: "Create Account" }).click();
-    await expect(page).toHaveURL(/\/dashboard/);
+    await signUp(page, account, {
+      firstName: "Sam",
+      lastName: "Ortiz",
+      age: "31",
+      sex: "Female",
+      feet: "5",
+      inches: "6",
+      weight: "150"
+    });

     await page.goto("/dashboard/plans");
     await page.getByRole("button", { name: "Create weekly plan" }).click();
diff --git a/e2e/smoke.spec.js b/e2e/smoke.spec.js
index fc434bc..201e4b9 100644
--- a/e2e/smoke.spec.js
+++ b/e2e/smoke.spec.js
@@ -1,4 +1,5 @@
 import { expect, test } from "@playwright/test";
+import { signUp } from "./account.js";

 // The one path nothing else in this repo checks: a real browser talking to the
 // real server over the real proxy, against the built bundle.
@@ -44,29 +45,15 @@ test.describe.serial("signup and log a workout", () => {
   });

   test("a new account can sign up and reaches the dashboard", async () => {
-    await page.goto("/auth");
-
-    await page.getByRole("button", { name: "Sign Up" }).click();
-
-    await page.getByLabel("First name").fill("Jordan");
-    await page.getByLabel("Last name").fill("Lee");
-    await page.getByLabel("Age").fill("28");
-    await page.getByLabel("Sex").selectOption("Female");
-
-    // Height and weight default to ft/lb, and their labels also contain the
-    // unit toggle, so the placeholders are the unambiguous handle here.
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("9");
-    await page.getByPlaceholder("160").fill("160");
-
-    await page.getByLabel("Email").fill(account.email);
-    // Not getByLabel: the show/hide toggle inside this label carries
-    // aria-label="Show password", so "Password" matches two elements.
-    await page.getByPlaceholder("********").fill(account.password);
-
-    await page.getByRole("button", { name: "Create Account" }).click();
-
-    await expect(page).toHaveURL(/\/dashboard/);
+    await signUp(page, account, {
+      firstName: "Jordan",
+      lastName: "Lee",
+      age: "28",
+      sex: "Female",
+      feet: "5",
+      inches: "9",
+      weight: "160"
+    });
   });

   test("a logged workout survives a reload", async () => {
diff --git a/e2e/strava.spec.js b/e2e/strava.spec.js
index 308bbdc..3e3874f 100644
--- a/e2e/strava.spec.js
+++ b/e2e/strava.spec.js
@@ -1,4 +1,5 @@
 import { expect, test } from "@playwright/test";
+import { deleteAccount, signUp } from "./account.js";

 // Strava import end to end (roadmap C2, docs/specs/2026-11-12-strava-import-design.md),
 // against e2e/fakeStrava.js, which playwright.config.js starts and points the
@@ -80,33 +81,21 @@ test.describe.serial("connect Strava, import, delete and disconnect", () => {
   test.afterAll(async () => {
     // Deleted through the UI, as the other suites do, so a passing run leaves no
     // account behind.
-    await page.goto("/dashboard/settings");
-    await page.getByRole("tab", { name: /^account/i }).click();
-    await page.getByRole("button", { name: "Delete account" }).click();
-    await page.getByLabel("Password", { exact: true }).fill(account.password);
-    await page.getByRole("button", { name: "Confirm deletion" }).click();
-    await expect(page.getByRole("button", { name: "Get Started" })).toBeVisible();
+    await deleteAccount(page, account);

     await context?.close();
   });

   test("a new account signs up", async () => {
-    await page.goto("/auth");
-    await page.getByRole("button", { name: "Sign Up" }).click();
-    await page.getByLabel("First name").fill("Jo");
-    await page.getByLabel("Last name").fill("Strava");
-    await page.getByLabel("Age").fill("31");
-    await page.getByLabel("Sex").selectOption("Female");
-    // As in smoke.spec.js: the height and weight labels hold the unit toggle,
-    // and the password label holds the show/hide button.
-    await page.getByPlaceholder("5", { exact: true }).fill("5");
-    await page.getByPlaceholder("9", { exact: true }).fill("6");
-    await page.getByPlaceholder("160").fill("140");
-    await page.getByLabel("Email").fill(account.email);
-    await page.getByPlaceholder("********").fill(account.password);
-    await page.getByRole("button", { name: "Create Account" }).click();
-
-    await expect(page).toHaveURL(/\/dashboard/);
+    await signUp(page, account, {
+      firstName: "Jo",
+      lastName: "Strava",
+      age: "31",
+      sex: "Female",
+      feet: "5",
+      inches: "6",
+      weight: "140"
+    });
   });

   test("connecting goes to Strava and back, and the landing's sync imports a run", async () => {
```

- [ ] **Step 4: Say so in `e2e/README.md`**

Before the line that starts "`npx playwright test --list`", add:

```md
`account.js` holds the sign-up form and the account deletion that the specs share.
```

- [ ] **Step 5: Run the suite**

```bash
npm run build && npm run test:e2e
```

With the database of the global constraints exported. From a worktree under `.claude/`, the
server answers 404 for paths under a dot-folder, so first copy the build outside it:
`cp -r client/dist "$W/dist" && export CLIENT_DIST_PATH="$W/dist"`.

Expected: `53 passed`, and no account left behind.

- [ ] **Step 6: Gates and commit**

```bash
git add e2e
git commit -m "test: share the E2E sign-up and account deletion" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 5: The chosen button says so (PR 5)

**Files:**

- Modify: `PlannerSetupModal.jsx`, `AuthPage.jsx`, `DashboardBottomNav.jsx`,
  `DashboardDrawer.jsx`, `MealCoursePanel.jsx`, `SummaryView.jsx`, `HomePersonalStage.jsx`,
  `WorkoutResultPage.jsx`, and their tests

- [ ] **Step 1: Branch**

```bash
git switch -c feat/chosen-button-state
```

- [ ] **Step 2: Change the tests**

```diff
diff --git a/client/src/app/components/__tests__/PlannerSetupModal.test.jsx b/client/src/app/components/__tests__/PlannerSetupModal.test.jsx
index 8f35524..f1ab693 100644
--- a/client/src/app/components/__tests__/PlannerSetupModal.test.jsx
+++ b/client/src/app/components/__tests__/PlannerSetupModal.test.jsx
@@ -161,8 +161,18 @@ describe("PlannerSetupModal", () => {
         form: formWith({ environment: "Home", equipment: ["Dumbbells"] })
       });

-      expect(tile("Dumbbells").className).toContain("active");
-      expect(tile("Kettlebell").className).not.toContain("active");
+      expect(tile("Dumbbells")).toBePressed();
+      expect(tile("Kettlebell")).toHaveAttribute("aria-pressed", "false");
+    });
+
+    test("the chosen environment reads as pressed", () => {
+      renderModal({ plannerStep: 1, form: formWith({ environment: "Home" }) });
+
+      expect(screen.getByRole("button", { name: "Home" })).toBePressed();
+      expect(screen.getByRole("button", { name: "Commercial" })).toHaveAttribute(
+        "aria-pressed",
+        "false"
+      );
     });

     test("clicking an option reports it", () => {
@@ -304,11 +314,11 @@ describe("PlannerSetupModal", () => {
       const chosen = quickFocuses[0];
       renderModal({ plannerStep: 3, form: formWith({ focuses: [chosen] }) });

-      // The label is a span inside the button; the state class is on the
-      // button itself.
-      expect(
-        /** @type {HTMLElement} */ (within(dialog()).getByText(chosen).closest("button")).className
-      ).toContain("active");
+      expect(screen.getByRole("button", { name: chosen })).toBePressed();
+      expect(screen.getByRole("button", { name: quickFocuses[1] })).toHaveAttribute(
+        "aria-pressed",
+        "false"
+      );
     });

     test("clicking one reports it", () => {
diff --git a/client/src/pages/auth/__tests__/AuthPage.test.jsx b/client/src/pages/auth/__tests__/AuthPage.test.jsx
index 290a863..8700cd5 100644
--- a/client/src/pages/auth/__tests__/AuthPage.test.jsx
+++ b/client/src/pages/auth/__tests__/AuthPage.test.jsx
@@ -217,9 +217,9 @@ describe("AuthPage", () => {
       const group = screen.getByRole("group", { name: "Height units" });

       expect(group.className).toContain(position);
-      expect(unitButton("Height units", activeLabel).className).toContain("active");
+      expect(unitButton("Height units", activeLabel)).toBePressed();
       const other = activeLabel === "cm" ? "ft/in" : "cm";
-      expect(unitButton("Height units", other).className).not.toContain("active");
+      expect(unitButton("Height units", other)).toHaveAttribute("aria-pressed", "false");
     });
   });

@@ -256,7 +256,9 @@ describe("AuthPage", () => {
       renderSignup({ signupWeightUnit });

       expect(screen.getByRole("group", { name: "Weight units" }).className).toContain(position);
-      expect(unitButton("Weight units", signupWeightUnit).className).toContain("active");
+      expect(unitButton("Weight units", signupWeightUnit)).toBePressed();
+      const other = signupWeightUnit === "lb" ? "kg" : "lb";
+      expect(unitButton("Weight units", other)).toHaveAttribute("aria-pressed", "false");
     });

     test.each([
@@ -407,9 +409,9 @@ describe("AuthPage", () => {
     ])("in %s mode the %s tab is the active one", (authMode, activeText) => {
       render(<AuthPage {...baseProps} authMode={authMode} />);

-      expect(modeButton(activeText).className).toContain("active");
+      expect(modeButton(activeText)).toBePressed();
       const other = activeText === "Login" ? "Sign Up" : "Login";
-      expect(modeButton(other).className).not.toContain("active");
+      expect(modeButton(other)).toHaveAttribute("aria-pressed", "false");
     });
   });
 });
diff --git a/client/src/pages/dashboard/components/__tests__/DashboardBottomNav.test.jsx b/client/src/pages/dashboard/components/__tests__/DashboardBottomNav.test.jsx
index b51f486..631e761 100644
--- a/client/src/pages/dashboard/components/__tests__/DashboardBottomNav.test.jsx
+++ b/client/src/pages/dashboard/components/__tests__/DashboardBottomNav.test.jsx
@@ -10,7 +10,8 @@ describe("DashboardBottomNav", () => {
     expect(
       screen.getByRole("navigation", { name: /dashboard quick navigation/i })
     ).toBeInTheDocument();
-    expect(screen.getByRole("button", { name: "Plans" })).toHaveClass("active");
+    expect(screen.getByRole("button", { name: "Plans" })).toHaveAttribute("aria-current", "page");
+    expect(screen.getByRole("button", { name: "Goal" })).not.toHaveAttribute("aria-current");
   });

   test("navigates to selected item on click", async () => {
diff --git a/client/src/pages/dashboard/components/__tests__/DashboardDrawer.test.jsx b/client/src/pages/dashboard/components/__tests__/DashboardDrawer.test.jsx
index fb94856..10f3d91 100644
--- a/client/src/pages/dashboard/components/__tests__/DashboardDrawer.test.jsx
+++ b/client/src/pages/dashboard/components/__tests__/DashboardDrawer.test.jsx
@@ -24,6 +24,24 @@ describe("DashboardDrawer", () => {
     expect(screen.queryByRole("heading", { name: /dashboard menu/i })).not.toBeInTheDocument();
   });

+  test.each([
+    ["summary", "Home", "Settings"],
+    ["settings", "Settings", "Home"]
+  ])("on %s it marks %s as the current page", (dashView, current, other) => {
+    render(
+      <DashboardDrawer
+        open
+        dashView={dashView}
+        items={items}
+        onClose={vi.fn()}
+        onNavigate={vi.fn()}
+      />
+    );
+
+    expect(screen.getByRole("button", { name: current })).toHaveAttribute("aria-current", "page");
+    expect(screen.getByRole("button", { name: other })).not.toHaveAttribute("aria-current");
+  });
+
   test("renders nav buttons, keeps settings in footer, and triggers callbacks", async () => {
     const user = userEvent.setup();
     const onClose = vi.fn();
diff --git a/client/src/pages/dashboard/views/__tests__/MealView.test.jsx b/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
index 9cc55ab..9ec6d66 100644
--- a/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
+++ b/client/src/pages/dashboard/views/__tests__/MealView.test.jsx
@@ -80,7 +80,7 @@ const tablist = () => screen.getByRole("tablist", { name: "Meal course options"
 /** @param {string} title */
 const coursePill = (title) => {
   const found = within(tablist())
-    .getAllByRole("button")
+    .getAllByRole("tab")
     .find((button) => button.textContent.startsWith(title));
   if (!found) throw new Error(`no course pill titled ${title}`);
   return found;
@@ -454,7 +454,7 @@ describe("MealView", () => {
       stubFetch();
       renderView();
       await settled();
-      expect(coursePill("All courses")).toHaveClass("active");
+      expect(coursePill("All courses")).toHaveAttribute("aria-selected", "true");
     });

     test("All courses hides the sections that came back empty", async () => {
@@ -517,7 +517,7 @@ describe("MealView", () => {
       await settled("lean_strength");

       openCourse("Seafood meals");
-      expect(coursePill("Seafood meals")).toHaveClass("active");
+      expect(coursePill("Seafood meals")).toHaveAttribute("aria-selected", "true");

       rerender(
         <MealView
@@ -536,7 +536,9 @@ describe("MealView", () => {
         />
       );

-      await waitFor(() => expect(coursePill("All courses")).toHaveClass("active"));
+      await waitFor(() =>
+        expect(coursePill("All courses")).toHaveAttribute("aria-selected", "true")
+      );
     });
   });

diff --git a/client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx b/client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx
index 475c9cd..378542f 100644
--- a/client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx
+++ b/client/src/pages/dashboard/views/__tests__/SummaryView.test.jsx
@@ -843,8 +843,8 @@ describe("SummaryView", () => {
         /** @type {Partial<SummaryViewProps>} */ (/** @type {unknown} */ ({ trendRanges: ranges }))
       );

-      expect(screen.getByText("Week")).toHaveClass("active");
-      expect(screen.getByText("Month")).not.toHaveClass("active");
+      expect(screen.getByText("Week")).toBePressed();
+      expect(screen.getByText("Month")).toHaveAttribute("aria-pressed", "false");
     });

     test("a range with no data falls back to the week rather than blanking", () => {
diff --git a/client/src/pages/home/components/__tests__/HomePersonalStage.test.jsx b/client/src/pages/home/components/__tests__/HomePersonalStage.test.jsx
index 8448f5d..a802b5b 100644
--- a/client/src/pages/home/components/__tests__/HomePersonalStage.test.jsx
+++ b/client/src/pages/home/components/__tests__/HomePersonalStage.test.jsx
@@ -123,8 +123,8 @@ describe("HomePersonalStage", () => {
       // marker free to disappear without any test noticing.
       renderStage({ personalMode });

-      expect(button(active).className).toContain("active");
-      expect(button(inactive).className).not.toContain("active");
+      expect(button(active)).toBePressed();
+      expect(button(inactive)).toHaveAttribute("aria-pressed", "false");
     });

     test.each([["Basic"], ["Advanced"]])("choosing %s reports it", (label) => {
@@ -237,8 +237,8 @@ describe("HomePersonalStage", () => {
     ])("in %s the toggle marks %s", (heightUnit, active, inactive) => {
       renderStage({ heightUnit });

-      expect(unitButton(active).className).toContain("active");
-      expect(unitButton(inactive).className).not.toContain("active");
+      expect(unitButton(active)).toBePressed();
+      expect(unitButton(inactive)).toHaveAttribute("aria-pressed", "false");
     });

     test("centimetres show one field and feet show two", () => {
@@ -305,8 +305,8 @@ describe("HomePersonalStage", () => {
     ])("in %s the toggle marks %s", (weightUnit, active, inactive) => {
       renderStage({ weightUnit });

-      expect(unitButton(active).className).toContain("active");
-      expect(unitButton(inactive).className).not.toContain("active");
+      expect(unitButton(active)).toBePressed();
+      expect(unitButton(inactive)).toHaveAttribute("aria-pressed", "false");
     });
   });

@@ -323,10 +323,8 @@ describe("HomePersonalStage", () => {
         )
       );

-      const active = Array.from(document.querySelectorAll(".day-toggle-btn.active")).map(
-        (el) => el.textContent
-      );
-      expect(active).toEqual(["Mon", "Fri"]);
+      const pressed = Array.from(document.querySelectorAll('.day-toggle-btn[aria-pressed="true"]'));
+      expect(pressed.map((el) => el.textContent)).toEqual(["Mon", "Fri"]);
     });

     test("a non-array trainingDays is treated as none rather than throwing", () => {
@@ -338,7 +336,7 @@ describe("HomePersonalStage", () => {
           )
         )
       ).not.toThrow();
-      expect(document.querySelectorAll(".day-toggle-btn.active")).toHaveLength(0);
+      expect(document.querySelectorAll('.day-toggle-btn[aria-pressed="true"]')).toHaveLength(0);
     });

     test("clicking one reports it", () => {
diff --git a/client/src/pages/workout-result/__tests__/WorkoutResultPage.test.jsx b/client/src/pages/workout-result/__tests__/WorkoutResultPage.test.jsx
index 893b8ee..e4a552b 100644
--- a/client/src/pages/workout-result/__tests__/WorkoutResultPage.test.jsx
+++ b/client/src/pages/workout-result/__tests__/WorkoutResultPage.test.jsx
@@ -91,8 +91,8 @@ describe("WorkoutResultPage", () => {
     test("opens vertical, with that button marked active", () => {
       renderPage();
       expect(screen.getByLabelText("Generated workout table vertical layout")).toBeInTheDocument();
-      expect(screen.getByText("Vertical")).toHaveClass("active");
-      expect(screen.getByText("Horizontal")).not.toHaveClass("active");
+      expect(screen.getByText("Vertical")).toBePressed();
+      expect(screen.getByText("Horizontal")).toHaveAttribute("aria-pressed", "false");
     });

     test("renders one row per day with its lines as list items", () => {
@@ -131,8 +131,8 @@ describe("WorkoutResultPage", () => {
         screen.getByLabelText("Generated workout table horizontal layout")
       ).toBeInTheDocument();
       expect(screen.queryByLabelText("Generated workout table vertical layout")).toBeNull();
-      expect(screen.getByText("Horizontal")).toHaveClass("active");
-      expect(screen.getByText("Vertical")).not.toHaveClass("active");
+      expect(screen.getByText("Horizontal")).toBePressed();
+      expect(screen.getByText("Vertical")).toHaveAttribute("aria-pressed", "false");
     });

     test("Vertical switches back", () => {
```

- [ ] **Step 3: See them fail**

```bash
(cd client && npx vitest run PlannerSetupModal AuthPage DashboardBottomNav DashboardDrawer MealView SummaryView HomePersonalStage WorkoutResultPage > "$W/red.log" 2>&1); echo "exit=$?"
```

Expected: `exit=1`, with failures in each of the eight files.

- [ ] **Step 4: Add the attributes**

```diff
diff --git a/client/src/app/components/PlannerSetupModal.jsx b/client/src/app/components/PlannerSetupModal.jsx
index 9f566ae..5c5b2d3 100644
--- a/client/src/app/components/PlannerSetupModal.jsx
+++ b/client/src/app/components/PlannerSetupModal.jsx
@@ -194,6 +194,7 @@ export default function PlannerSetupModal({
                     <button
                       type="button"
                       className={form.environment === "Home" ? "active" : ""}
+                      aria-pressed={form.environment === "Home"}
                       onClick={() => onEnvironmentChange("Home")}
                     >
                       Home
@@ -201,6 +202,7 @@ export default function PlannerSetupModal({
                     <button
                       type="button"
                       className={form.environment === "Commercial" ? "active" : ""}
+                      aria-pressed={form.environment === "Commercial"}
                       onClick={() => onEnvironmentChange("Commercial")}
                     >
                       Commercial
@@ -225,6 +227,7 @@ export default function PlannerSetupModal({
                         key={item}
                         type="button"
                         className={`equip-card ${form.equipment.includes(item) ? "active" : ""}`}
+                        aria-pressed={form.equipment.includes(item)}
                         onClick={() => toggleEquipment(item)}
                       >
                         <span className={`equip-thumb ${thumb.tone}`} aria-hidden="true">
@@ -299,6 +302,7 @@ export default function PlannerSetupModal({
                       key={item}
                       type="button"
                       className={`equip-card focus-chip ${form.focuses.includes(item) ? "active" : ""}`}
+                      aria-pressed={form.focuses.includes(item)}
                       onClick={() => toggleFocus(item)}
                     >
                       <span className="equip-label">{item}</span>
diff --git a/client/src/pages/auth/AuthPage.jsx b/client/src/pages/auth/AuthPage.jsx
index a12744f..61743d1 100644
--- a/client/src/pages/auth/AuthPage.jsx
+++ b/client/src/pages/auth/AuthPage.jsx
@@ -106,6 +106,7 @@ export default function AuthPage({
               <button
                 type="button"
                 className={authMode === "login" ? "active" : ""}
+                aria-pressed={authMode === "login"}
                 onClick={() => {
                   onAuthModeChange("login");
                 }}
@@ -115,6 +116,7 @@ export default function AuthPage({
               <button
                 type="button"
                 className={authMode === "signup" ? "active" : ""}
+                aria-pressed={authMode === "signup"}
                 onClick={() => {
                   onAuthModeChange("signup");
                 }}
@@ -209,6 +211,7 @@ export default function AuthPage({
                         <button
                           type="button"
                           className={signupHeightUnit === "ft" ? "active" : ""}
+                          aria-pressed={signupHeightUnit === "ft"}
                           onClick={() => {
                             if (signupHeightUnit === "ft") return;
                             const next = toFeetInchesFromCm(signupProfileForm.heightCm);
@@ -222,6 +225,7 @@ export default function AuthPage({
                         <button
                           type="button"
                           className={signupHeightUnit === "cm" ? "active" : ""}
+                          aria-pressed={signupHeightUnit === "cm"}
                           onClick={() => {
                             if (signupHeightUnit === "cm") return;
                             setSignupField(
@@ -292,6 +296,7 @@ export default function AuthPage({
                         <button
                           type="button"
                           className={signupWeightUnit === "lb" ? "active" : ""}
+                          aria-pressed={signupWeightUnit === "lb"}
                           onClick={() => {
                             setSignupField(
                               "weight",
@@ -305,6 +310,7 @@ export default function AuthPage({
                         <button
                           type="button"
                           className={signupWeightUnit === "kg" ? "active" : ""}
+                          aria-pressed={signupWeightUnit === "kg"}
                           onClick={() => {
                             setSignupField(
                               "weight",
diff --git a/client/src/pages/dashboard/components/DashboardBottomNav.jsx b/client/src/pages/dashboard/components/DashboardBottomNav.jsx
index ec45ba3..a6905c6 100644
--- a/client/src/pages/dashboard/components/DashboardBottomNav.jsx
+++ b/client/src/pages/dashboard/components/DashboardBottomNav.jsx
@@ -23,6 +23,7 @@ export default function DashboardBottomNav({ dashView, onNavigate }) {
           key={item.key}
           type="button"
           className={dashView === item.key ? "active" : ""}
+          aria-current={dashView === item.key ? "page" : undefined}
           onClick={() => onNavigate(item.key)}
         >
           {item.label}
diff --git a/client/src/pages/dashboard/components/DashboardDrawer.jsx b/client/src/pages/dashboard/components/DashboardDrawer.jsx
index 05af4d9..ed8dc7a 100644
--- a/client/src/pages/dashboard/components/DashboardDrawer.jsx
+++ b/client/src/pages/dashboard/components/DashboardDrawer.jsx
@@ -59,6 +59,7 @@ export default function DashboardDrawer({ open, dashView, items, onClose, onNavi
                 key={item.key}
                 type="button"
                 className={dashView === item.key ? "active" : ""}
+                aria-current={dashView === item.key ? "page" : undefined}
                 onClick={() => onNavigate(item.key)}
               >
                 {item.label}
@@ -69,6 +70,7 @@ export default function DashboardDrawer({ open, dashView, items, onClose, onNavi
           <button
             type="button"
             className={dashView === "settings" ? "active" : ""}
+            aria-current={dashView === "settings" ? "page" : undefined}
             onClick={() => onNavigate("settings")}
           >
             Settings
diff --git a/client/src/pages/dashboard/meal/MealCoursePanel.jsx b/client/src/pages/dashboard/meal/MealCoursePanel.jsx
index f0c9e13..777fb2c 100644
--- a/client/src/pages/dashboard/meal/MealCoursePanel.jsx
+++ b/client/src/pages/dashboard/meal/MealCoursePanel.jsx
@@ -21,7 +21,9 @@ export default function MealCoursePanel({ courseOptions, activeCourseKey, setAct
           <button
             key={option.key}
             type="button"
+            role="tab"
             className={`meal-course-pill ${activeCourseKey === option.key ? "active" : ""}`}
+            aria-selected={activeCourseKey === option.key}
             onClick={() => setActiveCourseKey(option.key)}
           >
             {option.title}
diff --git a/client/src/pages/dashboard/views/SummaryView.jsx b/client/src/pages/dashboard/views/SummaryView.jsx
index 5d7753f..1b6cb1e 100644
--- a/client/src/pages/dashboard/views/SummaryView.jsx
+++ b/client/src/pages/dashboard/views/SummaryView.jsx
@@ -549,6 +549,7 @@ export default function SummaryView({
               <button
                 type="button"
                 className={trendRange === "week" ? "active" : ""}
+                aria-pressed={trendRange === "week"}
                 onClick={() => setTrendRange("week")}
               >
                 Week
@@ -556,6 +557,7 @@ export default function SummaryView({
               <button
                 type="button"
                 className={trendRange === "month" ? "active" : ""}
+                aria-pressed={trendRange === "month"}
                 onClick={() => setTrendRange("month")}
               >
                 Month
diff --git a/client/src/pages/home/components/HomePersonalStage.jsx b/client/src/pages/home/components/HomePersonalStage.jsx
index 9f0a30d..2bf3e20 100644
--- a/client/src/pages/home/components/HomePersonalStage.jsx
+++ b/client/src/pages/home/components/HomePersonalStage.jsx
@@ -64,6 +64,7 @@ export default function HomePersonalStage({
           <button
             type="button"
             className={personalMode === "basic" ? "active" : ""}
+            aria-pressed={personalMode === "basic"}
             onClick={() => setPersonalMode("basic")}
           >
             Basic
@@ -71,6 +72,7 @@ export default function HomePersonalStage({
           <button
             type="button"
             className={personalMode === "advanced" ? "active" : ""}
+            aria-pressed={personalMode === "advanced"}
             onClick={() => setPersonalMode("advanced")}
           >
             Advanced
@@ -129,6 +131,7 @@ export default function HomePersonalStage({
               <button
                 type="button"
                 className={heightUnit === "ft" ? "active" : ""}
+                aria-pressed={heightUnit === "ft"}
                 onClick={() => {
                   // Already in feet: the centimetre field was never typed into,
                   // and converting it would wipe the entry.
@@ -147,6 +150,7 @@ export default function HomePersonalStage({
               <button
                 type="button"
                 className={heightUnit === "cm" ? "active" : ""}
+                aria-pressed={heightUnit === "cm"}
                 onClick={() => {
                   // Already in centimetres, for the same reason.
                   if (heightUnit === "cm") return;
@@ -211,6 +215,7 @@ export default function HomePersonalStage({
               <button
                 type="button"
                 className={weightUnit === "lb" ? "active" : ""}
+                aria-pressed={weightUnit === "lb"}
                 onClick={() => {
                   setPersonal((prev) => ({
                     ...prev,
@@ -224,6 +229,7 @@ export default function HomePersonalStage({
               <button
                 type="button"
                 className={weightUnit === "kg" ? "active" : ""}
+                aria-pressed={weightUnit === "kg"}
                 onClick={() => {
                   setPersonal((prev) => ({
                     ...prev,
@@ -335,6 +341,7 @@ export default function HomePersonalStage({
                       key={day}
                       type="button"
                       className={`day-toggle-btn ${isSelected ? "active" : ""}`}
+                      aria-pressed={isSelected}
                       onClick={() => toggleTrainingDay(day)}
                     >
                       {day.slice(0, 3)}
diff --git a/client/src/pages/workout-result/WorkoutResultPage.jsx b/client/src/pages/workout-result/WorkoutResultPage.jsx
index 8fb1e2f..cd6da10 100644
--- a/client/src/pages/workout-result/WorkoutResultPage.jsx
+++ b/client/src/pages/workout-result/WorkoutResultPage.jsx
@@ -138,6 +138,7 @@ export default function WorkoutResultPage({
                 <button
                   type="button"
                   className={`ghost ${tableLayout === "vertical" ? "active" : ""}`}
+                  aria-pressed={tableLayout === "vertical"}
                   onClick={() => setTableLayout("vertical")}
                 >
                   Vertical
@@ -145,6 +146,7 @@ export default function WorkoutResultPage({
                 <button
                   type="button"
                   className={`ghost ${tableLayout === "horizontal" ? "active" : ""}`}
+                  aria-pressed={tableLayout === "horizontal"}
                   onClick={() => setTableLayout("horizontal")}
                 >
                   Horizontal
```

No stylesheet rule selects these buttons by role or ARIA attribute (the only such rules are in
`SwapStep.css` and `WorkoutPage.css`), so nothing looks different.

- [ ] **Step 5: See them pass, then the gates**

```bash
(cd client && npx vitest run PlannerSetupModal AuthPage DashboardBottomNav DashboardDrawer MealView SummaryView HomePersonalStage WorkoutResultPage > "$W/green.log" 2>&1); echo "exit=$?"
```

Expected: `exit=0`. Then the gates and the E2E suite, whose axe scans see the new attributes.
The suite has 3,894 tests, three more than before. Coverage is 4361/4542 branches, the new
ternaries covered and one drawer arm more than before; the other counts are unchanged.

- [ ] **Step 6: Commit**

```bash
git add client/src
git commit -m "feat: tell assistive technology which button is chosen" -m "Co-Authored-By: claude-flow <ruv@ruv.net>"
```

---

### Task 6: Close out (PR 6)

- [ ] **Step 1:** In the spec, set the status to **applied**, with each PR's number and commit,
      and say what went differently from this plan.
- [ ] **Step 2:** `npx prettier --write docs/specs/2026-12-31-test-upkeep-design.md`, then
      commit `docs: close out the test upkeep phase`.

---

## Tools

Run from the repository root unless a step says otherwise. None of them stays in the
repository.

### `use-helpers.cjs`

```js
// Replace each test file's own copy of a shared helper with an import from
// client/src/test/helpers.js. Usage (from the repo root): node use-helpers.cjs
const fs = require("node:fs");
const path = require("node:path");

// file -> { drop: the local definitions to delete, use: what it now imports,
// rename: local names to rename, add: lines to put where the first copy was }.
const F = (p) => `client/src/${p}`;
const plan = {
  [F("app/hooks/__tests__/useApiClient.test.jsx")]: {
    use: ["jsonResponse"],
    drop: ["jsonResponse"]
  },
  [F("app/hooks/__tests__/useStravaSync.test.jsx")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("components/__tests__/SwapStep.test.jsx")]: {
    use: ["deferred", "jsonResponse"],
    drop: ["respond", "deferred"],
    rename: { respond: "jsonResponse" }
  },
  [F("hooks/__tests__/useDashboardData.test.jsx")]: {
    use: ["deferred", "jsonResponse"],
    drop: ["jsonResponse", "deferred"]
  },
  [F("hooks/__tests__/useOptimisticLogs.test.jsx")]: { use: ["deferred"], drop: ["deferred"] },
  [F("lib/__tests__/events.bodies.test.js")]: {
    use: ["jsonResponse", "submitEvent"],
    drop: ["jsonResponse", "submitEvent"]
  },
  [F("lib/__tests__/events.handlers.test.js")]: {
    use: ["jsonResponse", "submitEvent"],
    drop: ["jsonResponse", "submitEvent"]
  },
  [F("lib/__tests__/events.test.js")]: {
    use: ["jsonResponse", "submitEvent"],
    drop: ["jsonResponse", "submitEvent"]
  },
  [F("lib/__tests__/planSwaps.test.js")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("lib/__tests__/strava.test.js")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/dashboard/components/__tests__/PlanDaySwaps.test.jsx")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/dashboard/hooks/__tests__/useOlderLogPages.test.jsx")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    add: [
      "// The hook reports the status of a refusal, so these carry one.",
      "/**",
      " * @param {unknown} body",
      " * @param {boolean} [ok]",
      " */",
      "const respond = (body, ok = true) => jsonResponse(body, ok, ok ? 200 : 500);"
    ]
  },
  [F("pages/dashboard/hooks/__tests__/useProgression.test.jsx")]: {
    use: ["deferred", "jsonResponse"],
    drop: ["respond", "deferred"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/dashboard/meal/__tests__/useMealDbSearch.test.jsx")]: {
    use: ["submitEvent"],
    drop: ["submitEvent"]
  },
  [F("pages/dashboard/settings/__tests__/SettingsStravaPanel.test.jsx")]: {
    use: ["deferred", "jsonResponse"],
    drop: ["respond", "deferred"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/dashboard/views/__tests__/PlansView.test.jsx")]: {
    use: ["jsonResponse"],
    drop: ["respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/home/hooks/__tests__/useHomeStageFlow.test.jsx")]: {
    use: ["stubMatchMedia"],
    drop: ["stubMatchMedia"]
  },
  [F("pages/home/preview/hooks/__tests__/usePreviewChapterFlow.test.jsx")]: {
    use: ["stubMatchMedia"],
    drop: ["stubMatchMedia"]
  },
  [F("pages/home/preview/hooks/__tests__/usePreviewWeekParticleAnimation.test.jsx")]: {
    use: ["stubMatchMedia"],
    drop: ["stubMatchMedia"]
  },
  [F("pages/workout/__tests__/WorkoutPage.test.jsx")]: {
    use: ["jsonResponse", "tick"],
    drop: ["tick", "respond"],
    rename: { respond: "jsonResponse" }
  },
  [F("pages/workout/components/__tests__/RestTimer.test.jsx")]: { use: ["tick"], drop: ["tick"] },
  [F("pages/workout/hooks/__tests__/useRestTimer.test.js")]: { use: ["tick"], drop: ["tick"] }
};

// Where a definition starts and ends: its doc comment and the comment lines
// directly above it, then lines until the brackets balance at a closing `;`.
const cut = (lines, name, file) => {
  const starts = lines
    .map((l, i) => [l, i])
    .filter(([l]) => new RegExp(`^\\s*const ${name} =`).test(l));
  if (starts.length !== 1) throw new Error(`${file}: ${starts.length} definitions of ${name}`);
  let from = starts[0][1];
  let depth = 0;
  let to = from;
  for (; to < lines.length; to += 1) {
    for (const ch of lines[to].replace(/\/\/.*$/, "")) {
      if ("([{".includes(ch)) depth += 1;
      if (")]}".includes(ch)) depth -= 1;
    }
    if (depth === 0 && lines[to].trimEnd().endsWith(";")) break;
  }
  // A doc comment may be one line or several.
  if (lines[from - 1]?.trim().endsWith("*/")) {
    from -= 1;
    while (from > 0 && !lines[from].trim().startsWith("/*")) from -= 1;
  }
  while (from > 0 && lines[from - 1].trim().startsWith("//")) from -= 1;
  return [from, to];
};

for (const [file, { use, drop, rename = {}, add = [] }] of Object.entries(plan)) {
  let lines = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").split("\n");
  let addAt = null;
  for (const name of drop) {
    const [from, to] = cut(lines, name, file);
    lines.splice(from, to - from + 1);
    if (addAt === null) addAt = from;
    // Keep one blank line where a block with blank lines around it went.
    if (lines[from] === "" && lines[from - 1] === "") lines.splice(from, 1);
  }
  if (add.length) lines.splice(addAt, 0, ...add);
  let text = lines.join("\n");
  for (const [from, to] of Object.entries(rename)) {
    text = text.replace(new RegExp(`\\b${from}\\(`, "g"), `${to}(`);
  }
  let rel = path.posix.relative(path.posix.dirname(file), "client/src/test/helpers");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  // After the last import statement, which may span lines.
  const imports = [...text.matchAll(/^import[\s\S]*?from\s+"[^"]+";$/gm)];
  const last = imports.at(-1);
  const end = last.index + last[0].length;
  text = `${text.slice(0, end)}\nimport { ${use.join(", ")} } from "${rel}";${text.slice(end)}`;
  // `act` goes from the Testing Library import when the file's own tick held its
  // only use.
  if ((text.match(/\bact\b(?=\()/g) ?? []).length === 0) {
    text = text.replace(/^(import \{[^}]*?)\bact, /m, "$1");
  }
  fs.writeFileSync(file, text);
}
console.log(`${Object.keys(plan).length} files now import the shared helpers`);
```

### `split-tests.cjs`

```js
// Rebuild test files from whole describe blocks cut out of other test files.
// Usage (from client/): node split-tests.cjs <layout.cjs>
//
// The layout exports { outputs: [{ file, head, open?, close?, blocks }] }. Each
// block is [source, title, indent, options?]: the describe whose first line
// reads `${indent}describe(` + that title, together with the comment lines
// directly above it, up to the `${indent}});` closing it. Blocks are copied
// unchanged, except as the options say: `only` or `except` keeps or drops the
// tests with those titles, `comment` replaces the lines above the block, and
// `replace` swaps each [from, to] pair of texts.
// Every source is read before anything is written, so a source may also be an
// output.
const fs = require("node:fs");
const path = require("node:path");

const { outputs, remove = [] } = require(path.resolve(process.argv[2]));
const cache = new Map();
const linesOf = (file) => {
  if (!cache.has(file)) {
    cache.set(file, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").split("\n"));
  }
  return cache.get(file);
};
const taken = new Set();

// The tests kept or dropped by title, each with the comment lines above it.
const filterTests = (body, pad, { only, except }, where) => {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < body.length; i += 1) {
    const test = new RegExp(`^${pad}  test(\\.each)?\\(`).test(body[i]);
    if (!test) {
      out.push(body[i]);
      continue;
    }
    let end = i;
    while (end < body.length && body[end] !== `${pad}  });`) end += 1;
    const title = (only ?? except).find((t) => body[i].includes(`"${t}"`));
    const keep = only ? title !== undefined : title === undefined;
    if (title !== undefined) seen.add(title);
    if (keep) out.push(...body.slice(i, end + 1));
    else {
      while (out.at(-1)?.startsWith(`${pad}  //`)) out.pop();
      if (body[end + 1] === "") end += 1;
    }
    i = end;
  }
  const missing = (only ?? except).filter((t) => !seen.has(t));
  if (missing.length) throw new Error(`${where}: no test titled ${missing.join(", ")}`);
  // No blank line may trail the last test.
  while (out.at(-2) === "") out.splice(out.length - 2, 1);
  return out;
};

const blockOf = (source, title, indent, options = {}) => {
  const lines = linesOf(source);
  const pad = " ".repeat(indent);
  const starts = lines
    .map((line, i) => [line, i])
    .filter(([line]) => line.startsWith(`${pad}describe(`) && line.includes(`"${title}"`));
  if (starts.length !== 1) {
    throw new Error(`${source}: ${starts.length} blocks titled "${title}" at indent ${indent}`);
  }
  const open = starts[0][1];
  let from = open;
  while (from > 0 && lines[from - 1].startsWith(`${pad}//`)) from -= 1;
  let to = open;
  while (to < lines.length && lines[to] !== `${pad}});`) to += 1;
  if (to === lines.length) throw new Error(`${source}: "${title}" is never closed`);
  for (let i = from; i <= to; i += 1) taken.add(`${source}:${i}`);
  let block = lines.slice(from, to + 1);
  if (options.comment !== undefined) {
    block = [...options.comment.map((line) => `${pad}// ${line}`), ...lines.slice(open, to + 1)];
  }
  if (options.only || options.except) {
    block = filterTests(block, pad, options, `${source} "${title}"`);
  }
  let text = block.join("\n");
  for (const [from, to] of options.replace ?? []) {
    if (!text.includes(from)) throw new Error(`${source} "${title}": nothing reads ${from}`);
    text = text.replaceAll(from, to);
  }
  return text;
};

// A name is used when code mentions it outside strings and comments and not as a
// property (a spread is not one), or a JSDoc type asks for its `typeof`.
const uses = (text, name) => new RegExp(`(?<![\\w$])(?<![^.]\\.)${name}(?![\\w$])`).test(text);
const code = (text) =>
  text
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

// The import lines for the names the body uses: `imports` is a list of
// [module, names], a name written "default as X" or "a as b" where needed.
const importsFor = (text, imports) =>
  imports
    .map(([from, names]) => {
      const local = (name) => name.split(" as ").at(-1);
      const used = names.filter(
        (name) => uses(code(text), local(name)) || text.includes(`typeof ${local(name)}`)
      );
      if (!used.length) return null;
      const fallback = used.find((name) => name.startsWith("default as "));
      if (fallback) return `import ${local(fallback)} from "${from}";`;
      return `import { ${used.join(", ")} } from "${from}";`;
    })
    .filter(Boolean)
    .join("\n");

// Read every source before writing.
const texts = outputs.map(
  ({ file, header, imports, typedefs = {}, setup = "", open = "", close = "", blocks }) => {
    const body = blocks.map((spec) => blockOf(...spec)).join("\n\n");
    const all = `${setup}\n${open}\n${body}`;
    const types = Object.entries(typedefs)
      .filter(([name]) => uses(all, name))
      .map(([name, type]) => `/** @typedef {${type}} ${name} */`)
      .join("\n");
    const head = [header, importsFor(all, imports), types, setup].filter(Boolean);
    // One blank line between the imports and what follows them.
    const [comment, lines, ...rest] = head;
    return [file, `${[`${comment}\n${lines}`, ...rest].join("\n\n")}\n\n${open}${body}\n${close}`];
  }
);
for (const [file, text] of texts) fs.writeFileSync(file, text);
for (const file of remove) fs.rmSync(file);

// Report what was left behind in each source that lost blocks, comments aside.
for (const [source, lines] of cache) {
  const left = lines.filter(
    (line, i) => !taken.has(`${source}:${i}`) && /^\s*(describe|test|it)(\.each)?[\s(]/.test(line)
  );
  if (left.length) console.log(`${source}: ${left.length} test/describe lines not copied`);
}
```

### `layout.cjs`

```js
// The files the split writes, and the blocks each one takes (split-tests.cjs).
// Each file imports only the names its blocks use.
const EV = "src/lib/__tests__/events.test.js";
const HD = "src/lib/__tests__/events.handlers.test.js";
const APP = "src/__tests__/App.test.jsx";
const DD = "src/hooks/__tests__/useDashboardData.test.jsx";
const ev = (title, options) => [EV, title, 0, options];
const hd = (title, options) => [HD, title, 0, options];
const app = (title) => [APP, title, 2];

const VITEST = ["vitest", ["afterEach", "beforeEach", "describe", "expect", "test", "vi"]];
const RTL = [
  "@testing-library/react",
  ["act", "fireEvent", "render", "renderHook", "screen", "waitFor", "within"]
];

// ---- The event handlers -----------------------------------------------------
const EVENT_IMPORTS = [
  VITEST,
  ["../events.js", ["createAppEventHandlers"]],
  ["../cache.js", ["buildScopedCacheKey"]],
  ["../outbox.js", ["addToOutbox", "readOutbox"]],
  ["../activeSession.js", ["clearActiveSession", "readActiveSession", "writeActiveSession"]],
  ["../workoutSession.js", ["addExercise", "blankSession", "logSet", "sessionFromPlanDay"]],
  ["../exerciseSets", ["newCard"]],
  ["../plans", ["NO_PLAN_LINK"]],
  [
    "../constants",
    [
      "AIR_QUALITY_CACHE_PREFIX",
      "DASHBOARD_CACHE_PREFIX",
      "OUTBOX_CACHE_PREFIX",
      "SESSION_CACHE_KEY",
      "WEATHER_CACHE_PREFIX",
      "defaultAuthForm",
      "defaultSignupProfileForm"
    ]
  ],
  ["../../test/eventDeps", ["buildDeps", "freshDeps", "handlersFor"]],
  ["../../test/helpers", ["jsonResponse", "submitEvent"]]
];
const EVENT_TYPES = {
  FakeDeps: 'import("../../test/eventDeps").FakeDeps',
  AppEventDeps: 'import("../events.js").AppEventDeps'
};
// The setup for blocks written against the full set of dependencies.
const FULL = `/** @type {import("../../test/eventDeps").FakeDeps} */
let deps;
/** @param {import("../../test/eventDeps").DepsOverrides} [overrides] */
const build = (overrides = {}) => handlersFor(deps, overrides);

beforeEach(() => {
  deps = freshDeps();
});

// Restores the navigator locale spies a test installs.
afterEach(() => {
  vi.restoreAllMocks();
});`;
const events = (name, header, blocks) => ({
  file: `src/lib/__tests__/events.${name}.test.js`,
  header,
  imports: EVENT_IMPORTS,
  typedefs: EVENT_TYPES,
  setup: FULL,
  blocks
});

// ---- App --------------------------------------------------------------------
const APP_IMPORTS = [
  RTL,
  VITEST,
  ["../App", ["default as App"]],
  ["../lib/constants", ["DASHBOARD_CACHE_PREFIX", "SESSION_CACHE_KEY", "goalOptions"]],
  ["../lib/connection", ["markUnanswered"]],
  ["../lib/outbox", ["addToOutbox", "readOutbox"]],
  ["../lib/activeSession", ["readActiveSession", "writeActiveSession"]],
  ["../lib/workoutSession", ["addExercise", "blankSession", "logSet"]],
  [
    "../test/appMocks",
    ["auth", "dash", "home", "planner", "resultPage", "workerUpdate", "workoutPage"]
  ],
  [
    "../test/appHarness",
    [
      "SESSION_NOTICE",
      "renderSettled",
      "resetAppBetweenTests",
      "sessionLookups",
      "sessionResponse",
      "setPath",
      "stubSession",
      "useLocale"
    ]
  ]
];
const PAGE = (page, name) => `import("../pages/${page}").${name}`;
const APP_TYPES = {
  HomePageProps: PAGE("home/HomePage.jsx", "HomePageProps"),
  DashboardPageProps: PAGE("dashboard/DashboardPage.jsx", "DashboardPageProps"),
  PlannerSetupModalProps:
    'import("../app/components/PlannerSetupModal.jsx").PlannerSetupModalProps',
  AuthPageProps: PAGE("auth/AuthPage.jsx", "AuthPageProps"),
  WorkoutResultPageProps: PAGE("workout-result/WorkoutResultPage.jsx", "WorkoutResultPageProps"),
  WorkoutPageProps: PAGE("workout/WorkoutPage.jsx", "WorkoutPageProps")
};
// The pages App renders, stood in by test/appMocks.
const STAND_INS = [
  ["../app/components/PlannerSetupModal", "plannerModule"],
  ["../pages/home/HomePage", "homeModule"],
  ["../pages/auth/AuthPage", "authModule"],
  ["../pages/dashboard/DashboardPage", "dashboardModule"],
  ["../pages/workout-result/WorkoutResultPage", "resultModule"],
  ["../pages/workout/WorkoutPage", "workoutModule"],
  ["../app/hooks/useWorkerUpdate", "workerUpdateModule"]
]
  .map(
    ([path, name]) => `vi.mock("${path}", async () => (await import("../test/appMocks")).${name});`
  )
  .join("\n");
const appFile = (file, header, titles) => ({
  file,
  header,
  imports: APP_IMPORTS,
  typedefs: APP_TYPES,
  setup: STAND_INS,
  open: 'describe("App", () => {\n  resetAppBetweenTests();\n\n',
  close: "});\n",
  blocks: titles.map(app)
});

// ---- useDashboardData -------------------------------------------------------
const DASH_IMPORTS = [
  // `render` here is the dashboard data one, so Testing Library's is left out.
  [RTL[0], RTL[1].filter((name) => name !== "render")],
  VITEST,
  ["../useDashboardData", ["default as useDashboardData"]],
  [
    "../../test/dashboardData",
    [
      "AIR_KEY",
      "CACHE_KEY",
      "READING",
      "WEATHER_KEY",
      "renderDashboardData as render",
      "setGoalForm",
      "stubGeolocation",
      "user"
    ]
  ],
  ["../../test/helpers", ["deferred", "jsonResponse"]]
];
const DASH_SETUP = `beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});`;
const dashFile = (file, header, title) => ({
  file,
  header,
  imports: DASH_IMPORTS,
  setup: DASH_SETUP,
  blocks: [[DD, title, 0]]
});

module.exports = {
  outputs: [
    events(
      "auth",
      `// The sign-in and sign-up handlers of lib/events.js: what they send, what they
// keep, and what they say when a request fails.`,
      [
        ev("onAuthSubmit"),
        ev("onAuthModeChange"),
        ev("form field handlers"),
        ev("openSignupWithPrefilledProfile"),
        ev("fallbacks when the other side is missing", {
          except: ["a plan failure with no message still says something"],
          comment: [
            "The `|| default` side of the sign-in and sign-up fallbacks, each on a path",
            "a visitor reaches: a refused sign-in, and a signup weight in either unit."
          ]
        })
      ]
    ),
    events(
      "account",
      `// The handlers of lib/events.js that act on the signed-in account: signing out,
// the profile and password, deletion, and answers that arrive after a sign-out.`,
      [
        ev("onLogout"),
        ev("an answer that arrives after the account signed out"),
        hd("submitProfile"),
        hd("changePassword"),
        hd("deleteAccount"),
        hd("signing out with entries not yet sent"),
        hd("signing out with a workout in progress")
      ]
    ),
    events(
      "logs",
      `// The handlers of lib/events.js that log work: the optimistic entries and their
// requests, the outbox they survive in, and the in-gym session.`,
      [
        ev("optimistic submissions"),
        hd("submitWorkout"),
        hd("submitCalories"),
        hd("the optimistic log requests"),
        hd("each log's replay key"),
        hd("each log's outbox"),
        hd("finishing an in-gym session"),
        hd("starting an in-gym session")
      ]
    ),
    events(
      "dashboard",
      `// The handlers of lib/events.js that write straight to the dashboard: goals,
// progress, saved exercises and imported workouts.`,
      [
        ev("direct submissions"),
        hd("saveExerciseToPlan"),
        hd("removeSavedExercise"),
        hd("deleteImportedWorkout"),
        hd("the direct write actions' fallback messages", {
          comment: [
            "Each direct write action states its default message twice, once where it",
            "throws and once where it catches, so either copy can go with these still",
            "green; deleting both fails."
          ],
          replace: [
            [
              "typeof createAppEventHandlers",
              'typeof import("../events.js").createAppEventHandlers'
            ]
          ]
        })
      ]
    ),
    events("plan", `// The handlers of lib/events.js that make and replace a plan.`, [
      ev("onSubmit"),
      hd("replacePlan"),
      ev("fallbacks when the other side is missing", {
        only: ["a plan failure with no message still says something"],
        comment: ["The `|| default` side of the plan's fallback message."]
      })
    ]),
    appFile(
      APP,
      `// App's routing: which page each path renders, which dashboard view it asks
// for, where a signed-in visitor is sent, and a new version of the app.`,
      [
        "routing",
        "the dashboard view the URL asks for",
        "where a signed-in visitor is sent",
        "a new version of the app"
      ]
    ),
    appFile(
      "src/__tests__/App.session.test.jsx",
      `// App and the session: finding it on arrival, a check the server cannot answer,
// opening offline, and signing out.`,
      [
        "picking up the session on arrival",
        "a session check the server cannot answer",
        "opening offline",
        "logging out"
      ]
    ),
    appFile(
      "src/__tests__/App.personal.test.jsx",
      `// App and the visitor's own settings: the measurement system it starts in, the
// profile form, the planner opened from it, and the plan that comes back.`,
      [
        "the measurement system it starts in",
        "editing the profile",
        "opening the planner from the profile",
        "a generated plan"
      ]
    ),
    appFile(
      "src/__tests__/App.dashboard.test.jsx",
      `// What App hands the dashboard and the in-gym session: the forms it starts
// with, Strava, entries kept on the device, pagination, and ambient readings.`,
      [
        "the forms the dashboard starts with",
        "Strava",
        "entries kept on the device",
        "the in-gym session",
        "the dashboard's pagination",
        "the newest plan's week",
        "the ambient readings"
      ]
    ),
    dashFile(
      DD,
      `// useDashboardData's dashboard load: hydrating from the cache, the fetch, the
// error the visitor sees, and clearing it all. The ambient half has its own file.`,
      "useDashboardData"
    ),
    dashFile(
      "src/hooks/__tests__/useDashboardData.ambient.test.jsx",
      `// useDashboardData's ambient half: the weather and air-quality loads, which
// ask for the browser's location before they can ask anyone else.`,
      "ambient data"
    )
  ],
  remove: [EV, HD]
};
```

### `add-pdf-tests.cjs`

```js
// Append events.test.js's five downloadPlanPdf tests to events.pdf.test.js, on its
// hoisted jspdf stand-in. Usage (from the repo root): node add-pdf-tests.cjs
const fs = require("node:fs");
const FILE = "client/src/lib/__tests__/events.pdf.test.js";

const tests = `
  test("renders the current plan and saves it", async () => {
    const { downloadPlanPdf } = buildHandlers("Monday - Push\\nBench press");
    await downloadPlanPdf();

    expect(pdf.construct).toHaveBeenCalledTimes(1);
    expect(pdf.text).toHaveBeenCalledTimes(2);
    expect(pdf.save).toHaveBeenCalledWith("ai-workout-plan.pdf");
  });

  test("does nothing when there is no plan to export", async () => {
    const { downloadPlanPdf, setError } = buildHandlers("");
    await downloadPlanPdf();

    expect(pdf.construct).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  // Enough lines to run past the bottom of a page.
  test("starts a new page when the text runs off the bottom", async () => {
    pdf.splitTextToSize.mockReturnValue(Array.from({ length: 60 }, (_, i) => \`Line \${i}\`));
    const { downloadPlanPdf } = buildHandlers("Monday");
    await downloadPlanPdf();

    expect(pdf.addPage).toHaveBeenCalled();
  });

  // The reason the handler catches at all: loading jspdf on demand can fail on
  // a flaky network or against a stale deploy, and an unhandled rejection would
  // leave the button looking like it did nothing.
  test("reports a failed load instead of rejecting", async () => {
    pdf.construct.mockImplementationOnce(() => {
      throw new Error("chunk load failed");
    });
    const { downloadPlanPdf, setError } = buildHandlers("Monday");

    await expect(downloadPlanPdf()).resolves.toBeUndefined();
    expect(setError).toHaveBeenCalledWith("chunk load failed");
  });

  test("falls back to a readable message when the failure has none", async () => {
    pdf.construct.mockImplementationOnce(() => {
      throw new Error("");
    });
    const { downloadPlanPdf, setError } = buildHandlers("Monday");
    await downloadPlanPdf();

    expect(setError).toHaveBeenCalledWith("Could not prepare the PDF. Please try again.");
  });
});
`;

const text = fs.readFileSync(FILE, "utf8").replace(/\r\n/g, "\n");
if (!text.endsWith("  });\n});\n")) throw new Error("the file does not end as expected");
fs.writeFileSync(FILE, text.slice(0, -"});\n".length) + tests);
console.log("five tests added");
```

### `compare.cjs`

```js
// Compare two vitest JSON reports by test name. Usage: node compare.cjs before after
const names = (file) => {
  const r = require(file);
  const counts = new Map();
  for (const suite of r.testResults)
    for (const t of suite.assertionResults) {
      const key = `${[...t.ancestorTitles, t.title].join(" > ")} [${t.status}]`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  return { counts, total: r.numTotalTests, files: r.testResults.length, failed: r.numFailedTests };
};
const [a, b] = process.argv.slice(2).map(names);
console.log(
  `before: ${a.total} tests in ${a.files} files; after: ${b.total} in ${b.files}; failed ${b.failed}`
);
for (const [k, n] of a.counts)
  if ((b.counts.get(k) ?? 0) < n) console.log(`  gone:  ${k} x${n - (b.counts.get(k) ?? 0)}`);
for (const [k, n] of b.counts)
  if ((a.counts.get(k) ?? 0) < n) console.log(`  new:   ${k} x${n - (a.counts.get(k) ?? 0)}`);
```
