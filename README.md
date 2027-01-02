# AI Workout

AI Workout is a full-stack fitness planning app. The client guides a user through profile setup, body visualization, workout plan generation, and dashboard views. The server provides authentication, dashboard persistence, rule-based workout plans with optional Gemini-written coach notes, Strava import, and cached integrations with fitness, meal and air-quality APIs. The dashboard's weather comes straight from Open-Meteo to the browser.

## Tech Stack

- React 19 and Vite for the frontend
- Express 5 for the API server
- Postgres with Prisma Client for user and dashboard data
- Sessions in Redis when it is configured and connects at startup, in memory otherwise
- A rule-based plan generator with a curated exercise library; Google Gemini, optionally, for the plans' coach notes
- Vitest for client and server tests

## Repository Layout

```text
.
|-- client/                   # React 19 + Vite app (npm workspace)
|   |-- vite.config.js        # dev and preview proxy, client test and coverage config
|   `-- src/
|       |-- main.jsx          # entry point
|       |-- App.jsx           # top-level routing and state
|       |-- app/              # the app shell: routing, error tracking, the hooks
|       |                     #   only App.jsx names, the planner setup modal, the
|       |                     #   error boundary, and the planner's CSS and images
|       |-- components/       # shared components: modal portal, offline hint, swap step
|       |-- hooks/            # shared hooks: scroll lock, close on Escape, focus trap,
|       |                     #   connection state, dashboard data, optimistic logs
|       |-- lib/              # shared plain modules: network, cache, events,
|       |                     #   constants, units, plans
|       |-- pages/            # one folder per route: auth, dashboard, home, workout (the
|       |                     #   in-gym session), workout-result; home also holds the
|       |                     #   preview walkthrough and physique silhouette, which only
|       |                     #   it uses
|       |-- styles/           # global CSS
|       `-- test/             # Vitest setup
|-- server/                   # Express 5 API (npm workspace)
|   |-- db/postgres/          # SQL migrations, applied in order
|   |-- prisma/               # Prisma schema
|   |-- scripts/              # local Postgres, migration runner, Strava webhook, db push guard
|   `-- src/
|       |-- index.js          # app bootstrap, with corsPolicy, shutdown, staticClient
|       |-- db/               # Postgres pool, Prisma client, migration runner
|       |-- middleware/       # request context and text checks, security headers, rate limiters, errors
|       |-- repositories/     # all Prisma data access
|       |-- routes/           # auth, dashboard, external APIs, generate, integrations, system
|       `-- services/         # auth, dashboard, external, http, integrations, planning, platform
|-- e2e/                      # Playwright suites: smoke, a11y, deployable, plan, session,
|                             #   offline, strava (against a fake Strava)
|-- mobile/                   # Capacitor Android shell that loads the live site
|-- scripts/                  # repo tooling and Claude Code hook targets
|-- security/                 # audit-ci allowlist, advisory reviews, gitleaks config
|-- docs/                     # deploy runbook, decision records, plans, specs
|-- .github/                  # CI and deploy workflows, Dependabot, PR template, CODEOWNERS
|-- .vscode/                  # hides generated output from the file tree
|-- .claude/settings.json     # Claude Code hook wiring and permission allowlist
|-- .githooks/                # pre-commit guard against committing agent scaffolding
|-- .mcp.json                 # MCP servers for Claude Code sessions
|-- CLAUDE.md                 # working notes and rules for Claude Code sessions
|-- Dockerfile                # production image: API plus client bundle
|-- docker-compose.yml        # local Postgres and Redis only
|-- render.yaml               # Render blueprint
|-- env.example               # template for server/.env
|-- eslint.config.js          # lint rules (defect classes, not style)
|-- .prettierrc.yaml          # formatting
|-- knip.jsonc                # unused files, exports and dependencies
|-- playwright.config.js      # E2E runner
|-- vitest.config.js          # tests for scripts/
`-- package.json              # npm workspaces and root scripts
```

Tests live in a `__tests__/` folder beside the code they cover.

Other root dotfiles (`.gitignore`, `.gitattributes`, `.npmrc`, `.nvmrc`, `.dockerignore`,
`.prettierignore`, `.git-blame-ignore-revs`) stay at the root because that is where git,
npm, nvm, Docker, Prettier and GitHub look for them.

## Android app

`mobile/` is a Capacitor shell that loads the live site on Android. Inside it, the
dashboard's Summary shows the last 7 days of steps, heart rate and sleep from Health
Connect. The readings stay on the phone, and a browser never shows the card.

It is not an npm workspace. Building it needs Node 24 and Android Studio 2026.1.4 or later
with SDK 37:

```bash
cd mobile
npm ci
npm run sync
npm run open
```

## Prerequisites

- Node.js `^22.22.2 || ^24.15.0 || >=26` (see `.nvmrc`; development is on Node 24). Node 25 is not supported: vitest 5 and jsdom 30 both reject it, and `.npmrc` sets `engine-strict`, so `npm ci` fails on it
- npm
- Postgres running locally, or use the workspace-owned local Postgres helper
- Optional: Redis for persistent sessions across server restarts
- Optional: a Gemini API key for the plans' coach notes (without one, the rules write them)

## Getting Started

Install dependencies from the repository root:

```bash
npm install
```

Create `server/.env` from the template, start a local Postgres, apply the migrations and
run the app:

```bash
cp env.example server/.env
npm run postgres:local:start -w server   # or: docker compose up -d (see below)
npm -w server run migrate:postgres       # a new database starts empty
npm run dev
```

There are two ways to run Postgres locally. Both bind **55432**, so use one or the other:

- **`npm run postgres:local:start -w server`** starts a workspace-owned Postgres from a
  local install (it prefers 18, then 17, then 16) and writes its own `DATABASE_URL`, with
  a generated password, into `server/.env`.
- **`docker compose up -d`** starts Postgres 18 in a container. The `DATABASE_URL` in
  `env.example` already matches it.

Plans are built by the app's own rules, so everything works without a `GEMINI_API_KEY`; with
one in `server/.env`, Gemini writes each plan's coach notes.

The client runs on `http://localhost:5173` and proxies `/api` requests to the server on `http://localhost:5000`.

### Local dependencies with Docker

`docker-compose.yml` brings up Postgres and Redis only. The app is deliberately not containerised, so Vite and `node --watch` keep running natively.

```bash
docker compose up -d               # Postgres 18 on 55432, Redis 8 on 6379
npm -w server run migrate:postgres # the container starts empty
```

`server/.env` needs the `DATABASE_URL` from `env.example`:

```text
DATABASE_URL=postgresql://postgres:ai_workout_dev@127.0.0.1:55432/ai_workout
```

Compose and `npm run postgres:local:start -w server` both bind **55432** and are therefore mutually exclusive — use one or the other, not both.

Compose keeps its data in the `postgres18-data` volume. A volume left over from before the
move to Postgres 18 (`postgres-data`) holds files the 18 server cannot read, so it is not
reused. Remove it with `docker volume rm ai-workout_postgres-data` if you no longer need it.

Redis is opt-in: without `REDIS_URL` the server keeps sessions, rate limit counters and the external response cache in memory, so starting the container alone changes nothing. To use it, set `REDIS_URL=redis://127.0.0.1:6379`.

## Root Scripts

```bash
npm run dev            # Run client and server together
npm run dev:client     # Run only the Vite client
npm run dev:server     # Run only the Express server (node --watch)
npm run build          # Build the client
npm run start          # Start the server
npm test               # Scripts, client and server tests
npm run test:scripts   # Tests for scripts/ only
npm run test:coverage  # Client and server tests with coverage floors -- what CI runs
npm run test:e2e       # Playwright E2E and accessibility suites (build first)
npm run test:e2e:ui    # The same in Playwright's UI mode
npm run lint           # ESLint across the repository
npm run lint:fix       # ESLint with fixes applied
npm run format         # Prettier --write
npm run format:check   # Prettier check -- what CI runs
npm run knip           # Unused files, exports and dependencies
npm run typecheck      # tsc over each workspace's source and tests, through JSDoc
```

Workspace scripts are listed in the [client](client/README.md) and
[server](server/README.md) READMEs.

## Environment Variables

A complete template lives in [`env.example`](env.example). Copy it to `server/.env` and fill
in the values that matter for your setup. The server validates this environment at startup and
reports every problem at once, rather than failing on the first one it happens to hit.

Common server variables:

| Variable                                                                    | Purpose                                                                                  | Default                                                     |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `PORT`                                                                      | API server port                                                                          | `5000`                                                      |
| `APP_COMMIT`                                                                | The commit this build is, reported by `/api/health` and `/api/ready`                     | unset; the Docker image sets it                             |
| `DATABASE_URL` / `POSTGRES_URL`                                             | Postgres connection string                                                               | unset                                                       |
| `POSTGRES_STARTUP_REQUIRED`                                                 | Fail startup if Postgres is unavailable                                                  | `true` in production, otherwise `false`                     |
| `POSTGRES_SSL`                                                              | Enable TLS — **only when `DATABASE_URL` carries no `sslmode`**, which otherwise wins     | `false`                                                     |
| `POSTGRES_SSL_REJECT_UNAUTHORIZED`                                          | Reject untrusted TLS certificates; same precedence caveat as `POSTGRES_SSL`              | `true`                                                      |
| `CLIENT_ORIGIN` / `CLIENT_ORIGINS`                                          | Allowed CORS origins, comma-separated, besides the server's own (loopback only in dev)   | own origin in production; loopback origins only, outside it |
| `CLIENT_DIST_PATH`                                                          | Where the built client is; set it only when the bundle is not at `client/dist`           | `client/dist` beside the server                             |
| `GEMINI_API_KEY`                                                            | Lets Gemini write the coach notes; without it the rules write them                       | unset                                                       |
| `ANON_GENERATE_RATE_LIMIT_MAX`                                              | Plan generations allowed per IP without signing in                                       | `3`                                                         |
| `ANON_GENERATE_RATE_LIMIT_WINDOW_MS`                                        | Window for the anonymous generation quota                                                | `86400000` (24h)                                            |
| `GEMINI_MODEL`                                                              | Gemini model for the coach notes                                                         | `gemini-3.5-flash-lite`                                     |
| `GEMINI_MAX_OUTPUT_TOKENS`                                                  | Token cap on the notes Gemini writes                                                     | `1024`                                                      |
| `GEMINI_TIMEOUT_MS`                                                         | Deadline for the notes call; past it the rule-written notes stand in                     | `8000`                                                      |
| `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`                                  | The Strava API app; with the key below, enables Strava import. Set all three or none     | unset                                                       |
| `STRAVA_TOKEN_KEY`                                                          | 32 random bytes in base64, sealing Strava's tokens at rest                               | unset                                                       |
| `STRAVA_WEBHOOK_VERIFY_TOKEN`, `STRAVA_WEBHOOK_SUBSCRIPTION_ID`             | Strava's webhook; without them the catch-up sync still runs                              | unset                                                       |
| `STRAVA_BASE_URL`                                                           | Tests only: the E2E fake Strava. Refused in production                                   | unset                                                       |
| `REDIS_URL`                                                                 | Redis URL backing sessions, rate limit counters and the external cache                   | unset                                                       |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_TLS` | Socket-style Redis config (takes precedence over `REDIS_URL`)                            | unset                                                       |
| `REDIS_CONNECT_TIMEOUT_MS`                                                  | How long startup waits for Redis before falling back to memory                           | `10000`                                                     |
| `REDIS_STARTUP_REQUIRED`                                                    | Fail startup when Redis is configured but unreachable, instead of falling back to memory | `false`                                                     |
| `SHUTDOWN_TIMEOUT_MS`                                                       | Grace period for draining requests and closing connections on SIGTERM/SIGINT             | `10000`                                                     |
| `SENTRY_DSN`                                                                | Enables Sentry error tracking                                                            | unset                                                       |
| `SENTRY_ENVIRONMENT`                                                        | Environment tag sent to Sentry                                                           | `NODE_ENV`, else `development`                              |
| `SENTRY_RELEASE`                                                            | Release tag sent to Sentry                                                               | unset                                                       |
| `SENTRY_TRACES_SAMPLE_RATE`                                                 | Sentry trace sampling, clamped to 0–1                                                    | `0`                                                         |
| `SENTRY_SHUTDOWN_TIMEOUT_MS`                                                | How long shutdown waits for Sentry to flush                                              | `2000`                                                      |
| `VITE_SENTRY_DSN`                                                           | Browser Sentry DSN, read by the client **build** and by the server's CSP                 | unset                                                       |
| `LOG_LEVEL`                                                                 | Pino log level                                                                           | `info`                                                      |
| `LOG_REDACT_PATHS`                                                          | Extra comma-separated log paths to redact, on top of the defaults                        | unset                                                       |
| `METRICS_TOKEN`                                                             | Guards `/api/metrics` via `x-metrics-token`; unset, it is closed in production           | unset                                                       |

Rate limiting. Each bucket is separate; a request can be counted by more than one.

| Variable                                                                        | Purpose                                                                                                                                                                                                                                    | Default                   |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| `API_RATE_LIMIT_WINDOW_MS` / `API_RATE_LIMIT_MAX`                               | Global limit on everything under `/api`                                                                                                                                                                                                    | `900000` (15m) / `300`    |
| `AUTH_RATE_LIMIT_WINDOW_MS` / `AUTH_RATE_LIMIT_MAX`                             | Limit on signup and login                                                                                                                                                                                                                  | `600000` (10m) / `25`     |
| `LOGIN_EMAIL_RATE_LIMIT_WINDOW_MS` / `LOGIN_EMAIL_RATE_LIMIT_MAX`               | Failed logins for one email, from any IP; successful logins are not counted. Answered like the signup and login limit, so it does not reveal whether an account exists                                                                     | `900000` (15m) / `10`     |
| `SIGNUP_EXISTING_RATE_LIMIT_WINDOW_MS` / `SIGNUP_EXISTING_RATE_LIMIT_MAX`       | Sign-ups from one IP answered "Account already exists."; other sign-up answers are not counted. Bounds how many emails one address can check for an account, and is answered like the signup and login limit                               | `3600000` (1h) / `5`      |
| `CREDENTIAL_RATE_LIMIT_WINDOW_MS` / `CREDENTIAL_RATE_LIMIT_MAX`                 | Limit on `POST /api/auth/password` and `DELETE /api/auth/me` (a signed-in caller re-verifying their own password); shared between the two, and does not apply to `GET /api/auth/me`                                                        | `600000` (10m) / `10`     |
| `CREDENTIAL_ACCOUNT_RATE_LIMIT_WINDOW_MS` / `CREDENTIAL_ACCOUNT_RATE_LIMIT_MAX` | Wrong passwords on those two routes for one account, from any IP; a change that succeeds, or a new password the policy refuses, is not counted. Shared between the two routes                                                              | `900000` (15m) / `10`     |
| `GENERATE_RATE_LIMIT_WINDOW_MS` / `GENERATE_RATE_LIMIT_MAX`                     | Limit on `/api/generate` for everyone                                                                                                                                                                                                      | `600000` (10m) / `20`     |
| `GENERATE_DAILY_LIMIT`                                                          | Gemini-written coach notes per 24 hours across all callers together, which bounds the Gemini bill. Counts every `POST /api/generate` past the CSRF check, failed ones included; past it, plans still generate, with the rule-written notes | `200`                     |
| `WRITE_ACCOUNT_RATE_LIMIT_WINDOW_MS` / `WRITE_ACCOUNT_RATE_LIMIT_MAX`           | Saves that add a row (a workout, a calorie entry, a meal, a metric or a saved exercise) for one account, from any IP; a save the route refuses is not counted. Bounds how much one account can store                                       | `86400000` (24h) / `200`  |
| `WRITE_IP_RATE_LIMIT_WINDOW_MS` / `WRITE_IP_RATE_LIMIT_MAX`                     | The same saves from one IP, for any account, so fresh sign-ups cannot escape the account limit                                                                                                                                             | `86400000` (24h) / `1000` |
| `UPSTREAM_IP_RATE_LIMIT_WINDOW_MS` / `UPSTREAM_IP_RATE_LIMIT_MAX`               | Signed-in requests from one IP to the routes that call an outside service (air quality, wger and TheMealDB), whose quotas the whole app shares. Those routes need a session                                                                | `3600000` (1h) / `60`     |
| `SPA_RATE_LIMIT_WINDOW_MS` / `SPA_RATE_LIMIT_MAX`                               | Limit on page requests the SPA fallback answers with `index.html`; built assets are not counted. Keep it above the `/api` limit, which every page load also uses                                                                           | `900000` (15m) / `600`    |

Password hashing. These are Argon2id cost parameters — raising them makes login slower
and more expensive to attack.

| Variable             | Purpose                | Default |
| -------------------- | ---------------------- | ------- |
| `ARGON2_TIME_COST`   | Iterations             | `3`     |
| `ARGON2_MEMORY_COST` | Memory in KiB          | `19456` |
| `ARGON2_PARALLELISM` | Parallel lanes         | `1`     |
| `ARGON2_HASH_LENGTH` | Output length in bytes | `32`    |

Dashboard pagination and external-API behaviour.

| Variable                             | Purpose                                                                                                | Default      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------ |
| `DASHBOARD_COLLECTION_DEFAULT_LIMIT` | Page size when a request does not ask for one                                                          | `50`         |
| `DASHBOARD_COLLECTION_MAX_LIMIT`     | Largest page size a request may ask for                                                                | `200`        |
| `EXTERNAL_API_RETRIES`               | Retry attempts per upstream call                                                                       | `2`          |
| `EXTERNAL_API_RETRY_BASE_DELAY_MS`   | Base backoff between retries                                                                           | `250`        |
| `EXTERNAL_CACHE_MAX_ENTRIES`         | Entries held in the in-memory fallback cache; with `REDIS_URL` set the cache is bounded by TTL instead | `500`        |
| `EXTERNAL_CACHE_STALE_TTL_SEC`       | How long a stale entry may still be served                                                             | `21600` (6h) |
| `OPENAQ_CACHE_TTL_SEC`               | Fresh-cache window for air quality, for each of its OpenAQ calls                                       | `180`        |
| `WGER_CACHE_TTL_SEC`                 | Fresh-cache window for exercise data                                                                   | `900`        |
| `MEALDB_CACHE_TTL_SEC`               | Fresh-cache window for meal search                                                                     | `900`        |

`NODE_ENV` is read directly rather than configured: `production` enables HSTS, `Secure`
cookies and `trust proxy`, and makes Postgres required at startup. `VITEST` is set by the
test runner and suppresses the automatic `startServer()` call.

The upstream cache lives in Redis when `REDIS_URL` is set, so replicas share it and it
survives a restart. Without Redis it is **per process and in memory**: each replica keeps
its own and multiplies upstream load accordingly.

External API variables:

| Variable                | Purpose                                                        | Default      |
| ----------------------- | -------------------------------------------------------------- | ------------ |
| `OPENAQ_BASE_URL`       | Air quality API base URL                                       | OpenAQ v3    |
| `OPENAQ_API_KEY`        | OpenAQ key; without it air quality always reads as unavailable | unset        |
| `WGER_BASE_URL`         | Exercise API base URL                                          | wger API     |
| `WGER_API_TOKEN`        | Optional wger token                                            | unset        |
| `WGER_DEFAULT_LANGUAGE` | wger language ID                                               | `2`          |
| `MEALDB_BASE_URL`       | Meal search API base URL                                       | TheMealDB v1 |

## API Overview

The server exposes:

- System: `GET /api/health`, `GET /api/ready`, `GET /api/metrics`, `GET /api/csrf-token`
- Auth/profile: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password`, `DELETE /api/auth/me`, `GET/POST /api/profile`
- Dashboard: `GET /api/dashboard`, `GET /api/dashboard/workout-sessions`, `GET /api/dashboard/meal-logs`, `GET /api/dashboard/progress-metrics`, `GET /api/dashboard/progression?today=` (the week's load for each lift of the newest plan)
- Dashboard writes: workout sessions, workout aliases, calories, goals, meal logs, progress metrics, and saved exercises under `/api/dashboard`; answers to the week's progression with `PUT` and `DELETE` on `/api/dashboard/progression/:weekStart/lifts/:liftKey` and `/api/dashboard/progression/:weekStart/week`. Workout, meal and calorie writes take an optional client `id`, and a repeat with the same `id` updates that entry instead of adding one
- Plan swaps: `GET /api/dashboard/plans/:planId/swaps?exercise=&area=` (an exercise's alternatives under the plan's rules), `POST` on the same path to swap it, and `POST /api/dashboard/plans/:planId/swaps/undo`
- Strava, live only with the `STRAVA_*` settings: `GET` and `DELETE /api/integrations/strava`, `POST /api/integrations/strava/connect`, `GET /api/integrations/strava/callback`, `POST /api/integrations/strava/sync`, `DELETE /api/dashboard/workouts/:id` (an import, which stays deleted), and Strava's webhook at `GET`/`POST /webhooks/strava`, outside `/api`
- Generation: `POST /api/generate`
- External data: air quality, wger exercise data, and MealDB meal search under `/api`

Unsafe API methods require a CSRF token. The frontend obtains it from `/api/csrf-token`, stores the cookie, and sends it in the `X-CSRF-Token` header.

## Testing

Run all tests:

```bash
npm test
```

Run one workspace:

```bash
npm run test -w client
npm run test -w server
```

Both suites run in a new order every time and print the seed they used. To replay a
failure, add `-- --sequence.seed=N`.

The server tests need a running Postgres; without one, about a hundred of them fail
with `Can't reach database server`, which is environmental, not a regression. They run
in their own databases, the configured one with `_test_1` to `_test_4` on its name, so a
run never touches your development data.

Before calling a change ready, run what CI runs. `npm test` measures no coverage, and
both workspaces enforce coverage floors:

```bash
npm run test:coverage
npm run test:scripts
npm run test:plans      # the plan quality gate, which `npm test` leaves out
npm run lint && npm run format:check && npm run knip && npm run typecheck
```

The E2E and accessibility suites run the client and server together against the built
bundle; see [`e2e/README.md`](e2e/README.md):

```bash
npm -w client run build
npm run test:e2e
```

Run the Postgres migration after setting `DATABASE_URL` or `POSTGRES_URL`:

```bash
npm run migrate:postgres -w server
```

Generate or validate the Prisma client/schema:

```bash
npm run prisma:generate -w server
npm run prisma:validate -w server
```

## Deployment

**The client and the API must be served from one origin.** This is a constraint,
not a preference, and deploying the bundle to a static host separate from the API
does not work:

- every request the client makes to this server is a relative path — each `/api/...`
  call in `client/src` is a literal, with no base-URL constant — so a bundle served
  from another host sends `/api/auth/me` to that host, and CORS is never reached
  (only the weather goes elsewhere, straight to Open-Meteo)
- both the session and CSRF cookies are `SameSite=Lax`, so even with an absolute
  URL the session would not be attached to a cross-site request

The `/api` proxy that makes development work lives in `client/vite.config.js` and
covers the dev server and `vite preview` only. Nothing proxies in production.

The server therefore serves `client/dist` itself, so one process is the whole
deployable. Set `CLIENT_DIST_PATH` only if the bundle is not at `client/dist`.
If the build is missing the server logs `client_bundle_missing` and serves the
API alone, which is what `npm run dev:server` does every day.

### Container

`Dockerfile` builds one image containing the API and the bundle. It is
deliberately platform-agnostic — `docker-compose.yml` is for local Postgres and
Redis and does not build it.

```bash
docker build -t ai-workout .
docker run --rm -p 5000:5000 --env-file server/.env ai-workout
```

### Release order

**Run migrations before starting the new code, not after.**
`002_password_changed_at.sql` adds a column `userReadRepository` selects on
every user read, so a server started against an unmigrated database fails every
authenticated request, not only the new routes:

```bash
npm run migrate:postgres -w server   # release step, before the cutover
```

The image does not run migrations itself, so that ordering stays explicit.

### Free deployment: Render + Neon + Upstash

Three services, none needing a card. They are split because **Render's own free
database and cache are both unusable here** — its free Postgres expires after 30
days, and its free Key Value loses data on restart, which would empty the
session store and sign every user out.

| Layer    | Service            | Free terms                           |
| -------- | ------------------ | ------------------------------------ |
| App      | Render web service | Docker, 512 MB, 750 h/month          |
| Postgres | Neon               | scale-to-zero at 5 min, ~570 ms wake |
| Redis    | Upstash            | 256 MB, 500k commands/month          |

512 MB is enough: argon2id is configured at 19 MiB per hash.

**Setup, in order:**

1. **Neon** — create a project, copy the **pooled** connection string, and append
   `?sslmode=verify-full`. The `sslmode` because the Prisma adapter takes no
   separate `ssl` option, so TLS has to ride the URL; `verify-full` rather than
   `require` because `pg` resolves them identically today but warns that its
   next major weakens `require` to skip certificate verification.

   Pooled works because nothing here asks the connection for a startup parameter
   PgBouncer refuses. That is deliberate: the session timezone is set by the
   database (`003_utc_timezone.sql`) rather than per connection. An earlier
   version passed `options=-c timezone=UTC`, which PgBouncer rejects outright —
   it tracks only `client_encoding`, `datestyle`, `timezone` and
   `standard_conforming_strings` and errors on anything else. **Do not add
   startup options to this URL**; a pooled endpoint will refuse the connection
   rather than ignore them.

2. **Upstash** — create a Redis database and copy the `rediss://` URL, which is
   already TLS.
3. **Render** — New → Blueprint, point it at this repo. `render.yaml` declares
   the service; Render will prompt for each secret it marks `sync: false`, and a
   comment beside each one in `render.yaml` says what it is for and whether it is
   required.
   `CLIENT_ORIGIN` can stay unset: the server allows its own origin. A browser
   sends an `Origin` header on every same-origin write, and Chromium on the
   bundle's `crossorigin` script and stylesheet loads, and the CORS check passes
   each one whose `Origin` matches the request's own scheme and `Host`. Set it only
   if something in front of the service rewrites the `Host` header. Any own origin
   passes in production, where Render routes by `Host`; outside production only a
   loopback one does, so a page that rebinds its own name to a developer's
   127.0.0.1 (DNS rebinding) cannot pass as same-origin.
4. **GitHub** — create an environment named `production`, limit its deployment
   branches to `main`, and add three environment secrets to it:
   `PRODUCTION_DATABASE_URL` (the same Neon URL), `RENDER_DEPLOY_HOOK_URL` (Render →
   the service → Settings → Deploy Hook) and `RENDER_SERVICE_URL`.

**Deploys are triggered by CI, not by pushing.** `render.yaml` sets
`autoDeployTrigger: "off"` and `.github/workflows/deploy.yml` applies migrations
first, then calls the deploy hook for the commit CI passed, then waits for the _new_ instance to report
ready on `/api/ready` — Render keeps the old one answering until the new one
passes its health check, so a bare ready proves nothing. That ordering is
the point — see the release-order note above. Automatic deploys stay off until the
repository variable `AUTO_DEPLOY` is set to `true`; until then the run after each
green CI is skipped, and the first deploy is started by hand (see
[`docs/deploy-runbook.md`](docs/deploy-runbook.md), Step 5).

**Two behaviours worth expecting rather than debugging:**

- **The first request after 15 minutes idle takes 30–60 seconds.** Free instances
  spin down. Neon adds ~570 ms on top, waking from its own idle.
- **If a deploy fails its health check, check `REDIS_URL` first.** A configured
  but unreachable Redis makes the app fall back to in-memory sessions, and
  `/api/ready` then reports `not_ready` permanently by design. The process is
  up; it is telling you sessions would not survive a spin-down.

### What production needs

| Setting                          | Why                                                                                                                                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV=production`            | Enables the env preflight and the production defaults                                                                                                                                               |
| `DATABASE_URL`                   | Required. Add `?sslmode=verify-full` for TLS — the Prisma adapter takes no separate `ssl` option, so it has to ride the URL                                                                         |
| `CLIENT_ORIGIN`                  | Optional: the server's own origin is always allowed; list others only if a proxy rewrites `Host`                                                                                                    |
| `REDIS_URL`                      | Without it sessions, rate limit counters and the external cache are in-memory: a restart signs everyone out, resets every quota, and drops the cache stale window                                   |
| `GEMINI_API_KEY`                 | Without it the rules write every plan's coach notes, and plans are built as usual                                                                                                                   |
| `OPENAQ_API_KEY`                 | Without it air quality always reads as unavailable. The route answers 200 with `fallback: true`, so the browser sees no error; the server logs an `openaq_api_key_missing` warning for each request |
| `SENTRY_DSN` / `VITE_SENTRY_DSN` | Server and browser error reporting. Unset, production errors reach only the host's logs                                                                                                             |
| `METRICS_TOKEN`                  | Opens `/api/metrics` to callers who send it; unset, the endpoint stays closed in production                                                                                                         |
| `POSTGRES_STARTUP_REQUIRED`      | Defaults to true in production; leave it                                                                                                                                                            |

Probes: `/api/health` is liveness and touches no dependency; `/api/ready`
reports Postgres and Redis and is the one a load balancer should gate traffic
on.

## More Docs

- [Deploy runbook](docs/deploy-runbook.md) — step-by-step first deployment on the
  free tier, and what to check when it goes wrong
- [Client README](client/README.md)
- [Server README](server/README.md)
- [Migrations README](server/db/postgres/README.md) — the schema, and the two things
  about it that will bite you
- [E2E README](e2e/README.md) — the browser suites, and how to run them
- [Scripts README](scripts/README.md) — repo tooling and Claude Code hook targets
- [Security README](security/README.md) — how audit findings are accepted and expire
- [Docs index](docs/README.md) — the runbook, decision records, plans and specs
- [`CLAUDE.md`](CLAUDE.md) — the rules Claude Code sessions work by; the reasoning
  behind the non-obvious ones is in the [decision records](docs/adr/README.md)
