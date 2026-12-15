# Pen-test hardening: a per-email login limit, http(s)-only links and a Permissions-Policy, design

Status: **applied** 2026-12-15, in #554 (`9b86b70`), #555 (`ea640bf`) and #556 (`cd83689`), all
merged; `main` is `cd83689`. Approved 2026-12-15 with the owner. The plan is
`docs/plans/2026-12-15-pen-test-hardening.md`, which lists every departure. Every file, line and
figure below was read on `2a6d521`, where CI and Deploy were green. Where the work found
otherwise, the text below is corrected: the header's feature list (section 3), and both items
under "Not checked when this was written" are now answered.

## Where this comes from

The owner asked for a penetration test of the app to improve its security. On 2026-12-14 a code
audit and 52 live checks were run against a local server only; the deployed site was not
touched. 46 checks passed: the security headers, CORS, CSRF, session fixation and revocation,
access to other users' rows, mass assignment, body limits, path traversal and the login timing.
The audit found nine things, ranked here by severity:

| #   | Severity   | Finding                                                                                                                                                                                                            |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Medium     | Login is limited per IP only (`authLimiter`, 25 per 10 minutes, `server/src/index.js:571`), so one email can be guessed at from many IPs without limit                                                             |
| 2   | Medium-low | Signup answers 409 "Account already exists.", which tells a caller whether an email has an account                                                                                                                 |
| 3   | Low        | The `sid` and `csrfToken` cookies have no `__Host-` prefix                                                                                                                                                         |
| 4   | Low        | A saved exercise's `videoUrl` and a MealDB recipe link are kept with any scheme and rendered as an `<a href>`, so a `javascript:` URL is stored (measured: the save answered 200 and the row held it) and rendered |
| 5   | Low        | No `Permissions-Policy` header                                                                                                                                                                                     |
| 6   | Info       | `tokenCipher.js` calls `createDecipheriv` without `authTagLength`                                                                                                                                                  |
| 7   | Info       | Raw session tokens are the Redis keys                                                                                                                                                                              |
| 8   | Info       | An unknown `/api` path answers with Express's default HTML 404                                                                                                                                                     |
| 9   | Info       | The password policy is a length of 8 and nothing else                                                                                                                                                              |

On #4: React 19 refuses to run a `javascript:` URL from an `href`, and the CSP's
`script-src 'self'` blocks inline script, so nothing ran in the measured case. The fix removes
the stored value rather than relying on those two.

## Owner's decisions

1. **Order:** fix by severity, through the house process: this spec and its plan, then one PR
   per fix.
2. **#1:** at most **10 failed logins per 15 minutes for one email**, whichever IP they come
   from. Successful logins are not counted.
3. **#2 is left to the owner.** Closing it means answering signup the same way for a new and an
   existing email, which needs email verification the app does not have.
4. **#3 is deferred to D4**, recorded below as a prerequisite.
5. **#6 to #9 are not in this effort.**

## What changes

### 1. A per-email login limit (#1)

A new limiter, `loginEmailLimiter`, built like the others in `index.js`:

- **Where:** `app.post("/api/auth/login", loginEmailLimiter)`, mounted after
  `requireCsrfToken`, beside `generateDailyLimiter` (`index.js:739`). So it counts only
  attempts that reach the route. A request without a CSRF token is refused before it is
  counted, so a forged cross-site post cannot spend a victim's allowance. The per-IP
  `authLimiter` stays where it is, before the CSRF check, and still counts every request.
- **Key:** the SHA-256 hex digest of the email normalised as the login route normalises it,
  `cleanText(email, 254).toLowerCase()` (`routes/authRoutes.js`). Case variants share one count,
  and the store never holds an email in plain text. When the body has no usable email the limiter
  is skipped (`skip`), and the route answers 400 as it does now.
- **Counting:** `skipSuccessfulRequests: true`, so a response under 400 takes its count back
  (the store's `decrement`, `services/platform/rateLimitStore.js:114`). A correct login never
  uses the allowance.
- **Store:** `rateLimitStore("login_email")`, so its keys are `rl:login_email:<digest>`.
- **Answer:** the same 429 body as `authLimiter`, "Too many sign-in attempts. Please try again
  later.", so a caller cannot tell which limit answered. `standardHeaders: false` and
  `legacyHeaders: false`: the remaining count is not sent. The handler adds one to
  `metrics.rateLimited` and logs `{ event: "rate_limited", scope: "login_email", method, path }`,
  without the email or its digest.
- **The same for every email.** The limit applies whether or not the email has an account, and
  the answer is the same, so it reveals nothing that signup's 409 does not already reveal.
- **Settings:** `LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS` (default `900000`) and
  `LOGIN_EMAIL_RATE_LIMIT_MAX` (default `10`), read with `toPositiveInt` like the rest. Each gets
  an entry in `NUMERIC_VARS` (`services/platform/envValidationService.js:26-38`, min `1000` and
  `1`), a line in `env.example`'s rate-limiting block (`:112-133`), and a row in the root
  `README.md`'s rate-limiting table (`:207-214`).

**The trade-off, accepted:** anyone who knows an email can lock its login for 15 minutes with 10
wrong passwords. The per-IP limit means one IP can do that to two emails per 10 minutes. This is
the usual price of a per-account limit, and the owner chose the limit knowing it. A signed-in
session is not affected, since the limit applies to login only.

**Tests,** in `server/src/__tests__/index.rateLimit.test.js`, which already starts a fresh app
per case with one limit lowered. `LOGIN_EMAIL_RATE_LIMIT_MAX` joins `LIMIT_KEYS`, and the cases
send a matching CSRF cookie and header, as `postGenerate` does:

- with the limit at 1, a second failed login for one email answers 429 with the sign-in body,
  even when sent from a second local address (`127.0.0.2`), which the per-IP limit would treat as
  another caller;
- the same email in different case shares the count;
- a different email is not limited;
- a successful login is not counted: an account created in the test, logged in twice
  successfully with the limit at 1, then once with a wrong password, is answered 401 rather than
  429;
- a limited login moves `metrics.rateLimited`, which the existing metrics case already covers
  for another limiter; one assertion is added to the first case instead of a new test.

### 2. http and https only, for the links the app renders (#4)

**Server.** A new exported helper beside `cleanText` in
`services/dashboard/dashboardDataBuildersService.js`:

- `cleanHttpUrl(value, maxLen)` returns `cleanText(value, maxLen)` when `new URL()` parses it
  with the protocol `http:` or `https:`, and `""` otherwise, including when `new URL()` throws.
- It replaces `cleanText` for `videoUrl` in `buildSavedExerciseEntry` (`:361`), and for
  `strSource` and `strYoutube` in `mapMealDbMeal` (`services/external/externalDataService.js:1265-1266`).
  A recipe whose URL is blanked is not added to `recipes`, which the existing `if (source)` and
  `if (youtube)` already do.
- `externalDataService.js` receives `cleanText` from `index.js` as a dependency, but imports
  `cleanHttpUrl` directly, as `routes/generateRoutes.js:8` imports `collapseWhitespace` from the
  same module. The helper is pure, so no test needs to swap it, and the route tests that build the
  service with their own dependencies need no change. The builders module imports only `crypto`,
  so this adds no cycle.
- A bad value is **blanked, not refused**: the save still answers 200, as it does for a
  too-long name. The client sends `videoUrl` only from `resolveMediaUrl`
  (`pages/dashboard/views/TipsView.jsx:329`), which makes a wger path absolute, so no save the
  app makes is changed.
- `imageUrl` is left as it is. An image URL does not run script, and the CSP's `img-src` limits
  where images load from.
- wger's video URLs are not cleaned on the server, because wger can send a root-relative path
  that only the client makes absolute.

**Client.** A new helper, `safeHref(url)`, in `client/src/pages/dashboard/lib/safeHref.js`. It
returns the URL when `new URL(url)` parses it as `http:` or `https:`, and `""` otherwise. All three
links are on the dashboard, so the helper belongs to that page. It guards the three links,
because rows saved before the fix, and responses cached before it, can still hold a bad URL:

- `views/PlansView.jsx:398-399`: the saved exercise's "Video" link renders only when
  `safeHref(item.videoUrl)` is not empty;
- `meal/MealDetailsModal.jsx:78-88`: the recipe list keeps only recipes with a safe URL, so
  "No recipe links available." shows when none is left;
- `tips/ExerciseDetailsModal.jsx:118-134`: the videos are filtered to those whose
  `safeHref(resolveMediaUrl(item.url))` is not empty before the first two are taken, so "No video
  links available for this exercise." shows when none is left.

**Tests:** the helper's own cases (http, https, `javascript:`, `data:`, a relative path, an
empty value, a value `new URL()` cannot parse, mixed-case schemes), a server test for
`cleanHttpUrl` with the same cases plus the length cut, a server case that a saved exercise with a
`javascript:` `videoUrl` is stored with `""`, a MealDB mapping case that drops a bad recipe, and one
case per component that an unsafe URL renders no link.

### 3. A Permissions-Policy header (#5)

A middleware in `index.js`, right after helmet, sets one header on every response:

```text
Permissions-Policy: camera=(), microphone=(), geolocation=(self), screen-wake-lock=(self), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=()
```

- The app uses two of these features: `navigator.geolocation` for the dashboard's weather and
  air quality, and `navigator.wakeLock` for in-gym mode. Both stay allowed for the app's own
  origin, `(self)`, and are refused to any frame. The rest are switched off.
- helmet 8 does not set this header, so it is a few lines of the app's own code. The value is a
  named constant in `index.js`, with a comment naming the two features it keeps.
- **Corrected:** `bluetooth=()` was dropped from the list in #556 (`941d8ac`). Chromium on Linux
  does not know the feature and logged "Error with Permissions-Policy header: Unrecognized
  feature: 'bluetooth'." in CI's E2E run, though Chromium on Windows accepted it. Left out, it
  keeps the browser's default, the app's own pages only. The header as shipped names nine
  features.

**Tests:** cases in `server/src/__tests__/index.securityHeaders.test.js` that the header is
sent, that `geolocation` and `screen-wake-lock` are `(self)`, and that `camera` and
`microphone` are `()`. One assertion in `e2e/deployable.spec.js`'s first test that the document
response carries the header, since the `deployable` project is the only one that sees headers
Express sets. The same run checks that the browser console has no "Unrecognized feature"
warning for the policy.

### 4. #3 deferred: `__Host-` cookie names, a D4 prerequisite

Without a domain of its own, the site is served at `*.onrender.com`. `onrender.com` is on the Public
Suffix List (in its private section, under "Render"; checked in the list's 2026-12-13
version), so no other Render app can set a cookie for this site's host. That is the attack a
`__Host-` prefix exists to stop, so the prefix adds little there.

**When D4 gives the app a custom domain**, the prefix starts to matter: any subdomain of that
domain could plant a `sid` or `csrfToken` cookie. Before D4 ships, the cookies become
`__Host-sid` and `__Host-csrfToken` in production (`Secure`, `Path=/`, no `Domain`, which they
already have). That changes `sessionService.js` (`setSessionCookie`, `setCsrfCookie`, the readers
and the clearing), the client's `CSRF_COOKIE_NAME` (`client/src/lib/constants.js:199`), and about
289 lines in 25 test and spec files that name the cookies. Every user is signed out once, at the
switch.

## PRs

In severity order, each branched from `origin/main`, test-first, and each followed by a report and
the owner's go-ahead:

| Task | PR                                                                  | Kind        |
| ---- | ------------------------------------------------------------------- | ----------- |
| 0    | This spec and its plan, with the `docs/README.md` entries           | docs        |
| 1    | The per-email login limit                                           | server      |
| 2    | http and https only links                                           | both        |
| 3    | The Permissions-Policy header                                       | server, E2E |
| 4    | Close-out: the plan's status, and #2 and #6-#9 listed for the owner | docs        |

Each runs `format:check`, `lint`, `knip`, `typecheck`, `build` and `npm test`, then
`test:coverage` with `--coverage.reporter=json-summary`, the server measured with `client/dist`
present. Tasks 2 and 3 also run the E2E suite. No coverage floor changes: this effort is fix PRs
only.

## Not checked when this was written

- Whether Chrome logs any feature in the policy as unrecognised. Task 3 checks it in the
  `deployable` run. **Answered:** yes, one. Chromium on Windows accepted all ten; Chromium on
  Linux, in CI, rejected `bluetooth`, which was then dropped (section 3).
- Whether `envValidationService.test.js` or another test lists every rate-limit variable and so
  needs the two new names. Task 1 runs the suite and finds out. **Answered:** no test lists them
  all; the suite passed unchanged. That file has rows for each newer limiter's variables, so
  #554 added four for the new ones.
