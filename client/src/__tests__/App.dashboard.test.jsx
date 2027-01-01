// What App hands the dashboard and the in-gym session: the forms it starts
// with, Strava, entries kept on the device, pagination, and ambient readings.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addToOutbox, readOutbox } from "../lib/outbox";
import { readActiveSession, writeActiveSession } from "../lib/activeSession";
import { addExercise, blankSession, logSet } from "../lib/workoutSession";
import { dash, home, workoutPage } from "../test/appMocks";
import {
  renderSettled,
  resetAppBetweenTests,
  sessionResponse,
  stubSession
} from "../test/appHarness";

/** @typedef {import("../pages/workout/WorkoutPage.jsx").WorkoutPageProps} WorkoutPageProps */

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

  // Each is submitted whole, so its first state is the body a save sends until
  // the dashboard's goals replace it (requestBodies.js).
  describe("the forms the dashboard starts with", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    test("the goals form starts with no target weight, 2,200 calories and 3 workouts", async () => {
      await renderSettled("/dashboard/calories");

      expect(dash.props.goalForm).toEqual({
        targetWeight: "",
        targetCalories: "2200",
        weeklyWorkouts: "3"
      });
    });

    test("the progress form starts blank, dated today", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 2, 1, 12, 0, 0));
      await renderSettled("/dashboard/calories");

      expect(dash.props.progressForm).toEqual({
        date: "2026-03-01",
        weightLb: "",
        bodyFatPct: "",
        waistCm: "",
        restingHr: "",
        notes: ""
      });
    });
  });

  // Entries kept on the device are sent once App has a user and a connection,
  // and a sign-out that would lose them asks first
  // (docs/specs/2026-11-06-offline-ready-pwa-design.md).
  // Roadmap C2: the quiet Strava catch-up, and the two Strava handlers the
  // dashboard is handed.
  describe("Strava", () => {
    const ada = { email: "ada@example.com" };
    /** @param {string} path */
    const callsTo = (path) =>
      /** @type {import("vitest").Mock} */ (fetch).mock.calls.filter(([url]) => url === path);

    beforeEach(() => {
      document.cookie = "csrfToken=strava-token";
    });

    afterEach(() => {
      document.cookie = "csrfToken=;expires=Thu, 01 Jan 1970 00:00:00 GMT";
      localStorage.clear();
    });

    /** @param {unknown} syncAnswer */
    const signedIn = (syncAnswer) =>
      stubSession((url) => {
        if (url === "/api/auth/me") return sessionResponse({ user: ada })();
        if (url === "/api/integrations/strava/sync") return sessionResponse(syncAnswer)();
        return sessionResponse({ dashboard: { workouts: [] } })();
      });

    test("syncs on entering the dashboard, and loads it again when workouts changed", async () => {
      signedIn({ imported: 1, updated: 0, removed: 0 });
      await renderSettled("/dashboard");

      await waitFor(() => expect(callsTo("/api/dashboard")).toHaveLength(2));
      expect(callsTo("/api/integrations/strava/sync")).toHaveLength(1);
    });

    test("a sync that changed nothing loads the dashboard once", async () => {
      signedIn({ skipped: true });
      await renderSettled("/dashboard");

      await waitFor(() => expect(callsTo("/api/integrations/strava/sync")).toHaveLength(1));
      await act(async () => {});
      expect(callsTo("/api/dashboard")).toHaveLength(1);
    });

    test("hands the dashboard the import delete and the reload", async () => {
      signedIn({ skipped: true });
      await renderSettled("/dashboard");
      await waitFor(() => expect(callsTo("/api/dashboard")).toHaveLength(1));

      await act(async () => {
        await dash.props.onDeleteImportedWorkout("import-1");
      });
      expect(callsTo("/api/dashboard/workouts/import-1")[0][1]).toMatchObject({
        method: "DELETE"
      });

      act(() => dash.props.reloadDashboard());
      await waitFor(() => expect(callsTo("/api/dashboard")).toHaveLength(2));
    });
  });

  describe("entries kept on the device", () => {
    const ada = { email: "ada@example.com" };
    const keepEntry = () =>
      addToOutbox(ada, {
        clientId: "k1",
        type: "workout",
        url: "/api/dashboard/workout-sessions",
        body: { id: "k1", focus: "Kept" },
        item: { id: "op-k1", focus: "Kept" },
        queuedAt: 1
      });

    beforeEach(() => {
      document.cookie = "csrfToken=kept-token";
    });

    afterEach(() => {
      document.cookie = "csrfToken=;expires=Thu, 01 Jan 1970 00:00:00 GMT";
      localStorage.clear();
    });

    test("are sent once the user is signed in, and leave the device", async () => {
      keepEntry();
      stubSession((url) =>
        url === "/api/auth/me"
          ? sessionResponse({ user: ada })()
          : sessionResponse({ dashboard: { workouts: [] } })()
      );
      await renderSettled("/dashboard");
      await act(async () => {
        await Promise.resolve();
      });

      const sent = /** @type {import("vitest").Mock} */ (fetch).mock.calls.filter(
        ([url]) => url === "/api/dashboard/workout-sessions"
      );
      expect(sent).toHaveLength(1);
      expect(JSON.parse(sent[0][1].body)).toEqual({ id: "k1", focus: "Kept" });
      expect(readOutbox(ada)).toEqual([]);
    });

    test("a sign-out that would lose them asks, and Sign out anyway signs out", async () => {
      keepEntry();
      stubSession((url) =>
        url === "/api/auth/me"
          ? sessionResponse({ user: ada })()
          : url === "/api/dashboard/workout-sessions"
            ? Promise.reject(new TypeError("Failed to fetch"))
            : sessionResponse({})()
      );
      await renderSettled("/dashboard");

      await act(async () => {
        await dash.props.onLogout();
      });
      expect(screen.getByRole("dialog", { name: "Sign out?" })).toBeInTheDocument();
      expect(dash.props.user).toEqual(ada);

      await act(async () => {
        screen.getByRole("button", { name: "Sign out anyway" }).click();
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(home.props.user).toBeNull();
      expect(readOutbox(ada)).toEqual([]);
    });

    test("Cancel keeps the visitor signed in, and the entries", async () => {
      keepEntry();
      stubSession((url) =>
        url === "/api/auth/me"
          ? sessionResponse({ user: ada })()
          : url === "/api/dashboard/workout-sessions"
            ? Promise.reject(new TypeError("Failed to fetch"))
            : sessionResponse({})()
      );
      await renderSettled("/dashboard");
      await act(async () => {
        await dash.props.onLogout();
      });

      await act(async () => {
        screen.getByRole("button", { name: "Cancel" }).click();
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dash.props.user).toEqual(ada);
      expect(readOutbox(ada)).toHaveLength(1);
    });
  });

  // The in-gym session's route, its Resume notice, and the question when one is
  // already open (roadmap B6).
  describe("the in-gym session", () => {
    const ada = { email: "ada@example.com" };
    const STARTED = Date.UTC(2026, 10, 9, 17, 5, 0);
    const started = new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit"
    }).format(STARTED);
    const withSet = () =>
      logSet(
        addExercise(blankSession({ now: STARTED }), { name: "Squat", kind: "reps" }),
        { amount: 5, loadKg: 100, rpe: null },
        STARTED
      );

    beforeEach(() => {
      workoutPage.props = /** @type {WorkoutPageProps} */ (/** @type {unknown} */ (null));
      document.cookie = "csrfToken=session-token";
    });

    afterEach(() => {
      document.cookie = "csrfToken=;expires=Thu, 01 Jan 1970 00:00:00 GMT";
      localStorage.clear();
    });

    test("/workout opens the session kept on the device", async () => {
      const open = withSet();
      writeActiveSession(ada, open);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");

      expect(await screen.findByTestId("workout-page")).toBeInTheDocument();
      expect(workoutPage.props.initialSession).toEqual(open);
      expect(workoutPage.props.user).toEqual(ada);
    });

    test("/workout with no session open goes to the Logs", async () => {
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");

      expect(window.location.pathname).toBe("/dashboard/workouts");
    });

    test("/workout with nobody signed in asks to sign in", async () => {
      await renderSettled("/workout");

      expect(screen.getByText("Sign in to continue your workout.")).toBeInTheDocument();
      await act(async () => {
        screen.getByRole("button", { name: "Sign in" }).click();
      });
      expect(window.location.pathname).toBe("/auth");
    });

    test("leaving keeps the session, and the dashboard offers to resume it", async () => {
      writeActiveSession(ada, withSet());
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");
      await screen.findByTestId("workout-page");

      await act(async () => workoutPage.props.onLeave());

      expect(window.location.pathname).toBe("/dashboard/workouts");
      expect(screen.getByRole("status")).toHaveTextContent(
        `Workout in progress, started ${started}.`
      );
      await act(async () => {
        screen.getByRole("button", { name: "Resume" }).click();
      });
      expect(window.location.pathname).toBe("/workout");
    });

    test("no Resume notice off the dashboard", async () => {
      writeActiveSession(ada, withSet());
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/plan");

      expect(screen.queryByText(/Workout in progress/)).not.toBeInTheDocument();
    });

    test("no Resume notice on the session screen itself", async () => {
      writeActiveSession(ada, withSet());
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");
      await screen.findByTestId("workout-page");

      expect(screen.queryByText(/Workout in progress/)).not.toBeInTheDocument();
    });

    test("starting one while another is open asks, and each answer does its part", async () => {
      const open = withSet();
      writeActiveSession(ada, open);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/dashboard/plans");
      const draft = blankSession({ now: STARTED + 60 * 60 * 1000 });

      await act(async () => dash.props.onStartSession(draft));
      expect(screen.getByRole("dialog", { name: "A workout is in progress" })).toBeInTheDocument();

      await act(async () => {
        screen.getByRole("button", { name: "Discard and start" }).click();
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(readActiveSession(ada)).toEqual(draft);
      expect(window.location.pathname).toBe("/workout");
    });

    test("Resume opens the session already open, and drops the new one", async () => {
      const open = withSet();
      writeActiveSession(ada, open);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/dashboard/plans");

      await act(async () => dash.props.onStartSession(blankSession({ now: STARTED })));
      await act(async () => {
        within(screen.getByRole("dialog")).getByRole("button", { name: "Resume" }).click();
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(readActiveSession(ada)).toEqual(open);
      expect(window.location.pathname).toBe("/workout");
    });

    test("closing the question leaves the open session as it was", async () => {
      const open = withSet();
      writeActiveSession(ada, open);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/dashboard/plans");

      await act(async () => dash.props.onStartSession(blankSession({ now: STARTED })));
      await act(async () => {
        fireEvent.keyDown(document, { key: "Escape" });
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(readActiveSession(ada)).toEqual(open);
    });

    // The finished session stays on the device until its workout is secured,
    // but it is not in progress any more, so nothing offers to resume it. An
    // Undo puts it back to resume.
    test("a finished session is not offered to resume while it saves, and is after an Undo", async () => {
      const open = withSet();
      writeActiveSession(ada, open);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");
      await screen.findByTestId("workout-page");

      await act(async () => workoutPage.props.onFinish(open));

      expect(window.location.pathname).toBe("/dashboard/workouts");
      expect(readActiveSession(ada)).toEqual(open);
      expect(screen.queryByText(/Workout in progress/)).not.toBeInTheDocument();
      await act(async () =>
        /** @type {{ onAction: () => void }} */ (dash.props.dashboardToast).onAction()
      );
      expect(screen.getByRole("status")).toHaveTextContent(
        `Workout in progress, started ${started}.`
      );
    });

    test("Finish and Cancel reach the session handlers", async () => {
      writeActiveSession(ada, withSet());
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/workout");
      await screen.findByTestId("workout-page");

      await act(async () => workoutPage.props.onDiscard());

      expect(readActiveSession(ada)).toBeNull();
      expect(window.location.pathname).toBe("/dashboard/workouts");
    });
  });

  describe("the dashboard's pagination", () => {
    test("is handed from the dashboard response to the dashboard page", async () => {
      const pagination = { mealLogs: { total: 120 } };
      stubSession(async (url) => ({
        ok: true,
        json: async () =>
          String(url).startsWith("/api/dashboard")
            ? { dashboard: { mealLogs: [] }, pagination }
            : { user: { email: "ada@example.com" } }
      }));

      await renderSettled("/dashboard");

      await waitFor(() => expect(dash.props.dashboardPagination).toEqual(pagination));
    });
  });

  describe("the newest plan's week", () => {
    // A plan saved with its structure is read from that structure, not its
    // text, which here names a different day so the two cannot be confused.
    test("is handed to the dashboard from the plan's saved structure", async () => {
      const payload = {
        version: 1,
        days: [
          { index: 0, weekday: "Tuesday", title: "Tuesday - Pull", lines: ["From the payload"] }
        ],
        notes: []
      };
      stubSession(async (url) => ({
        ok: true,
        json: async () =>
          String(url).startsWith("/api/dashboard")
            ? { dashboard: { plans: [{ plan: "Monday\nFrom the text", payload }] } }
            : { user: { email: "ada@example.com" } }
      }));

      await renderSettled("/dashboard");

      await waitFor(() =>
        expect(dash.props.latestPlanByWeekday).toEqual({ Tuesday: ["From the payload"] })
      );
    });
  });

  describe("the ambient readings", () => {
    // jsdom has no navigator.geolocation, so the summary view's auto-load
    // fails before it requests anything: the location kind, for both cards.
    test("hands the dashboard the kind of each ambient failure", async () => {
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }));
      await renderSettled("/dashboard");

      await waitFor(() => expect(dash.props.weatherErrorKind).toBe("location"));
      expect(dash.props.airQualityErrorKind).toBe("location");
    });
  });
});
