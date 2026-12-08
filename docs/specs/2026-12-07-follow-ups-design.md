# The loose ends' follow-ups, design

Status: **applied** 2026-12-08, in #515 to #518; main is `0a9deee`. Decided 2026-12-07
with the owner. The plan is `docs/plans/2026-12-07-follow-ups.md`, which lists every departure.
Every file, line and figure below was read on `56ca3df`, where CI and Deploy were green. Where
the work found otherwise, the text below is corrected: an abort during the body read (section
2), the negative control (section 3), and the one deletion the compare cannot see (section 4).
Both items under "Not checked when this was written" are now checked.

## Where this comes from

The loose-ends plan (`docs/plans/2026-12-04-loose-ends.md`) closed with a list of follow-ups
for the owner, under "Found while it ran". The owner chose three groups from it.

## Owner's decisions

1. **Three groups are in scope:**
   - the four raw JSON reads that can put the parser's text on screen;
   - the CSS that theme overrides in the summary, calories and plans views;
   - the test and validator tidy-ups.
2. **The four reads keep their own message for a refusal.** Only an unreadable 2xx changes: it
   shows the read's own message in place of the parser's text. Not chosen: passing refusals
   through `readJson` as #510's sites do. That would show the server's message, such as
   "Exercise search unavailable.", on an upstream outage, the commonest failure.
3. **The Meal and Tips views' sheets are left out.** Theme also has `.meal-view` and
   `.tips-view` rules of the same shape (about ten selectors). They are listed as follow-ups,
   so the plan stays the size chosen.

## What changes

### 1. Test and validator tidy-ups (no app change)

- **Two inline sign-ups:** `stravaSync.integration.test.js:106-124`, in `beforeEach`, and
  `stravaWebhook.integration.test.js:108-126`, in `connectedUser`, write out the sign-up that
  `server/src/__tests__/signUp.js` holds. Each calls `signUp(agent, EMAIL, PROFILE)`, with its
  Jo Vance profile as a `PROFILE` constant, as the ten files in #509 do. A `getCsrf` import
  stays only where something else still calls it.
- **`getValidationMessage` is removed.** Nothing in production calls it:
  - `index.js` imports it (`:27`) only to re-export it in `__testables` (`:993`), and no test
    reads that re-export;
  - the tests import it from `apiSchemaService.js`.

  With it go `BODY_INVALID` (`apiSchemaService.js:308-309`) and `getSchemaValidationMessage`'s
  third parameter, `emptyMessage` (`requestValidationService.js:32`): no caller is left that
  passes either. The builder keeps its guard for an error with no issue, which reads
  "Invalid request.".

- **The tests that called it** (`requestValidationService.test.js:139-156`) call
  `getSchemaValidationMessage` instead, keeping each case: the index in `sets.0.reps`, the
  "request" label, and the 240-character cut. The "Invalid request body." case goes with the
  message. Every 400 a route sends reads as now: `validateBody` never used that wording,
  because a failed parse always has an issue.

### 2. The four reads (a visible change, on an unreadable 2xx only)

| Read             | Where                        | Its message                                 |
| ---------------- | ---------------------------- | ------------------------------------------- |
| Filter options   | `TipsView.jsx:116-120`       | "Couldn't load filter options."             |
| Exercises        | `TipsView.jsx:170-177`       | "Couldn't load exercises right now."        |
| Meal suggestions | `useMealDbSearch.js:62-69`   | "Couldn't load meal suggestions right now." |
| Recipe search    | `useMealDbSearch.js:133-140` | "Couldn't load recipes right now."          |

Each throws its message on a refusal, then reads a 2xx with a bare `await res.json()`. Each
catch shows `err.message`, so an HTML page from a proxy puts "Unexpected token '<' ..." on
screen. Each keeps its `if (!res.ok) throw new Error(<its message>)`, and the read becomes
`await readJson(res, <the same message>)`.

- **Refusals read exactly as now.** `readJson`'s own refusal check never fires, because the
  line before it has already thrown.
- **The cast stays `Wire<…>`,** so the invariant "every JSON read in the client is cast"
  still checks each read, now as a `readJson(` call.
- **Aborts and the `cancelled` checks are untouched,** but in the three reads that abort (the
  exercises, the suggestions and the recipe search) an abort that lands while `readJson` reads the body arrives as `readJson`'s plain `Error`, not an
  `AbortError`. Each of their cleanups sets `cancelled` before it aborts, so the load is still
  dropped, and each of their catch comments says so. The filter-options read has no
  `AbortController`.

Each read gains a test for the unreadable 2xx, written first, and the change is
mutation-checked.

### 3. SummaryView's CSS (no visible change)

`SummaryView.css` is imported eagerly, ahead of `theme.css`. Theme's "Cards" rule
(`theme.css:155-174`) sets `border` and `background` on `.dashboard-page .overview-card`,
`.summary-list-row` and `.hub-card`. That ties in specificity with SummaryView's own rules, so
today SummaryView's lose on stylesheet order alone. Three changes:

- **The tied declarations go:**
  - `.overview-card`'s `border` and `background` (`:64-65`);
  - `.summary-list-row`'s `background` (`:96`);
  - `.hub-card`'s `background` (`:181`).

  This removes the dependence on order. If the summary is ever loaded lazily, theme's look
  stays rather than the old frosted one returning.

- **The range button's `border`** (`:266`) carries a colour that theme's `border-color`
  (`theme.css:235`) always overrides. It becomes `border-width: 1px; border-style: solid`,
  the part that shows.
- **The weather and air-quality badge rules** (`:199-221`) have identical bodies, and become
  one selector list.

**The proof** is #511's capture tool and states, compared against `main` before the change,
and it must come back identical. A negative control on `main` shows that the compare would
notice if the tied declarations mattered: with those declarations appended to the end of
`theme.css`, after its Cards rule, the capture changes. On `main`, the control found 1169
differences across 19 dashboard captures. This read "with SummaryView's sheet moved after theme"; the plan and the run
appended the declarations instead, which is equivalent for these elements.

### 4. CaloriesView and PlansView CSS (no visible change)

Both sheets load in their view's lazy chunk, after `theme.css`. A theme rule overrides one of
their declarations only by being more specific: theme's `.dashboard-page .goal-view …` and
`.dashboard-page .plans-view …` rules each have one class more. Both views render only inside
the signed-in `.dashboard-page`, at `DashboardPage.jsx:430` and `:458`, through
`renderActiveDashboardView`.

- **CaloriesView.css**, against `theme.css:260-272`:
  - `.chart-line`'s `stroke` and `filter` (`:79`, `:81`) go;
  - `.chart-line-alt`'s `stroke` and `filter` (`:85-86`) go, and the empty rule with them;
  - `.chart-labels`' `color` (`:93`) goes.

  Theme's narrow-screen and reduced-motion block (`theme.css:474-477`) sets `filter: none` on
  both lines, and its top-level rules set a shadow, so CaloriesView's filter never shows.
  `.chart-card`'s `border` and `background` (`:54-55`) **stay**: they tie theme's Cards rule
  and win on order, because this sheet loads later.

- **PlansView.css**, against `theme.css:275-288`:
  - the `color` of `.hub-card-hint` (`:82`), `.meal-day-type` (`:115`) and `.hub-list`
    (`:126`) goes;
  - the `color` of `.tips-week-list li` (`:137`) goes, and the empty rule with it;
  - `.meal-track-pill`'s and `.tips-status-pill`'s `color` and `background` (`:89-90`,
    `:102-103`) go;
  - each pill's `border` (`:88`, `:101`) becomes `border-width: 1px; border-style: solid`.

The list above is from a first read. The task scans each sheet against theme as #511 did, and
checks each candidate by hand. A declaration that shows anywhere stays, and is reported.

**The proof** is a capture compare against `main`, of the Calories view with both charts drawn
and the Plans view with a plan, saved exercises, a meals week and a tips week. A build search
backs it: each deleted declaration is searched for as Lightning CSS writes it.

The scan found exactly the list above. Two things the compare needed that this did not say: the
chart shadow shows only with motion on, so a desktop capture with motion on was added; and
`.chart-line`'s `stroke: #ffffff` equals theme's `#fff`, so the compare cannot see that deletion,
and only the build search covers it. The Calories view's second chart is workouts per day.

## How it ships

One PR per item, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                           | Risk                |
| --- | ------------------------------ | ------------------- |
| 0   | This spec and its plan         | none                |
| 1   | Test and validator tidy-ups    | none, pinned        |
| 2   | The four reads                 | an unreadable 2xx   |
| 3   | SummaryView's CSS              | none, by screenshot |
| 4   | CaloriesView and PlansView CSS | none, by screenshot |
| 5   | Close-out                      | none                |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PRs 1 and 2 measure exact coverage slack before and after, and PR 2, which changes
behaviour, is mutation-checked. No floor line changes.

## Not checked when this was written

- That each CSS candidate is overridden in every state. The scan reads text; PRs 3 and 4's
  compares are the proof. **Checked:** #517's and #518's compares against `main` came back
  identical, at every state and width; #518's also printed 13 pixels of noise on a home-page
  capture these sheets do not reach.
- That the capture tool can draw the Plans view's hub cards from stubbed answers. #511
  extended it for the summary only. **Checked:** it can. #518's `dash-plans-hub` state draws
  them from stubbed answers, with all six hub elements section 4 names present at desktop,
  tablet and phone: `.hub-card-hint`, `.meal-day-type`, `.hub-list`, `.tips-week-list li`,
  `.meal-track-pill` and `.tips-status-pill`.
