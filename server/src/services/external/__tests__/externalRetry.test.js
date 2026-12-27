import pino from "pino";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createExternalDataService } from "../externalDataService.js";

// The retry and backoff layer around every upstream call. The AQI maths are
// covered elsewhere; this is the part that decides how many times a failing
// upstream gets hit and how long a user waits for the answer.
//
// Driven through openAqRequest rather than by reaching for the internal
// helper, so the tests exercise the surface the routes actually call. The cache
// wrapper is a pass-through so the request runs on every call, answering
// { data, cache } as the real readThroughExternalCache does.

/** @typedef {import("../externalDataService.js").ExternalDataDeps} ExternalDataDeps */

/** @type {ExternalDataDeps["readThroughExternalCache"]} */
const passThroughCache = async ({ requestFn }) => ({
  data: await requestFn(),
  cache: "miss"
});

/** @param {Partial<ExternalDataDeps>} [overrides] */
const buildService = (overrides = {}) => {
  /** @type {{ externalApiFailures: Record<string, number>, externalApiRetries: Record<string, number> }} */
  const metrics = { externalApiFailures: {}, externalApiRetries: {} };
  // A real logger that writes nothing, its warn spied on.
  const logger = pino({ level: "silent" });
  vi.spyOn(logger, "warn");
  const recordExternalApiLatency = vi.fn();
  // Built with only the settings its tests reach; the rest are never read.
  const service = createExternalDataService(
    /** @type {ExternalDataDeps} */ ({
      cleanText: (value, maxLen = 200) =>
        typeof value === "string" ? value.trim().slice(0, maxLen) : "",
      toNullableNumber: (value) => (Number.isFinite(Number(value)) ? Number(value) : null),
      readThroughExternalCache: passThroughCache,
      buildExternalCacheKey: () => "key",
      metrics,
      logger,
      toShortText: (value) => String(value ?? ""),
      recordExternalApiLatency,
      externalApiRetries: 2,
      externalApiRetryBaseDelayMs: 1,
      openAqBaseUrl: "https://example.invalid/v3",
      openAqApiKey: "test-key",
      openAqTimeoutMs: 50,
      openAqCacheTtlSec: 60,
      ...overrides
    })
  );
  return { service, metrics, logger, recordExternalApiLatency };
};

/** @param {unknown} body */
const okResponse = (body) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify(body),
  json: async () => body
});
/**
 * @param {number} status
 * @param {unknown} [body]
 */
const failResponse = (status, body = {}) => ({
  ok: false,
  status,
  text: async () => JSON.stringify(body),
  json: async () => body
});

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("external request retry", () => {
  test("returns the payload without retrying when the first call succeeds", async () => {
    const fetchMock = vi.fn(async () => okResponse({ current: { temperature_2m: 12 } }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics } = buildService();

    const result = await service.openAqRequest("locations", { latitude: 1, longitude: 2 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(metrics.externalApiRetries.openAq).toBeUndefined();
    expect(result.data).toBeTruthy();
  });

  test("retries a 5xx up to the configured limit, then gives up", async () => {
    const fetchMock = vi.fn(async () => failResponse(503, { reason: "upstream down" }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics } = buildService();

    await expect(
      service.openAqRequest("locations", { latitude: 1, longitude: 2 })
    ).rejects.toThrow();

    // 1 initial attempt + 2 retries.
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(metrics.externalApiRetries.openAq).toBe(2);
  });

  // Retrying a 4xx burns quota and delays an error the caller cannot fix.
  test("does not retry a 4xx", async () => {
    const fetchMock = vi.fn(async () => failResponse(400, { reason: "bad latitude" }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics } = buildService();

    await expect(service.openAqRequest("locations", { latitude: 999 })).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(metrics.externalApiRetries.openAq).toBeUndefined();
  });

  test("succeeds on a retry after a transient failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(failResponse(500, { reason: "blip" }))
      .mockResolvedValueOnce(okResponse({ current: { temperature_2m: 15 } }));
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics } = buildService();

    const result = await service.openAqRequest("locations", { latitude: 1, longitude: 2 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(metrics.externalApiRetries.openAq).toBe(1);
    expect(result.data).toBeTruthy();
  });

  test("honours a retry budget of zero", async () => {
    const fetchMock = vi.fn(async () => failResponse(500));
    vi.stubGlobal("fetch", fetchMock);
    const { service } = buildService({ externalApiRetries: 0 });

    await expect(service.openAqRequest("locations", { latitude: 1 })).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("retries a thrown network error, which carries no status", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("socket hang up");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics } = buildService();

    await expect(service.openAqRequest("locations", { latitude: 1 })).rejects.toThrow(
      "socket hang up"
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(metrics.externalApiRetries.openAq).toBe(2);
  });

  test("records latency for every attempt, not just the last", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => failResponse(500))
    );
    const { service, recordExternalApiLatency } = buildService();

    await expect(service.openAqRequest("locations", { latitude: 1 })).rejects.toThrow();

    expect(recordExternalApiLatency).toHaveBeenCalledTimes(3);
    expect(recordExternalApiLatency.mock.calls.every(([name]) => name === "openAq")).toBe(true);
  });

  test("logs each retry with the service and attempt number", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => failResponse(500))
    );
    const { service, logger } = buildService();

    await expect(service.openAqRequest("locations", { latitude: 1 })).rejects.toThrow();

    // buildService spies on its logger's warn.
    const retryLogs = /** @type {import("vitest").MockInstance} */ (
      /** @type {unknown} */ (logger.warn)
    ).mock.calls.filter(([entry]) => entry?.event === "external_api_retry");
    expect(retryLogs).toHaveLength(2);
    expect(retryLogs.map(([entry]) => entry.attempt)).toEqual([1, 2]);
    expect(retryLogs.every(([entry]) => entry.service === "openAq")).toBe(true);
  });

  // base * 2^attempt, so with base 1 the waits are 1ms then 2ms.
  test("backs off exponentially between attempts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => failResponse(500))
    );
    const { service, logger } = buildService({ externalApiRetryBaseDelayMs: 10 });

    await expect(service.openAqRequest("locations", { latitude: 1 })).rejects.toThrow();

    // buildService spies on its logger's warn.
    const waits = /** @type {import("vitest").MockInstance} */ (
      /** @type {unknown} */ (logger.warn)
    ).mock.calls
      .filter(([entry]) => entry?.event === "external_api_retry")
      .map(([entry]) => entry.waitTimeMs);
    expect(waits).toEqual([10, 20]);
  });

  test("omits empty query parameters rather than sending blanks", async () => {
    const fetchMock = vi.fn(async () => okResponse({}));
    vi.stubGlobal("fetch", fetchMock);
    const { service } = buildService();

    await service.openAqRequest("locations", {
      latitude: 1,
      longitude: null,
      extra: "",
      keep: "yes"
    });

    // The stub takes fetch's arguments, though its own signature names none.
    const url = new URL(String(/** @type {import("vitest").Mock} */ (fetchMock).mock.calls[0][0]));
    expect(url.searchParams.get("latitude")).toBe("1");
    expect(url.searchParams.has("longitude")).toBe(false);
    expect(url.searchParams.has("extra")).toBe(false);
    expect(url.searchParams.get("keep")).toBe("yes");
  });
});

// A missing OpenAQ key is configuration, not an outage: no retry can supply
// one, so retrying only holds the request through the backoff before the route
// falls back.
describe("a missing OpenAQ key", () => {
  const withoutKey = () =>
    buildService({
      openAqBaseUrl: "https://example.invalid/v3",
      openAqApiKey: "",
      openAqTimeoutMs: 50,
      openAqCacheTtlSec: 60
    });

  test("fails at once, without a retry or a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, metrics, logger } = withoutKey();

    await expect(service.openAqRequest("locations")).rejects.toMatchObject({ status: 503 });

    expect(metrics.externalApiRetries.openAq).toBeUndefined();
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.objectContaining({ event: "external_api_retry" })
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // The route answers with its fallback body, so the log is where an operator
  // sees that the key is missing.
  test("logs a warning naming the setting", async () => {
    const { service, logger } = withoutKey();

    await expect(service.openAqRequest("locations")).rejects.toThrow();

    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "openaq_api_key_missing",
        message: expect.stringContaining("OPENAQ_API_KEY")
      })
    );
  });
});
