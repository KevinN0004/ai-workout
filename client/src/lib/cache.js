/**
 * localStorage helpers for the per-account caches (dashboard, weather, air
 * quality), and the cookie reader useApiClient takes the CSRF token from. Any
 * storage failure is swallowed, reaching window.localStorage included, since a
 * cache that cannot be used only costs a page its head start.
 */

/**
 * An account as the cache keys read it: the two fields that scope a key, or
 * nothing while no one is signed in.
 * @typedef {{ userId?: string, email?: string } | null | undefined} CacheUser
 */

/**
 * The storage key for one account's copy of a cache, `prefix:scope`, scoped by
 * `userId`, else `email`, else "anonymous". The server's auth responses carry
 * `id` rather than `userId`, so for a signed-in user the scope is the email.
 * @param {string} prefix
 * @param {CacheUser} user
 */
export const buildScopedCacheKey = (prefix, user) => {
  const scope = user?.userId || user?.email || "anonymous";
  return `${prefix}:${scope}`;
};

/**
 * The parsed entry under `key`, or null when there is no key, no storage, no
 * entry, no valid JSON, or storage throws.
 * @param {string | null | undefined} key
 */
export const readJsonCache = (key) => {
  if (!key || typeof window === "undefined") return null;
  try {
    // The property is read inside the try: with site data blocked, reading it
    // throws a SecurityError before getItem is reached.
    const raw = window.localStorage?.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * Stores `value` as JSON under `key`; does nothing without a key or usable storage.
 * @param {string | null | undefined} key
 * @param {unknown} value
 */
export const writeJsonCache = (key, value) => {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Blocked site data, a full quota or a private mode: the write is skipped.
  }
};

/**
 * Deletes the entry under `key`, if storage is there to delete it from.
 * @param {string | null | undefined} key
 */
export const removeJsonCache = (key) => {
  if (!key || typeof window === "undefined") return;
  try {
    window.localStorage?.removeItem(key);
  } catch {
    // Ignore a failed removal: deleteAccount calls this for each cache key
    // after the account is gone, and a throw would skip the rest of them and its
    // redirect home.
  }
};

/**
 * Deletes every account's entry under each of `prefixes`: each key that starts
 * with a prefix and its `:`, whatever scope follows. A removal that throws is
 * skipped and the rest go on, as are all of them when storage is not there.
 * @param {string[]} prefixes
 */
export const removeScopedCaches = (prefixes) => {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    if (!storage) return;
    const starts = prefixes.map((prefix) => `${prefix}:`);
    // Collected first: removing while walking the indexes shifts them.
    const keys = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && starts.some((start) => key.startsWith(start))) keys.push(key);
    }
    for (const key of keys) {
      try {
        storage.removeItem(key);
      } catch {
        // One key that cannot go must not keep the others.
      }
    }
  } catch {
    // Blocked site data: reading the property throws, and there is nothing to clear.
  }
};

/**
 * The value of cookie `name`, URI-decoded (raw when it does not decode), or ""
 * when it is not set. Only cookies without HttpOnly are visible here; the CSRF
 * cookie is one, the session cookie is not.
 * @param {string} name
 */
export const readCookie = (name) => {
  if (!name || typeof document === "undefined") return "";
  const key = `${name}=`;
  const pairs = document.cookie ? document.cookie.split(";") : [];
  for (const pair of pairs) {
    const trimmed = pair.trim();
    if (!trimmed.startsWith(key)) continue;
    try {
      return decodeURIComponent(trimmed.slice(key.length));
    } catch {
      return trimmed.slice(key.length);
    }
  }
  return "";
};
