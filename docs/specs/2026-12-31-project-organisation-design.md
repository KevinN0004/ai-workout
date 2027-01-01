# Project organisation: stale text, stray folders, repeated lists, misfiled modules and the server's entry file, design

Status: **applied** 2026-12-31: the stale text in #628 (`684e79b`), the hook helpers' folder
in #629 (`e074411`), the dashboard's views and the range formatter in #630 (`1989a26`), the module
moves in #631 (`9fb1352`) and the split of `index.js` in #632 (`c71d45d`). This spec and the plan,
`docs/plans/2026-12-31-project-organisation.md`, went in as #627 (`0f18cc1`), and the plan lists
what was done differently. Every file, count and line below was read on `8bd657b`.

## Where this comes from

On 2026-12-31 the owner asked to organise the project: go through every file and plan it. A
script read the header, imports and exports of all 786 tracked files (`.env` files and binaries
aside), and the files behind each finding were then read more closely. The survey ran no tests
and no build.

Two earlier passes made the large moves: the repository clean-up (#491–#503) and the client file
organisation (#546–#550). The placement rules in `CLAUDE.md` still hold: no page imports another
page's module, every shared client module has more than one user, nothing outside the shell
imports `app/`, and a name search finds no unused CSS class. So nothing needs reshuffling. What
is left is text the code has outgrown, a hook wrapper that litters folders, two things the
client writes more than once, two sets of server code in the wrong module, and an entry file
that has grown two more jobs.

## Done on 2026-12-31

- 17 local branches already merged into `main`: deleted.
- 5 stale remote-tracking references: pruned. GitHub already deletes a branch once it is merged.
- `.claude-flow/` in `client/`, `server/` and `mobile/`, each holding one hook log: deleted.
- An uncommitted `java.configuration.updateBuildConfiguration` line in `.vscode/settings.json`:
  discarded.

## 1. Text the code has outgrown

| Where                                                | Says                                    | Now true                                             |
| ---------------------------------------------------- | --------------------------------------- | ---------------------------------------------------- |
| `server/README.md`, Security Notes                   | sign-up does not check an email's shape | it does, with zod's address pattern                  |
| `client/README.md`, API Access                       | plan generation times out at 40 s       | 20 s (`events.js`)                                   |
| `README.md`, `Dockerfile`                            | every request is a relative path        | the weather goes straight to Open-Meteo              |
| `README.md`, `server/README.md` layout trees         |                                         | they omit `mobile/`, service folders and a few files |
| comments in `index.js` and `errorTrackingService.js` | the server calls Open-Meteo             | it has not since #604                                |
| specs and plans of 25 to 27 December                 | no status line                          | merged in #601–#605 and #609                         |

Dated specs and plans get a status line only; their text stays as written.

## 2. Stray `.claude-flow/` folders

`scripts/run-claude-helper.cjs` starts a helper in whatever folder the shell is in, and
claude-flow's helpers keep their state under the folder they run in. The wrapper will start
every helper, the status line's included, at the project root.

## 3. Client: one source for two things

- The dashboard's views are listed three times: `DASH_VIEW_TO_ROUTE` and `DASH_VIEW_ORDER` in
  `DashboardPage.jsx`, and `DASHBOARD_ROUTE_VIEW_MAP` in `lib/constants.js`. One list,
  `DASHBOARD_VIEWS` in `lib/constants.js`, replaces `DASH_VIEW_ORDER`, and the two maps are
  built from it. Adding a view becomes one name and one render branch.
- `lib/workoutSession.js` and `pages/dashboard/lib/planUtils.js` each format a prescribed range
  (`8-10`, or `30`). One `rangeText` in `lib/exerciseSets.js`, which owns the card both build,
  replaces both.

## 4. Server: two sets of code in the wrong module

- `planPayloadService.js` and `planPromptService.js` sit in `services/dashboard/`. Their users
  are plan generation, swaps, progression, the plan and workout repositories and the evals.
  They move to `services/planning/`, with their tests and the plan fixtures.
- The seven text and number cleaners (`cleanText` to `toCleanNameArray`) live in
  `dashboardDataBuildersService.js`, and sign-in, sessions, metrics, external data and plan
  generation import them from there. They move to `services/http/inputCoercion.js`.

## 5. Server: the entry file

`server/src/index.js` has 1,305 lines and 13 rate limiters, against 933 and 6 on 2026-11-03.
[0004](../adr/0004-file-length-is-a-smell.md) looked at this file and kept what remained as
wiring that belongs together. This reopens that for two parts that are not wiring: a rate limit
changes for abuse-policy reasons, as the pen-test rounds showed, and a header changes with what
the client loads.

- `middleware/rateLimiters.js`: `createRateLimiters({ env, metrics, makeStore })` returns the 13
  limiters and the SPA fallback's settings. The 12 that answer 429 share one handler.
- `middleware/securityHeaders.js`: `registerSecurityHeaders(app, env)` mounts helmet with its
  CSP, the Permissions-Policy and `no-store` on `/api`.
- `index.js` keeps the mounting order and its comments, trust proxy and the wiring, at roughly
  770 lines. The `__testables` export goes; three test files import from the real modules.

Nothing a caller can observe changes: the same environment variables and defaults, Redis key
prefixes, statuses, messages, log fields, header values and order. Both new modules can be
tested without booting the app.

Not chosen: moving every setting into a config module, which adds a layer for one reader; and
moving the repository and service wiring out, which is the wiring 0004 keeps.

## Left as they are

`events.js` and `externalDataService.js`, which 0004 names as closure factories to keep whole;
the flat `docs/plans/` and `docs/specs/`, as decided on 2026-12-14; the client's copies of
server rules, which are deliberate and tested against each other; route file names; a
`dashboard/health/` folder, not worth the churn; and the open Dependabot PRs, which are held.

## Proof

- Every step: the tests, lint, type check, format check, knip, build and coverage gates.
- Step 4 is a move, so each suite runs the same number of tests before and after. The client's
  plan tests load the fixtures by path, and a missed path would show as missing tests.
- Step 5: the existing rate-limit and security-header tests pass unchanged, and no uncovered
  count rises. The server's function floor has little room (801 of 816 on `8bd657b`, 1.3
  functions above the floor) and this step removes covered handlers, so the counts are compared
  before and after, and no floor moves.
