# Cleaning and organizing the repository, design

Status: **applied** 2026-12-04, decided 2026-12-01 with the owner. The plan is
`docs/plans/2026-12-01-repo-cleanup.md`, and its status block records each PR and every
departure. Every file, line and figure below was read or measured on `e45feb8`, where CI and
Deploy were green. Findings 6, 7 and 8, and PRs 5 and 7, carry a correction where the work
found otherwise.

## Owner's decisions

1. **Every group the deep dive found is in scope:** drift in the living docs, one dead CSS
   block, copies of one rule, the agent tooling, and local clutter. Not chosen: the
   repository's own groups only; those plus the agent tooling.
2. **One concern per PR, lowest risk first**, through the house process, with a guard only for
   the two kinds of drift that are mechanical and have already happened: relative links in the
   living docs, and the README's environment table. Not chosen: three bundled PRs, which save
   CI cycles but mix proofs in one diff and make a revert take good changes with it; a guard
   for every kind of drift first, when half of it is prose, where a guard is brittle.
3. **The air-quality badge stays gray, and its dead colours go.** Not chosen: showing the
   colours, a visible change that would also need a colour for `unknown` other than
   hazardous's purple; leaving both.
4. **CLAUDE.md's agent sections describe how work runs here, and the router is the one list of
   skill triggers.** Not chosen: keeping the sections and freeing space elsewhere; deleting
   them outright.
5. **The Codex handoff hook goes.** Not chosen: keeping it and adding tests; keeping it as is.
6. **The `claudeFlow` block loses its stale keys, once what reads them is known.** Not chosen:
   leaving it; removing the whole block.

## What was found

### Drift in the living docs

1. `docs/adr/README.md:3` links `../CLAUDE.md`, which resolves to `docs/CLAUDE.md`. It is the
   only broken relative link in a tracked `.md` outside the dated plans and specs.
2. `scripts/README.md:37-39` says the invariants pin `// @ts-check` pragmas,
   `TYPE_CHECKED_FILES` and `checkJs` off. Since M4 they assert the reverse: `checkJs` and
   `strict` on in all four tsconfigs, and no pragma anywhere (`repo-invariants.test.mjs:898`).
3. The README's layout tree lists the pages as auth, dashboard, home and workout-result, with
   no `workout/`, the in-gym session. Its notes on `components/` and `hooks/` name one or two
   of four entries each, and its `security/` note leaves out the gitleaks config.
4. The README's environment table is a hand copy of `env.example`'s 72 names, and nothing
   checks it: the env invariant (`repo-invariants.test.mjs:152-189`) compares `env.example`
   with what the server reads. The two agree except `CLIENT_DIST_PATH`, which the README
   explains under Deployment (`README.md:335`) but not in the table.
5. Five plan status lines say the plan has not run, though each did:

   | Plan                             | Its status line says         | Shipped as                               |
   | -------------------------------- | ---------------------------- | ---------------------------------------- |
   | 2026-10-16 phase 5               | "nothing in it has been run" | #236 to #245                             |
   | 2026-10-17 phase 6               | "nothing in it has been run" | #247 to #251                             |
   | 2026-10-22 open items            | "nothing in it has been run" | #254 to #277, less #258 and #273 to #275 |
   | 2026-10-24 parked items          | "a plan, not a measurement"  | #285, #287 to #290 and #292 to #294      |
   | 2026-11-29 inspection follow-ups | "a plan."                    | #476 to #482                             |

   The 2026-09-22 plan's "applied, verified, uncommitted" is its Task 1 as written, and its
   Outcome section records all eight tasks done (#151), so it stays. So do nine older plans
   that carry no status line and make no claim.

6. The PR template's checklist names lint, format:check, test and build, but not typecheck or
   knip. _Correction:_ CLAUDE.md asks for test, lint and typecheck after a change; knip is
   CI's gate (`ci.yml`), not one CLAUDE.md names.

### One dead CSS block

7. `SummaryView.css:232-257` colours each air-quality level, green to purple, with `unknown`
   sharing hazardous's purple. `theme.css:462-470`, whose selector
   `.dashboard-page .summary-view .air-quality-*` is more specific (three classes against two),
   paints all seven levels `#303030`. SummaryView renders only in `DashboardPage.jsx:375`,
   inside `.page.dashboard-page` (`:314`, `:539`), so the colours never show; the block's own
   comment says as much. A scan of the client's 927 class selectors found none unused: each is
   in the source or built by a template string. The scan cannot see a rule that another rule
   overrides, as here. _Correction:_ the `theme.css` per-level rule is not needed to hide
   them. The base `.air-quality-badge` rule in `theme.css` also paints the badge `#303030`
   and does so on its own: removing only the per-level rule changed no capture (PR 2).

### Copies of one rule

8. Each of these is one rule written more than once, so a change to one copy would leave the
   others behind. The bodies were compared.

   | Rule                                                  | Copies                                                                                                                                                                                                     |
   | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | A date as local `YYYY-MM-DD`                          | `units.js:88-94` (`getLocalDateKey`, today only), `useDashboardMetrics.js:32-37` and `planWeek.js:12-17` (`toDateKey(date)`)                                                                               |
   | The 1,000 kg load cap                                 | `exerciseSets.js:45`, `workoutSession.js:84` (`MAX_LOAD_KG`)                                                                                                                                               |
   | An API call that returns the body or throws its error | `planSwaps.js:41-46`, `strava.js:34-39` (`send`)                                                                                                                                                           |
   | The weight unit a measurement system shows            | `SessionPage.jsx:48`, `SetPanel.jsx:10` (`UNIT`), `units.js:191-192` (`bodyWeightUnit`)                                                                                                                    |
   | A 400 for an invalid query or path                    | `validateQuery` and `validateParams` in `routes/dashboard/validation.js` and `routes/external/validation.js`; the external pair adds an optional `message`, and no dashboard call passes a fourth argument |
   | Strava's web base, overridable by `STRAVA_BASE_URL`   | `stravaConfig.js:8` and `:39`, `stravaSubscriptions.js:7` and `:58`                                                                                                                                        |
   | How an integration test reads the CSRF token          | `getCsrf`, byte-identical in 10 of the 13 server integration tests that define one                                                                                                                         |

   `UNIT[system]` and `bodyWeightUnit(system)` differ only for a system that is neither
   metric nor imperial: the first gives `undefined`, the second `"kg"`.

   _Corrections:_
   - The 3 `getCsrf` helpers that looked different, Strava's, differed only in line breaks,
     so all 13 are one rule.
   - The scan matched named definitions only. It missed five inline
     `system === "imperial" ? "lb" : "kg"` ternaries and `useProgression`'s copy of the
     `requestJson` body, which PR 3 folded in.

9. Left alone on purpose:
   - The client/server mirrors (`plans.js` and `planPayloadService.js`, `deloadSets`, the
     injury rules) cannot share code, because client source names server code only in JSDoc
     types; a contract test pins each pair.
   - `clamp` (five copies), Strava's `text` (four) and `queryText` (two) are generic one-liners
     in modules that otherwise import little or nothing. Nothing ties the copies together, so
     merging them would add imports without removing a drift.
   - `roundTo`, `cleanText` and `NOTES_LABEL` share a name with another function but differ.

### Agent tooling

10. CLAUDE.md is 39,745 bytes against `CLAUDE_MD_MAX_BYTES`, 40,000
    (`repo-invariants.test.mjs:819`). About 5.2 KB of it is generic agent scaffolding:
    "Skill Auto-Trigger Rules" (3,761 bytes), "Concurrency" (368), "Swarm Orchestration"
    (1,051, with "3-Tier Model Routing") and a Behavioral Rules line on swarms. They say to
    initialize a swarm for complex tasks and spawn every agent in one message. Work here runs
    inline or through one implementer agent at a time, because the E2E ports, the local
    Postgres and the checkout are shared.
11. The skill table and `scripts/skill-router.mjs`, the `UserPromptSubmit` hook, disagree. The
    table maps 22 rows to 18 skills and the `/frontend` workflow. The router's 10 rules cover
    8 of those skills, add `writing-plans`, and name `agentdb-vector-search`, which is not
    installed. The router matches by substring (`prompt.includes(keyword)`), so a bare table
    word such as "form" would also match "format" and "information".
12. `scripts/codex-handoff.mjs` and `scripts/codex-handoff/` (three modules) run as a Stop hook
    after every turn and have no tests. They are named in `.claude/settings.json:135`,
    `knip.jsonc:7-11`, `repo-invariants.test.mjs:382`, `scripts/README.md:14`,
    `CLAUDE.md:500` and `docs/adr/0008-knip-and-dead-code.md:17-21`.
13. The `claudeFlow` block in `.claude/settings.json` names `claude-opus-4-6` and
    `claude-haiku-4-5-20251001` (`modelPreferences`), turns on MADR records in `/docs/adr`
    (`adr.autoGenerate`), and points at a `/docs/ddd` that does not exist (`ddd`). In both
    cached builds of the ruflo CLI (ruflo 3.51.1, which `.mcp.json` pins, and 3.56.3, each
    with CLI 3.56.3), the only runtime read of the block is `claudeFlow.daemon`
    (`services/daemon-autostart.js:61` and `:70`); `modelPreferences`, `adr` and `ddd` appear
    only in the init generator that writes them. `ruflo init` skips an existing CLAUDE.md
    unless forced (`writeClaudeMd` in `init/executor.js`), so it does not undo the rewrite
    below.

### Local, outside git

14. 92 local branches, every one merged into `main`. GitHub already deletes a merged branch.
15. Three 0-byte files at `D:\` from July, with shell-fragment names: `$2}'`, `$2}'}]` and
    `DATABASE_URL`.
16. `client/.claude-flow/` and `server/.claude-flow/`, hook state written from a workspace
    folder.

### Checked and clean

- knip, and a production-mode run with explicit production entries: each of the 30 exports
  that only tests import is used inside its own module.
- No TODO, FIXME, `@ts-ignore` or skipped test; three `eslint-disable` lines, each with its
  reason.
- No page imports another page, and every shared client module is used by two or more areas.
- Every image is referenced except `public/icons/icon.svg`, the PWA's source art, kept on
  purpose (`docs/plans/2026-11-06-offline-ready-pwa.md`).
- The `effect` override is still needed, because `@prisma/config` 7.10.1 pins 3.20.0, and an
  invariant drops it once that changes.
- The audit allowlist is empty; one Dependabot alert is open, #4 (minimatch, development only).

### Coverage before

CI on `e45feb8`: client 99.27 / 95.8 / 99.52 / 99.68 against floors of 99.2 / 95.7 / 99.4 /
99.6; server 97.43 / 93.74 / 98.06 / 97.96 against 97.3 / 93.4 / 98.0 / 97.9. The server's
functions and lines sit 0.06 points above their floors. Removing a covered copy lowers a
percentage a little, so PRs 3 to 5 read exact counts before and after.

## Design

### PR 1. Docs drift, and two guards

- Point finding 1's link at `../../CLAUDE.md`, and rewrite finding 2's bullet to what the
  type-check invariants assert now.
- The README's layout tree gains `workout/` and complete notes for `components/`, `hooks/` and
  `security/`. Its environment table gains a `CLIENT_DIST_PATH` row.
- Each status line in finding 5 says what shipped, in the house form: done, the date, the
  PRs, the merge on `main`.
- The PR template gains `npm run typecheck` and `npm run knip`.
- Two invariants join `scripts/__tests__/repo-invariants.test.mjs`, and `scripts/README.md`
  lists them:
  - every relative link in a tracked `.md` outside `docs/plans/` and `docs/specs/` resolves,
    from the linking file's folder, to a tracked file or folder;
  - the names in the first column of the README's environment table are exactly
    `env.example`'s.
- Proof: each guard fails when its drift is put back (the old link; a row removed) and passes
  on the fixed tree.

### PR 2. The dead air-quality colours

- Delete `SummaryView.css:232-257`, its comment included.
- Proof, under CLAUDE.md's rule that a CSS change is proved by screenshot: no capture state
  shows the badge today, because geolocation is denied and `/api` is stubbed. The capture
  gains seven dashboard states, one per level, with geolocation granted and the air-quality
  request answered at that level. `main` is captured, then the branch, and the expected
  difference is none, in pixels or in computed style.

### PR 3. The client's copies

- `units.js` gains `toLocalDateKey(date)`, and `getLocalDateKey()` returns
  `toLocalDateKey(new Date())`. `useDashboardMetrics.js` and `planWeek.js` import it in place
  of their `toDateKey`.
- `exerciseSets.js` exports `MAX_LOAD_KG`, and `workoutSession.js` imports it.
- `network.js` gains `requestJson(apiFetch, path, options, fallback)`, the API call that
  `planSwaps.js` and `strava.js` each define as `send`, and both import it.
- `bodyWeightUnit` becomes `weightUnit`, the unit a measurement system shows for body weight and
  loads alike, and `SessionPage.jsx` and `SetPanel.jsx` call it in place of `UNIT`. If either
  can pass a system that is neither metric nor imperial, the label changes from `undefined` to
  `kg`, and the PR says so.
- Proof: a test first for each new export; the suite as before; exact coverage counts as
  before, less the removed copies; E2E.

### PR 4. The server's copies

- `services/http/requestValidationService.js` gains `validateQuery` and `validateParams` in the
  external pair's form, `(req, res, schema, { fallbackPath, message } = {})`. Both
  `validation.js` files keep only their schemas, and the routes import the pair from the
  service.
- `stravaConfig.js` exports `stravaWebBase(env)`, and `stravaSubscriptions.js` calls it in place
  of its own `STRAVA_WEB` and expression.
- Proof: the suite as before; exact coverage counts as before, less the removed copies.

### PR 5. One `getCsrf`

- A test-support module, `server/src/__tests__/csrf.js`, holds `getCsrf`, written without a
  branch so that the server's branch count does not move. The 10 identical copies import it;
  the three that differ stay. _As built:_ those three differed only in line breaks, and import
  it too.
- Proof: the server suite as before; json-summary shows one more covered function and no new
  branch.

### PR 6. The Codex hook goes

- Delete `scripts/codex-handoff.mjs` and `scripts/codex-handoff/`, and every reference in
  finding 12. Decision record 0008 keeps its point and names the hook scripts that remain.
- Proof: test:scripts, whose hook-wiring invariants read `.claude/settings.json` and
  `knip.jsonc`, and knip.

### PR 7. One list of skill triggers, and CLAUDE.md's agent sections

- `scripts/__tests__/skill-router.test.mjs` comes first. It runs the router with a prompt on
  stdin and pins one prompt per rule, which rule wins where two overlap, no output for a prompt
  that matches nothing, and exit 0 on input it cannot parse.
- The router gains rules for the 10 skills and the `/frontend` workflow it lacks, using the
  table's own terms less the bare words that substring matching misreads, and loses
  `agentdb-vector-search`. The existing rules keep their keywords and their order. The new
  ones go after the process rules (debugging, brainstorming, plans, review, verification) and
  before the general ones (library docs, code search, frontend design, TDD).
- CLAUDE.md loses "Skill Auto-Trigger Rules", "Concurrency", "Swarm Orchestration" and the
  Behavioral Rules line on swarms, and "MCP Tools" becomes:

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

- Proof: the router tests; CLAUDE.md measured under its cap, at about 35 KB.
- _As built:_ the table's own terms still misread ordinary prompts. "button", "modal",
  "sidebar", "navbar", "font", "prototype", "add skill", "find skill" and "before merging"
  each became a phrase that states its intent, or went. The second bullet above reads "names
  the skill to invoke first for a prompt". CLAUDE.md measured 34,912 bytes.

### PR 8. The `claudeFlow` block's stale keys

- Remove `modelPreferences`, `adr` and `ddd`. Nothing reads them, so new model names would only
  look meaningful. `daemon`, which the CLI reads, and the other keys stay.
- Proof: test:scripts, which parses `.claude/settings.json`, and
  `node .claude/helpers/hook-handler.cjs status` exiting 0.

### Local clean-up, no PR

- `git branch -d` on the 92 merged branches; `-d` refuses a branch that is not merged.
- Delete the three files at `D:\` once the owner confirms them.
- Delete `client/.claude-flow/` and `server/.claude-flow/`.

### Close-out

- The plan's status line, with every departure from its text, and the handoff memory.

## Proof, every PR

The house gates: format:check, lint with 0 warnings, knip, typecheck, build and `npm test`,
then `test:coverage` with `--coverage.reporter=json-summary`, the server measured with
`client/dist` present. E2E for PRs 2 and 3. No floor moves: each PR here is a fix PR, which
leaves the floor lines alone (`docs/specs/2026-10-10-readability-follow-up-design.md`, rule 3),
and none may take a figure below its floor.

## Order

PR 0 is this spec and the plan. PRs 1 to 8 follow in order, one at a time, each merged after
the owner names it and green on `main` before the next starts; the close-out ends it. PR 1
comes before 6 and 7, so its link guard checks their edits. PR 6 comes before 7, because both
edit CLAUDE.md and `scripts/README.md`. The local clean-up touches nothing in git and can run
any time after PR 0 merges.

## Out of scope

- A structural reorganization: the services renamed to one suffix style, the route composers
  folded into their folders, a shared workspace for the client/server mirrors, the largest
  files split. The tree already follows its own rules, decision record 0004 keeps a one-thing
  file whole, and every rename costs blame history and doc links.
- Broken links inside the dated plans and specs, which record their day.
- Matching the router's keywords as whole words rather than substrings.
- `public/icons/icon.svg`, the `effect` override and Dependabot alert #4.
