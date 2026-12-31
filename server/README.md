# AI Workout Server

The server is an Express API for AI Workout. It handles authentication, sessions, dashboard persistence, workout plan generation, external data lookups, request metrics, and health checks.

## Main Responsibilities

- User signup, login, logout, session lookup, and profile updates
- Cookie sessions, stored in Redis when it is configured and connects at startup, in
  memory otherwise
- CSRF protection for unsafe API methods
- Dashboard reads and writes for workouts, calories, goals, meals, progress metrics, plans, and saved exercises
- Postgres persistence through Prisma Client
- Rule-based workout plan generation (`services/planning/`), with Google Gemini, optionally, writing the coach notes
- Adaptive progression, exercise swaps, and Strava import (`services/integrations/`), live only with the `STRAVA_*` settings
- Cached integrations for air quality, exercise metadata, and meal search
- Health, readiness, metrics, logging, and optional Sentry error tracking
- Graceful shutdown on `SIGTERM`/`SIGINT`: stops accepting connections, drains, then
  releases the session store, Prisma, Postgres and the error tracker before exiting

## Project Layout

```text
server/
|-- scripts/                    # Migration runner, local Postgres, Strava webhook, db push guard
|-- db/postgres/                # Postgres SQL migrations
|-- prisma/schema.prisma        # Prisma model mapping for Postgres tables
|-- src/
|   |-- index.js                # Express app setup, wiring, and server boot
|   |-- corsPolicy.js           # CORS: the server's own origin, plus CLIENT_ORIGIN
|   |-- staticClient.js         # Serves client/dist from the same origin as the API
|   |-- shutdown.js             # Graceful shutdown sequence
|   |-- db/
|   |   |-- postgres.js         # Postgres pool and readiness probe
|   |   |-- prisma.js           # Prisma Client setup
|   |   `-- postgresMigrations.js # Transactional SQL migration runner
|   |-- middleware/             # Request context and text checks, security headers, rate limiters, errors
|   |-- routes/                 # API route registration
|   |-- repositories/           # All Prisma data access (see below)
|   `-- services/               # auth, dashboard, external, http, integrations, planning, platform
`-- package.json
```

### Data access

Every Postgres read and write goes through `src/repositories/`. Routes and services call
these; nothing else touches `prisma.*` directly.

| Module                             | Responsibility                                               |
| ---------------------------------- | ------------------------------------------------------------ |
| `userReadRepository.js`            | Loads a user with all dashboard collections                  |
| `userRepository.js`                | Profile, goals, password hash, calorie entries               |
| `workoutSessionRepository.js`      | Workout session writes, and links to a plan day              |
| `mealLogRepository.js`             | Meal log writes, day calorie totals, derived calorie entries |
| `progressMetricRepository.js`      | Progress metric writes                                       |
| `savedExerciseRepository.js`       | Saved exercise add/remove, with dedup                        |
| `generatedPlanRepository.js`       | Generated plan inserts, pruning past 200, swap rewrites      |
| `progressionDecisionRepository.js` | The answers to a week's progression, one row per lift        |
| `stravaConnectionRepository.js`    | A user's Strava connection, sync marks, the refresh lock     |
| `stravaImportRepository.js`        | Workouts imported from Strava, and the ones deleted here     |
| `dashboardCollectionRepository.js` | Paginated reads for all three collections                    |
| `userLookup.js`                    | UUID-or-legacy id resolution, for users — load-bearing       |
| `rowValues.js`                     | Shared date, Decimal and JSON conversions                    |
| `exerciseSetReads.js`              | Loads workouts' logged sets, up to a limit per read          |
| `uniqueIndexRetry.js`              | Runs a save again when a concurrent one took its id          |

Two conventions worth knowing before adding a write:

- **`upsert` is usually unavailable.** Uniqueness comes from _partial_ unique indexes
  (`where legacy_id is not null`), which `schema.prisma` cannot express, so Prisma has no
  constraint to target. The repositories do an explicit read-then-write.
- **Collection caps are applied on read.** `userReadRepository` limits each collection
  with `take:`; app workouts and imports are capped at 500 each, so imports never push
  app workouts out. Only generated plans are also pruned, to the newest 200 after each save;
  the paginated routes reach the other collections past their caps.

This replaced a MongoDB-shaped compatibility shim, retired in full — see
`docs/plans/2026-09-04-retiring-the-mongo-compat-shim.md`.

## Development

From the repository root:

```bash
npm run dev:server
```

Or from `server/`:

```bash
npm run dev
```

The API listens on `http://localhost:5000` by default.

## Scripts

```bash
npm run dev                           # Start with node --watch
npm run start                         # Start normally
npm run test                          # Run Vitest once
npm run test:watch                    # Run Vitest in watch mode
npm run test:coverage                 # Run with coverage and its floors -- what CI runs
npm run postgres:local:start          # Start workspace-local Postgres on 55432
npm run migrate:postgres              # Apply Postgres SQL migrations
npm run prisma:validate               # Validate the Prisma schema
npm run prisma:generate               # Generate Prisma Client
npm run prisma:studio                 # Open Prisma Studio
```

`npm run prisma:push` exists only to refuse: `prisma db push` would drop tables the Prisma
schema does not declare. Change the schema with a new SQL migration in `db/postgres/`.

## Environment Variables

Create `server/.env` from the template (`cp env.example server/.env` at the repository
root); the root README's environment table documents every variable. The ones that
matter most locally:

```env
PORT=5000
DATABASE_URL=postgresql://postgres:ai_workout_dev@127.0.0.1:55432/ai_workout
POSTGRES_STARTUP_REQUIRED=false
CLIENT_ORIGIN=http://localhost:5173
LOG_LEVEL=info
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
```

Optional Redis session storage:

```env
REDIS_URL=redis://localhost:6379
```

Or:

```env
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_USERNAME=default
REDIS_PASSWORD=
REDIS_TLS=false
```

Optional Postgres settings:

```env
POSTGRES_STARTUP_REQUIRED=false
POSTGRES_SSL=false
POSTGRES_SSL_REJECT_UNAUTHORIZED=true
```

The two `POSTGRES_SSL*` settings apply only when `DATABASE_URL` carries no `sslmode`.

Postgres is the active application database. Startup probes Postgres and `/api/ready` reports its status.

For local development with the workspace-owned Postgres cluster, which binds 55432 and
writes its own `DATABASE_URL` (with a generated password) into `server/.env`:

```bash
npm run postgres:local:start
npm run migrate:postgres
npm run prisma:generate
```

`docker compose up -d` at the repository root is the alternative: Postgres 18 on the same
port, matching the `DATABASE_URL` above. Use one or the other.

Third-party settings. Without `OPENAQ_API_KEY` the air-quality route takes its
upstream-outage path for good, answering 200 with `fallback: true` and no readings, so
the panel always shows air quality as unavailable. The rest are optional:

```env
OPENAQ_API_KEY=
WGER_API_TOKEN=
SENTRY_DSN=
SENTRY_TRACES_SAMPLE_RATE=0
SENTRY_ENVIRONMENT=development
SENTRY_RELEASE=
```

## API Groups

System:

- `GET /api/health`
- `GET /api/ready`
- `GET /api/metrics`
- `GET /api/csrf-token`

Auth and profile:

- `GET /api/auth/me`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `POST /api/auth/password` (re-verifies the current password)
- `DELETE /api/auth/me` (re-verifies the password, then deletes the account)
- `GET /api/profile`
- `POST /api/profile`

Dashboard:

- `GET /api/dashboard`
- `GET /api/dashboard/workout-sessions`
- `GET /api/dashboard/meal-logs`
- `GET /api/dashboard/progress-metrics`
- `POST /api/dashboard/workout-sessions`
- `POST /api/dashboard/workouts`
- `POST /api/dashboard/calories`
- `POST /api/dashboard/goals`
- `POST /api/dashboard/meal-logs`
- `POST /api/dashboard/progress-metrics`
- `POST /api/dashboard/saved-exercises`
- `DELETE /api/dashboard/saved-exercises/:id`
- `DELETE /api/dashboard/workouts/:id` (a Strava import, which stays deleted)
- `GET /api/dashboard/progression?today=` (the week's load for each lift of the newest plan)
- `PUT` and `DELETE /api/dashboard/progression/:weekStart/lifts/:liftKey` and
  `/api/dashboard/progression/:weekStart/week` (answers to the week's progression)
- `GET /api/dashboard/plans/:planId/swaps?exercise=&area=`, `POST` on the same path, and
  `POST /api/dashboard/plans/:planId/swaps/undo` (exercise swaps)

Strava, live only with the `STRAVA_*` settings:

- `GET /api/integrations/strava` (the connection's state), `DELETE` on the same path to disconnect
- `POST /api/integrations/strava/connect`, `GET /api/integrations/strava/callback`
- `POST /api/integrations/strava/sync`
- `GET` and `POST /webhooks/strava` (Strava's webhook, outside `/api` and its CSRF check)

Generation and external data:

- `POST /api/generate`
- `GET /api/air-quality/current`
- `GET /api/wger/meta`
- `GET /api/wger/exercises`
- `GET /api/wger/exercises/:id`
- `GET /api/mealdb/search`

## Plan Generation

`POST /api/generate` is **open to anonymous callers by design** — the anonymous quota is
enforced by the rate limiters mounted on the path in `index.js`. A signed-in caller gets
their plan persisted; an anonymous one gets the plan and nothing is written. A caller
whose session cookie cannot be read because the session store is down gets a 503, not the
anonymous quota.

**The plan is built by rules, not by the model**
(`docs/specs/2026-11-03-rule-based-plans-design.md`). `generatePlan`
(`services/planning/generatePlan.js`) turns the planner's answers, the health check and the
profile's age into a week of training, choosing from the curated library in
`services/planning/exerciseLibrary.js`. The health answers and the age shape that one plan
and are never saved. Gemini, when `GEMINI_API_KEY` is set, writes only the coach notes
(`NOTES_INSTRUCTION`, `services/planning/planPromptService.js`). The rule-written notes in
`services/planning/fallbackNotes.js` stand in when it cannot, and the safety lines follow
either.

`capabilitiesFor` (`services/planning/exerciseLibrary.js`) decides what equipment the
generator may use, and two of its branches are easy to break:

- **"Full gym access" is a shorthand, not a room.** It supplies every capability rather
  than being read as one label.
- **Anything whose environment is not `"commercial"` reads the home labels.** A typo in
  the environment silently changes which labels supply equipment.

The generator writes weekday headings and the route appends a `"Coach Notes:"` section
because `services/planning/planPayloadService.js` parses exactly those when a plan is
saved. `client/src/lib/plans.js` parses an older plan's text by the same rules, and
`client/src/lib/__tests__/planPayload.contract.test.js` holds the two equal. The saved
payload then carries the generator's prescriptions for each day (`withPrescriptions`).

## Sessions

Redis-backed when `REDIS_URL`, or `REDIS_HOST` **and** a valid `REDIS_PORT`, are set and
Redis connects at startup; in-memory otherwise. A host without a usable port counts as
_no_ configuration rather than a broken one, and a connection that fails at startup falls
back to memory and disconnects the client so it does not retry and log forever. The store
is chosen once, there.

**The two cookies differ deliberately.** `sid` is `HttpOnly` so script cannot read it;
the CSRF cookie is **not**, because the client has to read it to echo it back in a header
for the double-submit check to mean anything. `appendSetCookieHeader` accumulates rather
than overwrites — signup writes both on one response, and overwriting would silently drop
whichever went first. Remember-me is the presence or absence of `Max-Age` on `sid`.

**While Redis is the store, a failed session command is a 503, never a fallback to
memory.** `createSession`, `getSessionByToken` and `deleteSession` each run their Redis
command through `runSessionCommand`, which logs the failure and throws
`SessionStoreUnavailableError` (status 503), and `sessionErrorStatus` is how a route turns
it into that answer. So a sign-in during an outage gets a 503 and no cookie, rather than a
session written to memory that the next request, which reads only Redis, could not find.
`REDIS_COMMAND_TIMEOUT_MS` (1.5 s) bounds how long a command waits to reach the socket, so
that answer comes quickly. Once written, a command is no longer bounded by it, so
`runSessionCommand` gives each session command a 2 s deadline for its answer
(`REDIS_SESSION_REPLY_TIMEOUT_MS`).

## Security Notes

- Session cookies are `HttpOnly`, `SameSite=Lax`, and marked `Secure` in production.
- The server issues a `csrfToken` cookie and requires a matching `X-CSRF-Token` header for unsafe methods.
- Passwords are hashed with Argon2id. Rows predating that are pbkdf2, and a successful
  login rehashes them in place. A failed rehash is logged and the sign-in still succeeds —
  the upgrade must not cost a user their session over a write they did not ask for.
- **Login does not reveal whether an account exists.** A wrong password and an unknown
  address return the same status and body, and the unknown-address path still verifies
  against a dummy hash so the two take comparable time. Returning early there would make
  the login form an oracle for which addresses are registered.
- **Signup checks the shape of an email**, lower-cased, against zod's address pattern
  (`signupEmailSchema`), and answers its own message when it fails. Login does not, so an
  account made before the check still signs in. The address is at most 254 characters
  (`signupBodySchema`).
- Request logging redacts common sensitive fields by default.

## Operational Notes

- **Shutdown.** `SIGTERM`/`SIGINT` drains in-flight requests and closes every connection.
  `SHUTDOWN_TIMEOUT_MS` (default `10000`) forces exit if that stalls. Windows does not
  deliver POSIX signals to Node, so the sequence is injectable and unit-tested by direct
  call rather than by signalling a process.
- **Migrations are transactional.** Each file runs `begin`/SQL/`commit` on **one** checked-out
  connection. A failure rolls back and the file is not recorded, so a partial apply cannot
  be mistaken for a completed one.
- **Never run `prisma db push` against a real database.** It drops tables the schema does
  not declare. `schema_migrations` is declared as a model purely to protect it from that.
- **The upstream cache is shared only through Redis.** With `REDIS_URL` set it lives in
  Redis and survives a restart, which is what keeps the six-hour stale window through a
  spin-down. Without Redis, or while Redis is unreachable, it is a per-process map: each
  replica keeps its own and multiplies upstream load.
- **The air-quality AQI is the EPA NowCast, not the latest reading.**
  `GET /api/air-quality/current` makes at most five OpenAQ calls per uncached lookup: the
  PM2.5 stations within the radius, up to three stations' latest readings, then the
  chosen station's PM2.5 hourly means (`sensors/<id>/hours`, from sixteen hours before the
  current hour). `summary.aqiUs` scores `summary.pm25NowCast`, the EPA NowCast of the last twelve
  of those hours (`pm25NowCast` in `externalDataService.js`); `summary.pm25` is still the
  latest single reading. Hour 0 is the newest hour the station reported, used only if it
  ended within four hours, and two of the three newest hours must be present. Otherwise,
  or when the hourly call fails, `aqiUs` is `null` and the level "Unknown", and the rest
  of the answer still arrives: that one call degrades the score, not the route. The
  hourly call is cached under `OPENAQ_CACHE_TTL_SEC` like the other two, keyed by sensor
  and clock hour, so lookups near one station in the same hour share an entry; the
  four-hour limit is checked against the clock on every lookup, so a stale copy cannot
  outlive it.
- **The station is chosen, not taken first.** OpenAQ lists stations in id order and keeps
  ones that stopped reporting years ago. The route asks for PM2.5 stations only
  (`parameters_id: 2`) in one page of 1,000, OpenAQ's page maximum, and logs an
  `openaq_locations_truncated` warning, once per list fetched rather than per cached
  read, when `meta.found` says even that was cut short. `rankFreshPm25Stations` keeps the
  stations with a PM2.5 sensor whose `datetimeLast` is fresh and ranks them nearest first
  (OpenAQ's `distance`, else haversine; no position sorts last; ties go to the more
  recent report). The list is cached trimmed (`projectOpenAqStations`) to the nearest ten
  stations the route could read from the point asked for, and the fields it reads,
  because it is cached per requested point and ran to 383,705 bytes for Los Angeles whole
  (about 192 MB at the 500-entry cap). Filtering alone was not enough: with 206 of LA's
  287 stations fresh it still cached 139,519 bytes, about 70 MB at the cap, where an
  earlier estimate from 61 fresh had said 19.5 MB. Capped, an entry is about 6 KB
  whatever the hour, about 3 MB at the cap. Its `meta.returned` keeps the raw count, so
  the 404 still means OpenAQ sent no station, and a list sent with none fresh is the 200
  "Unknown". `/latest` and the hours, about 1 KB and 12 KB, are cached whole.
- **The PM2.5 reading must be fresh too, not just the station.** A station's
  `datetimeLast` covers all its sensors, so the route walks the ranked stations, asks
  `/latest` of at most three (five OpenAQ calls a lookup at most, inside the 60 a minute
  limit), and reads the first whose PM2.5 reading's own `datetime.utc` is within the four
  hours. A missing or unparseable time is stale. A failed `/latest` is a miss; if every
  one asked failed, the route answers as for an outage. With no fresh reading it answers
  200 "Unknown" without asking the hours, and its `location` names no station
  (`id: null`, `name: ""`) and echoes the coordinates asked for. An empty station list is
  still the 404 "No nearby air quality station found."
- **Every external route answers `200` on an upstream outage, not an error.** Air quality,
  all three wger routes and the mealdb search each return
  `fallback: true` with empty or null readings, so the panel degrades instead of failing.
  A thrown network error carries no status, defaults to 500, and takes the same path.
  Only a non-upstream status (a real 4xx) is returned as an error — so **a 200 from these
  routes is not proof the upstream is healthy.** `/api/wger/exercises` goes further and
  re-parses the query in its fallback, so the client's paging survives an outage instead
  of silently resetting to page one.
- **`/api/wger/exercises` implements the text search itself.** wger has none, so with a
  `q` the route asks upstream for a wider page (`limit * 4`, floored at 100, capped at
  200), filters on name, description, category and muscle names, then cuts back to the
  requested limit. `count` is the _filtered_ length in that case, not the upstream total —
  reporting the total would claim results that are not in the response.
- **`/api/wger/exercises/:id` asks twice.** wger returns nothing at all for an exercise
  with no translation in the requested language, so a first attempt with the language
  filter is followed by one without it, and only then a 404. Removing the retry turns a
  findable exercise into a not-found.
- **Absent upstream readings must be rejected before `Number()`.** `Number(null)` and
  `Number("")` are both `0`, so coercing first turns missing data into a measurement —
  this shipped twice as wrong health advice. See "External data: absent is not zero" in
  `CLAUDE.md`.

## Testing Notes

Server tests run against a real Postgres — there are no database mocks. Start one first,
or the suite fails with `Can't reach database server`, which is environmental, not a
regression:

```bash
npm run postgres:local:start -w server
npm run test -w server
```

The suite runs in its own database, the configured one with `_test` on its name, so a run
never touches your development data. `vitest.database.js` creates and migrates it before
the first test, and refuses a database server that is not local.

`vitest.config.js` sets `fileParallelism: false` deliberately. Suites share that database
and several call `prisma.appUser.deleteMany({})`, so running files in parallel let one
truncate rows another was mid-request on.
