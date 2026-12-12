# The stale-load left-overs: empty-state rules, stretch lines and the Tips describe, design

Status: **applied** 2026-12-12, in #539 and #540, both open and awaiting the owner's merge;
`main` is `04abf67`. Approved 2026-12-12 with the owner. The plan is
`docs/plans/2026-12-12-empty-state-rules-and-stretch-lines.md`, which lists every departure.
Every file, line and figure below was read on `04abf67`, where CI and Deploy were green. Where
the work found otherwise, the text below is corrected: what the stretch grids' children are,
the line said to stay, and the proof's expectation list (section 1), and the new describe's
comment and what catches the abort mutation (section 2). Both items under "Not checked when
this was written" are now answered.

## Where this comes from

The stale-load tests and CSS no-ops plan (`docs/plans/2026-12-09-stale-load-tests-and-css-no-ops.md`)
closed with six items for the owner, under "Found while it ran, and left for the owner". This
effort takes three of them and one rider:

- the empty-state `.ghost` and foot rules, which may change nothing;
- four more `align-items: stretch` lines, which probably repeat the default;
- the drifted describe name and the abort test's 30 ms wait;
- the rider: the `align-items: stretch` that does work, at `TipsView.css:232`, gets a comment so
  a later sweep does not take it. (**Corrected:** it changes nothing, so it has no comment; see
  section 1.)

The sixth item, that view rules beat theme's `.card-shell` only by load order, is left as it is.
#536's comments record the tie for the two gap rules.

## Owner's decisions

1. **Items A, B and C are in scope.** A is the empty-state rules, B the stretch lines, and C the
   test tidy-ups (section 2). D, the load-order ties, is not.
2. **One CSS PR for A and B, proved by one compare; one test PR for C; then a close-out.** Two CSS
   PRs, or a measuring PR before any deletion, would each cost a capture cycle and prove nothing
   more.
3. **C moves the tests rather than renaming the describe**, and keeps the 30 ms wait only if a
   mutation needs it.

## What changes

### 1. Empty-state rules and stretch lines (CSS only, no visible change)

**The empty-state rules.**

- `.plans-view .plan-empty-state-card .ghost { justify-self: start; }` (`PlansView.css:292-294`)
  and `.plans-view .plan-empty-state-card .card-section-foot { display: flex; justify-content: flex-start; }`
  (`:296-299`) apply to the three empty-state cards in `PlansView.jsx`: "No weekly workout plan
  yet" (`:317`), "More saved exercises" (`:416`) and "No saved exercises yet" (`:438`). Each
  card's foot holds one `.ghost` button.
- The `.ghost` is a flex item of the foot, and flex layout ignores `justify-self`. The foot's
  `justify-content: flex-start` is the flex default.
- Without the foot rule, the foot is a block and the button an inline-block on one line box. In a
  static probe with a fallback font, #536's quality review removed either rule, or both, and no
  box changed. The real app loads its own fonts, so that is not proof, and the height copies
  plan and spec had said these rules "do have an effect".
- **Both rules go if the compare agrees.** If either rule changes a box or a picture, it is
  restored with a comment above it that says what it does.
- If both go, the section holds only the saved-exercise card. So the banner
  `Saved exercises and empty states` (`:285`) becomes `Saved exercises`, and the header's
  "adjusted for saved exercises and empty states" (`:4`) becomes "adjusted for saved exercises".

**The stretch lines.** Each grid below sets `align-items: stretch`, which the default `normal`
already does for its children. A grid item that is not replaced and has no aspect ratio
stretches under `normal`, and each child here is a `<div>`, `<article>` or `<section>` with
neither. **Corrected:** that is inexact. `.meal-grid`'s children are `<button class="meal-card">`
(`client/src/pages/dashboard/meal/MealSections.jsx:27-32`). A button is neither replaced nor
given an aspect ratio, and `.meal-view .meal-grid > *` (`MealView.css:217-219`) sets
`height: 100%` anyway, so the conclusion holds.

| Line               | Rule                               | Where it renders                                           |
| ------------------ | ---------------------------------- | ---------------------------------------------------------- |
| `theme.css:200`    | `.dashboard-page .equal-card-grid` | the summary's overview and hub grids, the at-a-glance grid |
| `MealView.css:214` | `.meal-view .meal-grid`            | the meal suggestions                                       |
| `MealView.css:284` | `.meal-modal .meal-modal-grid`     | the meal details modal                                     |
| `TipsView.css:120` | `.tips-view .exercise-grid`        | the exercise list                                          |

- `.equal-card-grid` is used at `SummaryView.jsx:184` and `:242` and `DashboardAtAGlance.jsx:78`.
  Its rule (`theme.css:199-201`) holds only this line, so the whole rule goes. The
  `.equal-card-grid > * { height: 100%; }` rule (`:203-205`) stays.
- The meal and exercise grids each have a `> * { height: 100%; }` rule (`MealView.css:217`,
  `TipsView.css:123`), which stays.
- The meal modal's two grid items are `<section>` elements (`MealDetailsModal.jsx:58`, `:63`).
  The image with `aspect-ratio: 4 / 3` sits inside the left section, so it is not a grid item.
- **All four lines go.** One that changes a box or a picture is restored, with a comment.

**The line that stays.** `align-items: stretch` in `.exercise-modal-content` (`TipsView.css:232`,
rule `:228-234`) does work: the grid's first child is the exercise image, which has
`aspect-ratio: 4 / 3`. Under `normal` an item with an aspect ratio aligns as `start` and keeps
its ratio; `stretch` makes it fill the row beside the text, and `object-fit: cover` crops it.
In #536's quality review, a static probe with a 600px body measured the image at 600px tall with
`stretch` and 255px without. A comment above the rule says so.

**Corrected:** this is false. `.exercise-modal-image` sets `align-self: center`
(`TipsView.css:242` on `main`), which overrides the grid's `align-items`. So the
`align-items: stretch` in `.exercise-modal-content` changes nothing, and the image keeps its
4 / 3 height, centred.

- #539's quality review probed the built CSS with a 980px modal and a 600px body. The image was
  342×257, at the same top (179.5), with `stretch` and with `normal`. Only with the image's
  `align-self` removed did `stretch` take effect: 342×600 against 342×257.
- The "600px … 255px" figure came from #536's quality-review probe, which left out the image's
  `align-self`.
- #539's first commit, `acae1eb`, added the comment asked for here. Its second, `490cda5`, removed
  it, so the rule reads as on `main`. Deleting the line is left for the owner.

**The proof.**

- **Three new capture states,** so the compare reaches every element the change touches. The
  capture tool's present states reach only "No saved exercises yet" (in `dash-plans`), and no
  state opens the meal modal.
  - The Plans view with no plan and no saved exercises: "No weekly workout plan yet" and "No
    saved exercises yet".
  - The Plans view with 25 saved exercises, one past the page size of 24
    (`PlansView.jsx:64`): "More saved exercises".
  - The meal details modal, opened from the meal suggestions.
- **The compare, with an expectation file.** `main` is captured with the extended tool, then the
  branch. The expectation file lists exactly the computed-style changes the deletions must
  cause:
  - `align-items` from `stretch` to `normal` on `.equal-card-grid`, `.meal-grid`,
    `.meal-modal-grid` and `.exercise-grid`;
  - `justify-self` from `start` to `auto` on the empty-state `.ghost`;
  - `display` from `flex` to `block`, and `justify-content` from `flex-start` to `normal`, on the
    empty-state foot;
  - `display` from `block` to `inline-block` on the empty-state `.ghost`. A flex item's display
    is blockified, so the button computes as `block` inside the flex foot, and as its own
    `inline-block` once the foot is a block.

  It must exit 0, with every entry matched. A rect, picture or page-state row is a change a
  visitor could see, and fails it.

  **Corrected:**
  - this Chromium (159) reads a computed `flex-start` back as `flow-start`, so the foot's
    `justify-content` goes from `flow-start` to `normal`;
  - the list lacked two derived changes. The foot's `::before` and `::after` `display` goes from
    `block` to `inline`; both have `content: none`, so neither draws a box. The `.ghost`'s
    `min-width`, `min-height`, `min-inline-size` and `min-block-size` go from `auto` to `0px`;
  - "a … picture … row fails it" needs a caveat. `desktop-dash-tips` and
    `desktop-dash-calories-motion` flip between two renderings with identical CSS (10 px, colour
    delta 1). The capture tool reports that as a picture row whenever the capture also carries
    an expected style row, so the file has one `png` entry, bounded to those two captures and to
    10 px. The plan gives the evidence that the flip is not the change. Restoring the
    exercise-grid line, the equal-card-grid rule, or both, still left 10 px on tips, so nothing
    was restored;
  - a missing `rect` row proves nothing here: the tool records boxes only for eight selectors
    (`RECT_SELECTORS` in the capture tool), none of them on these pages' grids or cards. What
    shows that no box changed size or moved is that no style row is a `width` or `height`, and
    the pictures match apart from that noise.

- **The built CSS.** A diff against `main`'s shows only the deleted declarations and rules, in
  `theme`'s, `PlansView`'s, `MealView`'s and `TipsView`'s built files. The comments are stripped.

### 2. The Tips describe and the abort test's wait (tests only)

- **The describe "when the exercise library itself fails"** (`TipsView.test.jsx:351-535`) holds
  six failure tests (`:354-410`), then four that are about a load cut short:
  - "an aborted request is not reported as an error" (`:412-451`);
  - "unmounting mid-flight aborts the exercises request", with its comment (`:453-476`);
  - "drops a superseded filter-options load" and "drops a superseded exercises load", with their
    comments (`:478-534`).
- The four move, unchanged but for the wait below, into a new sibling describe, "when a load is
  cut short", placed right after the failure describe. Neither describe has setup of its own, and
  the helpers they use (`exercise`, `ok`, `META`, `renderView`) are defined in the outer scope.
- **The abort test waits 30 ms** (`:448`), where the superseded-load tests wait 0 ms. Each wait
  is an act-wrapped tick that lets a stray update render. The abort rejection reaches the
  effect's `catch` through microtasks only, so 0 ms should be enough. The wait becomes 0 ms if
  the test still catches what it guards.
- **Corrected:** the new describe's comment was reworded in #540's second commit, `acf8d76`, to
  cover all four tests, not only the error:

  ```jsx
  // A filter change, a refresh or an unmount ends a load the view has already
  // started, and whatever it brings back afterwards, an answer or an error, is dropped.
  ```

**The proof.**

- The file's test count is unchanged, and each moved test passes in its new describe.
- **The mutation the abort test exists for.** Deleting `if (cancelled) return;` in the exercises
  effect's `catch` (`TipsView.jsx:197`) lets the aborted request's rejection write the error, and
  the abort test must fail on its `p.error` check, at 0 ms, in each of three runs. If it passes
  in any run, the wait stays at 30 ms, and a comment says the abort's rejection needs it.
  **Corrected:** it fails at 0 ms in every run, so the wait is 0 ms. But the act tick is not what
  catches the mutation: `waitFor`'s own 0 ms drain already renders the error. With the tick
  removed as well, the test still fails.

## How it ships

One PR per group, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                                 | Risk                                |
| --- | ------------------------------------ | ----------------------------------- |
| 0   | This spec and its plan               | none                                |
| 1   | Empty-state rules and stretch lines  | none, by screenshot and expectation |
| 2   | The Tips describe and the abort wait | none, tests only                    |
| 3   | Close-out                            | none                                |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
Neither PR changes what the client suite covers, so no coverage is measured and no floor line
changes.

## Not checked when this was written

- Whether the dump records the `.ghost`'s `display` as `block` inside the flex foot and
  `inline-block` without it. If it records other derived longhands, such as `min-width`, the
  plan says how to handle them. **Checked:** it does, `block` in the flex foot and
  `inline-block` without it. Two more derived sets appeared, the `.ghost`'s min-\* longhands and
  the foot's pseudo-elements, and were handled as the plan's first fallback says. The `png`
  entry is not one of them: it departs from the plan's second fallback, and the plan says why.
- Whether the new Plans states render all three empty-state cards with the capture tool's
  fixtures, and whether the meal modal opens from a meal card in the capture's meal state.
  **Checked:** they do, and it does.
  - `dash-plans-empty` shows "No weekly workout plan yet" and "No saved exercises yet". It uses
    the default dashboard, which has no weekly plan, so no empty plan was built.
  - `dash-plans-more` shows 24 saved-exercise cards and "More saved exercises", and "No weekly
    workout plan yet" too.
  - The meal modal opens on a click of the first `.meal-card`.
