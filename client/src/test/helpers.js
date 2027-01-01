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
