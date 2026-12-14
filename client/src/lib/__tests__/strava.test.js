/**
 * Pins the Strava requests Settings makes (roadmap C2): each one's path, method
 * and body over apiFetch, what each returns, and the message a refusal throws.
 */
import { describe, expect, test, vi } from "vitest";
import {
  disconnectStrava,
  fetchStravaState,
  readStravaResult,
  startStravaConnect,
  syncChangedWorkouts,
  syncStrava
} from "../strava";

// Each answer holds only ok and json, which is all the client reads.
/** @typedef {import("../network.js").ApiFetch} ApiFetch */
/**
 * @param {unknown} body
 * @param {boolean} [ok]
 */
const respond = (body, ok = true) =>
  /** @type {Response} */ (/** @type {unknown} */ ({ ok, json: async () => body }));
const STATE = {
  available: true,
  connected: true,
  athleteName: "Jo S.",
  lastSyncedAt: null,
  lastSyncError: null,
  needsReconnect: false
};

describe("the Strava requests", () => {
  test("each calls its route, and returns what the server answers", async () => {
    const answers = [
      STATE,
      { url: "https://www.strava.com/oauth/authorize?x=1" },
      { skipped: true }
    ];
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(async () => respond(answers.shift()));

    expect(await fetchStravaState(apiFetch)).toEqual(STATE);
    expect(await startStravaConnect(apiFetch)).toBe("https://www.strava.com/oauth/authorize?x=1");
    expect(await syncStrava(apiFetch, { manual: true })).toEqual({ skipped: true });

    expect(apiFetch.mock.calls).toEqual([
      ["/api/integrations/strava", undefined],
      ["/api/integrations/strava/connect", { method: "POST" }],
      [
        "/api/integrations/strava/sync",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ manual: true })
        }
      ]
    ]);
  });

  test("the quiet sync says it is not manual", async () => {
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(async () => respond({ imported: 0, updated: 0, removed: 0 }));

    await syncStrava(apiFetch, { manual: false });

    // Each send passes its options.
    expect(/** @type {RequestInit} */ (apiFetch.mock.calls[0][1]).body).toBe(
      JSON.stringify({ manual: false })
    );
  });

  test("disconnecting deletes the connection", async () => {
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(async () => respond({ ok: true }));

    await expect(disconnectStrava(apiFetch)).resolves.toBeUndefined();
    expect(apiFetch).toHaveBeenCalledWith("/api/integrations/strava", { method: "DELETE" });
  });

  // The disconnect reads no success body, so one that is not JSON, a proxy's
  // HTML page for one, still counts as done.
  test("disconnecting succeeds when a success's body cannot be read", async () => {
    const json = vi.fn(async () => {
      throw new SyntaxError("Unexpected token '<'");
    });
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(
      async () => /** @type {Response} */ (/** @type {unknown} */ ({ ok: true, json }))
    );

    await expect(disconnectStrava(apiFetch)).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
  });
});

describe("a refused request", () => {
  test("throws the server's message", async () => {
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(async () => respond({ error: "Strava is not available." }, false));

    await expect(fetchStravaState(apiFetch)).rejects.toThrow("Strava is not available.");
    await expect(startStravaConnect(apiFetch)).rejects.toThrow("Strava is not available.");
    await expect(syncStrava(apiFetch, { manual: true })).rejects.toThrow(
      "Strava is not available."
    );
    await expect(disconnectStrava(apiFetch)).rejects.toThrow("Strava is not available.");
  });

  test("throws a fixed message when the refusal says nothing readable", async () => {
    /** @type {import("vitest").Mock<ApiFetch>} */
    const apiFetch = vi.fn(
      async () =>
        /** @type {Response} */ (
          /** @type {unknown} */ ({
            ok: false,
            json: async () => {
              throw new SyntaxError("not JSON");
            }
          })
        )
    );

    await expect(fetchStravaState(apiFetch)).rejects.toThrow(
      "Could not load your Strava connection. Try again."
    );
    await expect(startStravaConnect(apiFetch)).rejects.toThrow(
      "Could not start connecting Strava. Try again."
    );
    await expect(syncStrava(apiFetch, { manual: true })).rejects.toThrow(
      "Could not sync with Strava. Try again."
    );
    await expect(disconnectStrava(apiFetch)).rejects.toThrow(
      "Could not disconnect Strava. Try again."
    );
  });
});

describe("syncChangedWorkouts", () => {
  test.each([
    [{ imported: 1, updated: 0, removed: 0 }],
    [{ imported: 0, updated: 1, removed: 0 }],
    [{ imported: 0, updated: 0, removed: 1 }]
  ])("is true when a sync imported, updated or removed one: %o", (answer) => {
    expect(syncChangedWorkouts(answer)).toBe(true);
  });

  test.each([
    [{ imported: 0, updated: 0, removed: 0 }],
    [{ skipped: true }],
    [{ error: "unavailable" }]
  ])("is false when it changed nothing, or did not run: %o", (answer) => {
    expect(syncChangedWorkouts(answer)).toBe(false);
  });
});

describe("readStravaResult", () => {
  test("reads the result Strava's return left in the query", () => {
    expect(readStravaResult("?strava=connected")).toBe("connected");
    expect(readStravaResult("?tab=x&strava=no-access")).toBe("no-access");
  });

  test("is empty without one", () => {
    expect(readStravaResult("")).toBe("");
    expect(readStravaResult("?strava=")).toBe("");
    expect(readStravaResult("?other=1")).toBe("");
  });
});
