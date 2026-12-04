# Repository clean-up, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove what the 2026-12-01 deep dive found: drift in the living docs, one dead CSS
block, copies of one rule, stale agent tooling and local clutter, without changing what the
app does.

**Architecture:** Eight PRs, one concern each, run one at a time with the lowest risk first
(spec decision 2), then a local clean-up that touches nothing in git, then a close-out. Each PR
carries its own proof: a guard that fails on the old drift, a screenshot compare, or the same
tests passing with exact coverage counts read before and after.

**Tech Stack:** React 19 + Vite, Express 5, Vitest with v8 coverage, Playwright, JSDoc type
checking, Prettier, knip, gh CLI.

**Status: done, 2026-12-04.**

- **Tasks:** 0 is #491, 1 #492, 2 #493, 3 #494, 4 #495, 5 #498, 6 #499, 7 #502 and 8 #500, all
  live; main is `59adef3`.
- **Advisory fixes:** two PRs outside the plan cleared new high advisories that failed every
  branch's audit while it ran. #496 moved `ws` to 8.23.0 and #501 `dompurify` to 3.5.0.
- **Local clean-up:** done. 102 merged branches deleted, the two `.claude-flow` folders
  removed, and the files at `D:\` deleted on the owner's OK.

Every file, line and figure below was read or measured on `e45feb8`, where CI and Deploy were
green. The spec, `docs/specs/2026-12-01-repo-cleanup-design.md`, holds the owner's decisions and
the findings each task cites by number.

Departures from the text below:

- **Every task: commit, then mutate.** Each task's mutation step comes before its commit, but
  `git checkout -- <file>` would then discard the uncommitted change, or fail on a new file. Each
  implementer committed first and ran the mutations on the committed tree.
- **Task 1:** the review added:
  - a floor of 120 links checked to the link guard (133 today), and the place each link resolves
    to in its message;
  - a prose-only list of its own to the env guard;
  - the full list of type-check assertions to `scripts/README.md`.
- **Task 2:**
  - It also deleted `theme.css`'s per-level `#303030` rule and its stale comment. The task
    listed `SummaryView.css` only.
  - Its probe could not succeed as written. Removing the per-level line changed nothing, because
    the base `.air-quality-badge` rule paints every level `#303030` on its own. Removing both
    rules changed the `good` capture by 1,486 px.
- **Task 3:**
  - The review found six more copies that the deep dive's scan of named definitions missed, and
    they are folded in: five inline `"lb" : "kg"` ternaries and `useProgression`'s copy of the
    `requestJson` body.
  - The `MAX_LOAD_KG === 1000` test became a contract assertion against the server's bound.
  - The `toLocalDateKey` test runs in three time zones.
  - The main chunk shrank, 482.59 kB to 482.27 kB, where the task expected it to grow.
- **Task 4:**
  - `registerMealDbRoutes.js` already imported from the service, so the two imports are merged;
    the separate one tripped `import-x/no-duplicates`.
  - The dashboard `validation.js` header now says that `validateBody` validates the body
    schemas.
- **Task 5:** the three Strava `getCsrf` helpers differed only in line breaks, so they share
  the helper too. That makes 13 copies, not 10.
- **Task 7:**
  - It was branched from Task 6's branch, because both edit CLAUDE.md, and rebased onto `main`
    after #499.
  - The code review ran the router on realistic prompts. It found that bare keywords from the
    table named a skill for ordinary prompts: "button", "modal", "sidebar", "navbar", "font",
    "prototype", "add skill", "find skill" and "before merging". For example, "the modal does
    not close on Escape" went to a UI-design skill, and `Object.prototype` went to the mockup
    tool. Each is now a phrase that states its intent, or is gone, and a test pins each former
    misfire.
  - The CLAUDE.md line reads "names the skill to invoke first for a prompt".
  - The second mutation put a general rule ahead of the named-tool block rather than moving the
    block, which breaks the same order.
- **Order:**
  - Tasks 5, 6 and 8 were reviewed while earlier PRs waited for a merge. Task 8 merged before
    Task 7, which touches none of its lines.
  - Each merge still went in alone, after the owner's word, with `main` green before the next.
- **#501's 14-day exception:** it took dompurify 3.5.0, published 11 days before. 3.4.18, the
  newest version past 14 days, still carried the high advisory, and the app never calls
  `doc.html()`, the only path that loads dompurify. The owner approved it.

Found while it ran, and left for the owner:

- **Load-cap text:** the cap is also written as text in `exerciseSets.js` ("2204 lb",
  "1000 kg") and as `ExerciseCard`'s input `max`.
- **Unit mapping:** the system → `{ heightUnit, weightUnit }` mapping is written three times.
- **`LOAD_STEP_TEXT`:** `SetPanel`'s `LOAD_STEP_TEXT` restates `LOAD_STEP`.
- **Error reads:** 14 error reads in `events.js` and `useDashboardData.js` differ from
  `requestJson` for a 2xx with an unreadable body.
- **Body validators:** `validateBody` in `apiSchemaService.js` sits beside the validator pair,
  and `getValidationMessage` is a near-copy with different wording.
- **`signUp`:** a `signUp` helper repeats in 10 integration tests, with six profiles.
- **SummaryView colours:** the weather badge's gradient (`SummaryView.css:216`) and 13 more
  SummaryView colour declarations lose to `theme.css`.
- **Decision record 0008:** it says the fresh-clone checklist runs the three hook scripts; it
  runs two.
- **Router on hand-backs:** the router hook also fires on a subagent's hand-back, which can
  contain "fail" or "error".
- **Skills outside the repo:** the skills the router names live outside the repository, so a
  fresh clone can be told to invoke one that is missing. "pre-merge" still sends "pre-merge
  checks are red" to code review.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `e45feb8`, re-read each cited line before editing it.
- **`S`** is the session scratchpad, as an absolute path with forward slashes. Runners, captures
  and gate output go there, never into the repository. Redirect each command to a file and read
  its exit code: a pipe reports only its last stage's.
- **Never read `server/.env`.** The server suite needs Postgres on 55432:
  `npm run postgres:local:start -w server`, which does not return when piped, so check that the
  port is listening instead.
- **Format as you go:** `npx prettier --write <each changed file>` before the gates. It also
  collapses the doubled blank line a deleted block leaves behind.
- **Gates before a PR is marked ready**, each as
  `npm run <gate> > "$S/<task>-<gate>.txt" 2>&1; echo "<gate> exit=$?"`: `format:check`, `lint`
  (0 warnings), `knip`, `typecheck`, `build` and `test`. Read the `Tests` line of each suite.
- **Exact coverage** (Tasks 3 to 5). On the new branch before any change, and again after it:

  ```bash
  npm -w client run build > "$S/build.txt" 2>&1; echo "build exit=$?"
  npm run test:coverage -w <client|server> -- --coverage.reporter=json-summary > "$S/<task>-cov-<before|after>.txt" 2>&1; echo "coverage exit=$?"
  ```

  Then print each metric's counts and slack, with that side's floors (client 99.2 / 95.7 / 99.4
  / 99.6, server 97.3 / 93.4 / 98.0 / 97.9):

  ```bash
  node -e "
  const side = process.argv[1];
  const floors = side === 'client'
    ? { statements: 99.2, branches: 95.7, functions: 99.4, lines: 99.6 }
    : { statements: 97.3, branches: 93.4, functions: 98.0, lines: 97.9 };
  const t = require('./' + side + '/coverage/coverage-summary.json').total;
  for (const [k, f] of Object.entries(floors))
    console.log(k, t[k].covered + '/' + t[k].total, 'slack', (t[k].covered - (f / 100) * t[k].total).toFixed(2));
  " <client|server>
  ```

  Every slack stays at 0 or above. Floors are never touched: these are fix PRs
  (`docs/specs/2026-10-10-readability-follow-up-design.md`, rule 3).

- **E2E** (Tasks 2 and 3): `npm -w client run build`, then
  `npm run test:e2e > "$S/<task>-e2e.txt" 2>&1; echo "e2e exit=$?"`. 52 tests pass. Runs close
  together trip the credential limiter (429s at sign-up, or "Too many attempts"): wait about 16
  minutes and rerun before debugging anything.
- **Mutations.** Each new test or guard is shown to fail on what it guards. Make the mutation
  with the Edit tool, confirm it applied with `git diff --stat`, run the one test file, see it
  fail, then `git checkout -- <file>`. An unapplied mutation and an uncaught one both read as
  "passed" (decision record 0015).
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  (`gh run list --branch main --limit 3`, `gh run watch <id> --exit-status`) before the next
  task starts. Report after each PR and wait for the owner's go-ahead.

---

## Task 0: The spec and this plan

**Branch:** `docs/repo-cleanup-plan`, the PR that carries this file.

**Files:**

- Create: `docs/specs/2026-12-01-repo-cleanup-design.md`
- Create: `docs/plans/2026-12-01-repo-cleanup.md`
- Modify: `docs/README.md`

- [ ] **Step 1: Index both.** In `docs/README.md`, after the line for
      `plans/2026-11-30-review-follow-ups.md`, add:

  ```markdown
  - [2026-12-01 — Repository clean-up: docs drift, a dead CSS block, copies of one rule, the agent tooling, local clutter](plans/2026-12-01-repo-cleanup.md)
  ```

  and after the line for `specs/2026-11-19-pages-tests-and-checkjs-design.md`, add:

  ```markdown
  - [2026-12-01 — Repository clean-up](specs/2026-12-01-repo-cleanup-design.md)
  ```

- [ ] **Step 2: Check.** `npx prettier --check docs` and `npm run test:scripts`, each exit 0.
- [ ] **Step 3: Commit, push and open the PR.**

---

## Task 1: Docs drift, and two guards

Spec findings 1 to 6. **Branch:** `docs/cleanup-drift`.

**Files:**

- Test: `scripts/__tests__/repo-invariants.test.mjs` (the env block, `:152-189`; a new block
  after the decision records, which end at `:896`)
- Modify: `docs/adr/README.md:3`
- Modify: `README.md:26-30`, `:47` and `:174`
- Modify: `scripts/README.md:21`, `:34-36` and `:37-39`
- Modify: five plans' status lines
- Modify: `.github/pull_request_template.md`

- [ ] **Step 1: Write the two guards.** In `scripts/__tests__/repo-invariants.test.mjs`, add this
      test inside `describe("env.example stays in sync with the code", …)`, after the test
      "every variable the server reads is listed in env.example":

  ```js
  test("the README's environment tables list exactly env.example's keys", () => {
    // README.md's "Environment Variables" tables are a second, hand-kept copy of
    // env.example, so a key added to one alone drifts unseen: CLIENT_DIST_PATH was
    // missing from them until 2026-12-01. NODE_ENV is described in the prose
    // beside them, because it is read rather than configured.
    const readme = readFileSync(path.join(repoRoot, "README.md"), "utf8").replace(/\r\n/g, "\n");
    const start = readme.indexOf("\n## Environment Variables\n");
    expect(start, "README.md has no Environment Variables section").toBeGreaterThan(-1);
    const end = readme.indexOf("\n## ", start + 1);
    const documented = new Set(
      readme
        .slice(start, end === -1 ? undefined : end)
        .split("\n")
        .filter((line) => line.startsWith("| `"))
        .flatMap((line) => line.split("|")[1].match(/`[A-Z][A-Z_0-9]*`/g) ?? [])
        .map((name) => name.slice(1, -1))
    );
    const expected = [...exampleKeys].filter((key) => !RUNTIME_SET.has(key)).sort();
    expect([...documented].sort()).toEqual(expected);
  });
  ```

  Then, after the closing `});` of `describe("the decision records", …)`, add:

  ```js
  describe("relative links in the living docs", () => {
    // Plans and specs are dated records, so a link in one may name what has since
    // moved. Every other markdown file is kept current, and a link that resolves
    // nowhere is a pointer nobody can follow: docs/adr/README.md linked
    // ../CLAUDE.md, one folder short, until 2026-12-01.
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    const known = new Set(tracked);
    for (const file of tracked) {
      for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) {
        known.add(dir);
      }
    }
    const docs = tracked.filter(
      (file) =>
        file.endsWith(".md") &&
        !/^docs\/(plans|specs)\//.test(file) &&
        existsSync(path.join(repoRoot, file))
    );

    test("every relative link resolves to a tracked file or folder", () => {
      expect(docs.length, "the sweep found too few markdown files").toBeGreaterThanOrEqual(25);
      const broken = [];
      for (const doc of docs) {
        const text = readFileSync(path.join(repoRoot, doc), "utf8");
        for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
          const target = match[1].replace(/#.*$/, "");
          // An anchor in the same file, or a URL with a scheme.
          if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
          const resolved = path.posix
            .normalize(path.posix.join(path.posix.dirname(doc), target))
            .replace(/\/$/, "");
          if (!known.has(resolved)) broken.push(`${doc} -> ${match[1]}`);
        }
      }
      expect(broken, "point each link at a file the repository holds").toEqual([]);
    });
  });
  ```

- [ ] **Step 2: Watch both fail.**
      `npm run test:scripts > "$S/t1-red.txt" 2>&1; echo "exit=$?"` exits 1 with exactly two
      failures: the env test's expected list holds `CLIENT_DIST_PATH` and the README's does
      not, and the link test lists `docs/adr/README.md -> ../CLAUDE.md`. 30 living markdown
      files were swept.

- [ ] **Step 3: Fix those two.** In `docs/adr/README.md:3`, replace
      ``[`CLAUDE.md`](../CLAUDE.md)`` with ``[`CLAUDE.md`](../../CLAUDE.md)``. In
      `README.md`, after the row that starts `` | `CLIENT_ORIGIN` / `CLIENT_ORIGINS` `` (line
      174), add this row, then run `npx prettier --write README.md` to realign the table:

  ```markdown
  | `CLIENT_DIST_PATH` | Where the built client is; set it only when the bundle is not at `client/dist` | `client/dist` beside the server |
  ```

- [ ] **Step 4: Watch both pass.** `npm run test:scripts` exits 0.

- [ ] **Step 5: The README's layout tree** (finding 3). Replace `README.md:26-30`:

  ```text
  |       |-- components/       # shared components: modal portal
  |       |-- hooks/            # shared hooks: scroll lock, close on Escape
  |       |-- pages/            # one folder per route: auth, dashboard, home,
  |       |                     #   workout-result; home also holds the preview
  |       |                     #   walkthrough and physique silhouette, which only it uses
  ```

  with:

  ```text
  |       |-- components/       # shared components: modal portal, offline hint, swap step
  |       |-- hooks/            # shared hooks: scroll lock, close on Escape, focus trap,
  |       |                     #   connection state
  |       |-- pages/            # one folder per route: auth, dashboard, home, workout (the
  |       |                     #   in-gym session), workout-result; home also holds the
  |       |                     #   preview walkthrough and physique silhouette, which only
  |       |                     #   it uses
  ```

  and `README.md:47`, `|-- security/                 # audit-ci allowlist and advisory reviews`,
  with `|-- security/                 # audit-ci allowlist, advisory reviews, gitleaks config`.

- [ ] **Step 6: `scripts/README.md`** (finding 2, and the two new guards). Replace line 21:

  ```markdown
  - `env.example` lists exactly the variables the server reads;
  ```

  with:

  ```markdown
  - `env.example` lists exactly the variables the server reads, and the README's environment
    tables list exactly its keys, less `NODE_ENV`;
  ```

  Replace lines 34-36:

  ```markdown
  - every decision-record path named outside the dated plans and specs exists,
    `docs/adr/README.md` lists each record once and in order, and `CLAUDE.md` stays at or
    under `CLAUDE_MD_MAX_BYTES`;
  ```

  with:

  ```markdown
  - every decision-record path named outside the dated plans and specs exists, and every
    relative link in a markdown file outside them resolves; `docs/adr/README.md` lists each
    record once and in order, and `CLAUDE.md` stays at or under `CLAUDE_MD_MAX_BYTES`;
  ```

  Replace lines 37-39:

  ```markdown
  - every `// @ts-check` sits before its file's first statement, where TypeScript reads it,
    `TYPE_CHECKED_FILES` matches the files that carry one, both tsconfigs keep `strict` on and
    `checkJs` off, and CI runs `npm run typecheck`.
  ```

  with:

  ```markdown
  - `strict` and `checkJs` are on in all four tsconfigs, so every file under `client/src` and
    `server/src` is checked and none carries a `// @ts-check` pragma; every named helper in a
    test file types its parameters; and CI runs `npm run typecheck`.
  ```

- [ ] **Step 7: The five status lines** (finding 5). Before writing each, confirm its PRs with
      `git log --merges --format='%h %ad %s' --date=short` and the plan's own task list. Each
      edit replaces only the start of the line: the `old` text below with the `new`.

  `docs/plans/2026-10-16-readability-follow-up-phase-5.md:11`:

  ```text
  old: **Status:** complete as a plan; nothing in it has been run against the repository. Every count
  new: **Status: done 2026-10-17** (#236 to #245; main `a86daa3`). Every count
  ```

  `docs/plans/2026-10-17-readability-follow-up-phase-6.md:11`:

  ```text
  old: **Status:** complete as a plan; nothing in it has been run against the repository except read-only commands. Every count
  new: **Status: done 2026-10-18** (#247 to #251; main `cb821a1`). Every count
  ```

  `docs/plans/2026-10-22-readability-follow-up-open-items.md:11`:

  ```text
  old: **Status:** complete as a plan; nothing in it has been run against the repository except read-only commands. Every code change
  new: **Status: done 2026-10-24** (#254 to #277, less #258 and #273 to #275, which were separate PRs; main `95fc7e5`). Every code change
  ```

  `docs/plans/2026-10-24-parked-items.md:11`:

  ```text
  old: **Status: a plan, not a measurement.** Unlike the open-items plan, nothing here was applied
  new: **Status: done 2026-10-29** (#285, #287 to #290 and #292 to #294; main `e25ea2c`). It was written as a plan, not a measurement: unlike the open-items plan, nothing here was applied
  ```

  `docs/plans/2026-11-29-inspection-follow-ups.md:21`:

  ```text
  old: **Status: a plan.** Every file
  new: **Status: done 2026-11-30** (Tasks 1 to 7 are #477, #478, #482, #480, #479, #476 and #481, all live; main `ac9dcb4`). Every file
  ```

- [ ] **Step 8: The PR template** (finding 6). In `.github/pull_request_template.md`, after
      ``- [ ] `npm run format:check` — exit 0``, add:

  ```markdown
  - [ ] `npm run typecheck` — exit 0
  - [ ] `npm run knip` — exit 0
  ```

- [ ] **Step 9: Mutations.** One at a time, each run with
      `npx vitest run scripts/__tests__/repo-invariants.test.mjs` and restored:
  1. `docs/adr/README.md` back to `../CLAUDE.md`: the link test fails, naming it.
  2. The `CLIENT_DIST_PATH` row deleted: the env test fails, naming it.
  3. A row ``| `NOT_IN_ENV_EXAMPLE` | x | y |`` added to the first env table: the env test
     fails, naming it.

- [ ] **Step 10: Gates.** All six; `test:scripts` reports two more tests than on `main`.
- [ ] **Step 11: Commit and open the PR.**

  ```bash
  git add scripts/__tests__/repo-invariants.test.mjs README.md docs/adr/README.md scripts/README.md docs/plans .github/pull_request_template.md
  git commit -F "$S/t1-msg.txt"
  ```

  with `$S/t1-msg.txt` written by the Write tool:

  ```text
  docs: fix drift in the living docs, and guard two kinds of it

  The ADR index linked ../CLAUDE.md, one folder short. The scripts README
  still described the type-check pragmas M4 removed. The README's layout
  left out pages/workout/, and its environment tables, a hand copy of
  env.example, had lost CLIENT_DIST_PATH. Five plans still said they had
  not run, and the PR template left out typecheck and knip.

  Two invariants now fail on the mechanical kinds: a relative link in a
  living doc that resolves nowhere, and an environment table that is not
  env.example's keys.

  Co-Authored-By: claude-flow <ruv@ruv.net>
  ```

---

## Task 2: The dead air-quality colours

Spec finding 7. **Branch:** `chore/drop-dead-aqi-colours`.

**Files:**

- Modify: `client/src/pages/dashboard/views/SummaryView.css:232-257`
- Scratch, not committed: `$S/tools/capture.mjs`

- [ ] **Step 1: Write the capture tool.** Copy the `capture.mjs` block from
      `docs/plans/2026-10-16-readability-follow-up-phase-4.md` (Tools section, the block after
      the line "`capture.mjs`:") to `$S/tools/capture.mjs` with the Write tool, not a heredoc,
      which loses backslashes. Read that section's notes on running it.

- [ ] **Step 2: Teach it the air-quality badge.** No state shows the badge today: geolocation is
      denied, so the dashboard never asks for a reading. Three edits:
  1. In `routeApi`, take an `airQuality` answer and serve it. Replace the signature line with:

     ```js
     const routeApi = async (context, { signedIn, hold = [], dashboard = DASHBOARD, progression = { progression: null }, airQuality = null }, unmocked) => {
     ```

     and after the line `if (p === "/api/dashboard/progression") return json(200, progression);` add:

     ```js
     if (p === "/api/air-quality/current" && airQuality) return json(200, airQuality);
     ```

  2. In the capture loop, replace the `browser.newContext({ … permissions: [] })` call with:

     ```js
     const context = await browser.newContext({
       viewport,
       deviceScaleFactor: 1,
       locale: "en-US",
       timezoneId: "UTC",
       permissions: state.geo ? ["geolocation"] : [],
       ...(state.geo ? { geolocation: { latitude: 51.5072, longitude: -0.1276 } } : {})
     });
     ```

  3. Just above `const STATES = [`, add the seven states, one per level the route answers:

     ```js
     // The summary's air-quality badge at each level the route answers, with
     // geolocation granted so the dashboard asks for a reading. The weather request
     // that comes with it stays unmocked and answers 404.
     const AQI_LEVELS = [
       "Good",
       "Moderate",
       "Unhealthy for Sensitive Groups",
       "Unhealthy",
       "Very Unhealthy",
       "Hazardous",
       "Unknown"
     ];
     const aqiSlug = (level) => level.toLowerCase().replace(/[^a-z0-9]+/g, "-");
     const airQualityAt = (level) => ({
       summary: {
         level,
         workoutType: "Train as planned",
         guidance: "Capture guidance.",
         primaryPollutant: "PM2.5",
         pm25: 8,
         pm25NowCast: 8,
         aqiUs: 33
       },
       location: { name: "Capture station", city: "London" },
       pollutants: []
     });
     const AQI_STATES = AQI_LEVELS.map((level) => ({
       name: `dash-aqi-${aqiSlug(level)}`,
       motion: "reduce",
       path: "/dashboard",
       api: { ...SIGNED_IN, airQuality: airQualityAt(level) },
       geo: true,
       viewports: ["desktop"],
       reach: async (page) => {
         await advanceUntil(
           page,
           has,
           `.air-quality-badge.air-quality-${aqiSlug(level)}`,
           `the ${level} badge`
         );
         await advance(page, 1000);
       },
       check: () => (document.querySelector(".air-quality-badge") ? null : "no air-quality badge")
     }));
     ```

     and add `...AQI_STATES,` to `STATES`, right after `...BASE_STATES,`. `aqiSlug` is
     SummaryView's own transform (`SummaryView.jsx:149-151`).

- [ ] **Step 3: Capture before.** On the branch, before any change:

  ```bash
  npm run build > "$S/t2-build0.txt" 2>&1; echo "build exit=$?"
  node "$S/tools/capture.mjs" "D:/ai-workout" "$S/shots/aqi-before" > "$S/t2-cap0.txt" 2>&1; echo "capture exit=$?"
  ```

  Exit 0. The log lists seven `desktop-dash-aqi-*` captures, and its unmocked line names
  `/api/weather/recommendation`.

- [ ] **Step 4: Prove the states see the badge's colour.** Take one more capture of the same
      build:
      `CAPTURE_ONLY=desktop-dash-aqi-good node "$S/tools/capture.mjs" "D:/ai-workout" "$S/shots/aqi-good-base"`.
      Then delete the line `.dashboard-page .summary-view .air-quality-good,` from
      `client/src/pages/dashboard/styles/theme.css` (line 462). Rebuild, capture the same state
      into `$S/shots/aqi-good-probe`, and run
      `node "$S/tools/capture.mjs" compare "$S/shots/aqi-good-base" "$S/shots/aqi-good-probe"`.
      It must report a background difference on the badge: the green gradient shows once the
      gray override no longer covers `good`. Then
      `git checkout -- client/src/pages/dashboard/styles/theme.css`.

- [ ] **Step 5: Delete the dead block.** Remove from `SummaryView.css` exactly this, from the
      comment through the `unknown` rule and the blank line after it:

  ```css
  /* SummaryView adds air-quality-<level> from the reading's level. theme.css's badge rules
     are more specific, so they replace these backgrounds. */
  .summary-view .air-quality-good {
    background: linear-gradient(130deg, rgba(34, 197, 94, 0.85), rgba(22, 163, 74, 0.72));
  }

  .summary-view .air-quality-moderate {
    background: linear-gradient(130deg, rgba(250, 204, 21, 0.9), rgba(234, 179, 8, 0.76));
  }

  .summary-view .air-quality-unhealthy-for-sensitive-groups {
    background: linear-gradient(130deg, rgba(249, 115, 22, 0.9), rgba(234, 88, 12, 0.76));
  }

  .summary-view .air-quality-unhealthy {
    background: linear-gradient(130deg, rgba(239, 68, 68, 0.9), rgba(220, 38, 38, 0.78));
  }

  .summary-view .air-quality-very-unhealthy {
    background: linear-gradient(130deg, rgba(124, 58, 237, 0.92), rgba(109, 40, 217, 0.8));
  }

  .summary-view .air-quality-hazardous,
  .summary-view .air-quality-unknown {
    background: linear-gradient(130deg, rgba(76, 29, 149, 0.92), rgba(88, 28, 135, 0.8));
  }
  ```

- [ ] **Step 6: Capture after and compare.** Rebuild, capture into `$S/shots/aqi-after`, then
      `node "$S/tools/capture.mjs" compare "$S/shots/aqi-before" "$S/shots/aqi-after" > "$S/t2-cmp.txt" 2>&1; echo "compare exit=$?"`.
      Expected: `identical`, exit 0, across every state, the seven new ones included.
- [ ] **Step 7: Gates and E2E.** Note the built CSS's size against `main`'s: it shrinks.
- [ ] **Step 8: Commit and open the PR**, pasting the compare output and Step 4's probe result.
      Message: `chore(client): delete the air-quality colours theme.css always overrides`,
      with a body saying the badge stays gray (owner decision 3) and how the capture proved it.

---

## Task 3: The client's copies

Spec finding 8, client rows. **Branch:** `refactor/client-one-rule-copies`.

**Files:**

- Modify: `client/src/app/units.js` (`:2-5` header, `:83-94`, `:185-192`)
- Modify: `client/src/pages/dashboard/hooks/useDashboardMetrics.js:10`, `:31-37`, `:237`, `:253`, `:282`
- Modify: `client/src/pages/dashboard/planWeek.js:6-17`, `:23`, `:37`, `:64`
- Modify: `client/src/app/exerciseSets.js:45`; `client/src/app/workoutSession.js:6`, `:84`
- Modify: `client/src/app/network.js`; `client/src/app/planSwaps.js`; `client/src/app/strava.js`
- Modify: `client/src/pages/dashboard/views/CaloriesView.jsx`, `SummaryView.jsx`, `WorkoutsView.jsx`
- Modify: `client/src/pages/workout/SessionPage.jsx:48`, `:60`; `client/src/pages/workout/components/SetPanel.jsx:10`, `:33`
- Modify: `client/src/app/requestBodies.js:165` (a comment)
- Test: `client/src/app/__tests__/units.test.js`, `exerciseSets.test.js`, `network.test.js`

- [ ] **Step 1: Coverage before** (Conventions), client.

- [ ] **Step 2: A failing test for `toLocalDateKey`.** In `units.test.js`, add `toLocalDateKey` to
      the import from `"../units.js"`, and after `describe("getLocalDateKey", …)` add:

  ```js
  describe("toLocalDateKey", () => {
    test("is a date's own local day, padded, whatever its UTC day", () => {
      // 23:30 local on 2 March: west of UTC that is already 3 March in UTC.
      expect(toLocalDateKey(new Date(2026, 2, 2, 23, 30, 0))).toBe("2026-03-02");
      expect(toLocalDateKey(new Date(2026, 0, 5, 0, 0, 0))).toBe("2026-01-05");
    });
  });
  ```

  `npm run test -w client -- src/app/__tests__/units.test.js` fails: `toLocalDateKey` is not a
  function.

- [ ] **Step 3: Write it.** In `units.js`, replace `getLocalDateKey` and its comment (`:83-94`)
      with:

  ```js
  /**
   * `date` as YYYY-MM-DD in the visitor's own time zone. Built from local getters,
   * because toISOString would give the UTC date. getLocalDateKey and the
   * dashboard's date keys share it.
   * @param {Date} date
   */
  export const toLocalDateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  /** Today as YYYY-MM-DD in the visitor's own time zone, the date the log forms default to. */
  export const getLocalDateKey = () => toLocalDateKey(new Date());
  ```

  In the header, change "today's local date key" to "local date keys". The units tests pass.

- [ ] **Step 4: The dashboard's two copies use it.** In `useDashboardMetrics.js`, change line 10
      to `import { toLocalDateKey, toNumberOrNull } from "../../../app/units";`, delete lines
      31-37 (`/** @param {Date} date */` and `const toDateKey = …` through its `};`), and change
      `toDateKey(` to `toLocalDateKey(` at the three calls (`:237`, `:253`, `:282`). In
      `planWeek.js`, add `import { toLocalDateKey } from "../../app/units";` after the
      `../../app/plans` import, delete lines 11-17 (the same two pieces), and change
      `toDateKey(` to `toLocalDateKey(` at its three calls (`:23`, `:37`, `:64`).
      `git grep -n "toDateKey" -- client/src` must find nothing.

- [ ] **Step 5: A failing test for `MAX_LOAD_KG`.** In `exerciseSets.test.js`, add `MAX_LOAD_KG` to
      the import, and add:

  ```js
  test("MAX_LOAD_KG is the API's load cap, 006_exercise_sets.sql's check", () => {
    expect(MAX_LOAD_KG).toBe(1000);
  });
  ```

  It fails: `MAX_LOAD_KG` is undefined. In `exerciseSets.js`, replace `const MAX_LOAD_KG = 1000;`
  (`:45`) with:

  ```js
  /** The heaviest load the API takes, in kg (006_exercise_sets.sql's check). */
  export const MAX_LOAD_KG = 1000;
  ```

  In `workoutSession.js`, change line 6 to
  `import { MAX_CARDS, MAX_LOAD_KG, MAX_SETS, fromLoadKg, toLoadKg } from "./exerciseSets";` and
  delete line 84, `const MAX_LOAD_KG = 1000;`. Both test files pass.

- [ ] **Step 6: Failing tests for `requestJson`.** In `network.test.js`, change the import to
      `import { fetchWithTimeout, requestJson } from "../network.js";` and add at the end:

  ```js
  /**
   * A stand-in for apiFetch's answer: `ok`, and a body that parses to `body`, or
   * fails to parse when `body` is an Error.
   * @param {boolean} ok
   * @param {unknown} body
   */
  const answer = (ok, body) => ({
    ok,
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body))
  });

  describe("requestJson", () => {
    test("returns the parsed answer of a request that succeeds", async () => {
      const apiFetch = vi.fn().mockResolvedValue(answer(true, { done: 1 }));

      await expect(
        requestJson(apiFetch, "/api/x", { method: "POST" }, "Try again.")
      ).resolves.toEqual({
        done: 1
      });
      expect(apiFetch).toHaveBeenCalledWith("/api/x", { method: "POST" });
    });

    test("throws the server's message for a refusal", async () => {
      const apiFetch = vi.fn().mockResolvedValue(answer(false, { error: "No such plan." }));

      await expect(requestJson(apiFetch, "/api/x", undefined, "Try again.")).rejects.toThrow(
        "No such plan."
      );
    });

    test("throws the fallback when the refusal says nothing it can read", async () => {
      const unreadable = vi.fn().mockResolvedValue(answer(false, new SyntaxError("bad json")));
      const silent = vi.fn().mockResolvedValue(answer(false, {}));

      await expect(requestJson(unreadable, "/api/x", undefined, "Try again.")).rejects.toThrow(
        "Try again."
      );
      await expect(requestJson(silent, "/api/x", undefined, "Try again.")).rejects.toThrow(
        "Try again."
      );
    });
  });
  ```

  `npm run test -w client -- src/app/__tests__/network.test.js` fails: `requestJson` is not a
  function.

- [ ] **Step 7: Move `send` into `network.js` as `requestJson`.** Replace `network.js`'s header
      with:

  ```js
  /**
   * fetch with a deadline, for the dashboard's reads, App's session check and
   * every apiFetch request, telling the connection store whether each got an
   * answer; and requestJson, an API request's answer or its error.
   */
  ```

  and append:

  ```js
  /** @typedef {import("../../../server/src/services/http/errorResponseService.js").ErrorBody} ErrorBody */

  /**
   * The parsed answer to `apiFetch(path, options)`, or an Error with the server's
   * message, or `fallback` when the refusal says nothing it can read. The read
   * holds either, so it is typed as the refusal; each caller casts what it
   * returns to its route's answer. The swap and Strava requests share it.
   * @param {ApiFetch} apiFetch
   * @param {string} path
   * @param {RequestInit | undefined} options
   * @param {string} fallback
   * @returns {Promise<unknown>}
   */
  export const requestJson = async (apiFetch, path, options, fallback) => {
    const response = await apiFetch(path, options);
    const data = /** @type {ErrorBody} */ (await response.json().catch(() => ({})));
    if (!response.ok) throw new Error(data?.error || fallback);
    return data;
  };
  ```

  In `planSwaps.js`, add `import { requestJson } from "./network";` after the `./requestBodies`
  import; delete the `ErrorBody` typedef line (`:23`) and `send` with its comment (`:31-46`);
  and change each `send(` to `requestJson(` (three calls). In `strava.js`, add
  `import { requestJson } from "./network";` after the header; delete the `ErrorBody` typedef
  line (`:14`) and `send` with its comment (`:24-39`); and change each `send(` to
  `requestJson(` (four calls). `git grep -n -w "send" -- client/src/app/planSwaps.js client/src/app/strava.js`
  must find nothing. The network, planSwaps and strava tests pass.

- [ ] **Step 8: A failing test for `weightUnit`.** In `units.test.js`, change the import's
      `bodyWeightUnit,` to `weightUnit,` (keep the list in order), and replace the first test of
      `describe("body weight in the region's unit", …)` with:

  ```js
  test("is kg, or lb for the imperial system, for body weight and loads alike", () => {
    expect(weightUnit("metric")).toBe("kg");
    expect(weightUnit("imperial")).toBe("lb");
  });
  ```

  It fails: `weightUnit` is not a function.

- [ ] **Step 9: Rename `bodyWeightUnit` to `weightUnit`.** In `units.js`, replace `:185-192` with:

  ```js
  /**
   * The unit a weight is shown and typed in, body weight and loads alike: kg, or
   * lb for the imperial system. Body weight is stored in pounds and loads in kg,
   * whatever the region (owner decision, 2026-11-29).
   * @param {string} measurementSystem
   * @returns {"kg" | "lb"}
   */
  export const weightUnit = (measurementSystem) => (measurementSystem === "imperial" ? "lb" : "kg");
  ```

  Then the callers:
  - `CaloriesView.jsx`: in the units import, drop `bodyWeightUnit,` and add `weightUnit` last;
    `const unit = bodyWeightUnit(system);` becomes `const unit = weightUnit(system);`.
  - `SummaryView.jsx`: the same import change; `:37` becomes `const unit = weightUnit(system);`;
    `:119`, `const weightUnit = bodyWeightUnit(system);`, becomes
    `const weightLabel = weightUnit(system);`, so the local no longer shadows the import; and
    `:486` and `:489` read `weightLabel` in place of `weightUnit`.
  - `WorkoutsView.jsx`: the same import change; `:492` calls `weightUnit(measurementSystem)`.
  - `requestBodies.js:165`: the comment's `(bodyWeightUnit)` becomes `(weightUnit)`.
  - `SessionPage.jsx`: add `import { weightUnit } from "../../app/units";` after the
    `../../app/exerciseSets` import, delete `:48`,
    `const UNIT = { metric: "kg", imperial: "lb" };`, and in `loadText` (`:60`) change
    `${UNIT[system]}` to `${weightUnit(system)}`.
  - `SetPanel.jsx`: add `import { weightUnit } from "../../../app/units";` after the
    `workoutSession` import, delete `:10`, `const UNIT = { metric: "kg", imperial: "lb" };`, and
    at `:33` change `${UNIT[system]}` to `${weightUnit(system)}`.

  Both workout-page callers type `system` as `"metric" | "imperial"`, so no label changes.
  `git grep -n -E "bodyWeightUnit|\bUNIT\[" -- client/src` must find nothing. The units tests
  pass.

- [ ] **Step 10: Mutations.** One at a time, each restored:
  1. `toLocalDateKey`: `getMonth() + 1` becomes `getMonth()`. The units tests fail.
  2. `requestJson`: `data?.error || fallback` becomes `fallback`. "throws the server's message"
     fails.
  3. `weightUnit`: `"lb" : "kg"` becomes `"kg" : "lb"`. The units test fails.
  4. `MAX_LOAD_KG`: `1000` becomes `999`. The exerciseSets test fails.

- [ ] **Step 11: Gates, coverage after and E2E.** The client suite has 5 more tests than on
      `main`. Every coverage slack stays at 0 or above: the copies removed were covered, so
      each percentage may dip by a few hundredths. The main chunk (`dist/assets/index-*.js`)
      grows by `requestJson`'s few bytes, because `network.js` is eager; say so in the PR.
- [ ] **Step 12: Commit and open the PR.** Message:
      `refactor(client): one copy of each rule the dashboard, the session and the API calls shared`,
      with a body listing the four rules and that no behaviour changes.

---

## Task 4: The server's copies

Spec finding 8, server rows. **Branch:** `refactor/server-one-rule-copies`.

**Files:**

- Modify: `server/src/services/http/requestValidationService.js`
- Modify: `server/src/routes/dashboard/validation.js` (header, `:6`, `:49-81`)
- Modify: `server/src/routes/external/validation.js` (header, `:7`, `:64-107`)
- Modify: the nine routes that import the pair (Step 5)
- Modify: `server/src/services/integrations/stravaConfig.js`, `stravaSubscriptions.js`
- Test: `server/src/services/http/__tests__/requestValidationService.test.js`,
  `server/src/services/integrations/__tests__/stravaConfig.test.js`

- [ ] **Step 1: Coverage before** (Conventions), server, with Postgres up and `client/dist`
      built.

- [ ] **Step 2: Failing tests for the pair.** In `requestValidationService.test.js`, change the
      import to
      `import { getSchemaValidationMessage, validateParams, validateQuery, validateSchemaInput } from "../requestValidationService.js";`
      and add at the end:

  ```js
  describe("validateQuery and validateParams", () => {
    const schema = z.object({ limit: z.coerce.number().int().min(1) });
    // A response that records what a validator answers.
    const fakeRes = () => {
      /** @type {{ statusCode: number | null, body: unknown }} */
      const sent = { statusCode: null, body: null };
      /** @type {import("../apiSchemaService.js").JsonResponse} */
      const res = {
        status: (code) => {
          sent.statusCode = code;
          return {
            json: (body) => {
              sent.body = body;
              return body;
            }
          };
        }
      };
      return { res, sent };
    };

    test("returns the parsed query and answers nothing when it is valid", () => {
      const { res, sent } = fakeRes();

      expect(validateQuery({ query: { limit: "5" } }, res, schema)).toEqual({ limit: 5 });
      expect(sent.statusCode).toBeNull();
    });

    test("answers 400 with the first issue and returns null when it is not", () => {
      const { res, sent } = fakeRes();

      expect(validateQuery({ query: { limit: "0" } }, res, schema)).toBeNull();
      expect(sent.statusCode).toBe(400);
      expect(sent.body).toEqual({ error: expect.stringMatching(/^limit: /) });
    });

    test("answers with options.message in place of the issue when one is given", () => {
      const { res, sent } = fakeRes();

      validateQuery({ query: {} }, res, schema, { message: "Pick a limit." });
      expect(sent.body).toEqual({ error: "Pick a limit." });
    });

    test("names options.fallbackPath for an issue with no path, and reads no query as empty", () => {
      const rootSchema = z.object({}).refine(() => false, { message: "never" });
      const { res, sent } = fakeRes();

      expect(validateQuery({}, res, rootSchema, { fallbackPath: "search" })).toBeNull();
      expect(sent.body).toEqual({ error: "search: never" });
    });

    test("validateParams reads req.params", () => {
      const { res, sent } = fakeRes();

      expect(validateParams({ params: { limit: "2" } }, res, schema)).toEqual({ limit: 2 });
      expect(validateParams({ params: {} }, res, schema)).toBeNull();
      expect(sent.statusCode).toBe(400);
    });
  });
  ```

  `npm run test -w server -- src/services/http/__tests__/requestValidationService.test.js`
  fails: `validateQuery` is not a function.

- [ ] **Step 3: Write the pair in the service.** Replace its header with:

  ```js
  /**
   * Validates a query string or route params against a zod schema.
   * validateSchemaInput returns the result for the caller to answer; validateQuery
   * and validateParams answer a failure with a 400 themselves. Used by the
   * dashboard and external routes.
   */
  ```

  and append the external pair, which is the superset, with its type path made local:

  ```js
  /**
   * How validateQuery and validateParams answer a failure: the field to name when
   * the issue carries no path, and a fixed message in place of the issue's.
   * @typedef {{ fallbackPath?: string, message?: string }} ValidationOptions
   */

  /**
   * Validates `req.query` against `schema` and returns the parsed data. On failure
   * it answers 400 and returns null, so the route stops on a null. The error is
   * the first schema issue unless `options.message` gives a fixed one instead;
   * `options.fallbackPath` names the field when that issue carries no path.
   *
   * @template {import("zod").ZodType} S
   * @param {{ query?: unknown }} req
   * @param {import("./apiSchemaService.js").JsonResponse} res
   * @param {S} schema
   * @param {ValidationOptions} [options]
   * @returns {import("zod").output<S> | null}
   */
  export const validateQuery = (req, res, schema, options = {}) => {
    const { fallbackPath = "query", message = "" } = options;
    const { data, error } = validateSchemaInput(schema, req.query || {}, fallbackPath);
    if (!error) return data;
    res.status(400).json({ error: message || error });
    return null;
  };

  /**
   * The same as validateQuery, for `req.params`.
   *
   * @template {import("zod").ZodType} S
   * @param {{ params?: unknown }} req
   * @param {import("./apiSchemaService.js").JsonResponse} res
   * @param {S} schema
   * @param {ValidationOptions} [options]
   * @returns {import("zod").output<S> | null}
   */
  export const validateParams = (req, res, schema, options = {}) => {
    const { fallbackPath = "params", message = "" } = options;
    const { data, error } = validateSchemaInput(schema, req.params || {}, fallbackPath);
    if (!error) return data;
    res.status(400).json({ error: message || error });
    return null;
  };
  ```

  The test file passes.

- [ ] **Step 4: Delete the two copies.** In `routes/dashboard/validation.js`, delete `:49-82`:
      the `/**` that opens `validateQuery`'s comment through the closing `};` of
      `validateParams` (`:81`) and the blank line after it, and the import of
      `validateSchemaInput` (`:6`). Its header becomes:

  ```js
  /**
   * Query, params and body schemas for the dashboard routes.
   * requestValidationService.js validates a request against them.
   */
  ```

  In `routes/external/validation.js`, delete `:64-107`, from `/**` above
  `* How a validator answers a failure` to the end of the file, and the import of
  `validateSchemaInput` (`:7`). Its header becomes:

  ```js
  /**
   * Query and params schemas for the external-data routes (weather, air quality,
   * wger and TheMealDB). requestValidationService.js validates a request against
   * them.
   */
  ```

- [ ] **Step 5: The routes import the pair from the service.**
  - `routes/dashboard/registerDashboardReadRoutes.js:5` becomes two imports:
    `import { validateQuery } from "../../services/http/requestValidationService.js";` and
    `import { dashboardPaginationQuerySchema } from "./validation.js";`.
  - `routes/dashboard/registerPlanSwapRoutes.js:14-21`: drop `validateParams,` and
    `validateQuery` from the `./validation.js` list (leave `planUndoBodySchema` last, with no
    trailing comma), and after the `errorResponseService.js` import (`:6`) add
    `import { validateParams, validateQuery } from "../../services/http/requestValidationService.js";`.
  - `routes/dashboard/registerProgressionRoutes.js:15-23`: the same two lines dropped, and the
    same import added after `:6`.
  - `routes/dashboard/write/registerSavedExerciseRoutes.js:5` becomes
    `import { validateParams } from "../../../services/http/requestValidationService.js";` and
    `import { savedExerciseParamsSchema } from "../validation.js";`.
  - `routes/dashboard/write/registerWorkoutAndGoalRoutes.js:8` becomes
    `import { validateParams } from "../../../services/http/requestValidationService.js";` and
    `import { workoutParamsSchema } from "../validation.js";`.
  - `routes/external/registerAirQualityRoutes.js:6`, `registerMealDbRoutes.js:6` and
    `registerWeatherRoutes.js:5`: `validateQuery` leaves the `./validation.js` import, and
    `import { validateQuery } from "../../services/http/requestValidationService.js";` comes
    before it.
  - `routes/external/registerWgerRoutes.js`: line 5 becomes
    `import { validateParams, validateQuery, validateSchemaInput } from "../../services/http/requestValidationService.js";`,
    and `validateParams,` and `validateQuery,` leave the `./validation.js` list (`:8-9`).

  Run `npx prettier --write server/src/routes server/src/services/http`.
  `git grep -n -E "validate(Query|Params)" -- server/src/routes/*/validation.js` must find
  nothing, and `npm run typecheck -w server` passes.

- [ ] **Step 6: A failing test for `stravaWebBase`.** In `stravaConfig.test.js`, change the import
      to `import { readStravaConfig, stravaWebBase } from "../stravaConfig.js";` and add:

  ```js
  describe("stravaWebBase", () => {
    test("is Strava's web origin, or STRAVA_BASE_URL in its place, with no trailing slash", () => {
      expect(stravaWebBase({})).toBe("https://www.strava.com");
      expect(stravaWebBase({ STRAVA_BASE_URL: "  " })).toBe("https://www.strava.com");
      expect(stravaWebBase({ STRAVA_BASE_URL: " http://127.0.0.1:5099// " })).toBe(
        "http://127.0.0.1:5099"
      );
    });
  });
  ```

  It fails: `stravaWebBase` is not a function.

- [ ] **Step 7: One web base.** In `stravaConfig.js`, after `text`, add:

  ```js
  /**
   * Strava's web origin with no trailing slash: https://www.strava.com, or
   * STRAVA_BASE_URL in its place for the E2E fake. The OAuth and API paths and the
   * webhook command start from it.
   * @param {Record<string, string | undefined>} env
   */
  export const stravaWebBase = (env) =>
    (text(env.STRAVA_BASE_URL) || STRAVA_WEB).replace(/\/+$/, "");
  ```

  and in `readStravaConfig` change the `webBase:` line to `webBase: stravaWebBase(env),`. In
  `stravaSubscriptions.js`, add `import { stravaWebBase } from "./stravaConfig.js";` after the
  header, delete `const STRAVA_WEB = "https://www.strava.com";` (`:7`), and change `:58` to
  ``const base = `${stravaWebBase(env)}/api/v3/push_subscriptions`;``. The stravaConfig and
  stravaSubscriptions tests pass.

- [ ] **Step 8: Mutations.** One at a time, each restored:
  1. `validateQuery`: `message || error` becomes `error`. The `options.message` test fails.
  2. `validateParams`: `req.params || {}` becomes `req.query || {}`. "validateParams reads
     req.params" fails.
  3. `stravaWebBase`: `.replace(/\/+$/, "")` removed. Its test fails.

- [ ] **Step 9: Gates and coverage after.** The server suite has 6 more tests than on `main`.
      Every slack stays at 0 or above; the functions slack moves by about −0.02 for each
      covered copy removed.
- [ ] **Step 10: Commit and open the PR.** Message:
      `refactor(server): one request validator pair, one Strava web base`.

---

## Task 5: One `getCsrf`

Spec finding 8, the test row. **Branch:** `test/one-get-csrf`.

**Files:**

- Create: `server/src/__tests__/csrf.js`
- Modify: the ten integration tests below

- [ ] **Step 1: Coverage before** (Conventions), server.

- [ ] **Step 2: The module.** Create `server/src/__tests__/csrf.js`:

  ```js
  // The CSRF token for the server's integration tests: what GET /api/csrf-token
  // answers for a supertest agent's session, sent back with each write.

  /**
   * The token `agent`'s session holds. Written without a branch, because this
   * file counts toward the server's coverage although only tests call it.
   * @param {ReturnType<typeof import("supertest").agent>} agent
   */
  export const getCsrf = async (agent) =>
    String((await agent.get("/api/csrf-token")).body.csrfToken);
  ```

  This JSDoc type was checked with `tsc -p server/tsconfig.test.json` on `e45feb8`. A plain
  `import request from "supertest"` used only in the type would fail lint's
  `no-unused-vars`.

- [ ] **Step 3: The ten copies import it.** In each file below, delete the seven-line block:

  ```js
  /**
   * @param {ReturnType<typeof request.agent>} agent
   */
  const getCsrf = async (agent) => {
    const response = await agent.get("/api/csrf-token");
    return String(response.body?.csrfToken || "");
  };
  ```

  and add the import after the file's `db/prisma.js` import:

  | File (`server/src/…`)                                                     | Block at | Import                                                     |
  | ------------------------------------------------------------------------- | -------- | ---------------------------------------------------------- |
  | `__tests__/integration.api.test.js`                                       | `:6-12`  | `import { getCsrf } from "./csrf.js";`                     |
  | `routes/dashboard/__tests__/collectionReads.integration.test.js`          | `:11-17` | `import { getCsrf } from "../../../__tests__/csrf.js";`    |
  | `routes/dashboard/__tests__/planSwaps.integration.test.js`                | `:46-52` | `import { getCsrf } from "../../../__tests__/csrf.js";`    |
  | `routes/dashboard/__tests__/progression.integration.test.js`              | `:51-57` | `import { getCsrf } from "../../../__tests__/csrf.js";`    |
  | `routes/dashboard/write/__tests__/mealLogs.integration.test.js`           | `:13-19` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |
  | `routes/dashboard/write/__tests__/progressMetrics.integration.test.js`    | `:11-17` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |
  | `routes/dashboard/write/__tests__/savedExercises.integration.test.js`     | `:11-17` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |
  | `routes/dashboard/write/__tests__/userWrites.integration.test.js`         | `:18-24` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |
  | `routes/dashboard/write/__tests__/workoutSessionSets.integration.test.js` | `:12-18` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |
  | `routes/dashboard/write/__tests__/workoutSessions.integration.test.js`    | `:14-20` | `import { getCsrf } from "../../../../__tests__/csrf.js";` |

  The three Strava tests (`stravaConnect`, `stravaSync`, `stravaWebhook`) define their own,
  which differ, and stay. `git grep -n "const getCsrf" -- server/src` then finds only those
  three.

- [ ] **Step 4: Run the ten, then the whole server suite.** Same test count as `main`.
- [ ] **Step 5: Mutation.** In `csrf.js`, `/api/csrf-token` becomes `/api/csrf`.
      `npm run test -w server -- src/routes/dashboard/write/__tests__/savedExercises.integration.test.js`
      fails with 403s on the writes. Restore.
- [ ] **Step 6: Gates and coverage after.** Functions, statements and lines each gain the
      module's covered counts, and branches do not change. Paste both summaries in the PR.
- [ ] **Step 7: Commit and open the PR.** Message:
      `test(server): one getCsrf for the integration tests`.

---

## Task 6: The Codex hook goes

Spec finding 12, owner decision 5. **Branch:** `chore/remove-codex-hook`.

**Files:**

- Delete: `scripts/codex-handoff.mjs`, `scripts/codex-handoff/context-score.mjs`,
  `scripts/codex-handoff/file-suggest.mjs`, `scripts/codex-handoff/workflow-select.mjs`
- Modify: `.claude/settings.json:133-138`, `knip.jsonc:5-17`,
  `scripts/__tests__/repo-invariants.test.mjs:382`, `scripts/README.md:14` and `:16`,
  `CLAUDE.md:500`, `docs/adr/0008-knip-and-dead-code.md:17-23`

- [ ] **Step 1: Delete the files.**
      `git rm scripts/codex-handoff.mjs scripts/codex-handoff/context-score.mjs scripts/codex-handoff/file-suggest.mjs scripts/codex-handoff/workflow-select.mjs`.

- [ ] **Step 2: The hook entry.** In `.claude/settings.json`, delete the middle object of the
      `Stop` hooks:

  ```json
            {
              "type": "command",
              "command": "node \"${CLAUDE_PROJECT_DIR:-.}/scripts/codex-handoff.mjs\" --hook",
              "timeout": 8000,
              "statusMessage": "Detecting Codex handoff workflow..."
            },
  ```

  Then check that the file still parses:
  `node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json', 'utf8'))"`.

- [ ] **Step 3: knip.** In `knip.jsonc`, replace the comment and `entry` list (`:5-17`) with:

  ```jsonc
        // The first three are Claude Code hook targets, invoked from
        // .claude/settings.json, which knip cannot see. Without them knip reports
        // each as an unused file -- a false positive for every hook file, inviting
        // you to delete live hook wiring.
        "entry": [
          "scripts/run-claude-helper.cjs",
          "scripts/scrub-junk-files.cjs",
          "scripts/skill-router.mjs",
          "scripts/**/*.test.mjs",
          "e2e/**/*.spec.js"
        ],
  ```

  and in `repo-invariants.test.mjs` delete `"scripts/codex-handoff.mjs",` from the list in
  "knip.jsonc still declares the hook scripts as entry points" (`:382`).

- [ ] **Step 4: The docs.** In `scripts/README.md`, delete the `codex-handoff.mjs` row (`:14`) and
      change line 16 to:

  ```markdown
  The three hook scripts are wired in `.claude/settings.json`, which knip cannot see. `knip.jsonc` therefore declares them as entry points; without that, knip reports each of them as an unused file.
  ```

  In `CLAUDE.md`, delete line 500,
  `node scripts/codex-handoff.mjs --hook          # expect exit 0`. In
  `docs/adr/0008-knip-and-dead-code.md`, replace the first bullet (`:17-23`) with:

  ```markdown
  - **It must declare the hook scripts as entry points.** `run-claude-helper.cjs`,
    `scrub-junk-files.cjs` and `skill-router.mjs` are invoked from `.claude/settings.json`,
    which knip cannot see — so without the config it reports every one of them as an
    unused file. **That is a false positive for every hook file, inviting you to delete
    the whole hook wiring.** They are live; see the Fresh Clone Setup checklist in
    `CLAUDE.md` that runs them.
  ```

  Run `npx prettier --write scripts/README.md knip.jsonc docs/adr/0008-knip-and-dead-code.md CLAUDE.md`.

- [ ] **Step 5: Nothing names it.**
      `git grep -n -i "codex" -- . ':!docs/plans' ':!docs/specs'` finds nothing.
- [ ] **Step 6: Gates, then the fresh-clone checks**, each as `<cmd> >/dev/null 2>&1; echo $?`
      (expect 0): `node scripts/scrub-junk-files.cjs --dry-run`, and
      `echo '{"prompt":"fix a bug"}' | node scripts/skill-router.mjs`, which prints the debugging
      note.
- [ ] **Step 7: Commit and open the PR.** Message: `chore: remove the Codex handoff hook`, with a
      body citing the owner's decision and that its Stop hook ran after every turn, untested.

---

## Task 7: One list of skill triggers, and CLAUDE.md's agent sections

Spec findings 10 and 11, owner decision 4. **Branch:** `chore/one-skill-trigger-list`.

**Files:**

- Create: `scripts/__tests__/skill-router.test.mjs`
- Modify: `scripts/skill-router.mjs` (`RULES`)
- Modify: `CLAUDE.md:10`, `:29-57` and `:543` to the end

- [ ] **Step 1: The router's tests.** Create `scripts/__tests__/skill-router.test.mjs`:

  ```js
  import { spawnSync } from "node:child_process";
  import path from "node:path";
  import { fileURLToPath } from "node:url";
  import { describe, expect, test } from "vitest";

  // scripts/skill-router.mjs is the UserPromptSubmit hook and, since 2026-12-01,
  // the one list of skill triggers (docs/specs/2026-12-01-repo-cleanup-design.md).
  // It runs here as Claude Code runs it: a JSON prompt on stdin, a note on stdout.
  const ROUTER = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "skill-router.mjs"
  );

  const run = (input) => spawnSync(process.execPath, [ROUTER], { input, encoding: "utf8" });

  // The skill the router names for `prompt`, or null when it names none.
  const skillFor = (prompt) => {
    const { stdout, status } = run(JSON.stringify({ prompt }));
    expect(status).toBe(0);
    return stdout.match(/matches the skill: (\S+)\.\n/)?.[1] ?? null;
  };

  describe("skill-router", () => {
    test.each([
      ["the page crashes on load", "superpowers:systematic-debugging"],
      ["i want to build a streak counter", "superpowers:brainstorming"],
      ["write a plan for the cache", "superpowers:writing-plans"],
      ["please review this change", "superpowers:requesting-code-review"],
      ["is it ready to merge", "superpowers:verification-before-completion"],
      ["check diff of the branch", "github:code-review"],
      ["polish ui on the settings page", "impeccable"],
      ["set up a design system", "ui-ux-pro-max"],
      ["this looks like boilerplate ui", "taste"],
      ["pick a typeface", "fonts"],
      ["sketch a wireframe", "stitch"],
      ["grab one from 21st.dev", "21st-dev"],
      ["write an e2e test", "playwright"],
      ["install skill packs", "skillui"],
      ["browse skills for charts", "awesome-design"],
      ["/frontend the plans page", "frontend"],
      ["how do i use zod refine", "context7-mcp"],
      ["where is the session store", "codebase-memory-mcp"],
      ["redesign the summary card", "frontend-design"],
      ["add tests for units.js", "superpowers:test-driven-development"]
    ])("%s -> %s", (prompt, skill) => {
      expect(skillFor(prompt)).toBe(skill);
    });

    test("a bug comes first, whatever else the prompt names", () => {
      expect(skillFor("fix the failing playwright test in the modal")).toBe(
        "superpowers:systematic-debugging"
      );
    });

    test("the process rules come before the named-tool rules", () => {
      expect(skillFor("i want to build a design system")).toBe("superpowers:brainstorming");
    });

    test("the named-tool rules come before the general ones", () => {
      expect(skillFor("how do i use playwright traces")).toBe("playwright");
    });

    test("names nothing for a prompt no rule matches", () => {
      expect(skillFor("thanks, that reads well")).toBeNull();
    });

    test("names nothing for a bare word that only sits inside another", () => {
      // "form" is not a trigger: as a substring it would match "information".
      expect(skillFor("update the information panel")).toBeNull();
    });

    test("names no skill that is not installed", () => {
      // agentdb-vector-search was a rule until 2026-12-01, for a skill never installed.
      expect(skillFor("remember this for later")).toBeNull();
    });

    test("prints nothing and exits 0 on input it cannot parse", () => {
      const { stdout, status } = run("not json");

      expect(status).toBe(0);
      expect(stdout).toBe("");
    });
  });
  ```

- [ ] **Step 2: Watch the new rules fail.**
      `npx vitest run scripts/__tests__/skill-router.test.mjs > "$S/t7-red.txt" 2>&1; echo "exit=$?"`
      exits 1. The eleven named-tool rows fail with null, "the named-tool rules come before the
      general ones" fails with `context7-mcp`, and "names no skill that is not installed" fails
      with `agentdb-vector-search`. Every other test passes: the existing rules already behave
      as pinned.

- [ ] **Step 3: The rules.** In `scripts/skill-router.mjs`, insert between the
      `superpowers:verification-before-completion` rule and the `context7-mcp` rule:

  ```js
    // The skills CLAUDE.md's trigger table named and this list lacked, moved here on
    // 2026-12-01 with the table's own terms, less any a substring would misread
    // ("form" sits inside "information", "review pr" inside "review process") or an
    // earlier rule already claims ("code review"). After the process rules above,
    // before the general ones below.
    {
      skill: "github:code-review",
      keywords: ["check diff", "pre-merge", "before merging", "review branch"]
    },
    {
      skill: "impeccable",
      keywords: ["impeccable", "audit design", "polish ui", "critique layout", "design anti-pattern"]
    },
    {
      skill: "ui-ux-pro-max",
      keywords: [
        "ui-ux-pro-max",
        "design system",
        "ui style",
        "professional ui",
        "reasoning rules",
        "button",
        "modal",
        "card component",
        "navbar",
        "sidebar",
        "table component"
      ]
    },
    {
      skill: "taste",
      keywords: [
        "taste skill",
        "anti-slop",
        "premium frontend",
        "boilerplate ui",
        "generic design",
        "design quality"
      ]
    },
    { skill: "fonts", keywords: ["font", "typeface", "typography selection"] },
    {
      skill: "stitch",
      keywords: ["stitch", "mockup", "wireframe", "prototype", "generate ui design", "design with ai"]
    },
    {
      skill: "21st-dev",
      keywords: [
        "21st.dev",
        "component registry",
        "pre-built component",
        "ai component",
        "copy component"
      ]
    },
    {
      skill: "playwright",
      keywords: ["playwright", "e2e test", "end-to-end test", "browser automation"]
    },
    {
      skill: "skillui",
      keywords: ["skillui", "install skill", "add skill", "skill manager", "npx skills add"]
    },
    {
      skill: "awesome-design",
      keywords: ["awesome skills", "find skill", "discover skill", "skill collection", "browse skills"]
    },
    {
      skill: "frontend",
      keywords: ["/frontend", "run frontend workflow", "design and implement", "polish and verify"]
    },
  ```

  and delete the last rule:

  ```js
    {
      skill: "agentdb-vector-search",
      keywords: [
        "search memory",
        "store this pattern",
        "look up in memory",
        "remember this",
        "find in agentdb",
        "semantic search"
      ]
    }
  ```

  Run `npx prettier --write scripts/skill-router.mjs`, which also drops the trailing comma
  that the deletion leaves.

- [ ] **Step 4: Watch them pass.** The router test file exits 0.

- [ ] **Step 5: CLAUDE.md.** Three edits:
  1. Delete line 10, `- Never continuously check status after spawning a swarm — wait for results`.
  2. Delete from the line `## Skill Auto-Trigger Rules` (`:29`) up to, not including,
     `## File Organization` (`:58`).
  3. Replace everything from `## Concurrency: 1 MESSAGE = ALL RELATED OPERATIONS` (`:543`) to
     the end of the file, the Swarm Orchestration and MCP Tools sections included, with:

     ```markdown
     ## Working with agents

     - Work runs inline or through one implementer agent at a time, as the owner picks per
       effort: the E2E ports, the local Postgres and the checkout are shared, so two implementers
       collide. Agents never merge; each merge is its own `gh pr merge N --merge`, after the
       owner names that PR.
     - `scripts/skill-router.mjs`, the `UserPromptSubmit` hook, names the skill a prompt starts
       with. Its `RULES` are the one list of skill triggers: add a trigger there, with a test.
     - MCP servers are in `.mcp.json`: `context7` (library docs), `codebase-memory-mcp`
       (structural code search) and `ruflo` (swarm, memory, hooks). Find their tools with
       `ToolSearch`.
     ```

  Line numbers are from `e45feb8`; Task 6 removes line 500 first, which moves the third edit
  up by one. Then `npx prettier --write CLAUDE.md` and `wc -c CLAUDE.md`: about 35,000 bytes,
  against `CLAUDE_MD_MAX_BYTES` of 40,000. Quote the figure in the PR.

- [ ] **Step 6: Mutations.** One at a time, each restored:
  1. The `agentdb-vector-search` rule put back: "names no skill that is not installed" fails.
  2. The block of new rules moved to the end of `RULES`: "the named-tool rules come before
     the general ones" fails.

- [ ] **Step 7: Gates.** `test:scripts` has the router's 27 more tests and still checks
      CLAUDE.md's size and record paths.
- [ ] **Step 8: Commit and open the PR.** Message:
      `chore: one list of skill triggers, and CLAUDE.md's agent sections as practised`, with
      the byte count before and after in the body.

---

## Task 8: The `claudeFlow` block's stale keys

Spec finding 13, owner decision 6. **Branch:** `chore/trim-claude-flow-keys`.

**Files:**

- Modify: `.claude/settings.json:218-221` and `:297-306`

- [ ] **Step 1: Check again what reads the block.** Run:

  ```bash
  for d in "$LOCALAPPDATA"/npm-cache/_npx/*/node_modules/@claude-flow/cli/dist; do
    echo "== $d"
    grep -rn -o -E "claudeFlow\??\.[a-zA-Z]+" "$d" | grep -v "/init/" | sort -u
  done > "$S/t8-readers.txt" 2>&1
  grep -rn -E "modelPreferences|autoGenerate|trackDomains" .claude/helpers > "$S/t8-helpers.txt" 2>&1
  ```

  On `e45feb8`, each cached CLI build read only `claudeFlow.daemon`, and `.claude/helpers` read
  none of the three keys. If a read of `modelPreferences`, `adr` or `ddd` appears, stop and
  report it to the owner instead of deleting.

- [ ] **Step 2: Delete the three keys.** From `.claude/settings.json`, remove:

  ```json
      "modelPreferences": {
        "default": "claude-opus-4-6",
        "routing": "claude-haiku-4-5-20251001"
      },
  ```

  and:

  ```json
      "adr": {
        "autoGenerate": true,
        "directory": "/docs/adr",
        "template": "madr"
      },
      "ddd": {
        "trackDomains": true,
        "validateBoundedContexts": true,
        "directory": "/docs/ddd"
      },
  ```

- [ ] **Step 3: Check it.** The file parses:
      `node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json', 'utf8'))"` exits 0. Then `npm run test:scripts` exits 0, and
      `node .claude/helpers/hook-handler.cjs status >/dev/null 2>&1; echo $?` prints 0.
- [ ] **Step 4: Commit and open the PR.** Message:
      `chore: drop the claudeFlow keys nothing reads`, quoting Step 1's output.

---

## Local clean-up, no PR

Spec findings 14 to 16. Run after Task 0 merges, and again at the close-out for the branches
this plan made.

- [ ] **Branches.**

  ```bash
  cd "D:/ai-workout" && git switch main && git pull --ff-only
  git branch --merged main | grep -v -E '^\*|^[[:space:]]*main$' > "$S/merged.txt"; wc -l < "$S/merged.txt"
  xargs -r git branch -d < "$S/merged.txt"
  git branch
  ```

  `-d` refuses any branch that is not merged. Expected: `* main`, plus any branch of a task in
  flight.

- [ ] **The files at `D:\`.** List them first:
      `find /d -maxdepth 1 -type f -size 0 \( -name '$2}*' -o -name 'DATABASE_URL' \) -print`.
      Expected: `/d/$2}'`, `/d/$2}'}]` and `/d/DATABASE_URL`. Show the list to the owner, and
      only on their OK run the same command with `-delete` in place of `-print`.

- [ ] **Stray hook state.** `rm -rf client/.claude-flow server/.claude-flow`. Both are ignored;
      the root `.claude-flow/` stays.

---

## Task 9: Close-out

**Branch:** `docs/repo-cleanup-close-out`.

- [ ] **Step 1:** This plan's status line becomes `done`, with the date, every PR, `main`'s commit
      and each departure from the text above. The spec's status becomes `applied`.
- [ ] **Step 2:** The handoff memory gains the outcome, and the clean-up memory is marked done.
- [ ] **Step 3:** The local clean-up runs once more for this plan's own branches.
