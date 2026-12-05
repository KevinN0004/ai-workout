# The loose ends of the clean-up, design

Status: **applied** 2026-12-05, in #505 to #511; main is `ee6d90a`. Decided 2026-12-04 with the
owner. The plan is `docs/plans/2026-12-04-loose-ends.md`, which lists every departure. Every
file, line and figure below was read on `589d458`, where CI and Deploy were green. Where the
work found otherwise, the text below is corrected: the wger query answer and
`getValidationMessage` (section 2), and the weather, air-quality and Strava disconnect reads
(section 4). Section 5 read "ten
selectors" for the fifteen it lists.

## Where this comes from

A pass over the repository after the clean-up (`docs/plans/2026-12-01-repo-cleanup.md`) found
it clean: gates green, no stray branches, docs paths current, hooks wired. What was left is the
clean-up plan's own "Found while it ran" list and three security items on GitHub.

## Owner's decisions

1. **The security items, as recommended. Done 2026-12-04, before this spec was written.**
   - Dependabot PR #497 (terser 5.51.4) merged as `589d458`, which fixed alert #9.
   - CodeQL #11 to #14 were dismissed as "won't fix", with the reason recorded for #2 to #8.
     They are the same `js/sensitive-get-query` finding on the latitude and longitude echoed in
     the weather and air-quality fallback answers, raised again when `9e693cc` (D1 phase 4) moved
     those lines.
   - Dependabot alert #8 (minimatch, dev-only) stays open, like #4: both are fixed only in
     11.0.8, a major bump inside `workbox-build`'s glob and `eslint-plugin-import-x`.
2. **Every follow-up is in scope**, in four groups: docs and tooling, copies of one rule that
   change nothing, the load cap, and the two behaviour calls. Not chosen: the first two groups
   only.
3. **The load cap reads 2204.6 lb.** Not chosen: deriving the text but rounding down to keep
   "2204 lb", which still understates the cap the input allows.
4. **A 2xx whose body is not JSON shows the request's own fallback message.** Not chosen:
   folding the hand-written reads into `requestJson` as it is, which carries on with `{}`.
5. **The SummaryView colours the theme overrides are deleted**, as the AQI colours were. Not
   chosen: removing the theme's overrides so the older frosted styles show.

## What changes

### 1. Docs and tooling (no app change)

- `docs/adr/0008-knip-and-dead-code.md:21-22` says the Fresh Clone Setup checklist "runs" the
  three hook scripts. It runs `scrub-junk-files.cjs` and `skill-router.mjs`, and checks the
  helper directly rather than through `run-claude-helper.cjs`, on purpose. The sentence says so.
- `scripts/skill-router.mjs` prints nothing for a task's hand-back. It reaches the hook as a
  prompt, and its text often holds "fail" or "error". It comes in two forms: a background task's
  carries the `<task-notification>` tag, and a subagent's report opens with
  `[Subagent hand-back]`. A person's prompt carries neither.
- The code-review rule's `"pre-merge"` becomes `"pre-merge review"`, so "pre-merge checks are
  red" no longer routes to code review.
- The router's message gains one line: if no skill by that name is available, carry on without
  it. The skills it names live outside the repository, so a fresh clone can lack them.
- Each change has a row in `scripts/__tests__/skill-router.test.mjs`.

### 2. Copies of one rule (no visible change)

- The measurement system to `{ heightUnit, weightUnit }` mapping is written three times:
  `preferredUnits` in `client/src/app/units.js:78-81`, `unitsFor` in
  `client/src/pages/dashboard/settings/SettingsEditForm.jsx:13-16`, and inline in
  `client/src/pages/dashboard/views/SettingsView.jsx:83-89`. `units.js` exports one
  `unitsForSystem(system)`, `preferredUnits` is built on it, and the other two call it.
- `SetPanel.jsx:11`'s `LOAD_STEP_TEXT` restates `LOAD_STEP` in `workoutSession.js:77`.
  `workoutSession.js` exports the step, and `SetPanel` builds its label from it and the
  system's weight unit. The labels read exactly as now: "2.5 kg" and "5 lb".
- `validateBody` and `getValidationMessage` in `server/src/services/http/apiSchemaService.js:313-345`
  repeat the work of `validateSchemaInput` and `getSchemaValidationMessage` in
  `requestValidationService.js`. They are built on that pair, keeping every 400 body
  byte-identical: "Invalid request body." when no issue is readable, the issue's path or
  "request", and the 240-character cut. Tests pin each wording before the change.
  `getValidationMessage` stays exported. `index.js:993` re-exports it in `__testables`, though
  no test reads that re-export; the tests import it from `apiSchemaService.js` (corrected; the
  plan leaves removing it to the owner).
  One difference is real: the pair drops every falsy path part (`filter(Boolean)`), so a body
  issue at `sets.0.reps` would read `sets.reps`. The shared builder keeps a `0` and drops only
  an empty string. One query answer changes. The one array in a query schema, wger's
  `queryMultiValueSchema`, reports an empty entry at the entry itself (zod 4 gives
  `["muscle", 0]`), and the old `filter(Boolean)` dropped that index. So the 400 for a
  hand-written URL that repeats `muscle`, `category` or `equipment` with an empty first entry
  now reads `muscle.0: …` in place of `muscle: …`; an empty later entry already named its
  index. The app's Tips page sends single values only.
  The owner accepted this on 2026-12-04. Tests pin the new answers.
- Ten server integration tests each define the same `signUp(agent, email)`, which posts one of
  six profiles and returns a fresh CSRF token. One helper beside `server/src/__tests__/csrf.js`
  takes the profile as an argument, and each test passes the one it used.

### 3. The load cap (one visible change)

`exerciseSets.js:230` writes the cap as text, "2204 lb" or "1000 kg", and `ExerciseCard.jsx:125`
as the input's `max`, 2204.6 or 1000. Both come from `fromLoadKg(MAX_LOAD_KG, system)`, the
function the app already shows loads with. The message then reads "Load is from 0 to 2204.6 lb"
in pounds and is unchanged in kilograms. A load of 2204.6 lb is 999.99 kg, inside the API's
cap.

### 4. One JSON read (a visible change, on an unreadable 2xx only)

Fourteen reads, eleven in `client/src/app/events.js` and three in
`client/src/app/hooks/useDashboardData.js`, read a refusal with `.catch(() => ({}))` but a 2xx
with a bare `await res.json()`. When a 2xx body is not JSON, an HTML page from a proxy for
example, the parser's error reaches the visitor as is ("Unexpected token '<' ..."), because each
catch shows `err.message || <fallback>`. `requestJson` in `client/src/app/network.js:75`, used by
swaps, Strava and progression, does the reverse and carries on with `{}`.

Two helpers in `network.js`: `throwIfRefused(response, fallback)` throws the server's `error`
or `fallback` on a refusal, and `readJson(response, fallback)` does that and then parses a 2xx,
throwing `fallback` when it cannot. `requestJson` uses `readJson`, and so do twelve of the
fourteen sites, each passing the fallback it already throws for a refusal, so every refusal
reads as now. For generate that is "Something went wrong." and for sign-up "Unable to create
account.", which differ from what their catch shows for other failures. The password change,
the account delete and the Strava disconnect read no 2xx body; they use `throwIfRefused`
alone. The weather and air-quality loaders keep the kind "lookup". With no earlier reading,
their card shows the error's message, so it now reads "Unable to load weather recommendation."
or "Unable to load air quality." in place of the parser's text. The existing "not json" tests
are all refusals, and keep passing unchanged; each site gains a test for the unreadable 2xx.

### 5. The SummaryView colours (no visible change)

The weather badge's gradient in `client/src/pages/dashboard/views/SummaryView.css:216`, and the
other SummaryView colour declarations that the "Summary view" section of `theme.css` (from line 207) always overrides, are deleted. A scan matching each SummaryView selector and colour property
against theme's `.dashboard-page .summary-view` rules finds 19, on fifteen selectors: the eyebrow,
the overview card title and value, the progress label, bar and fill, the weather and air-quality
badges, the hub list, the forecast row, the range toggle's buttons and active button, and the
three chart lines. The clean-up's estimate of 14 was a count by eye. The scan reads the CSS
text, so a theme rule inside a media query or a state could look unconditional; any declaration
that shows anywhere stays, and is reported. The proof is a screenshot compare, using
`capture.mjs`, of the summary states with the weather and air-quality answers stubbed, the
range toggle on each range, and the chart drawn, against `main` before the change.

## How it ships

One PR per item, through the house process. One implementer works at a time and commits but
never pushes. A spec review and then a quality review follow, then the controller pushes,
opens the PR and reports. Each PR merges only on the owner's word.

| PR  | Item                               | Risk                |
| --- | ---------------------------------- | ------------------- |
| 0   | This spec and its plan             | none                |
| 1   | Docs and tooling                   | none                |
| 2   | The unit mapping and the load step | none                |
| 3   | The load cap                       | one message         |
| 4   | The body validators                | none, pinned        |
| 5   | One `signUp` helper                | tests only          |
| 6   | One JSON read                      | an unreadable 2xx   |
| 7   | The SummaryView colours            | none, by screenshot |
| 8   | Close-out                          | none                |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PRs 2, 3, 4 and 6 measure exact coverage slack before and after, and PRs 3 and 6, which change
behaviour, are mutation-checked. No floor line changes.

## Not checked when this was written, and since checked

- That each of the 19 declarations is overridden in every state: the scan reads text, and PR 7's
  screenshot compare is the proof. **Checked in #511:** 61 captures across desktop, tablet and
  phone, among them both ranges with the weather and air-quality answers stubbed and the chart
  drawn, compare identical to `main` in pixels, computed styles and boxes. A hand check of each
  overriding theme rule (top level, same element and state, one class more specific, rendered
  wherever SummaryView's rule is) covers the states not captured: the indoor badge text, the
  target-weight bar, and hover or focus, which neither side styles.
- That the hook sees each hand-back's text as written here. Both forms come from this session:
  a `<task-notification>` drew no note once PR 1's branch was checked out, and Task 1's own report
  drew one, which is how the second form was found. The controller confirms both after PR 1
  merges: no router note should follow either. **Checked after #505 merged:** neither form has
  drawn a note since.
