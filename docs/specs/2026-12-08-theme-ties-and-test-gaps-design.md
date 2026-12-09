# The follow-ups' follow-ups: theme ties and test gaps, design

Status: **applied** 2026-12-08, in #521 to #524, awaiting merge; `main` is still `4472e2d`, and
`main`'s commit is added here once the owner merges them. Decided 2026-12-08 with the owner. The
plan is `docs/plans/2026-12-08-theme-ties-and-test-gaps.md`, which lists every departure. Every
file, line and figure below was read on `4472e2d`, where CI and Deploy were green. Where the work
found otherwise, the text below is corrected: whether a schema can reach the empty-part filter
(owner's decision 2), what section 2's negative control proves, and both reasons given in
section 4. Section 3 adds how a `z.record` reaches the filter. Both items under "Not checked when
this was written" are now checked.

## Where this comes from

The follow-ups plan (`docs/plans/2026-12-07-follow-ups.md`) closed with seven items for the
owner, under "Found while it ran, and left for the owner". The owner chose all seven.

## Owner's decisions

1. **All seven items are in scope,** in three groups: the CSS that theme overrides (items 1 to
   3), the test gaps (items 4 to 6), and the second abort guards (item 7).
2. **The empty-part filter gets a test of the builder itself.** No current schema produces an
   empty path part (section 3), so the test feeds the builder directly. This read "No schema can
   produce an empty path part today (section 4)": a `z.record` can produce one (section 3).
3. **The three second abort guards go,** and the one test that leans on a guard is rewritten
   to abort the way production does.

## What changes

### 1. The Meal and Tips view sheets (no visible change)

`MealView.css` and `TipsView.css` are imported by their views, so each loads in its view's
lazy chunk, after `theme.css`, and wins a tie on order. Each declaration below loses anyway:
theme's rule is the view's own selector with `.dashboard-page` in front, one class more, at the
top level, with no state on one side only. Both views render only from
`renderActiveDashboardView` (`DashboardPage.jsx:482`, `:497`), inside the signed-in
`.dashboard-page` (`:539`).

| Sheet | Rule (line)                                   | Declaration                      | Theme rule          |
| ----- | --------------------------------------------- | -------------------------------- | ------------------- |
| Meal  | `.meal-view .meal-context p` (`:30`)          | `color` (`:32`)                  | `theme.css:294-297` |
| Meal  | `.meal-view .meal-course-pill` (`:71`)        | `background`, `color` (`:73-74`) | `theme.css:282-288` |
| Meal  | `.meal-view .meal-course-pill.active` (`:90`) | `background` (`:92`)             | `theme.css:290-292` |
| Meal  | `.meal-view .meal-card-meta` (`:263`)         | `color` (`:265`)                 | `theme.css:294-297` |
| Tips  | `.tips-view .tips-filters label` (`:50`)      | `color` (`:54`)                  | `theme.css:300-305` |
| Tips  | `.tips-view .tips-filters input` (`:59`)      | `background`, `color` (`:66-67`) | `theme.css:307-312` |
| Tips  | `.tips-view .tips-filters select` (`:72`)     | `background`, `color` (`:79-80`) | `theme.css:307-312` |
| Tips  | `.tips-view .save-feedback` (`:91`)           | `color` (`:92`)                  | `theme.css:300-305` |
| Tips  | `.tips-view .exercise-group` (`:191`)         | `color` (`:195`)                 | `theme.css:300-305` |
| Tips  | `.tips-view .training-card p` (`:236`)        | `color` (`:237`)                 | `theme.css:300-305` |

Three `border` shorthands carry a colour theme's `border-color` overrides: the course pill's
(`:72`), and the filter input's and select's (`:64`, `:77`). Each becomes
`border-width: 1px; border-style: solid;`, the part that shows. Each sheet's header then names
`theme.css` as where its colours come from, as #518's do for Calories and Plans.

**These stay, because they are live.** The course pill's `:hover` `border-color` (`:87`) and
`.active` `border-color` (`:91`) are (0,3,0), the same as theme's base pill rule
(`theme.css:282-288`). They tie it and win, because the Meal sheet loads later. Theme's
`.active` rule sets only `background`.

**The proof** is the capture tool's compare, `main` against the branch, which must come back
identical. The tool has only loading states for these views today (`dash-meal-loading`,
`dash-tips-loading`), so the plan adds states that draw each element above from stubbed
answers. An element that cannot be drawn, such as the save confirmation if it shows only
after a save, is covered by searching the build for the deleted declaration.

### 2. PlansView's pills and SummaryView's layout (no visible change)

- **The two pill rules are one.** `.plans-view .meal-track-pill` (`PlansView.css:87-97`) and
  `.plans-view .tips-status-pill` (`:99-109`) have had identical bodies since #518. They become
  one selector list. The narrow-screen block already groups them.
- **SummaryView's layout declarations go.** Each repeats a value theme sets at the same
  specificity, and `SummaryView.css` loads eagerly, before theme, so theme's wins:

  | Declaration                | Where                                                  | Theme rule                                          |
  | -------------------------- | ------------------------------------------------------ | --------------------------------------------------- |
  | `display: grid; gap: 10px` | `.overview-card` (`:64-65`), `.hub-card` (`:178-179`)  | `.dashboard-page .card-shell` (`theme.css:176-181`) |
  | `align-items: stretch`     | `.overview-grid` (`:54`), `.hub-grid` (`:168`)         | `.dashboard-page .equal-card-grid` (`:199-201`)     |
  | `height: 100%`             | `.overview-grid > *` (`:58`), `.hub-grid > *` (`:172`) | `.dashboard-page .equal-card-grid > *` (`:203-205`) |

  Every overview and hub card carries `card-shell`, and both grids carry `equal-card-grid`
  (`SummaryView.jsx:184-380`). A rule left with no declarations is deleted.

**The proof** is the same compare. The deleted values equal theme's, so a compare that came
back identical would also come back identical if it could not see these properties. A negative
control on `main` shows that it can see the gaps: a scratch edit to theme's `.card-shell` `gap`
must change the summary captures. This read "shows that it can", which implied every property.
On `main` the control changed 53 captures, every summary card's `row-gap` and `column-gap` among
them. But the dumps record `height` as the used pixel height and `align-items` as its keyword,
so the `height: 100%` and `align-items: stretch` deletions rest on the identical layout and on
the cascade checks, not on the control: every card carries `card-shell` and both grids
`equal-card-grid`, theme's three rules are at the top level, and SummaryView's rules come first
in the built `index-*.css`.

### 3. The test gaps (tests only)

- **The empty-part filter.** `getSchemaValidationMessage` drops an empty-string part from an
  issue's path (`requestValidationService.js:31`), so `["", "x"]` reads `x` and `[""]` falls
  back to the label. No test passes such a path. A test in the "message builder" describe
  (`requestValidationService.test.js:130-165`) pins both. No current schema reaches the filter:
  none uses `z.record`, `.catchall` or `z.map`, and a strict object reports an unknown key at
  an empty path. The test pins the builder's own contract. A schema could reach it, though: a
  `z.record` given an empty-string key reports its issue at the path `[""]` (zod 4.6.7, checked
  in node).
- **A meal-search assertion that holds whatever happens.** "reports the error and clears the
  list" (`useMealDbSearch.test.jsx:255-263`) checks a list that starts empty. It loads a result
  first, as "reports its own message, not the parser's, for a success it cannot read" does, so
  the check means something.
- **The suggestions list is never shown to clear.** The suggestions catch empties the list
  (`useMealDbSearch.js:99`), but "reports an error and shows nothing"
  (`useMealDbSearch.test.jsx:150-158`) checks a list that starts empty, and the file's `render`
  helper cannot change the track. A new test renders the hook with the track as a prop, loads
  one track's sections, switches to a track with other queries whose load fails, and sees the
  list empty.

Each new assertion is shown to fail on the line it guards.

### 4. The second abort guards (no behaviour change)

Three catches test `err?.name === "AbortError"` beside `cancelled`: the suggestions and recipe
catches (`useMealDbSearch.js:98`, `:160`) and the exercises catch (`TipsView.jsx:197`). Each
`fetch` there is aborted only by its own effect's cleanup, which also sets `cancelled`, so
`cancelled` already drops every abort. Each guard goes, and each catch comment says that
`cancelled` is what drops a superseded load. This read "which sets `cancelled` first", as if that
order held the guard. It does not: the rejection reaches the catch in a later microtask, after
cleanup has returned, and swapping the two cleanup lines passes every test (#524's quality
review).

One test needs rewriting. "says nothing when the request was aborted"
(`useMealDbSearch.test.jsx:303-313`) rejects `fetch` with an `AbortError` while `cancelled` is
still false, which production cannot do; only the guard keeps it green. It becomes: start a
search whose request waits on its signal, start another, and see the first request aborted and
no error. The cleanup aborts the first request, as a quick second search does in production.
The second request never settles, as in the Tips abort test (`TipsView.test.jsx:412-454`), so
only the aborted first one can write the error. This read "a success would clear the error a
missing guard had just set", which is wrong: the success path never writes the error, and the
second search's start clears it before the aborted request's catch runs. The Tips test already
aborts through the cleanup; only its comment, which names the guard that goes, changes.

The rewritten test is shown to fail when the recipe catch's `cancelled` check is removed.

## How it ships

One PR per item, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                                       | Risk                            |
| --- | ------------------------------------------ | ------------------------------- |
| 0   | This spec and its plan                     | none                            |
| 1   | The Meal and Tips view sheets              | none, by screenshot             |
| 2   | PlansView's pills and SummaryView's layout | none, by screenshot and control |
| 3   | The test gaps                              | none, tests only                |
| 4   | The second abort guards                    | none, by test and mutation      |
| 5   | Close-out                                  | none                            |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PRs 3 and 4 measure exact coverage slack before and after. No floor line changes.

## Not checked when this was written

- That the capture tool can draw the Meal and Tips views' elements from stubbed answers, the
  save confirmation above all. **Checked:** it can. #521's `dash-meal`, `dash-tips`,
  `dash-tips-guide` and `dash-tips-saved` states draw every element section 1 names, at desktop,
  tablet and phone, and each state's check fails if one is missing. `dash-tips-saved` saves an
  exercise against a mocked answer, so `.save-feedback` draws too, and no deletion rests on the
  build search alone.
- That the suggestions load can be made to fail for one track and not another with the
  existing `fetch` mock; the new test may need its mock to answer by query. **Checked:** it can,
  by the URL. #523's mock fails every request whose URL holds `query=pasta`, which only
  `endurance` asks for (`meal/data/recommendations.js:54`).
