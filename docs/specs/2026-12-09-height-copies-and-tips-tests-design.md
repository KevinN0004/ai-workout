# The card copies' left-overs: height copies and Tips tests, design

Status: **applied** 2026-12-09, in #531 and #532, which await the owner's merge; `main` is
`fe07726`. Decided 2026-12-09 with the owner. The plan is
`docs/plans/2026-12-09-height-copies-and-tips-tests.md`, which lists every departure. Every file,
line and figure below was read on `fe07726`, where CI and Deploy were green. Where the work found
otherwise, the text below is corrected: which `cancelled` guards a test can reach, and the
save-handler test (section 1), and the training cards' third copy, the empty-state adjustment
and the built CSS (section 2). Both items under "Not checked when this was written" are now
answered, except the summary cards, which the controls did not capture.

## Where this comes from

The card copies and test pins plan (`docs/plans/2026-12-09-card-copies-and-test-pins.md`) closed
with five items for the owner, under "Found while it ran, and left for the owner". It left one
question open: whether MealView.css and TipsView.css repeat theme's card height the way
PlansView.css does. That question is answered in section 2.

## Owner's decisions

1. **All five items are in scope**, in two groups. The first is three test fixes (section 1). The
   second is two CSS height copies and the PlansView.css header (section 2).
2. **Two PRs and a close-out**, one per group, tests first.
3. **Widened** 2026-12-09, after Task 2's Step 1 check: the training card's `display: grid` and
   `height: 100%` go too, since each training card is also a `.card-shell`.

## What changes

### 1. The Tips and meal tests (tests only)

- **The Tips unmount test pins the abort.**
  - "unmounting mid-flight does not write to a gone component" (`TipsView.test.jsx:453-464`)
    waits 80 ms and asserts `expect(true).toBe(true)`. It fails only if something throws. Its
    fetch mock ignores the signal, and React 19 drops an update to an unmounted component
    without a warning, so deleting either `cancelled` guard changes nothing it sees.
  - The exercises effect calls `fetch` before its first `await` (`TipsView.jsx:157-208`), so the
    request exists as soon as the view mounts, and its cleanup aborts it (`:207`).
  - The test becomes "unmounting mid-flight aborts the exercises request". It renders the view
    with a `fetch` that never settles, finds the `/api/wger/exercises` call, and expects that
    call's signal to be live before the unmount and aborted after it. The bare wait and
    `expect(true)` go, as the meal hook's unmount test (`useMealDbSearch.test.jsx:228-236`)
    already does it. On #531's branch the test also checks first that the call was found, so a
    missed call reports plainly.
  - **Not pinned:** the `cancelled` guards. Nothing a test can observe changes after an unmount.
    The meta effect (`:111-153`) has no AbortController, so its request cannot be pinned this way.
    **Corrected:** an unmount cannot show the guards, but a superseded load can: a refresh while
    the first request is in flight, with the stale response landing after the second request
    starts. #531's quality review wrote two such tests, which fail with `:126` or `:188` deleted
    or `:146` made unconditional, and left them for the owner. The old unmount test was the only
    one to reach those three arms, without asserting anything, so client coverage fell by 2
    statements and 3 branches.
- **The missing-save-handler test loses its wait.**
  - "a missing save handler leaves the button inert rather than throwing" (`:878-891`) waits a
    bare 20 ms at `:887`. That wait carries nothing.
  - Without the early return at `TipsView.jsx:314`, calling the absent handler throws a
    `TypeError` inside the `try` before any `await` (`:326`). The `catch` then sets the error
    synchronously, inside `fireEvent`'s `act`, so the assertions after the click already see it.
  - The wait goes. **Corrected:** so does the test's
    `expect(() => fireEvent.click(button)).not.toThrow()`, which could never fail: `saveExercise`
    is async, and `fireEvent` does not rethrow a handler's error. It is a plain click on #531's
    branch, and the test is now "a missing save handler leaves the button inert".
- **The meal search abort test's comment says what copies the browser.**
  - In "says nothing when a newer search aborts the request" (`useMealDbSearch.test.jsx:371-375`),
    "as in the browser" attaches to the cleanup aborting the request.
  - What copies the browser is the mock rejecting an aborted fetch with an `AbortError`, as the
    suggestions test above it says (`:238-241`). The comment is reworded to match.

**The proof:**

- The rewritten unmount test fails with `controller.abort()` deleted at `TipsView.jsx:207`. It
  also fails with `signal: controller.signal` deleted at `:178`, which the older "an aborted
  request is not reported as an error" test misses.
- The save-handler test, without its wait, still fails with the early return deleted at `:314`.
- The comment change is checked by reading.

### 2. The height copies and the Plans header (no visible change)

- **Two grids restate theme's card height.**
  - `.plans-view .plan-row-grid > * { height: 100%; }` (`PlansView.css:45-47`) and
    `.tips-view .training-guide-grid > * { height: 100%; }` (`TipsView.css:199-201`) are each
    (0,2,0).
  - Each sheet loads after theme, in its view's lazy chunk, so each wins its tie with
    `.dashboard-page .card-shell { height: 100%; }` (`theme.css:176-181`) with the same value.
    So a change to theme's card height does not reach these cards.
  - Every child of `.plan-row-grid` carries `card-shell` (`PlansView.jsx:317-538`). The
    training guide grid's only children are `training-card card-shell` articles
    (`TipsView.jsx:508-519`).
  - **Corrected: the training cards have a third copy.** `.tips-view .training-card`
    (`TipsView.css:203-211`) also sets `display: grid` and `height: 100%` (`:208`, `:210`), the
    values `.card-shell` sets. It is (0,2,0) too and comes later in the same sheet, so deleting
    the grid rule alone would not let theme's height reach the training cards. #532's Step 1
    found it, and the owner chose to drop both declarations as well.
  - Both rules go, and so do the training card's two declarations. Its `gap: 8px` stays, and now
    works only because `.card-shell` makes the card a grid.
  - The grids' `align-items: stretch` stays. The narrow-screen blocks (`PlansView.css:333`,
    `TipsView.css:353`) set only columns.
- **Two grids keep theirs.**
  - `.meal-view .meal-grid > *` (`MealView.css:217-219`) and `.tips-view .exercise-grid > *`
    (`TipsView.css:123-125`) are not copies. Their children, `meal-card`
    (`meal/MealSections.jsx:30`) and `exercise-tile` (`tips/ExerciseTile.jsx:35`), do not carry
    `card-shell`; only an element inside each card does.
  - So these rules are the only height those cards get, and they stay. This answers the
    previous plan's open question.
- **The Plans header names the cards' adjustments.**
  - PlansView.css's header (`:1-4`) says theme's `.card-shell` lays out the hub cards. In the same
    file, the saved-exercise cards set their own `gap: 8px` (`:291-293`) and the empty-state
    cards their own `align-content` (`:295-297`).
  - The header is rewritten, in at most four lines of text, to say so. On #532's branch,
    TipsView.css's header also says that `.card-shell` lays out the guide cards.
  - **Corrected:** the empty-state cards' `align-content: start` has no effect. `.card-shell`'s
    `1fr` row takes all the free space (#532's quality review, in a static page). The
    empty-state rules on `.ghost` and `.card-section-foot` do adjust the card, so the header
    still holds.

**The proof:**

- **The compare.** The capture tool's compare, `main` against the branch, must come back
  identical over every state, `dash-plans`, `dash-plans-hub` and `dash-tips-guide` among them.
- **The control.** The deleted value equals theme's, so the plan adds a negative control: a
  scratch edit of theme's `.card-shell` `height` from `100%` to `90%`, built and captured on
  each side. The dumps record `height` as used pixels, so a changed percentage shows.
  - On `main`, the edit must leave the Plans grid cards' and the training cards' heights alone,
    because the local copies win.
  - On the branch, it must change them.
- **The built CSS.** A diff against `main`'s must show only the two rules gone. **Corrected:**
  it shows the two rules and the training card's two declarations gone, in `PlansView-*.css` and
  `TipsView-*.css`, and nothing else.

## How it ships

One PR per group, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                                   | Risk                            |
| --- | -------------------------------------- | ------------------------------- |
| 0   | This spec and its plan                 | none                            |
| 1   | The Tips and meal tests                | none, tests only                |
| 2   | The height copies and the Plans header | none, by screenshot and control |
| 3   | Close-out                              | none                            |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
PR 1 measures exact client coverage slack before and after. No floor line changes.

## Not checked when this was written

- Whether the rewritten unmount test's fetch can be found synchronously after `render`, as read
  above. If the call appears only after a tick, the test waits for it before unmounting.
  **Checked:** it can. The call is there synchronously after `renderView()`, because the effect
  calls `fetch` before its first `await`, so the test needs no wait.
- Whether a `height: 90%` on `.card-shell` changes the summary and at-a-glance cards. Theme's
  `.dashboard-page .equal-card-grid > *` (`theme.css:203-205`) sets their height after
  `.card-shell` at the same specificity. Only the Plans and training cards decide the control,
  so either result is fine; the plan reports which. **Checked:** the at-a-glance cards do not
  change. On `main` the four in each captured state kept their height, and on the branch all 36
  (four in each of the 9 states) stayed the same. The summary cards were not checked: the
  controls captured `dash-plans`, `dash-plans-hub` and `dash-tips-guide`, and `dash-summary` was
  not among them.
