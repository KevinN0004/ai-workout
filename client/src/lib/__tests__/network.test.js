import { afterEach, describe, expect, test, vi } from "vitest";
import { fetchWithTimeout, readJson, requestJson, throwIfRefused } from "../network.js";
import { getConnection, markAnswered, markUnanswered } from "../connection.js";

const abortError = () => {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchWithTimeout", () => {
  test("returns the response and forwards the caller's options", async () => {
    const response = { ok: true };
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchWithTimeout("/api/thing", { method: "POST" });

    expect(result).toBe(response);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/thing");
    expect(options.method).toBe("POST");
    // The abort signal has to reach fetch, or the timeout cannot cancel it.
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  test("works with no options at all", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchWithTimeout("/api/thing")).resolves.toEqual({ ok: true });
  });

  test("turns an AbortError into a message a user can act on", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError()));

    await expect(fetchWithTimeout("/api/thing")).rejects.toThrow(
      "Request timed out. Please try again."
    );
  });

  test("rethrows any other failure untouched", async () => {
    const failure = new Error("connection refused");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(failure));

    // Not wrapped, not renamed -- the caller needs the original.
    await expect(fetchWithTimeout("/api/thing")).rejects.toBe(failure);
  });

  test("clears the timer whether the request succeeds or fails", async () => {
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    await fetchWithTimeout("/api/thing");
    expect(clearSpy).toHaveBeenCalledTimes(1);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    await expect(fetchWithTimeout("/api/thing")).rejects.toThrow("boom");
    // A leaked timer would hold the process open and abort a later request.
    expect(clearSpy).toHaveBeenCalledTimes(2);
  });

  test("aborts once the timeout elapses", async () => {
    vi.useFakeTimers();
    try {
      // Resolve only when the signal aborts, so the timer is what ends it.
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (url, options) =>
            new Promise((_resolve, reject) => {
              options.signal.addEventListener("abort", () => reject(abortError()));
            })
        )
      );

      const pending = fetchWithTimeout("/api/thing", {}, 50);
      const assertion = expect(pending).rejects.toThrow("Request timed out. Please try again.");
      await vi.advanceTimersByTimeAsync(50);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });
});

// Every request reports whether it got an answer, which is how the page knows
// it is offline when the browser still says it is online
// (docs/specs/2026-11-06-offline-ready-pwa-design.md).
describe("what fetchWithTimeout tells the connection store", () => {
  afterEach(() => {
    markAnswered();
  });

  test("an answer, even an error status, counts as answered", async () => {
    markUnanswered();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await fetchWithTimeout("/api/thing");

    expect(getConnection()).toBe("online");
  });

  test("a network error counts as no answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(fetchWithTimeout("/api/thing")).rejects.toThrow("Failed to fetch");

    expect(getConnection()).toBe("offline");
  });

  test("a timeout counts as no answer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError()));

    await expect(fetchWithTimeout("/api/thing")).rejects.toThrow("Request timed out.");

    expect(getConnection()).toBe("offline");
  });
});

/**
 * A stand-in for apiFetch's answer: `ok`, and a body that parses to `body`, or
 * fails to parse when `body` is an Error.
 * @param {boolean} ok
 * @param {unknown} body
 */
const answer = (ok, body) => ({
  ok,
  json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body))
});

describe("requestJson", () => {
  test("returns the parsed answer of a request that succeeds", async () => {
    const apiFetch = vi.fn().mockResolvedValue(answer(true, { done: 1 }));

    await expect(
      requestJson(apiFetch, "/api/x", { method: "POST" }, "Try again.")
    ).resolves.toEqual({
      done: 1
    });
    expect(apiFetch).toHaveBeenCalledWith("/api/x", { method: "POST" });
  });

  test("throws the server's message for a refusal", async () => {
    const apiFetch = vi.fn().mockResolvedValue(answer(false, { error: "No such plan." }));

    await expect(requestJson(apiFetch, "/api/x", undefined, "Try again.")).rejects.toThrow(
      "No such plan."
    );
  });

  test("throws the fallback when the refusal says nothing it can read", async () => {
    const unreadable = vi.fn().mockResolvedValue(answer(false, new SyntaxError("bad json")));
    const silent = vi.fn().mockResolvedValue(answer(false, {}));

    await expect(requestJson(unreadable, "/api/x", undefined, "Try again.")).rejects.toThrow(
      "Try again."
    );
    await expect(requestJson(silent, "/api/x", undefined, "Try again.")).rejects.toThrow(
      "Try again."
    );
  });

  test("throws the fallback when a success's body cannot be read", async () => {
    const apiFetch = vi
      .fn()
      .mockResolvedValue(answer(true, new SyntaxError("Unexpected token '<'")));

    await expect(requestJson(apiFetch, "/api/x", undefined, "Try again.")).rejects.toThrow(
      "Try again."
    );
  });
});

describe("readJson", () => {
  test("returns a success's parsed body", async () => {
    await expect(readJson(answer(true, { done: 1 }), "Try again.")).resolves.toEqual({ done: 1 });
  });

  test("throws the fallback, not the parser's text, when a success's body cannot be read", async () => {
    const page = answer(true, new SyntaxError("Unexpected token '<'"));

    await expect(readJson(page, "Try again.")).rejects.toThrow(/^Try again\.$/);
  });

  test("throws the server's message for a refusal", async () => {
    await expect(readJson(answer(false, { error: "No such plan." }), "Try again.")).rejects.toThrow(
      "No such plan."
    );
  });
});

describe("throwIfRefused", () => {
  test("lets a success through without reading its body", async () => {
    const json = vi.fn();

    await expect(throwIfRefused({ ok: true, json }, "Try again.")).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
  });

  test("throws the fallback when the refusal says nothing it can read", async () => {
    await expect(
      throwIfRefused(answer(false, new SyntaxError("bad json")), "Try again.")
    ).rejects.toThrow("Try again.");
  });
});
