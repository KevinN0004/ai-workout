# The theme ties' left-overs: card copies and test pins, design

Status: **applied** 2026-12-09, in #527 and #528, awaiting merge; `main` is still `5ff09af`, and
the merge commits are added here when the owner merges them. Decided 2026-12-09 with the owner. The plan is
`docs/plans/2026-12-09-card-copies-and-test-pins.md`, which lists every departure. Every file,
line and figure below was read on `5ff09af`, where CI and Deploy were green. Where the work found
otherwise, the text below is corrected: how the Summary test finds the cards (section 1), and
what a change to theme's card layout now reaches on the Plans cards (section 2). Both items under
"Not checked when this was written" are now checked.

## Where this comes from

The theme ties plan (`docs/plans/2026-12-08-theme-ties-and-test-gaps.md`) closed with six items
for the owner, under "Found while it ran, and left for the owner". Five call for work. The sixth,
the message builder's empty-part filter, says to keep it, because #523's test pins it.

## Owner's decisions

1. **All five actionable items are in scope**, in two groups: three test gaps (section 1) and
   three CSS copies of rules that sit elsewhere (section 2).
2. **Two PRs and a close-out**, one per group, tests first.

## What changes

### 1. The test gaps (tests only)

- **The suggestions catch's `cancelled` check.** `useMealDbSearch.js:98` drops a superseded
  suggestions load, and with it deleted the whole client suite passes. A new test in the "goal
  recommendations" describe of `useMealDbSearch.test.jsx` renders the hook with the track as a
  prop, as "clears the previous track's sections when the new track's load fails" (`:162-187`)
  does. Every `fetch` rejects with an `AbortError` when its signal aborts and otherwise never
  settles. The test waits for the first track's requests, changes the track, waits for the new
  track's requests, waits an act-wrapped tick, and expects the first requests aborted and
  `mealDbRecommendationsError` empty. The new track's requests never settle, so only the aborted
  ones can write the error, which is how "says nothing when a newer search aborts the request"
  (`:338-363`) tests the recipe catch. The new load's start clears the error before the aborted
  load's catch runs, so without the check the catch's error stays.
- **The Tips abort test's wait.** "an aborted request is not reported as an error"
  (`TipsView.test.jsx:412-450`) waits 30 ms with a bare `setTimeout` at `:447`.
  It becomes an act-wrapped wait with the recipe test's comment, "An act-wrapped tick lets a
  stray catch's update render." The two other bare waits in the file (`:461`, `:886`) are not in
  scope: one waits after an unmount, the other after a click that changes nothing.
- **The summary cards' classes.** Since #522 the overview and hub cards take their layout only
  from `.dashboard-page .card-shell` and their grids' from `.dashboard-page .equal-card-grid`
  (`theme.css:176-181`, `:199-205`). All eight cards render whatever the data
  (`SummaryView.jsx:185-380`), and no test checks the classes. A new test in
  `SummaryView.test.jsx` renders the view with `baseProps`, finds both grids (`.overview-grid`,
  `.hub-grid`), and expects each to carry `equal-card-grid` and to hold four cards, each carrying
  `card-shell`. This read "finds the four `.overview-card` and four `.hub-card` articles": walking
  each grid's children instead means a new card without the class cannot slip past (#527's
  quality review).

The two new tests are shown to fail on what they guard: the first with the check at `:98`
deleted, the second with one card's `card-shell` removed. The rewrapped Tips test is shown to
still fail with its own guard, `TipsView.jsx:197`, deleted, as #524 showed it does today.

### 2. The CSS copies (no visible change)

- **TipsView's filter rules are one.** `.tips-view .tips-filters input` (`TipsView.css:59-69`)
  and `.tips-view .tips-filters select` (`:71-81`) have identical bodies. They become one
  selector list, as the narrow-screen block already writes them (`:368-370`).
- **The Plans hub card stops restating theme's card layout.** `.plans-view .hub-card`
  (`PlansView.css:55-62`) sets `display: grid; gap: 10px; height: 100%`, the values
  `.dashboard-page .card-shell` (`theme.css:176-181`) sets. Both are (0,2,0) and the Plans sheet
  loads later, in the view's lazy chunk, so the Plans copy wins today with the same values, and a
  change to theme's card layout would not reach these cards. Every element with `hub-card` in
  `PlansView.jsx` (`:317`, `:337`, `:383`, `:416`, `:438`, `:473`, `:524`, `:538`) also carries
  `card-shell`. The three declarations go; `padding`, `border-radius` and `background` stay.
  The `grid-template-rows` the cards use already comes from theme. Two parts of the Plans cards'
  layout still come from PlansView.css, so a change to theme's card layout does not reach them:
  the saved-exercise cards' own `gap: 8px` (`PlansView.css:294-296`), which is deliberate, and
  `.plans-view .plan-row-grid > * { height: 100%; }` (`:45-47`), left for the owner in the plan.
- **The at-a-glance card's layout copy goes.** `.dashboard-glance-card`
  (`glance-loading.css:23-31`) sets the same three declarations at (0,1,0). Every at-a-glance card
  carries `card-shell` (`DashboardAtAGlance.jsx:80`, `:105`, `:123`, `:163`), so theme's (0,2,0)
  rule beats them at any load order; they are dead. `border`, `border-radius`, `padding` and
  `background` stay.

**The proof** is the capture tool's compare, `main` against the branch, which must come back
identical over `dash-tips`, `dash-tips-guide`, `dash-tips-saved`, `dash-plans-hub` and
`dash-summary` (every dashboard state draws the at-a-glance panel). As in #522, an identical
compare of deleted values that equal theme's would also be identical if the compare could not
see them, so the plan adds a negative control: a scratch edit of theme's `.card-shell` `gap`,
built and captured on each side. On `main` it must change the at-a-glance cards' gaps and leave
the Plans hub cards' alone, because the Plans copy wins there. On the branch it must change
both, which shows the copy is gone and the compare sees the property. `height` and `display`
rest on the cascade check above, not on the control: the dumps record `height` as used pixels.
A diff of the built CSS against `main`'s confirms that only the deleted declarations changed.

## How it ships

One PR per group, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                   | Risk                            |
| --- | ---------------------- | ------------------------------- |
| 0   | This spec and its plan | none                            |
| 1   | The test gaps          | none, tests only                |
| 2   | The CSS copies         | none, by screenshot and control |
| 3   | Close-out              | none                            |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PR 1 measures exact client coverage slack before and after. No floor line changes.

## Not checked when this was written

- Whether the act-wrapped Tips wait catches a missing guard in every run. #524 found the recipe
  test without its wait caught one in only four of six; the plan runs the Tips mutation several
  times. **Checked:** it does. With `TipsView.jsx:197` deleted, the Tips abort test failed in 5 of
  5 runs, and 3 of 3 in the spec review. The new meal test, with its guard deleted, failed in 8 of
  8 runs across the implementer and both reviews, and in only 1 of 3 with its act-wrapped tick
  also removed (those three ran the one test, not the whole file).
- Whether Lightning CSS already merges the two identical Tips filter rules in the build, which
  would make the built `TipsView-*.css` byte-identical to `main`'s. **Checked:** it does. `main`'s
  build already writes `.tips-view .tips-filters input,.tips-view .tips-filters select{…}`, and
  #528's `TipsView-*.css` is byte-identical to it, so the merge changes only the source.
