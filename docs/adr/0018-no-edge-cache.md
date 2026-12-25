# 0018. No edge cache in front of the outside-service routes

Accepted. Decided by the owner on 2026-12-25 for roadmap spike D4 and its gate G5.

## Decision

The app puts no cache of its own at an edge in front of the weather, air-quality, wger and
MealDB routes, and takes no custom domain for one. The spike ended after reading the code
and timing the live site. No proxy was set up, so there is no cached figure to compare with.

## Why

- **The four routes are no longer public.** Each needs a session and counts against a limit
  of 60 requests an hour per address. A shared cache answers without either check.
- **Every `/api` answer is `Cache-Control: no-store`**, so that account data does not stay in
  a browser after sign-out. An edge would have to be told to ignore it for these routes.
- **It needs a custom domain and a Cloudflare account.** The domain costs money, and the
  deploy was built to cost none.
- **It brings work with it.** The session and CSRF cookies would first become `__Host-`
  cookies (`docs/specs/2026-12-15-pen-test-hardening-design.md`, item 4), which signs everyone
  out once. A second proxy adds a hop, so `trust proxy` and the per-address limits would
  need measuring again.
- **The slowest thing measured is the cold start**, and a cache of four route families
  leaves sign-in and every account request waiting on it.

## Measured on 2026-12-25

The live site, from one machine. Render already serves it through Cloudflare
(`server: cloudflare`), and every response timed here, the hashed bundle among them, was
`cf-cache-status: DYNAMIC`, so none came from an edge cache.

| Request                                         | First    | Median of 5 |
| ----------------------------------------------- | -------- | ----------- |
| `/api/health` on a sleeping instance (1 sample) | 32.3 s   | n/a         |
| `/api/health`, awake                            | 181 ms   | 117 ms      |
| `/`                                             | 73 ms    | 82 ms       |
| The main bundle                                 | 97 ms    | 106 ms      |
| `/api/air-quality/current`                      | 1,335 ms | 259 ms      |
| `/api/wger/exercises?limit=20`                  | 1,455 ms | 247 ms      |
| `/api/mealdb/search?q=chicken`                  | 773 ms   | 215 ms      |
| `/api/weather/current` and `/recommendation`    | refused  | refused     |

Both weather routes answered 429 on every try: Open-Meteo refused the server with "Daily API
request limit exceeded" while it answered the same request from the measuring machine. An
edge cache keyed on a location would not lift that limit for a location it does not hold.

## When to look again

If the app takes a custom domain for another reason, or if these routes become public
again. The `__Host-` cookie rename belongs to the custom domain, not to this decision.
