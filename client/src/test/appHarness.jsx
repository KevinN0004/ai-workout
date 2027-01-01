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
