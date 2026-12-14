# The empty-state left-overs: the modal's stretch line, the repeated heights and the abort test, design

Status: **applied** 2026-12-13, in #543 and #544, both open and awaiting the owner's merge;
`main` is `75c99e2`. Approved 2026-12-13 with the owner. The plan is
`docs/plans/2026-12-13-modal-stretch-and-height-repeats.md`, which lists every departure. Every
file, line and figure below was read on `75c99e2`, where CI and Deploy were green. Where the
work found otherwise, the text below is corrected: what the Tips grid holds besides its tiles,
the proof's expectation file, its capture states and its DOM diff (section 1), and the noisy
picture (section 2). Both items under "Not checked when this was written" are now answered.

## Where this comes from

The empty-state rules and stretch lines plan
(`docs/plans/2026-12-12-empty-state-rules-and-stretch-lines.md`) closed with ten items for the
owner, under "Found while it ran, and left for the owner". This effort takes three groups of
them:

- **A:** the `align-items: stretch` in `.exercise-modal-content`, which changes nothing, and the
  three `> * { height: 100% }` rules, which were not checked;
- **B:** four tidy-ups in `TipsView.test.jsx`: the history word at `:352`, the abort test's
  comment that repeats the describe's, its 10 s timer, and its act tick's comment;
- **C:** the capture tool's picture-noise rule. The tool lives in the scratchpad, so C ships no
  PR; it is done before A's compare and reported in A's PR.

Left as they are:

- the empty-state foot is a block, so a `text-align: center` ancestor would centre its button,
  and none exists;
- two commit messages are false, and the house never amends;
- the load-order ties: every view rule at (0,2,0) ties with theme's `.card-shell` and wins only
  because each view sheet loads after `theme.css`.

## Owner's decisions

1. **A, B and C are in scope**; the load-order ties are not.
2. **All three `> * { height: 100% }` rules go**, rather than being kept with a comment.
3. **The abort test keeps its 0 ms act tick**, with a comment that says what it is for, rather
   than relying on `waitFor`'s own final tick.
4. **The `equal-card-grid` class goes too.** Once its last rule is deleted, nothing styles it.
   It leaves the three grids that carry it and the test that checks for it in a second commit
   in A's PR, proved by its own compare. The header that says it sizes the cards changes in the
   first, with the rule.
5. **The Tips `> *` rule goes too, though it sizes more than the tiles** (decided during Task 1,
   when one of its Step 1 checks failed; see section 1). The deletion is proved by new capture
   states that render the empty grid.

## What changes

### 1. The modal's stretch line and the repeated heights (CSS, then one class; no visible change)

**The modal's stretch line.** `.exercise-modal-content` (`TipsView.css:227-233`) sets
`align-items: stretch` (`:231`). The grid has two children (`ExerciseDetailsModal.jsx:65-71`):

- `img.exercise-modal-image`, whose own `align-self: center` (`TipsView.css:241`) overrides the
  container's `align-items`;
- `div.exercise-modal-body`, which is not replaced and has no aspect ratio, so it stretches
  under the default `normal` as well.

No other rule sets `align-items` on `.exercise-modal-content`. The `@media (max-width: 980px)`
block (`:313`, its rule at `:319-323`) changes its columns, `min-width` and `row-gap` only. The
line goes.

**The repeated heights.** Each rule below sets `height: 100%` on every child of a grid, and each
child's own class already sets `height: 100%` from a rule with the same parent class:

| Rule (to delete)                                             | Children                                                                                      | Their own rule                                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `.dashboard-page .equal-card-grid > *` (`theme.css:199-201`) | `article.card-shell` (`SummaryView.jsx:185-228`, `:243-454`; `DashboardAtAGlance.jsx:80-198`) | `.dashboard-page .card-shell` (`theme.css:176-181`)  |
| `.meal-view .meal-grid > *` (`MealView.css:216-218`)         | `button.meal-card` (`MealSections.jsx:27-30`)                                                 | `.meal-view .meal-card` (`MealView.css:220-235`)     |
| `.tips-view .exercise-grid > *` (`TipsView.css:122-124`)     | `article.exercise-tile` (`ExerciseTile.jsx:35`)                                               | `.tips-view .exercise-tile` (`TipsView.css:126-138`) |

- No rule in `client/src` resets the height of those children: the only `height: auto` rules
  are in the home page's sheets and `base.css:59`.
- The loading placeholders (`.meal-skeleton-card`, `.tips-skeleton-card`) sit in grids of their
  own, not in these.
- So deleting the three rules should change no computed value at all.

**Corrected:** the Tips rule sizes more than the tiles. Each `.exercise-grid`
(`TipsView.jsx:474`, `:530`) holds an empty-state `p.muted` when it has no tile to show:
"No exercises available for current filters." (`:493`) or "No exercises match these filters."
(`:547`).

- `.muted` sets `margin-top: 8px` (`client/src/styles/base.css:289`). With the rule the
  paragraph is 29 px tall and runs 8 px past its 29 px grid; without it, it is 21 px and, with
  its margin, fills the row exactly.
- So deleting that rule changes the paragraph's `height`, `block-size` and two origins, and no
  picture. The owner chose to delete it anyway and prove that nothing visible moves.

**The `equal-card-grid` class.** With `theme.css:199-201` gone, no rule names
`.equal-card-grid`. The class comes off:

- the three grids: `SummaryView.jsx:184` (`overview-grid`), `:242` (`hub-grid`) and
  `DashboardAtAGlance.jsx:78` (`dashboard-at-a-glance-grid`);
- the test "every overview and hub card is a card-shell in an equal-card-grid"
  (`SummaryView.test.jsx:955-964`), which drops its `toHaveClass("equal-card-grid")` check and
  the comment's last sentence, "Their grids carry theme.css's .equal-card-grid.", and is renamed
  "every overview and hub card is a card-shell". Its other checks stay: two grids, four children
  each, each a `card-shell`;
- the `SummaryView.css` header (`:1-4`), whose "and .card-shell and .equal-card-grid lay out and
  size the overview and hub cards" becomes "and .card-shell lays out and sizes the overview and
  hub cards".

The plans and specs in `docs/` that name the class are history and are not edited.

**The proof.**

- **A new capture state,** `dash-tips-exercise-modal`, on desktop, tablet and phone. It is
  reached as `dash-tips` is, then clicks the first tile's open button
  (`.tips-view .exercise-tile-open`), as a visitor would, and waits for
  `.exercise-modal .exercise-modal-content`. Its check needs both of that grid's children. The
  capture's exercises carry an inline image, so the modal's image loads without the network.
- **The compare, with an expectation file.** `main` is captured with the extended tool, then the
  branch with the four deletions. The file holds one entry: `align-items` from `stretch` to
  `normal` on `div.exercise-modal-content`, in the three `dash-tips-exercise-modal` captures. It
  must exit 0, with the entry matched. A `height` or `width` row anywhere means a deleted height
  rule was doing work: that rule is restored with a comment saying what it does, and if it is
  the `equal-card-grid` rule, the class stays too. **Corrected:** the Tips rule's deletion gives
  `height` rows on the empty-state paragraph, and by the owner's decision it was not restored.
  - Two more states, each on desktop, tablet and phone, render the empty grid:
    `dash-tips-empty` (Smart picks with no exercises) and `dash-tips-library-empty` (the
    exercise list with no exercises). `dash-tips-loading` already rendered the Smart picks
    paragraph.
  - The file holds five entries: the modal's `align-items`, the paragraph's `height` and
    `block-size` from `29px` to `21px`, and its `transform-origin` and `perspective-origin`,
    which follow the box's centre from `… 14.5px` to `… 10.5px`, one entry per viewport.
  - The compare exits 0 with 39 rows: 3 for the modal and 36 for the paragraph, in nine
    captures. No row is a `width`, no `rect`, `meta` or `png` row appears beyond NOISE, and the
    empty, loading and modal pictures are byte-identical to `main`'s.
  - A bisect that restored only the Tips rule compared `identical` with `main` on those nine
    captures, so every paragraph row comes from that one deletion.
- **The built CSS.** A diff against `main`'s shows only the four deleted declarations, in the
  built `index-*.css` (where `theme.css` lands), `MealView-*.css` and `TipsView-*.css`.
- **The class commit** is proved by its own compare: the branch with the class gone against the
  branch with only the CSS deleted, with no expectation file. It must print `identical`, NOISE
  rows aside. The compare keys an element by its path and does not compare class names, so the
  tool's saved `.dom.html` files are compared too: with the class name, and the space before
  it, removed from the first set, every pair must be byte-identical. **Corrected:** two
  `dash-logs` files differ in React `useId` values, which vary from run to run; a control,
  `main` against the CSS commit, differs the same way. With those values normalised too, all
  98 pairs match.

### 2. The capture tool's noise rule (scratchpad only)

Today a screenshot that differs by at most 64 pixels is set aside as NOISE only when its capture
has no other row. `desktop-dash-tips` and `desktop-dash-calories-motion` flip between two
renderings with identical CSS (10 px, colour delta 1), so whenever a change also gives those
captures an expected style row, the flip is reported, and the last effort's expectation file
needed a `png` entry for it.

**The rule becomes:** with an expectation file, a screenshot difference of at most 64 pixels is
NOISE when no expectation names that screenshot and every other row in its capture matches an
expectation. Without an expectation file, the rule is unchanged. A screenshot difference the
file does name is never NOISE, so a `png` entry still works. The tool's header comment says the
same.

**The proof,** on the last effort's captures (`$S/t1/shots-main` and `$S/t1/shots-branch`):

- with its expectation file minus the `png` entry, the new tool exits 0 and prints NOISE for the
  tips screenshot, where the tool as it stands today, kept as a copy before the edit, exits 1.
  **Corrected:** in those captures the noisy screenshot is `desktop-dash-calories-motion`, not
  the tips one; the two flip between renderings with identical CSS;
- with the full file, the new tool still exits 0;
- with no file, the two tools print the same output.

### 3. The abort test (tests only)

All in `client/src/pages/dashboard/views/__tests__/TipsView.test.jsx`:

- **`:352-353`.** "The existing failure tests all break the metadata endpoint." is history. The
  failure tests at the top of the file (`:112-158`) are the ones that break the metadata
  endpoint, so the comment reads: "The failure tests at the top of this file all break the
  metadata endpoint. This is the other one, and it is the request that actually fills the page."
- **The abort test's comment** (`:417-420`) drops "That is the app working, not something to
  tell the visitor about.", which the describe's comment (`:414-415`) already says.
- **The 10 s timer** (`:428`, `:435-436`) goes. The first exercises request resolves after 10 s
  unless aborted, long after the test ends; nothing reads that answer. Without it, every
  exercises request hangs until aborted, so the comment says so: "Every exercises request hangs
  until it is aborted, so only an abort can write the error." `isFirst` and the
  `// The replacement never settles.` line go with it.
- **The act tick** (`:451-452`) stays, and its comment says why it is there even though
  `waitFor` ends with a 0 ms tick of its own: "An act-wrapped tick lets a stray catch's update
  render, so the check below does not rely on waitFor's own last tick."

**The proof.**

- The file's test count is unchanged (70).
- **The mutation the test exists for.** Deleting `if (cancelled) return;` in the exercises
  effect's `catch` (`TipsView.jsx:197`) lets the aborted request's rejection write the error,
  and the abort test must fail on its `p.error` check in each of three runs.

## How it ships

One PR per group, through the house process:

- one implementer at a time, who commits but never pushes;
- then a spec review, then a quality review;
- then the controller pushes, opens the PR and reports;
- each PR merges only on the owner's word.

| PR  | Item                                                         | Risk                                |
| --- | ------------------------------------------------------------ | ----------------------------------- |
| 0   | This spec and its plan                                       | none                                |
| 1   | The modal's stretch line, the repeated heights and the class | none, by screenshot and expectation |
| 2   | The abort test                                               | none, tests only                    |
| 3   | Close-out                                                    | none                                |

Every PR passes `format:check`, `lint` (0 warnings), `knip`, `typecheck`, `build` and `test`.
Neither PR changes what the client suite covers by more than a deleted assertion, so no coverage
is measured and no floor line changes.

## Not checked when this was written

- Whether the new state's click opens the modal in the capture's clock-controlled page. (The
  tablet (900 px) and phone viewports fall under the `max-width: 980px` block, so they render
  the modal in one column, and only desktop renders two.) **Checked:** it does, on all three
  viewports. The desktop picture shows the modal with its image and body side by side, and the
  dumps give the grid one column on tablet (`787px`) and phone (`317px`).
- Whether deleting the `align-items` line gives any derived style row besides `align-items`
  itself. If it does, and no row is a `width` or `height` and the pictures match, the plan says
  how to handle it. **Checked:** it does not. Each modal capture shows one row, `align-items`
  from `stretch` to `normal`, and its picture is byte-identical to `main`'s.
