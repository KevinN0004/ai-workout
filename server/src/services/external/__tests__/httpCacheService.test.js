import pino from "pino";
import { describe, expect, test, vi } from "vitest";
import { createHttpCacheService } from "../httpCacheService.js";

// Each harness's metrics hold only the cache's own counters, and its fake Redis
// only the commands the cache sends. Each logger is a real one that writes
// nothing, its warn spied on.
/** @typedef {Parameters<typeof createHttpCacheService>[0]} CacheDeps */
/** @typedef {NonNullable<ReturnType<import("../../platform/rateLimitStore.js").GetRedisClient>>} RedisClient */

const createCacheHarness = () => {
  const metrics = {
    externalCache: {
      hits: 0,
      misses: 0,
      staleHits: 0,
      writes: 0,
      evictions: 0
    }
  };
  const logger = pino({ level: "silent" });
  vi.spyOn(logger, "warn");
  /**
   * @param {unknown} value
   * @param {number} fallback
   */
  const toPositiveInt = (value, fallback) => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    metrics,
    logger,
    cache: createHttpCacheService({
      metrics: /** @type {CacheDeps["metrics"]} */ (metrics),
      logger,
      toShortText: (value) => String(value || ""),
      toPositiveInt,
      maxEntries: 5,
      defaultStaleTtlSec: 60
    })
  };
};

describe("httpCacheService", () => {
  test("serializeCacheKeyPart is deterministic for objects", () => {
    const { cache } = createCacheHarness();
    const left = cache.serializeCacheKeyPart({ b: 2, a: 1 });
    const right = cache.serializeCacheKeyPart({ a: 1, b: 2 });
    expect(left).toBe("{a:1,b:2}");
    expect(left).toBe(right);
  });

  // The wger routes pass their filters as lists.
  test("lists with different items make different keys", () => {
    const { cache } = createCacheHarness();
    const legs = cache.buildExternalCacheKey("wger", { category: ["9"] });
    const arms = cache.buildExternalCacheKey("wger", { category: ["8"] });

    expect(legs).toBe('wger:{category:["9"]}');
    expect(arms).toBe('wger:{category:["8"]}');
  });

  test("readThroughExternalCache returns hit after first miss", async () => {
    const { cache, metrics } = createCacheHarness();
    const key = cache.buildExternalCacheKey("service", { page: 1 });
    const requestFn = vi.fn(async () => ({ value: 42 }));

    const miss = await cache.readThroughExternalCache({
      serviceName: "service",
      cacheKey: key,
      ttlSec: 5,
      requestFn
    });
    const hit = await cache.readThroughExternalCache({
      serviceName: "service",
      cacheKey: key,
      ttlSec: 5,
      requestFn
    });

    expect(miss.cache).toBe("miss");
    expect(hit.cache).toBe("hit");
    expect(requestFn).toHaveBeenCalledTimes(1);
    expect(metrics.externalCache.misses).toBe(1);
    expect(metrics.externalCache.hits).toBe(1);
  });

  test("serves stale cache entry when request fails after expiry", async () => {
    vi.useFakeTimers();
    const { cache, metrics, logger } = createCacheHarness();
    const key = cache.buildExternalCacheKey("weather", { latitude: 12.34, longitude: 56.78 });
    const requestFn = vi
      .fn()
      .mockResolvedValueOnce({ temp: 18 })
      .mockRejectedValueOnce(new Error("upstream down"));

    const first = await cache.readThroughExternalCache({
      serviceName: "weather",
      cacheKey: key,
      ttlSec: 1,
      staleTtlSec: 5,
      requestFn
    });
    expect(first.cache).toBe("miss");

    vi.advanceTimersByTime(1500);
    const stale = await cache.readThroughExternalCache({
      serviceName: "weather",
      cacheKey: key,
      ttlSec: 1,
      staleTtlSec: 5,
      requestFn
    });

    expect(stale.cache).toBe("stale");
    expect(stale.data).toEqual({ temp: 18 });
    expect(metrics.externalCache.staleHits).toBe(1);
    // The key holds the visitor's coordinates, so the log leaves it out.
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      [
        {
          event: "external_api_stale_cache_served",
          service: "weather",
          staleAgeMs: 500,
          message: "upstream down"
        }
      ]
    ]);
    vi.useRealTimers();
  });

  test("mergeCacheStatuses prioritizes stale and miss correctly", () => {
    const { cache } = createCacheHarness();
    expect(cache.mergeCacheStatuses("hit", "hit")).toBe("hit");
    expect(cache.mergeCacheStatuses("hit", "miss")).toBe("miss");
    expect(cache.mergeCacheStatuses("miss", "stale", "hit")).toBe("stale");
  });
});

// A fake Redis that behaves like the commands the cache uses. Shared between two
// service instances, it stands in for a process restart: the Map-backed cache is
// per-instance, so only a Redis-backed one can survive the second construction.
const createFakeRedis = () => {
  const store = new Map();
  return {
    isReady: true,
    store,
    async get(/** @type {string} */ key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAtMs <= Date.now()) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async set(
      /** @type {string} */ key,
      /** @type {unknown} */ value,
      /** @type {{ PX?: number }} */ options = {}
    ) {
      const ttlMs = options.PX ?? 60_000;
      store.set(key, { value, expiresAtMs: Date.now() + ttlMs });
      return "OK";
    }
  };
};

/** @param {{ isReady: boolean }} client */
const createRedisCacheHarness = (client) => {
  const metrics = {
    externalCache: { hits: 0, misses: 0, staleHits: 0, writes: 0, evictions: 0 }
  };
  const logger = pino({ level: "silent" });
  vi.spyOn(logger, "warn");
  /**
   * @param {unknown} value
   * @param {number} fallback
   */
  const toPositiveInt = (value, fallback) => {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    metrics,
    logger,
    cache: createHttpCacheService({
      metrics: /** @type {CacheDeps["metrics"]} */ (metrics),
      logger,
      toShortText: (value) => String(value || ""),
      toPositiveInt,
      maxEntries: 5,
      defaultStaleTtlSec: 60,
      getRedisClient: () => /** @type {RedisClient} */ (/** @type {unknown} */ (client))
    })
  };
};

describe("httpCacheService backed by Redis", () => {
  test("serves a payload cached by a previous instance", async () => {
    const client = createFakeRedis();

    const before = createRedisCacheHarness(client);
    const first = await before.cache.readThroughExternalCache({
      serviceName: "open-meteo",
      cacheKey: "open-meteo:{lat:1,lon:2}",
      ttlSec: 300,
      requestFn: async () => ({ tempC: 21 })
    });
    expect(first.cache).toBe("miss");

    // A new instance: no shared Map, only the shared Redis.
    const after = createRedisCacheHarness(client);
    const second = await after.cache.readThroughExternalCache({
      serviceName: "open-meteo",
      cacheKey: "open-meteo:{lat:1,lon:2}",
      ttlSec: 300,
      requestFn: async () => {
        throw new Error("upstream must not be called on a hit");
      }
    });

    expect(second.cache).toBe("hit");
    expect(second.data).toEqual({ tempC: 21 });
  });
});

/** @param {{ freshForMs: number, staleForMs: number, payload: unknown }} entry */
const redisEntry = ({ freshForMs, staleForMs, payload }) => {
  const now = Date.now();
  return JSON.stringify({
    payload,
    createdAtMs: now,
    expiresAtMs: now + freshForMs,
    staleUntilMs: now + freshForMs + staleForMs
  });
};

describe("httpCacheService when Redis misbehaves", () => {
  test("falls back to memory and warns once when reads fail", async () => {
    const client = {
      isReady: true,
      async get() {
        throw new Error("redis down");
      },
      async set() {}
    };
    const { cache, logger } = createRedisCacheHarness(client);

    await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:a",
      ttlSec: 60,
      requestFn: async () => ({ ok: 1 })
    });
    await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:a",
      ttlSec: 60,
      requestFn: async () => ({ ok: 1 })
    });

    const outages = /** @type {import("vitest").MockInstance} */ (
      /** @type {unknown} */ (logger.warn)
    ).mock.calls.filter(([fields]) => fields?.event === "external_cache_redis_error");
    expect(outages).toHaveLength(1);
    expect(outages[0][0].operation).toBe("read");
  });

  test("writes to memory when the Redis write fails, so the next read still hits", async () => {
    const client = {
      isReady: true,
      async get() {
        return null;
      },
      async set() {
        throw new Error("write refused");
      }
    };
    const { cache } = createRedisCacheHarness(client);

    const first = await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:b",
      ttlSec: 60,
      requestFn: async () => ({ ok: 2 })
    });
    const second = await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:b",
      ttlSec: 60,
      requestFn: async () => {
        throw new Error("upstream must not be called");
      }
    });

    expect(first.cache).toBe("miss");
    expect(second.cache).toBe("hit");
    expect(second.data).toEqual({ ok: 2 });
  });

  test("treats an entry past its stale window as absent", async () => {
    const client = {
      isReady: true,
      async get() {
        // Both windows already closed.
        return redisEntry({ freshForMs: -5000, staleForMs: -1000, payload: { old: true } });
      },
      async set() {}
    };
    const { cache } = createRedisCacheHarness(client);

    const result = await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:c",
      ttlSec: 60,
      requestFn: async () => ({ fresh: true })
    });

    expect(result.cache).toBe("miss");
    expect(result.data).toEqual({ fresh: true });
  });

  test("serves a stale Redis entry when the upstream fails", async () => {
    const client = {
      isReady: true,
      async get() {
        // Fresh window closed, stale window still open.
        return redisEntry({ freshForMs: -1000, staleForMs: 60_000, payload: { cached: true } });
      },
      async set() {}
    };
    const { cache, metrics } = createRedisCacheHarness(client);

    const result = await cache.readThroughExternalCache({
      serviceName: "wger",
      cacheKey: "wger:d",
      ttlSec: 60,
      requestFn: async () => {
        throw new Error("upstream unavailable");
      }
    });

    expect(result.cache).toBe("stale");
    expect(result.data).toEqual({ cached: true });
    expect(metrics.externalCache.staleHits).toBe(1);
  });
});
