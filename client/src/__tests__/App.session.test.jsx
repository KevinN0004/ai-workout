// App and the session: finding it on arrival, a check the server cannot answer,
// opening offline, and signing out.
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import App from "../App";
import { DASHBOARD_CACHE_PREFIX, SESSION_CACHE_KEY } from "../lib/constants";
import { markUnanswered } from "../lib/connection";
import { auth, dash, home } from "../test/appMocks";
import {
  SESSION_NOTICE,
  renderSettled,
  resetAppBetweenTests,
  sessionLookups,
  sessionResponse,
  setPath,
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

  describe("picking up the session on arrival", () => {
    test("signs in the user the server returns", async () => {
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }));
      setPath("/dashboard");
      render(<App />);

      await waitFor(() => expect(dash.props.user).toEqual({ email: "ada@example.com" }));
    });

    test("a response with no user leaves nobody signed in", async () => {
      // `data.user || null` -- an empty body must sign in null, not undefined.
      stubSession(sessionResponse({}));
      await renderSettled("/dashboard");

      expect(dash.props.user).toBeNull();
      expect(dash.props.user).not.toBeUndefined();
    });

    test("a rejected lookup is not read at all", async () => {
      // The body carries a user, so reading it would sign that user in. The
      // point of the `res.ok` guard is that it never gets that far.
      stubSession(sessionResponse({ user: { email: "ada@example.com" } }, false));
      await renderSettled("/dashboard");

      expect(dash.props.user).toBeNull();
    });

    // Not read, but let go: every API answer is no-store, and a browser holds
    // an unread one of those open, connection and all.
    test("lets go of a refused lookup's answer", async () => {
      const refusal = new Response(JSON.stringify({ error: "Not signed in." }), { status: 401 });
      const cancel = vi.spyOn(/** @type {ReadableStream} */ (refusal.body), "cancel");
      stubSession((url) =>
        url === "/api/auth/me" ? Promise.resolve(refusal) : sessionResponse({})()
      );
      setPath("/dashboard");
      render(<App />);

      await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
      expect(dash.props.user).toBeNull();
    });

    test("a lookup that throws does not take the page down", async () => {
      stubSession(() => Promise.reject(new Error("offline")));
      await renderSettled("/dashboard");

      expect(dash.props.user).toBeNull();
      expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
    });

    test("asks the session endpoint with credentials", async () => {
      setPath("/");
      render(<App />);

      await waitFor(() =>
        expect(fetch).toHaveBeenCalledWith(
          "/api/auth/me",
          expect.objectContaining({ credentials: "include" })
        )
      );
    });
  });

  // A reload during a session-store outage gets a 503 from /api/auth/me. That
  // is the server saying it cannot tell, not that nobody is signed in, so the
  // visitor is told and the question is asked again until it has an answer.
  describe("a session check the server cannot answer", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    test("a 503 is not read as signed out: it says so, then asks again", async () => {
      const answers = [
        sessionResponse({}, false, 503),
        sessionResponse({ user: { email: "ada@example.com" } })
      ];
      stubSession((url) =>
        url === "/api/auth/me"
          ? /** @type {() => Promise<unknown>} */ (answers.shift())()
          : sessionResponse({}, false)()
      );
      await renderSettled("/dashboard");

      expect(screen.getByRole("status")).toHaveTextContent(SESSION_NOTICE);
      expect(sessionLookups()).toBe(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });

      expect(sessionLookups()).toBe(2);
      expect(dash.props.user).toEqual({ email: "ada@example.com" });
      expect(screen.queryByText(SESSION_NOTICE)).not.toBeInTheDocument();
    });

    test("a network error is not read as signed out either", async () => {
      stubSession(() => Promise.reject(new TypeError("Failed to fetch")));
      await renderSettled("/");

      expect(screen.getByRole("status")).toHaveTextContent(SESSION_NOTICE);
    });

    test("a 401 is signed out, with no notice and no second ask", async () => {
      await renderSettled("/");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60000);
      });

      expect(screen.queryByText(SESSION_NOTICE)).not.toBeInTheDocument();
      expect(sessionLookups()).toBe(1);
    });

    test("asks less often the longer the server cannot answer", async () => {
      stubSession(sessionResponse({}, false, 503));
      await renderSettled("/");
      /** @param {number} ms */
      const lookupsAfter = async (ms) => {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(ms);
        });
        return sessionLookups();
      };

      expect(await lookupsAfter(1999)).toBe(1);
      expect(await lookupsAfter(1)).toBe(2);
      expect(await lookupsAfter(5000)).toBe(3);
      expect(await lookupsAfter(15000)).toBe(4);
      expect(await lookupsAfter(30000)).toBe(5);
      expect(await lookupsAfter(30000)).toBe(6);
    });

    test("stops asking once App is gone", async () => {
      stubSession(sessionResponse({}, false, 503));
      const { unmount } = await renderSettled("/");

      unmount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60000);
      });

      expect(sessionLookups()).toBe(1);
    });

    test("an answer that arrives after App is gone schedules nothing", async () => {
      /** @type {((value: unknown) => void) | undefined} */
      let answer;
      stubSession((url) =>
        url === "/api/auth/me"
          ? new Promise((resolve) => {
              answer = resolve;
            })
          : sessionResponse({}, false)()
      );
      setPath("/");
      const { unmount } = render(<App />);

      unmount();
      await act(async () => {
        // The check above has started, so its resolver is set.
        /** @type {(value: unknown) => void} */ (answer)({
          ok: false,
          status: 503,
          json: async () => ({})
        });
        await vi.advanceTimersByTimeAsync(60000);
      });

      expect(sessionLookups()).toBe(1);
    });
  });

  // The last signed-in user stays on the device, so the app opens with no
  // signal, and while the server wakes, from its cached dashboard
  // (docs/specs/2026-11-06-offline-ready-pwa-design.md).
  describe("opening offline", () => {
    const ada = { email: "ada@example.com", profile: { firstName: "Ada" } };
    const NOW = Date.UTC(2026, 10, 7, 12, 0, 0);
    const KEPT = "Entries you log are saved on this device and sent when you reconnect.";
    const OFFLINE_NOTICE = `Offline — showing your data from 2 h ago. ${KEPT}`;
    const cachedSession = () => JSON.parse(localStorage.getItem(SESSION_CACHE_KEY) || "null");
    /** @param {{ email: string }} user */
    const cacheSession = (user) =>
      localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ user }));
    /**
     * @param {{ email: string }} user
     * @param {number} updatedAt
     */
    const cacheDashboard = (user, updatedAt) =>
      localStorage.setItem(
        `${DASHBOARD_CACHE_PREFIX}:${user.email}`,
        JSON.stringify({ dashboard: { workouts: [] }, updatedAt })
      );
    const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
      localStorage.clear();
    });

    test("a signed-in answer is kept on the device", async () => {
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/dashboard");

      expect(cachedSession()).toEqual({ user: ada });
    });

    test("with no answer, the kept user is signed in from the device, and told so", async () => {
      cacheSession(ada);
      cacheDashboard(ada, NOW - 2 * 60 * 60 * 1000);
      stubSession(noAnswer);
      await renderSettled("/dashboard");

      expect(dash.props.user).toEqual(ada);
      expect(screen.getByRole("status")).toHaveTextContent(OFFLINE_NOTICE);
      expect(screen.queryByText(SESSION_NOTICE)).not.toBeInTheDocument();
    });

    test("leaves the age out when no dashboard is kept", async () => {
      cacheSession(ada);
      stubSession(noAnswer);
      await renderSettled("/dashboard");

      expect(screen.getByRole("status")).toHaveTextContent(
        `Offline — showing the data saved on this device. ${KEPT}`
      );
    });

    test("keeps asking, and the server's answer takes over once it comes", async () => {
      const grace = { email: "grace@example.com" };
      cacheSession(ada);
      const answers = [noAnswer, noAnswer, sessionResponse({ user: grace })];
      stubSession((url) =>
        url === "/api/auth/me"
          ? /** @type {() => Promise<unknown>} */ (answers.shift())()
          : noAnswer()
      );
      await renderSettled("/dashboard");
      expect(dash.props.user).toEqual(ada);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(dash.props.user).toEqual(ada);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(dash.props.user).toEqual(grace);
      expect(cachedSession()).toEqual({ user: grace });
    });

    // Two checks with no answer first: the kept user is read from the device
    // once, so the 401 still recognises the user it signed in.
    test("a 401 after that signs the kept user out and forgets them", async () => {
      cacheSession(ada);
      const answers = [noAnswer, noAnswer, sessionResponse({}, false)];
      stubSession((url) =>
        url === "/api/auth/me"
          ? /** @type {() => Promise<unknown>} */ (answers.shift())()
          : noAnswer()
      );
      await renderSettled("/dashboard");
      expect(dash.props.user).toEqual(ada);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(dash.props.user).toEqual(ada);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });

      expect(dash.props.user).toBeNull();
      expect(cachedSession()).toBeNull();
    });

    test("a 401 forgets a kept user it never showed", async () => {
      cacheSession(ada);
      await renderSettled("/");

      expect(cachedSession()).toBeNull();
      expect(home.props.user).toBeNull();
    });

    test("a 401 does not sign out someone who signed in while it was on its way", async () => {
      /** @type {((value: unknown) => void) | undefined} */
      let answerCheck;
      stubSession((url) =>
        url === "/api/auth/me"
          ? new Promise((resolve) => {
              answerCheck = resolve;
            })
          : sessionResponse({ user: ada })()
      );
      document.cookie = "csrfToken=race-token";
      try {
        setPath("/auth");
        render(<App />);
        await act(async () => {
          await auth.props.onAuthSubmit(
            /** @type {import("react").FormEvent} */ (
              /** @type {unknown} */ ({ preventDefault: () => {} })
            )
          );
        });
        expect(dash.props?.user ?? null).toEqual(ada);

        await act(async () => {
          // The check above has started, so its resolver is set.
          /** @type {(value: unknown) => void} */ (answerCheck)({
            ok: false,
            status: 401,
            json: async () => ({})
          });
        });

        expect(dash.props.user).toEqual(ada);
      } finally {
        document.cookie = "csrfToken=;expires=Thu, 01 Jan 1970 00:00:00 GMT";
      }
    });

    // The device still holds Grace because it refuses to store Ada, as a full
    // or locked-down storage does while it still reads.
    test("a check with no answer does not replace someone who signed in meanwhile", async () => {
      cacheSession({ email: "grace@example.com" });
      const setItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(
        /** @this {Storage} */
        function (key, value) {
          if (key === SESSION_CACHE_KEY)
            throw new DOMException("Quota exceeded", "QuotaExceededError");
          return setItem.call(this, key, value);
        }
      );
      /** @type {((reason: unknown) => void) | undefined} */
      let failCheck;
      stubSession((url) =>
        url === "/api/auth/me"
          ? new Promise((_resolve, reject) => {
              failCheck = reject;
            })
          : sessionResponse({ user: ada })()
      );
      document.cookie = "csrfToken=race-token";
      try {
        setPath("/auth");
        render(<App />);
        await act(async () => {
          await auth.props.onAuthSubmit(
            /** @type {import("react").FormEvent} */ (
              /** @type {unknown} */ ({ preventDefault: () => {} })
            )
          );
        });

        await act(async () => {
          // The check above has started, so its rejecter is set.
          /** @type {(reason: unknown) => void} */ (failCheck)(new TypeError("Failed to fetch"));
        });

        expect(dash.props.user).toEqual(ada);
      } finally {
        document.cookie = "csrfToken=;expires=Thu, 01 Jan 1970 00:00:00 GMT";
      }
    });

    test("a request that gets no answer later shows the notice for a signed-in user", async () => {
      cacheDashboard(ada, NOW - 2 * 60 * 60 * 1000);
      stubSession(sessionResponse({ user: ada }));
      await renderSettled("/dashboard");
      expect(screen.queryByRole("status")).not.toBeInTheDocument();

      act(() => markUnanswered());

      expect(screen.getByRole("status")).toHaveTextContent(OFFLINE_NOTICE);
    });

    test("a server that answers with an error is shown the same way", async () => {
      cacheSession(ada);
      stubSession(sessionResponse({}, false, 503));
      await renderSettled("/dashboard");

      expect(dash.props.user).toEqual(ada);
      expect(screen.getByRole("status")).toHaveTextContent(/^Offline — /);
    });
  });

  // The whole path: the meal form's handler queues the entry behind its undo
  // window, and Log out, wired through createAppEventHandlers to the hook,
  // must send it before the session ends. The network is the only boundary
  // stubbed.
  describe("logging out", () => {
    test("sends a log still inside its undo window before the logout request", async () => {
      /** @type {string[]} */
      const posts = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url, options = {}) => {
          const path = String(url);
          if (options.method === "POST") posts.push(path);
          if (path === "/api/auth/me") {
            return { ok: true, json: async () => ({ user: { email: "ada@example.com" } }) };
          }
          if (path === "/api/csrf-token") {
            return { ok: true, json: async () => ({ csrfToken: "t" }) };
          }
          if (path.startsWith("/api/dashboard")) {
            return { ok: true, json: async () => ({ dashboard: { mealLogs: [] } }) };
          }
          return { ok: true, json: async () => ({}) };
        })
      );
      await renderSettled("/dashboard");
      await waitFor(() => expect(dash.props.user).toBeTruthy());

      // Awaited: submitMealLog is async, and an act scope left open holds back
      // every render in the tests after this one.
      await act(async () =>
        dash.props.submitMealLog(
          /** @type {import("react").FormEvent} */ (
            /** @type {unknown} */ ({ preventDefault() {} })
          )
        )
      );
      await act(async () => {
        await dash.props.onLogout();
      });

      // Entering the dashboard also posts the quiet Strava catch-up (roadmap
      // C2), which has no bearing on the order asked about here.
      expect(posts.filter((path) => path !== "/api/integrations/strava/sync")).toEqual([
        "/api/dashboard/meal-logs",
        "/api/auth/logout"
      ]);
    });

    // Sign-out clears this browser's cookies whatever happens, so a 503 means
    // the session itself is still valid in the store. The visitor is told,
    // can dismiss it, and does not see it once someone signs in again.
    describe("when the server could not end the session", () => {
      const SIGN_OUT_NOTICE = /the server could not end your session/i;

      const signedInThenOutage = () =>
        vi.stubGlobal(
          "fetch",
          vi.fn(async (url) => {
            const path = String(url);
            if (path === "/api/auth/me" || path === "/api/auth/login") {
              return {
                ok: true,
                status: 200,
                json: async () => ({ user: { email: "ada@example.com" } })
              };
            }
            if (path === "/api/csrf-token") {
              return { ok: true, status: 200, json: async () => ({ csrfToken: "t" }) };
            }
            if (path === "/api/auth/logout") {
              return { ok: false, status: 503, json: async () => ({ error: "Server error." }) };
            }
            return { ok: true, status: 200, json: async () => ({ dashboard: {} }) };
          })
        );

      const logOut = async () => {
        await renderSettled("/dashboard");
        await waitFor(() => expect(dash.props.user).toBeTruthy());
        await act(async () => {
          await dash.props.onLogout();
        });
      };

      test("says so after signing out here", async () => {
        signedInThenOutage();
        await logOut();

        expect(home.props.user).toBeNull();
        expect(screen.getByRole("status")).toHaveTextContent(SIGN_OUT_NOTICE);
      });

      test("can be dismissed", async () => {
        signedInThenOutage();
        await logOut();

        await act(async () => {
          screen.getByRole("button", { name: "Dismiss" }).click();
        });

        expect(screen.queryByText(SIGN_OUT_NOTICE)).not.toBeInTheDocument();
      });

      test("is gone once someone signs in again", async () => {
        signedInThenOutage();
        await logOut();
        act(() => home.props.go("/auth"));

        await act(async () => {
          await auth.props.onAuthSubmit(
            /** @type {import("react").FormEvent} */ (
              /** @type {unknown} */ ({ preventDefault() {} })
            )
          );
        });

        expect(dash.props.user).toEqual({ email: "ada@example.com" });
        expect(screen.queryByText(SIGN_OUT_NOTICE)).not.toBeInTheDocument();
      });
    });
  });
});
