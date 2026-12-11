# The height copies' left-overs: stale-load tests and CSS no-ops, design

Status: **applied** 2026-12-09, in #535 and #536, both open and awaiting the owner's merge;
`main` is `4ade3a9`. Decided 2026-12-09 with the owner. The plan is
`docs/plans/2026-12-09-stale-load-tests-and-css-no-ops.md`, which lists every departure. Every
file, line and figure below was read on `4ade3a9`, where CI and Deploy were green. Where the work
found otherwise, the text below is corrected: the exercises test's comment and a fourth pinned
check (section 1), and what the cards' `gap: 8px` does (section 2). Both items under "Not checked
when this was written" are now answered.

## Where this comes from

The height copies and Tips tests plan (`docs/plans/2026-12-09-height-copies-and-tips-tests.md`)
closed with five items for the owner, under "Found while it ran, and left for the owner". Four
call for work. The fifth, the training card's and plan row's own border and background, says to
keep them, because they are deliberate.

## Owner's decisions

1. **All four actionable items are in scope**, in two groups: the stale-load tests (section 1),
   and two CSS lines that change nothing plus two comments (section 2).
2. **Two PRs and a close-out**, one per group, tests first.

## What changes

### 1. The stale-load tests (tests only)

- **Three `cancelled` checks in `TipsView.jsx` are unpinned.**
  - The filter-options effect (`:111-153`) drops a superseded answer at `:126`
    (`if (cancelled) return;`) and leaves the loading flag alone at `:146`
    (`if (!cancelled) setMetaLoading(false);`). The exercises effect (`:157-209`) drops a
    superseded list at `:188`.
  - #531 replaced the only test that reached them, which asserted nothing, so no test runs them.
    Client coverage fell by 2 statements and 3 branches, all here.
- **Both effects rerun on a refresh.** "Refresh exercise ideas" (`:365-366`) bumps `refreshTick`,
  which both effects list as a dependency (`:153`, `:209`). The earlier run's cleanup sets its
  `cancelled`, so an answer that lands after the refresh is stale. The skeleton
  (`:452`) shows while `metaLoading || libraryLoading`.
- **Two tests are added** to the "when the exercise library itself fails" describe of
  `TipsView.test.jsx` (`:351-477`), after the Task 1 quality review's sketch in the previous plan:
  - **The filter options.** The meta requests hang until the test resolves them; the exercises
    resolve at once with an empty list. After a refresh, two meta requests are pending. The first
    resolves with `META` ("Arms"), and after an act-wrapped tick there is no "Arms" option and the
    skeleton is still up. The second resolves with a "Legs" category, which then appears.
  - **The exercises.** The meta resolves at once; the exercises hang. The mock ignores the abort
    signal, standing in for a response whose body was already read when the refresh came, so only
    `cancelled` can drop it. The stale first request resolves with "Row", which must not appear;
    the second resolves with "Squat", which must. **Corrected:** a body already _read_ would mean
    the code after `readJson` had already run, before the refresh. The case the abort cannot stop
    is a body that had already _arrived_, and #535's comment says so.

**The proof:**

- Deleting `:126` fails the filter-options test, on its "Arms" check.
- Deleting `:188` fails the exercises test, on its "Row" check.
- Making `:146` an unconditional `setMetaLoading(false)` fails the filter-options test, on its
  skeleton check.
- Exact client coverage, before and after. The expected gain is the 2 statements and 3 branches
  #531 lost. No floor line changes.
- **Corrected:** a fourth check is pinned too. The exercises effect's `finally` guard,
  `if (!cancelled) setLibraryLoading(false);` (`:201`), was pinned by no test: made
  unconditional, it passed all 70 tests in the file. On #535's branch the exercises test also
  checks that the skeleton is still up after the stale answer, and that mutation fails it.

### 2. Two CSS no-ops and two comments (no visible change)

- **The empty-state card's `align-content` does nothing.**
  - `.plans-view .plan-empty-state-card { align-content: start; }` (`PlansView.css:291-293`) sits
    on cards that are also `.card-shell` (`PlansView.jsx:317`, `:416`, `:438`).
  - Theme's `.card-shell` (`theme.css:176-181`) gives each card the rows
    `auto minmax(0, 1fr) auto` and `height: 100%`. The `1fr` row takes all the free space, so
    there is none left for `align-content` to place.
  - The rule goes. The empty-state rules below it (`.ghost`, `.card-section-foot`) do have an
    effect, and stay. **Questioned:** #536's quality review removed them in a static page and no
    box changed. It was not checked in the app, so the plan leaves it for the owner.
- **Two grids restate the default `align-items`.**
  - `align-items: stretch` on `.plans-view .plan-row-grid` (`PlansView.css:42`) and on
    `.tips-view .training-guide-grid` (`TipsView.css:196`). Every child of both grids is a
    `.card-shell`, whose `height: 100%` sets the height, so neither `stretch` nor the default
    `normal` changes it.
  - Neither grid carries `.equal-card-grid`, so neither line copies theme's
    `.dashboard-page .equal-card-grid { align-items: stretch; }` (`theme.css:199-201`).
  - Both lines go. The `align-items: stretch` at `TipsView.css:120` (the exercise grid, whose
    children are not `.card-shell`) and `:231` are not part of this.
- **Two `gap: 8px` lines rely on theme's grid without saying so.**
  - `.tips-view .training-card` (`TipsView.css:199-205`, the gap at `:204`) and
    `.plans-view .saved-exercise-card` (`PlansView.css:287-289`) set only a gap. It spaces the
    card's sections because theme's `.card-shell` makes the card a grid; a block ignores `gap`.
  - A one-line comment above each says so.
  - **Corrected:** only `.plans-view .saved-exercise-card` sets just a gap.
    `.tips-view .training-card` sets its gap among four other declarations: `border`,
    `border-radius`, `background` and `padding`.
  - **Corrected:** the gap does not space the sections; theme already does. `.card-shell` sets
    `gap: 10px` (`theme.css:180`), so each rule narrows the gap to 8px. Each view rule ties with
    `.dashboard-page .card-shell` at (0,2,0), and wins only because the view's lazy sheet loads
    after theme.css. A block does ignore `gap`, so the 8px still needs `.card-shell`'s grid.
    #536's second commit, `13e26cf`, rewrote both comments to say this, as two lines above each
    rule. This also corrects the height copies plan's owner item, which said the training card's
    gap "works only because" theme's `.card-shell` makes the card a grid. The 8px does need that
    grid, but without the view rule theme's own 10px gap spaces the sections.

**The proof:**

- **The compare, with an expectation file.** The capture tool dumps every computed property of
  every element, so deleting a declaration shows as a style row even when nothing moves. The
  compare, `main` against the branch, runs with an expectation file that lists exactly:
  - `align-content` from `start` to `normal` on the empty-state cards;
  - `align-items` from `stretch` to `normal` on the two grids.

  It must exit 0: every row it finds is one of those, and every entry matched a row. So no box,
  picture or page state changes, and the compare saw each deleted property. No negative control
  is needed, because the compare sees the deleted value itself.

- **The built CSS.** A diff against `main`'s must show only the three declarations gone, and the
  rule that held only one of them. The comments are stripped from the build.

## How it ships

One PR per group, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                            | Risk                                |
| --- | ------------------------------- | ----------------------------------- |
| 0   | This spec and its plan          | none                                |
| 1   | The stale-load tests            | none, tests only                    |
| 2   | Two CSS no-ops and two comments | none, by screenshot and expectation |
| 3   | Close-out                       | none                                |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PR 1 measures exact client coverage slack before and after. No floor line changes.

## Not checked when this was written

- Whether a refresh leaves exactly two exercises requests in the exercises test. The debounced
  search starts as the empty query, so no third request is expected; if there is one, the test
  resolves the requests by position all the same, and the plan reports it. **Checked:** exactly
  two are pending, in both tests. #535's spec review waited 600 ms after the refresh, past the
  320 ms search debounce (`TipsView.jsx:41`), and found no third request.
- Whether the dump also lists the `place-content` and `place-items` shorthands. If it does, they
  change with their longhands, and the expectation file names them too. **Checked:** it does
  not. The dump lists 581 longhands and no `place-*` shorthands, so the expectation file has no
  `place-*` entries. #536's file also anchors each target on the element's own class label.
