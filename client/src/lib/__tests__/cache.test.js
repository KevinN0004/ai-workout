import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildScopedCacheKey,
  readCookie,
  readJsonCache,
  removeJsonCache,
  removeScopedCaches,
  writeJsonCache
} from "../cache.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("buildScopedCacheKey", () => {
  test("prefers the user id", () => {
    expect(buildScopedCacheKey("cache", { userId: "u1", email: "a@b.c" })).toBe("cache:u1");
  });

  test("falls back to the email when there is no id", () => {
    expect(buildScopedCacheKey("cache", { email: "a@b.c" })).toBe("cache:a@b.c");
  });

  test.each([[null], [undefined], [{}], [{ userId: "", email: "" }]])(
    "scopes to anonymous for %s",
    (user) => {
      // Two signed-out visitors must share a key, and a signed-in user must
      // never read a cache written under a different scope.
      expect(buildScopedCacheKey("cache", user)).toBe("cache:anonymous");
    }
  );
});

describe("readJsonCache", () => {
  test("returns the parsed value that was stored", () => {
    window.localStorage.setItem("k", JSON.stringify({ a: 1 }));
    expect(readJsonCache("k")).toEqual({ a: 1 });
  });

  test.each([[""], [null], [undefined]])("returns null for the key %s", (key) => {
    expect(readJsonCache(key)).toBeNull();
  });

  test("returns null when nothing is stored", () => {
    expect(readJsonCache("missing")).toBeNull();
  });

  test("returns null rather than throwing on corrupt JSON", () => {
    window.localStorage.setItem("k", "{not json");
    expect(readJsonCache("k")).toBeNull();
  });

  test("returns null when localStorage is unavailable", () => {
    // Private browsing and some embedded webviews have no localStorage.
    vi.spyOn(window, "localStorage", "get").mockReturnValue(
      /** @type {Storage} */ (/** @type {unknown} */ (undefined))
    );
    expect(readJsonCache("k")).toBeNull();
  });
});

describe("writeJsonCache", () => {
  test("stores the value as JSON", () => {
    writeJsonCache("k", { a: 1 });
    // The write above stored it.
    expect(JSON.parse(/** @type {string} */ (window.localStorage.getItem("k")))).toEqual({ a: 1 });
  });

  test("does nothing without a key", () => {
    writeJsonCache("", { a: 1 });
    expect(window.localStorage.length).toBe(0);
  });

  test("swallows a write failure instead of breaking the caller", () => {
    // Quota exceeded, or storage disabled mid-session.
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => writeJsonCache("k", { a: 1 })).not.toThrow();
  });
});

describe("removeJsonCache", () => {
  test("removes the stored value", () => {
    window.localStorage.setItem("k", JSON.stringify({ a: 1 }));
    removeJsonCache("k");
    expect(window.localStorage.getItem("k")).toBeNull();
  });

  test("does nothing without a key", () => {
    window.localStorage.setItem("k", JSON.stringify({ a: 1 }));
    removeJsonCache("");
    expect(window.localStorage.getItem("k")).not.toBeNull();
  });

  test("does nothing when localStorage is unavailable", () => {
    // Private browsing and some embedded webviews have no localStorage.
    vi.spyOn(window, "localStorage", "get").mockReturnValue(
      /** @type {Storage} */ (/** @type {unknown} */ (undefined))
    );
    expect(() => removeJsonCache("k")).not.toThrow();
  });

  test("swallows a removal failure instead of breaking the caller", () => {
    // A deletion must succeed even when storage itself is unavailable.
    vi.spyOn(window.localStorage, "removeItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    expect(() => removeJsonCache("k")).not.toThrow();
  });
});

describe("removeScopedCaches", () => {
  /** @param {string[]} keys */
  const seed = (keys) => keys.forEach((key) => window.localStorage.setItem(key, "{}"));
  const keys = () =>
    Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)).sort();

  // Sign-out uses it: every account's copy goes, not only the signed-in one's.
  test("removes each prefix's entry for every scope", () => {
    seed(["dash:a@b.c", "dash:other@b.c", "dash:anonymous", "air:u1"]);
    removeScopedCaches(["dash", "air"]);
    expect(keys()).toEqual([]);
  });

  test("leaves keys under another prefix, or only spelled like one", () => {
    seed(["dash:a@b.c", "outbox:a@b.c", "dash-v2:a@b.c", "dashx", "dash"]);
    removeScopedCaches(["dash"]);
    expect(keys()).toEqual(["dash", "dash-v2:a@b.c", "dashx", "outbox:a@b.c"]);
  });

  test("keeps removing after one removal fails", () => {
    seed(["dash:a@b.c", "dash:other@b.c"]);
    const remove = window.localStorage.removeItem.bind(window.localStorage);
    let calls = 0;
    vi.spyOn(window.localStorage, "removeItem").mockImplementation((key) => {
      calls += 1;
      if (calls === 1) throw new Error("storage disabled");
      remove(key);
    });
    expect(() => removeScopedCaches(["dash"])).not.toThrow();
    expect(keys()).toHaveLength(1);
  });

  test("does nothing when localStorage is unavailable", () => {
    vi.spyOn(window, "localStorage", "get").mockReturnValue(
      /** @type {Storage} */ (/** @type {unknown} */ (undefined))
    );
    expect(() => removeScopedCaches(["dash"])).not.toThrow();
  });
});

// Blocking site data makes the localStorage property itself throw, before any
// getItem, setItem or removeItem can be tried. The spy is restored by the
// afterEach at the top of this file, before it clears storage.
const blockSiteData = () =>
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  });

describe("when the browser blocks site data", () => {
  test("readJsonCache returns null", () => {
    blockSiteData();
    expect(readJsonCache("k")).toBeNull();
  });

  test("writeJsonCache does nothing", () => {
    blockSiteData();
    expect(() => writeJsonCache("k", { a: 1 })).not.toThrow();
  });

  test("removeJsonCache does nothing", () => {
    blockSiteData();
    expect(() => removeJsonCache("k")).not.toThrow();
  });

  test("removeScopedCaches does nothing", () => {
    blockSiteData();
    expect(() => removeScopedCaches(["dash"])).not.toThrow();
  });
});

describe("readCookie", () => {
  /** @param {string} value */
  const setCookie = (value) => {
    vi.spyOn(document, "cookie", "get").mockReturnValue(value);
  };

  beforeEach(() => {
    setCookie("");
  });

  test("returns the value of a named cookie", () => {
    setCookie("a=1; token=abc123; b=2");
    expect(readCookie("token")).toBe("abc123");
  });

  test("finds a cookie that is first in the list", () => {
    setCookie("token=abc123; b=2");
    expect(readCookie("token")).toBe("abc123");
  });

  test("decodes a percent-encoded value", () => {
    setCookie("token=a%20b%2Bc");
    expect(readCookie("token")).toBe("a b+c");
  });

  test("returns the raw value when it is not decodable", () => {
    // A stray % is not valid percent-encoding; decodeURIComponent throws.
    setCookie("token=100%");
    expect(readCookie("token")).toBe("100%");
  });

  test("returns an empty string when the cookie is absent", () => {
    setCookie("other=1");
    expect(readCookie("token")).toBe("");
  });

  test("returns an empty string when there are no cookies at all", () => {
    setCookie("");
    expect(readCookie("token")).toBe("");
  });

  test.each([[""], [null], [undefined]])("returns an empty string for the name %s", (name) => {
    setCookie("token=abc");
    // A name that is not a usable string, which the read must survive.
    expect(readCookie(/** @type {string} */ (name))).toBe("");
  });

  test("does not match a cookie whose name merely starts the same", () => {
    // "token_backup" must not satisfy a lookup for "token".
    setCookie("token_backup=wrong");
    expect(readCookie("token")).toBe("");
  });

  test("does not match a cookie whose name merely ends the same", () => {
    // The discriminating case for how the name is matched. "xsrftoken=..."
    // *contains* "token=" while not starting with it, so a substring match
    // would find it and then slice at the wrong offset, returning
    // "token=wrong". Only an anchored match rejects it.
    setCookie("xsrftoken=wrong");
    expect(readCookie("token")).toBe("");
  });
});
