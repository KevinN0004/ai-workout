// The handlers of lib/events.js that act on the signed-in account: signing out,
// the profile and password, deletion, and answers that arrive after a sign-out.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildScopedCacheKey } from "../cache.js";
import { addToOutbox, readOutbox } from "../outbox.js";
import { readActiveSession, writeActiveSession } from "../activeSession.js";
import { addExercise, blankSession, logSet } from "../workoutSession.js";
import {
  AIR_QUALITY_CACHE_PREFIX,
  DASHBOARD_CACHE_PREFIX,
  OUTBOX_CACHE_PREFIX,
  SESSION_CACHE_KEY,
  WEATHER_CACHE_PREFIX
} from "../constants";
import { buildDeps, freshDeps, handlersFor } from "../../test/eventDeps";
import { jsonResponse, submitEvent } from "../../test/helpers";

/** @typedef {import("../events.js").AppEventDeps} AppEventDeps */

/** @type {import("../../test/eventDeps").FakeDeps} */
let deps;
/** @param {import("../../test/eventDeps").DepsOverrides} [overrides] */
const build = (overrides = {}) => handlersFor(deps, overrides);

beforeEach(() => {
  deps = freshDeps();
});

// Restores the navigator locale spies a test installs.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("onLogout", () => {
  // The entries still inside their undo window go first, on this account's
  // session. The server refuses them once logout has ended it, and two
  // requests in flight together can land in either order.
  test("sends the pending entries before it ends the session", async () => {
    /** @type {((value?: unknown) => void) | undefined} */
    let releaseFlush;
    const flushOptimisticOperations = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseFlush = resolve;
        })
    );

    const loggingOut = build({ flushOptimisticOperations }).onLogout();
    await Promise.resolve();

    expect(flushOptimisticOperations).toHaveBeenCalledTimes(1);
    expect(deps.apiFetch).not.toHaveBeenCalled();

    // The flush started above, so its resolver is set.
    /** @type {(value?: unknown) => void} */ (releaseFlush)();
    await loggingOut;

    expect(deps.apiFetch).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" })
    );
  });

  // The wait is capped at LOGOUT_FLUSH_CAP_MS (5000 ms). A send that never
  // settles must not keep the user signed in. The clock is faked, so the cap is
  // reached by advancing it rather than by waiting.
  test("stops waiting at the cap while a send is still out", async () => {
    vi.useFakeTimers();
    try {
      const flushOptimisticOperations = vi.fn(() => new Promise(() => {}));

      const loggingOut = build({ flushOptimisticOperations }).onLogout();
      await vi.advanceTimersByTimeAsync(4999);
      expect(deps.apiFetch).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(deps.apiFetch).toHaveBeenCalledWith(
        "/api/auth/logout",
        expect.objectContaining({ method: "POST" })
      );

      await loggingOut;
      expect(deps.clearOptimisticOperations).toHaveBeenCalledTimes(1);
      expect(deps.go).toHaveBeenCalledWith("/");
    } finally {
      vi.useRealTimers();
    }
  });

  // With no clock advanced at all, logout still finishes, and it leaves no
  // timer behind, so a quick flush never costs the user the cap.
  test("does not wait for the cap when the sends settle sooner", async () => {
    vi.useFakeTimers();
    try {
      await build().onLogout();

      expect(deps.apiFetch).toHaveBeenCalledWith(
        "/api/auth/logout",
        expect.objectContaining({ method: "POST" })
      );
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test("tells the server to end the session", async () => {
    await build().onLogout();

    expect(deps.apiFetch).toHaveBeenCalledWith(
      "/api/auth/logout",
      expect.objectContaining({ method: "POST" })
    );
  });

  // The browser signs out whatever the answer, so the request gets the same
  // cap as the flush before it, LOGOUT_FLUSH_CAP_MS.
  test("waits no longer than 5 s for the server's answer", async () => {
    await build().onLogout();

    expect(deps.apiFetch.mock.calls[0][1].timeoutMs).toBe(5000);
  });

  test("clears the signed-in user and sends them home", async () => {
    await build().onLogout();

    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
  });

  // The server's 503 says the session could not be ended, and stays valid in
  // the store until it expires. The visitor is signed out here either way, and
  // is told which of the two it was.
  test("says nothing more when the server ended the session", async () => {
    await build().onLogout();

    expect(deps.setSignOutUnfinished).toHaveBeenCalledWith(false);
  });

  test("tells the visitor when the server could not end the session", async () => {
    await build({ apiFetch: vi.fn(async () => ({ ok: false, status: 503 })) }).onLogout();

    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.setSignOutUnfinished).toHaveBeenCalledWith(true);
  });

  // Everything holding the previous account's data has to go, or the next
  // person at the same browser sees it.
  test("clears every piece of local dashboard state", async () => {
    await build().onLogout();

    expect(deps.clearOptimisticOperations).toHaveBeenCalledTimes(1);
    expect(deps.clearDashboardDataState).toHaveBeenCalledTimes(1);
    expect(deps.clearDashboardToast).toHaveBeenCalledTimes(1);
    expect(deps.resetPersonalFlow).toHaveBeenCalledTimes(1);
  });

  // Signing out locally must not depend on the request succeeding. A user who
  // clicks Log out on a shared machine, with the network down or the CSRF
  // token unobtainable, still expects their data off the screen.
  describe("when the request fails", () => {
    const failing = () => ({
      apiFetch: vi.fn(async () => {
        throw new Error("network down");
      })
    });

    test("does not reject at the caller", async () => {
      await expect(build(failing()).onLogout()).resolves.toBeUndefined();
    });

    test("still signs the user out locally", async () => {
      await build(failing()).onLogout();

      expect(deps.setUser).toHaveBeenCalledWith(null);
      expect(deps.go).toHaveBeenCalledWith("/");
    });

    test("tells the visitor the session may still be open", async () => {
      await build(failing()).onLogout();

      expect(deps.setSignOutUnfinished).toHaveBeenCalledWith(true);
    });

    test("still clears the dashboard data", async () => {
      await build(failing()).onLogout();

      expect(deps.clearOptimisticOperations).toHaveBeenCalledTimes(1);
      expect(deps.clearDashboardDataState).toHaveBeenCalledTimes(1);
      expect(deps.clearDashboardToast).toHaveBeenCalledTimes(1);
      expect(deps.resetPersonalFlow).toHaveBeenCalledTimes(1);
    });

    // apiFetch throws before sending anything when it cannot get a CSRF token,
    // which is the other way a sign-out can fail.
    test("still signs out when no csrf token could be obtained", async () => {
      const handlers = build({
        apiFetch: vi.fn(async () => {
          throw new Error("Security token unavailable. Refresh and try again.");
        })
      });

      await handlers.onLogout();

      expect(deps.setUser).toHaveBeenCalledWith(null);
      expect(deps.clearDashboardDataState).toHaveBeenCalledTimes(1);
    });
  });
});

// A write still out when its account signs out. The answer arrives for an
// account that is no longer on screen, and must not reach the next one: the
// dashboard it carries would be cached under the next account's key.
describe("an answer that arrives after the account signed out", () => {
  // The account changes while the request is out: captured as the same
  // account before it, read as a different one after.
  /** @param {unknown} body */
  const signedOutMidRequest = (body) => {
    let sameAccount = true;
    return {
      captureAccount: () => () => sameAccount,
      apiFetch: vi.fn(async () => {
        sameAccount = false;
        return jsonResponse(body);
      })
    };
  };

  test.each([
    [
      "submitGoals",
      (/** @type {ReturnType<typeof build>} */ handlers) => handlers.submitGoals(submitEvent())
    ],
    [
      "submitProgressMetric",
      (/** @type {ReturnType<typeof build>} */ handlers) =>
        handlers.submitProgressMetric(submitEvent())
    ],
    [
      "saveExerciseToPlan",
      (/** @type {ReturnType<typeof build>} */ handlers) =>
        handlers.saveExerciseToPlan({ name: "Row" })
    ],
    [
      "removeSavedExercise",
      (/** @type {ReturnType<typeof build>} */ handlers) => handlers.removeSavedExercise("s1")
    ],
    [
      "deleteImportedWorkout",
      (/** @type {ReturnType<typeof build>} */ handlers) => handlers.deleteImportedWorkout("w1")
    ]
  ])("%s leaves the dashboard and the toast alone", async (_name, run) => {
    await run(build(signedOutMidRequest({ dashboard: { goals: {} } })));

    expect(deps.setDashboard).not.toHaveBeenCalled();
    expect(deps.showDashboardToast).not.toHaveBeenCalled();
  });

  test.each([
    [
      "saveExerciseToPlan",
      (/** @type {ReturnType<typeof build>} */ handlers) =>
        handlers.saveExerciseToPlan({ name: "Row" })
    ],
    [
      "removeSavedExercise",
      (/** @type {ReturnType<typeof build>} */ handlers) => handlers.removeSavedExercise("s1")
    ],
    [
      "deleteImportedWorkout",
      (/** @type {ReturnType<typeof build>} */ handlers) => handlers.deleteImportedWorkout("w1")
    ]
  ])("%s still tells its caller the write went through", async (_name, run) => {
    const result = await run(build(signedOutMidRequest({ dashboard: { goals: {} } })));

    expect(result).toEqual({ ok: true, data: { dashboard: { goals: {} } } });
  });

  test("submitProfile leaves the next user's profile alone and still reports success", async () => {
    const result = await build(
      signedOutMidRequest({ profile: { firstName: "Ada" } })
    ).submitProfile({ name: "Ada" });

    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.showDashboardToast).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: true });
  });

  // The plan was asked for by the account that signed out, so neither it nor
  // its saved copy is shown to whoever is at the browser now.
  test("onSubmit drops the plan, its saved copy and the trip to /plan", async () => {
    await build(
      signedOutMidRequest({ plan: "Monday - Push", savedPlan: { id: "p-new" } })
    ).onSubmit(submitEvent());

    expect(deps.setResult).not.toHaveBeenCalledWith("Monday - Push");
    expect(deps.setResultPayload).not.toHaveBeenCalledWith(expect.anything());
    expect(deps.setDashboard).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
    expect(deps.setLoading).toHaveBeenLastCalledWith(false);
  });
});

describe("submitProfile", () => {
  test("posts the mapped profile and refreshes the signed-in user", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () =>
        jsonResponse({ profile: { firstName: "Sam", lastName: "Fields", heightCm: 178 } })
      ),
      setUser: vi.fn()
    });

    await handlers.submitProfile({ name: "Sam Fields", heightCm: "178" });

    const [url, options] = deps.apiFetch.mock.calls[0];
    expect(url).toBe("/api/profile");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toMatchObject({ firstName: "Sam", lastName: "Fields" });
    expect(deps.setUser).toHaveBeenCalled();
  });

  // The handler is where units reach the mapper. Drop them and a user weighing
  // 170 lb is stored as 170 kg -- so these assert the converted value, not just
  // that a request was made.
  test("falls back to the app's active units when the caller passes none", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn(),
      weightUnit: "lb",
      heightUnit: "ft"
    });

    await handlers.submitProfile({ weight: "170", heightFeet: "5", heightInches: "10" });

    expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body)).toMatchObject({
      weightKg: 77,
      heightCm: 178
    });
  });

  // Settings renders in the visitor's locale units, which are not the home
  // flow's toggles. If the caller's units were ignored in favour of the
  // app-level ones, this stores 170 lb as 170 kg.
  test("uses the caller's units over the app's when given them", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn(),
      weightUnit: "kg",
      heightUnit: "cm"
    });

    await handlers.submitProfile({ weight: "170" }, { weightUnit: "lb", heightUnit: "ft" });

    expect(JSON.parse(deps.apiFetch.mock.calls[0][1].body)).toMatchObject({ weightKg: 77 });
  });

  // SettingsView closes the edit form on `ok`. Without this the save succeeds,
  // the toast appears, and the form stays open as though it had failed.
  test("reports success so the caller can close the form", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn()
    });

    await expect(handlers.submitProfile({})).resolves.toEqual({ ok: true });
  });

  // The read-only rows in Settings render from user.profile, not from personal,
  // so leaving the user untouched shows the visitor their OLD values straight
  // after a save that succeeded.
  test("refreshes the signed-in user so the read rows are not stale", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: { name: "Sam Fields" } })),
      setUser: vi.fn()
    });

    await handlers.submitProfile({});

    const update = deps.setUser.mock.calls[0][0];
    expect(update({ email: "a@b.c", profile: { name: "Jordan" } })).toEqual({
      email: "a@b.c",
      profile: { name: "Sam Fields" }
    });
  });

  // Nobody signed in means nothing to refresh -- the updater must not conjure
  // a user object out of a profile response.
  test("leaves a signed-out visitor signed out", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ profile: {} })),
      setUser: vi.fn()
    });

    await handlers.submitProfile({});

    expect(deps.setUser.mock.calls[0][0](null)).toBeNull();
  });

  test("surfaces a server error and leaves the signed-in user alone", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () =>
        jsonResponse({ error: "Age must be between 10 and 120." }, false)
      ),
      setUser: vi.fn()
    });

    const result = await handlers.submitProfile({ age: "3" });

    expect(result).toMatchObject({ ok: false, error: "Age must be between 10 and 120." });
    expect(deps.setUser).not.toHaveBeenCalled();
  });

  test("shows Unable to save profile. when a success's body cannot be read", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      })),
      setUser: vi.fn()
    });

    const result = await handlers.submitProfile({});

    expect(result).toEqual({ ok: false, error: "Unable to save profile." });
    expect(deps.setUser).not.toHaveBeenCalled();
  });
});

describe("changePassword", () => {
  test("posts the two passwords and reports success", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
    });

    const result = await handlers.changePassword({
      currentPassword: "old-pass",
      newPassword: "new-pass-123"
    });

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/auth/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "old-pass", newPassword: "new-pass-123" })
    });
    expect(result).toEqual({ ok: true });
  });

  // A password change reads no success body, so one that is not JSON still succeeds.
  test("succeeds when a success's body cannot be read", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      }))
    });

    const result = await handlers.changePassword({
      currentPassword: "old-pass",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: true });
  });

  test("surfaces the server's message on failure", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Current password is incorrect." }, false))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Current password is incorrect." });
  });

  test("reports a failure once, not twice", async () => {
    // SettingsAccountPanel renders the returned error in a role="alert" region
    // on the form itself. Raising a toast as well announced every failure
    // twice -- assertive inline, polite toast -- so these two handlers return
    // the message and stay silent. Pinned because the toast is what every
    // neighbouring handler does, and re-adding it here would look like a fix.
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Current password is incorrect." }, false))
    });

    await handlers.changePassword({ currentPassword: "wrong", newPassword: "new-pass-123" });

    expect(deps.showDashboardToast).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal carries no error field", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({}, false))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });

  test("falls back to a generic message when the refusal body is unreadable", async () => {
    // A proxy timeout answers with an error status and an HTML body.
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      }))
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });

  test("falls back to a generic message when the request throws without a message", async () => {
    const { handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("");
      })
    });

    const result = await handlers.changePassword({
      currentPassword: "wrong",
      newPassword: "new-pass-123"
    });

    expect(result).toEqual({ ok: false, error: "Unable to change password." });
  });
});

describe("deleteAccount", () => {
  test("deletes, then clears local state and returns home", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ ok: true })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(deps.apiFetch).toHaveBeenCalledWith("/api/auth/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "old-pass" })
    });
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(result).toEqual({ ok: true });
  });

  // The delete reads no success body, so one that is not JSON still deletes.
  test("proceeds when a success's body cannot be read", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token '<'");
        }
      })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(result).toEqual({ ok: true });
  });

  test("a rejected password leaves the user signed in", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false)),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    // This is the assertion that separates deleteAccount from onLogout. Logging
    // out clears local state even when the request fails, deliberately. Deleting
    // must not: a rejected password means the account is still there, and
    // signing the user out anyway would look exactly like it had worked.
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Password is incorrect." });
  });

  test("a thrown apiFetch is reported, not swallowed, and does not sign the user out", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("Security token unavailable. Refresh and try again.");
      }),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("old-pass");

    expect(result).toEqual({
      ok: false,
      error: "Security token unavailable. Refresh and try again."
    });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal carries no error field", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => jsonResponse({}, false)),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the refusal body is unreadable", async () => {
    // A proxy timeout answers with an error status and an HTML body.
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => ({
        ok: false,
        json: async () => {
          throw new Error("not json");
        }
      })),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
  });

  test("falls back to a generic message when the request throws without a message", async () => {
    const { deps, handlers } = buildDeps({
      apiFetch: vi.fn(async () => {
        throw new Error("");
      }),
      go: vi.fn(),
      setUser: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    const result = await handlers.deleteAccount("wrong");

    expect(result).toEqual({ ok: false, error: "Unable to delete account." });
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.go).not.toHaveBeenCalled();
    // Announced by the panel's role="alert" region, not also by a toast --
    // see the matching assertion in changePassword.
    expect(deps.showDashboardToast).not.toHaveBeenCalled();
  });

  // The panel promises deletion "cannot be undone", and the server honours that
  // -- six onDelete: Cascade relations take the account's data with the row.
  // The browser did not: clearDashboardDataState is pure setState and touches
  // no storage, so the full dashboard stayed in localStorage under a key
  // scoped by EMAIL. Signing up again with the same address on the same
  // browser rehydrated the deleted account's workouts, meals, metrics and
  // goals into the new one. Shared machines are exactly where someone deletes
  // an account.
  describe("scoped cache", () => {
    const user = { email: "person@example.com" };
    const scopedKeys = [DASHBOARD_CACHE_PREFIX, WEATHER_CACHE_PREFIX, AIR_QUALITY_CACHE_PREFIX].map(
      (prefix) => buildScopedCacheKey(prefix, user)
    );

    const seedCache = () => {
      scopedKeys.forEach((key) => window.localStorage.setItem(key, JSON.stringify({ a: 1 })));
    };

    const clearDeps = () => ({
      user,
      go: vi.fn(),
      setUser: vi.fn(),
      setSignOutUnfinished: vi.fn(),
      clearOptimisticOperations: vi.fn(),
      clearDashboardDataState: vi.fn(),
      clearDashboardToast: vi.fn(),
      resetPersonalFlow: vi.fn()
    });

    afterEach(() => {
      scopedKeys.forEach((key) => window.localStorage.removeItem(key));
    });

    test("a successful deletion removes every scoped key", async () => {
      seedCache();
      const { handlers } = buildDeps({
        ...clearDeps(),
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });

      await handlers.deleteAccount("old-pass");

      scopedKeys.forEach((key) => expect(window.localStorage.getItem(key)).toBeNull());
    });

    test("a rejected password leaves the cache alone", async () => {
      seedCache();
      const { handlers } = buildDeps({
        ...clearDeps(),
        apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false))
      });

      // The account still exists, so destroying its cache would be wrong.
      await handlers.deleteAccount("wrong");

      scopedKeys.forEach((key) => expect(window.localStorage.getItem(key)).not.toBeNull());
    });

    test("deletion still succeeds when removeItem throws", async () => {
      seedCache();
      vi.spyOn(window.localStorage, "removeItem").mockImplementation(() => {
        throw new Error("storage disabled");
      });
      const deps = clearDeps();
      const { handlers } = buildDeps({
        ...deps,
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });

      // Private mode and blocked site data must not make an account
      // undeletable.
      const result = await handlers.deleteAccount("old-pass");

      expect(result).toEqual({ ok: true });
      expect(deps.go).toHaveBeenCalledWith("/");
      vi.restoreAllMocks();
    });

    test("deletion still finishes when the browser blocks site data", async () => {
      // The server has already deleted the account by the time the cache is
      // cleared, so a throw here would leave the visitor on a signed-out
      // dashboard instead of home. Restored before this describe's afterEach,
      // which removes the keys through window.localStorage.
      const deps = clearDeps();
      const { handlers } = buildDeps({
        ...deps,
        apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
      });
      const getter = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
        throw new DOMException("The operation is insecure.", "SecurityError");
      });
      try {
        const result = await handlers.deleteAccount("old-pass");

        expect(result).toEqual({ ok: true });
        expect(deps.go).toHaveBeenCalledWith("/");
      } finally {
        getter.mockRestore();
      }
    });

    // Signing out clears them too: on a shared device they showed the next
    // visitor the account's email, workouts and a location within ~200 m.
    // Every account's copy goes, so those an earlier sign-out left go too.
    describe("on sign-out", () => {
      const other = { email: "other@example.com" };
      const otherKeys = [
        DASHBOARD_CACHE_PREFIX,
        WEATHER_CACHE_PREFIX,
        AIR_QUALITY_CACHE_PREFIX
      ].map((prefix) => buildScopedCacheKey(prefix, other));
      // Kept: another account's unsent entries can still be sent when it signs
      // in again, and a key outside the three caches is not theirs to clear.
      const keptKeys = [buildScopedCacheKey(OUTBOX_CACHE_PREFIX, other), "unrelated-key"];

      afterEach(() => {
        [...otherKeys, ...keptKeys].forEach((key) => window.localStorage.removeItem(key));
      });

      test.each([
        ["the server ends the session", async () => jsonResponse({ ok: true })],
        [
          "the server cannot be reached",
          async () => {
            throw new TypeError("Failed to fetch");
          }
        ]
      ])("removes every account's cached copies when %s", async (_label, apiFetch) => {
        seedCache();
        [...otherKeys, ...keptKeys].forEach((key) => window.localStorage.setItem(key, "[]"));
        const { handlers } = buildDeps({ ...clearDeps(), apiFetch: vi.fn(apiFetch) });

        await handlers.onLogout();

        [...scopedKeys, ...otherKeys].forEach((key) =>
          expect(window.localStorage.getItem(key)).toBeNull()
        );
        keptKeys.forEach((key) => expect(window.localStorage.getItem(key)).not.toBeNull());
      });
    });

    // The kept user is different: it is what signs the app in when the server
    // cannot answer (docs/specs/2026-11-06-offline-ready-pwa-design.md), so
    // after a sign-out an offline launch would sign the visitor back in.
    describe("the kept sign-in", () => {
      const keepSession = () =>
        window.localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify({ user }));

      afterEach(() => {
        window.localStorage.removeItem(SESSION_CACHE_KEY);
      });

      test("onLogout forgets it, whether or not the server answers", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => {
            throw new TypeError("Failed to fetch");
          })
        });

        await handlers.onLogout();

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
      });

      test("a successful deletion forgets it", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
        });

        await handlers.deleteAccount("old-pass");

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).toBeNull();
      });

      test("a rejected password keeps it", async () => {
        keepSession();
        const { handlers } = buildDeps({
          ...clearDeps(),
          apiFetch: vi.fn(async () => jsonResponse({ error: "Password is incorrect." }, false))
        });

        await handlers.deleteAccount("wrong");

        expect(window.localStorage.getItem(SESSION_CACHE_KEY)).not.toBeNull();
      });
    });
  });
});

// Entries that never reached the server are lost on sign-out, so it asks
// first (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("signing out with entries not yet sent", () => {
  const user = { email: "person@example.com" };
  /** @param {string} clientId */
  const keepEntry = (clientId) =>
    addToOutbox(user, {
      clientId,
      type: "workout",
      url: "/api/dashboard/workout-sessions",
      body: { id: clientId },
      item: { id: `op-${clientId}` },
      queuedAt: 1
    });
  /** @returns {{ [K in keyof AppEventDeps]?: unknown }} */
  const signOutDeps = () => ({
    user,
    go: vi.fn(),
    setUser: vi.fn(),
    setSignOutUnfinished: vi.fn(),
    setSignOutConfirmCount: vi.fn(),
    clearOptimisticOperations: vi.fn(),
    clearDashboardDataState: vi.fn(),
    clearDashboardToast: vi.fn(),
    resetPersonalFlow: vi.fn(),
    apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  test("asks first, naming how many, and signs nobody out yet", async () => {
    keepEntry("k1");
    keepEntry("k2");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(2);
    expect(deps.setUser).not.toHaveBeenCalled();
    expect(deps.apiFetch).not.toHaveBeenCalled();
    expect(readOutbox(user)).toHaveLength(2);
  });

  test("sends what it can first, and asks only about what is still unsent", async () => {
    const deps = signOutDeps();
    deps.flushOptimisticOperations = vi.fn(async () => {
      keepEntry("k1");
    });
    const { handlers } = buildDeps(deps);

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(1);
  });

  test("signs out at once when nothing is waiting", async () => {
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(deps.setUser).toHaveBeenCalledWith(null);
  });

  test("Sign out anyway signs out and lets the entries go", async () => {
    keepEntry("k1");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.confirmSignOut();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(0);
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(deps.go).toHaveBeenCalledWith("/");
    expect(readOutbox(user)).toEqual([]);
  });

  test("account deletion lets them go without asking", async () => {
    keepEntry("k1");
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.deleteAccount("old-pass");

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(readOutbox(user)).toEqual([]);
  });
});

// An open session with logged sets is unsent work like a queued entry, so
// sign-out counts it; sign-out always clears it (roadmap B6).
describe("signing out with a workout in progress", () => {
  const user = { email: "person@example.com" };
  const signOutDeps = () => ({
    user,
    go: vi.fn(),
    setUser: vi.fn(),
    setSignOutUnfinished: vi.fn(),
    setSignOutConfirmCount: vi.fn(),
    clearOptimisticOperations: vi.fn(),
    clearDashboardDataState: vi.fn(),
    clearDashboardToast: vi.fn(),
    resetPersonalFlow: vi.fn(),
    apiFetch: vi.fn(async () => jsonResponse({ ok: true }))
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  test("counts a session with logged sets, and asks", async () => {
    writeActiveSession(
      user,
      logSet(
        addExercise(blankSession({ now: 1 }), { name: "Squat", kind: "reps" }),
        { amount: 1, loadKg: null, rpe: null },
        1
      )
    );
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).toHaveBeenCalledWith(1);
    expect(deps.setUser).not.toHaveBeenCalled();
  });

  test("does not count one with no sets, and clears it on the way out", async () => {
    writeActiveSession(user, blankSession({ now: 1 }));
    const { deps, handlers } = buildDeps(signOutDeps());

    await handlers.onLogout();

    expect(deps.setSignOutConfirmCount).not.toHaveBeenCalled();
    expect(deps.setUser).toHaveBeenCalledWith(null);
    expect(readActiveSession(user)).toBeNull();
  });

  test("Sign out anyway clears it", async () => {
    writeActiveSession(
      user,
      logSet(
        addExercise(blankSession({ now: 1 }), { name: "Squat", kind: "reps" }),
        { amount: 1, loadKg: null, rpe: null },
        1
      )
    );
    const { handlers } = buildDeps(signOutDeps());

    await handlers.confirmSignOut();

    expect(readActiveSession(user)).toBeNull();
  });
});
