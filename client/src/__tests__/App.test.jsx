// App's routing: which page each path renders, which dashboard view it asks
// for, where a signed-in visitor is sent, and a new version of the app.
import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { dash, home, workerUpdate } from "../test/appMocks";
import {
  SESSION_NOTICE,
  renderSettled,
  resetAppBetweenTests,
  sessionResponse,
  stubSession
} from "../test/appHarness";

vi.mock(
  "../app/components/PlannerSetupModal",
  async () => (await import("../test/appMocks")).plannerModule
);
vi.mock("../pages/home/HomePage", async () => (await import("../test/appMocks")).homeModule);
vi.mock("../pages/auth/AuthPage", async () => (await import("../test/appMocks")).authModule);
vi.mock(
  "../pages/dashboard/DashboardPage",
  async () => (await import("../test/appMocks")).dashboardModule
);
vi.mock(
  "../pages/workout-result/WorkoutResultPage",
  async () => (await import("../test/appMocks")).resultModule
);
vi.mock(
  "../pages/workout/WorkoutPage",
  async () => (await import("../test/appMocks")).workoutModule
);
vi.mock(
  "../app/hooks/useWorkerUpdate",
  async () => (await import("../test/appMocks")).workerUpdateModule
);

describe("App", () => {
  resetAppBetweenTests();

  describe("routing", () => {
    test.each([
      ["/", "home-page"],
      ["/auth", "auth-page"],
      ["/dashboard", "dashboard-page"],
      ["/plan", "workout-result-page"]
    ])("%s renders its page", async (path, testId) => {
      await renderSettled(path);

      expect(screen.getByTestId(testId)).toBeInTheDocument();
    });

    test("follows the browser's back button", async () => {
      // The route is component state, so without the popstate listener the
      // page would stay put while the URL changed underneath it.
      await renderSettled("/");
      expect(screen.getByTestId("home-page")).toBeInTheDocument();

      act(() => {
        window.history.pushState({}, "", "/auth");
        window.dispatchEvent(new PopStateEvent("popstate"));
      });

      expect(screen.getByTestId("auth-page")).toBeInTheDocument();
    });

    test("stops listening once it is gone", async () => {
      // React no longer complains about setting state after unmount, so a
      // leaked listener is invisible from the outside -- the removal itself is
      // what has to be asserted.
      const removed = vi.spyOn(window, "removeEventListener");
      const { unmount } = await renderSettled("/");

      unmount();

      expect(removed.mock.calls.some(([type]) => type === "popstate")).toBe(true);
    });

    test("a trailing slash on the dashboard is normalised away", async () => {
      await renderSettled("/");

      act(() => home.props.go("/dashboard/"));

      expect(window.location.pathname).toBe("/dashboard");
      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
    });

    test("any other path is navigated to as given", async () => {
      await renderSettled("/");

      act(() => home.props.go("/auth"));

      expect(window.location.pathname).toBe("/auth");
    });
  });

  describe("the dashboard view the URL asks for", () => {
    test.each([
      ["/dashboard", "summary"],
      ["/dashboard/meal", "meal"],
      ["/dashboard/workouts", "workouts"],
      ["/dashboard/settings", "settings"]
    ])("%s opens the %s view", async (path, expected) => {
      await renderSettled(path);

      expect(dash.props.dashView).toBe(expected);
    });

    test("a dashboard path it does not recognise leaves the view alone", async () => {
      // The route still renders the dashboard; only the view selection is
      // skipped, so the visitor keeps whichever view they were on.
      await renderSettled("/dashboard/not-a-view");

      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
      expect(dash.props.dashView).toBe("summary");
    });

    test("a slug naming an inherited member opens the summary", async () => {
      // As a view, Object itself is a function, and a function as dashView
      // turns off the summary's weather and air-quality load.
      await renderSettled("/dashboard/constructor");

      expect(dash.props.dashView).toBe("summary");
    });

    test("navigating between dashboard views follows the URL", async () => {
      await renderSettled("/dashboard");
      expect(dash.props.dashView).toBe("summary");

      act(() => dash.props.go("/dashboard/tips"));

      expect(dash.props.dashView).toBe("tips");
    });
  });

  describe("where a signed-in visitor is sent", () => {
    test.each([
      ["the landing page", "/"],
      ["the sign-in page", "/auth"],
      ["the sign-in page with a trailing slash", "/auth/"]
    ])("%s redirects to the dashboard", async (_label, path) => {
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }));
      await renderSettled(path);

      expect(window.location.pathname).toBe("/dashboard");
    });

    test("a signed-out visitor is left where they are", async () => {
      stubSession(sessionResponse({}, false));
      await renderSettled("/");

      expect(window.location.pathname).toBe("/");
      expect(screen.getByTestId("home-page")).toBeInTheDocument();
    });

    test("a signed-in visitor already inside the dashboard is not moved", async () => {
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }));
      await renderSettled("/dashboard/meal");

      expect(window.location.pathname).toBe("/dashboard/meal");
    });

    test("a signed-in visitor reading a plan is not pulled away from it", async () => {
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }));
      await renderSettled("/plan");

      expect(window.location.pathname).toBe("/plan");
    });
  });

  // A deploy reaches an open app as a waiting worker. It is offered, never
  // forced: nothing reloads until the visitor asks
  // (docs/specs/2026-11-06-offline-ready-pwa-design.md).
  describe("a new version of the app", () => {
    const UPDATE_NOTICE = /a new version is ready/i;

    beforeEach(() => {
      workerUpdate.ready = true;
      workerUpdate.reload = vi.fn();
    });

    afterEach(() => {
      workerUpdate.ready = false;
      workerUpdate.reload = null;
    });

    test("is offered with a Reload button, and reloads only when asked", async () => {
      await renderSettled("/");

      expect(screen.getByRole("status")).toHaveTextContent(UPDATE_NOTICE);
      expect(workerUpdate.reload).not.toHaveBeenCalled();

      await act(async () => {
        screen.getByRole("button", { name: "Reload" }).click();
      });

      expect(workerUpdate.reload).toHaveBeenCalledTimes(1);
    });

    test("is not offered while none is waiting", async () => {
      workerUpdate.ready = false;
      await renderSettled("/");

      expect(screen.queryByText(UPDATE_NOTICE)).not.toBeInTheDocument();
    });

    test("waits behind the session notice, which says the data is stale", async () => {
      stubSession(() => Promise.reject(new TypeError("Failed to fetch")));
      await renderSettled("/");

      expect(screen.getByRole("status")).toHaveTextContent(SESSION_NOTICE);
      expect(screen.queryByText(UPDATE_NOTICE)).not.toBeInTheDocument();
    });
  });
});
