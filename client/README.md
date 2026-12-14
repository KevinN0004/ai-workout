# AI Workout Client

The client is a React 19 + Vite application for the AI Workout user experience. It includes the profile onboarding flow, responsive dashboard, workout plan UI, meal and exercise discovery views, and client-side API helpers.

## Main Features

- Multi-step home flow for profile capture, body visualization, workout setup, and preview
- Authentication screens for login and signup
- Dashboard routes for summary, workout logs, goals, weekly plans, meal prep, exercise guides, and settings
- The planner setup modal, and the generated plan's page (`/plan`) with PDF export. The
  planner's last step is a four-question health check: a yes keeps the plan at a pace where
  you can talk and adds a note to check with a health professional, and the answers are sent
  with the request but never saved
- Workout logging set by set, with progress records (estimated one-rep maxes) and the
  week's adaptive progression for each lift of the newest plan
- The in-gym session (`/workout`): a plan day or a blank workout logged set by set with a
  rest timer, kept on the device while it is open
- Exercise swaps on a plan day, under the rules the plan was built with
- Offline use: the app shell is cached by a service worker, and workout, meal and calorie
  entries made offline are kept on the device and sent when the connection is back
- Strava connect, sync and disconnect in Settings, when the server has the `STRAVA_*` settings
- CSRF-aware API helper for authenticated writes
- Local caching for dashboard, weather, and air-quality data

## Project Layout

```text
client/
|-- index.html
|-- vite.config.js
|-- src/
|   |-- main.jsx                # Entry point
|   |-- App.jsx                 # Top-level routing and app state
|   |-- app/                    # The app shell: routing, error tracking, the hooks
|   |                           #   only App.jsx names, the planner setup modal, the
|   |                           #   error boundary, and the planner's CSS and images
|   |-- components/             # Shared UI components
|   |-- hooks/                  # Shared hooks
|   |-- lib/                    # Shared plain modules: constants, cache, network,
|   |                           #   events, units, plans
|   |-- pages/                  # One folder per route, with its own parts
|   |-- styles/                 # Global CSS: base.css, in the lowest cascade layer,
|   |                           #   so every page's rules beat it
|   `-- test/                   # Vitest setup
`-- package.json
```

## Development

From the repository root:

```bash
npm run dev:client
```

Or from `client/`:

```bash
npm run dev
```

The app serves on `http://localhost:5173`. Vite proxies `/api` to `http://localhost:5000`, so run the server too for authenticated and generated-plan workflows.

## Scripts

```bash
npm run dev        # Start Vite
npm run build      # Build production assets
npm run preview    # Preview the production build
npm run test          # Run Vitest once
npm run test:watch    # Run Vitest in watch mode
npm run test:coverage # Run with coverage and its floors -- what CI runs
```

## Routing

Routing is handled in `src/App.jsx` with browser history state rather than a router package.

- `/` - Home onboarding flow
- `/auth` - Login and signup
- `/plan` - Generated workout plan result view
- `/workout` - The in-gym session kept on this device; with none open it goes to the Logs
- `/dashboard` - Dashboard summary
- `/dashboard/workouts` - Workout and activity logs
- `/dashboard/calories` - Calorie and goal tracking
- `/dashboard/plans` - Weekly plan view
- `/dashboard/meal` - Meal planning and logs
- `/dashboard/tips` - Exercise guide recommendations
- `/dashboard/settings` - User settings
- `/dashboard/home` - Dashboard home view

Every dashboard view except the summary is `React.lazy`-loaded and ships as its own
chunk. Adding a view means adding it to `DASH_VIEW_TO_ROUTE` in `DashboardPage.jsx` and
to `DASHBOARD_ROUTE_VIEW_MAP` in `lib/constants.js` — the first maps view to URL, the
second maps URL back to view.

## API Access

Use `src/app/hooks/useApiClient.js` for unsafe requests. It ensures the CSRF cookie exists and sends `X-CSRF-Token` with `POST`, `PUT`, `PATCH`, and `DELETE` requests.

`apiFetch` has a deadline of its own: 15 s, or the caller's `timeoutMs` (40 s for plan generation, 5 s for logout), and a request past it rejects with "Request timed out. Please try again." Both it and the dashboard's reads go through `src/lib/network.js`'s `fetchWithTimeout`.

## Bundle Notes

The main chunk sits close under Vite's 500 kB warning: `npm run build` prints its size,
as `dist/assets/index-*.js`, and today the build emits no warning. It was ~407 kB until
React 19, which alone added the difference. Two things keep it under:

- **`jspdf` is imported dynamically**, inside the export handler in `lib/events.js`.
  It is ~399 kB on its own and most sessions never export a PDF. Turning that back into
  a static import would push the main chunk far past the threshold and undo the split
  silently, since the build would still succeed.
- **Dashboard views are `React.lazy`-loaded**, so each is fetched on first visit.

If `npm run build` starts warning about chunks over 500 kB, check first whether
something was pulled back onto the eager path; if nothing was, the margin ran out.

## Testing Notes

Tests use Vitest, jsdom, and Testing Library. The setup file is `src/test/setup.js`.

**Mocking a module the app constructs with `new`.** `lib/__tests__/events.test.js` mocks `jspdf`,
which `events.js` loads on demand and calls as `new jsPDF(...)`. `vi.fn()` returns an
arrow function, and arrows are not constructable — so a factory of the shape
`vi.mock("jspdf", () => ({ jsPDF: vi.fn(...) }))` throws _"is not a constructor"_ before
the spy is ever reached. What you see is the spy reporting **zero calls**, which reads
exactly like the mock not being applied. Export a function expression that delegates to
the spy instead:

```js
const jsPDF = vi.fn(() => pdfDoc);
vi.mock("jspdf", () => ({
  jsPDF: function jsPDFMock(...args) {
    return jsPDF(...args);
  }
}));
```

`pages/home/components/physique/geometry.js` guards its HMR block on `import.meta.hot?.data`, not
on `import.meta.hot`. That is deliberate and load-bearing for tests: under vitest
`import.meta.hot` is truthy while its data bag is undefined, so the unguarded version
threw on import and made the module — and everything importing it — impossible to test.
Simplifying that guard back would silently disable about 20 tests.

Run only client tests from the repo root:

```bash
npm run test -w client
```

Coverage is `npm run test:coverage -w client`, measured against a ratchet in
`vite.config.js` whose floors sit just below the last measurement. Raise them when
coverage rises; never lower them. Judge where a test is worth writing by whether the
code _computes_ anything, not by its file suffix: several `*View.jsx` components carry
real derivation, and decision record [0012](../docs/adr/0012-coverage-gaps.md) records
which files' remaining uncovered branches are unreachable rather than untested.

## Requests and Sign-out

`app/hooks/useApiClient.js` wraps every call. Two defaults there are invisible when
they work and expensive when they do not:

- `credentials` defaults to `"include"`. Without it the session cookie is not sent and
  every request is anonymous.
- The method is upper-cased before the safe-method check, so a lowercase `"post"` still
  gets a CSRF token rather than being treated as a read and sent unprotected.

A state-changing request whose CSRF token cannot be obtained **throws instead of being
sent**, so the failure surfaces as a message rather than an unexplained 403.

`onLogout` in `lib/events.js` clears local state inside a `try`/`catch`, and the order
matters. The button is wired straight to the handler with nothing catching it, so when
the request was awaited bare, a rejection skipped every clear and left the previous
account's dashboard on screen. Both a dead network and `apiFetch` refusing to send
without a CSRF token reach that path. The session cookie is HttpOnly and cannot be
cleared from here, so a failed request may leave the server session alive — clearing
what we can is deliberate. When it does, or the server answers anything but OK, App says
so with a notice (`AppNotice`) that stays until it is dismissed or someone signs in.

## Logging an Entry

Workout, calorie and meal submissions go through the optimistic queue; goals, progress
metrics and saved exercises write directly. The difference shows in when the form is
cleared: the optimistic handlers clear immediately because the queue owns the failure,
the direct ones only once the write has landed.

**Empty is not zero.** A workout's `duration`, `sets`, `reps` and `intensityRpe`, and a
meal's macros, are written as `field ? Number(field) : null` so an unfilled field stays
null. A zero-minute session would drag the weekly totals down and a zero-calorie meal
the daily average. `submitCalories` is the exception — `Number(calories || 0)` makes an
empty field `0` — so the three do not agree.

## Saving a Log Entry

`hooks/useOptimisticLogs.js` shows a new log entry on the dashboard straight away
and **holds the request back for `OPTIMISTIC_UNDO_WINDOW_MS` (4.5s)** before sending it.
The window is a delay, not a compensation: an undo inside it means the write never
happens, rather than being reversed afterwards. Shortening that timer to zero would make
undo silently useless while every test about the entry appearing still passed — there is
one asserting the request is not called before the window closes.

If the save fails, the optimistic entry is **removed** rather than left on screen. An
entry that stays would look saved and would not be. Undo is refused once the request is
in flight (`operation.committing`), because calling it off at that point would leave the
dashboard disagreeing with the server.

A send's answer, success or failure, does not replace a later entry's Undo toast while
that entry's window is open; a failure still shows as the dashboard's error line.

`clearOptimisticOperations` cancels the queued requests as well as clearing the entries;
that is what stops a write queued before a sign-out firing against the next account.

## Generated Plan Parsing

`lib/plans.js` reads a generated plan through `readPlan`: from the structure the server
saved with it (`payload`), or, for a plan saved without one, from its text. The text parse
follows the server's rules (`planPayloadService.js`), and
`lib/__tests__/planPayload.contract.test.js` holds the two to identical output on real
captured answers. Three things to know:

- **Weekday headings are matched with `startsWith`**, so markdown emphasis defeats them.
  `**Monday - Push**`, `## Monday` and `- Monday` are all invisible, and the week
  collapses into a single "Your plan" section instead of failing visibly.
- **A plan with no weekday headings reads differently in the two views.** `readPlan`
  gives one "Your plan" day, so the Plans view still renders; `extractLatestPlanByWeekday`
  maps days by weekday and that day has none, so it returns `{}` and the dashboard's
  today panel is empty for the same plan. A test asserts both halves together so the
  asymmetry cannot be half-fixed.
- **Every day the plan lists has lines, rest days included,** so having lines does not
  make a day a training day. `isRestDay` reads a day's opening main entry instead: the
  text after its "Main lifts:" heading, or its first line without one. It is a rest day
  when that starts with "Rest", "Full Rest", "Active Recovery" or "Optional", or when the
  day has no lines. A search of the whole day for "rest" would fail, because training days
  rest between sets. On the eight captured answers this gives each plan exactly the
  training days its profile asked for, which the tests check. The meal plan and the Plans
  view both use it.

**Logging a workout against a plan day** works only for the newest plan, only for a
training day, and only when the plan was saved with its structure (`savedPlanDays`): a
session's `planDayIndex` points into those days, never into a text parse. The Plans
view's day details fill the Log workout form with `buildPlanDayPrefill`
(`pages/dashboard/lib/planUtils.js`) and the link (`planId`, `planDayIndex`). Every other
way of opening that form spreads `NO_PLAN_LINK` into it, so a link left by an unsent
plan-day log never reaches an ordinary workout. An ordinary workout leaves the link out of
its body altogether: the server accepts an absent `planId` and refuses a null one.

**Planned versus done** is `buildPlanWeek` (`pages/dashboard/lib/planWeek.js`): this week,
Monday to Sunday, of the newest plan's training days. A day is done when a workout linked
to it is dated this week, or when a workout with no link is dated on it; a workout linked
to an older plan completes nothing. Training days before the plan was saved are
`unplanned`, so a plan saved on Thursday never shows Monday as missed. The summary lists
the planned days with their states.

**A target weight is absent until the user saves one.** The goals form is filled with a
blank target, not 160, because the server leaves a blank target unset: filled with a
default, saving only the calories would save the default as the target too.

## Exercise Recommendations

`pages/dashboard/tips/recommendationUtils.js` ranks exercises for the Tips view by
adding up matches — category focus `+5`, available equipment `+3`, today's planned
muscles `+2`, and so on — and subtracting `7` (`14` for a lower back) for each reported
injury the exercise conflicts with.

**That subtraction is a ranking penalty, not an exclusion.** An exercise matching the
focus, the equipment, the goal wording and today's muscles banks 12 points, so a single
`-7` still leaves it at 5 — above a safe exercise that matches almost nothing. A
movement someone has been told to avoid can therefore still appear, ranked lower.
Excluding one outright needs a filter, not a bigger penalty.

Two details that are not obvious from reading the file:

- Injury names, goal keywords and plan-line keywords match as **whole words**
  (`pages/dashboard/lib/wordMatch.js`), with the plurals and compounds each rule accepts
  listed, so "hip" is not found in "relationship" nor "run" in "crunches". `lower back`
  is tried before `back`, and a flagged lower back covers the back, so a lower-back note
  is one flag. That flag costs **14**, not 7: when the two rules overlapped, its conflicts were
  penalised twice, and the rankings a lower-back visitor saw are kept by stating the
  number instead. Once the lower back is flagged, any further back mention adds no
  flag, so "lower back and upper back", or the planner's "Lower back" beside a "back
  pain" note, still costs 14. An injury the lower back does not cover, such as a knee,
  is still flagged.

  The exercise side is still a substring match on purpose: "squat" must find "Back
  Squat" and "Squats" in wger's names.

- `getExerciseImage` picks the entry flagged `isMain` that has a url, then falls back to
  `images[0]` — positionally, not to the first entry that has a url. An `images[0]`
  carrying no url yields the placeholder even when a later image would have served.
