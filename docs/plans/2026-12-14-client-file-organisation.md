# Organising the client's files, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: approved, 2026-12-14.** Not started.

Spec: `docs/specs/2026-12-14-client-file-organisation-design.md`. Every file, line and figure in
the tasks below was read on `e0c2f73`, where CI and Deploy were green.

**Goal:** Split `client/src/app/` into the app shell and a new `client/src/lib/` of shared
modules, give each page's own helpers a `lib/` folder, rename `SessionPage` to `WorkoutPage`,
and complete the docs index, with a test guarding each rule and proof that no code changed.

**Architecture:** Moves are made by one scratchpad codemod that runs `git mv` from a mapping
file and rewrites every relative specifier that resolves to a moved file, or sits in one.
Each move is proved by the gates, an identical coverage summary, a check that every mock path
resolves, and a compare of the built JS and CSS with hashes normalised. Three PRs and a
close-out, one concern each, run one at a time.

**Tech Stack:** React 19 + Vite (Rolldown), Vitest with v8 coverage, Node 24 scripts, Prettier,
ESLint, knip, `tsc` through JSDoc.

---

## Conventions, every task

- **Start every shell command with `cd "D:/ai-workout"`.** A lowercase `d:` loads modules twice
  and breaks the client suite. Never `cd` into a `src` folder.
- **Branch** from a fresh `origin/main`: `git fetch origin && git switch -c <branch> origin/main`.
  If `main` has moved past `e0c2f73` (beyond Task 0's merge), re-run the counts each task
  states before relying on them.
- **`S`** is the session scratchpad, as an absolute path with forward slashes. Tools, mapping
  files, builds, coverage summaries and gate output go there, never into the repository. Task 1
  works in `$S/o1/`, Task 2 in `$S/o2/`, Task 3 in `$S/o3/`; the tools live in `$S/org/tools/`.
  Redirect each command to a file and read its exit code: a pipe reports only its last stage's.
- **Never read `server/.env`** or `.postgres-pw`. The server suite needs Postgres on 55432:
  `npm run postgres:local:start -w server`, which does not return when piped, so check that
  the port is listening instead (`netstat -ano | findstr 55432` in PowerShell).
- **After a move, run `npm install`** (not `npm ci`, which VS Code's ESLint server can block)
  only if `node_modules` is missing; a move needs no install.
- **Format as you go:** `npx prettier --write <each changed file>` before the gates.
- **Gates before a PR is marked ready**, each as
  `npm run <gate> > "$S/<dir>/<gate>.txt" 2>&1; echo "<gate> exit=$?"`: `format:check`, `lint`
  (0 warnings), `knip`, `typecheck`, `build` and `test`. Read the `Tests` line of each suite.
  On `e0c2f73`: scripts 256, client 3753, server 3146. Tasks 1 and 3 add scripts tests; no task
  changes the client or server count.
- **Coverage is compared, not raised.** No floor line changes in any task.
- **Commit, then mutate** (Tasks 1 and 3). Make the mutation with the Edit tool on the committed
  tree, confirm it applied with `git diff -U0`, run the test, see it fail, then
  `git checkout -- <file>`. An unapplied mutation and an uncaught one both read as "passed"
  (decision record 0015).
- **Commits** end with `Co-Authored-By: claude-flow <ruv@ruv.net>`. **PR bodies** follow
  `.github/pull_request_template.md`, paste real gate output, and end with
  `🤖 Generated with [claude-flow](https://github.com/ruvnet/claude-flow)`.
- **Merging.** Before marking ready, `git merge-base --is-ancestor origin/main HEAD`, else
  `gh pr update-branch <N>`. Merge only when CLEAN and after the owner names the PR, with
  `gh pr merge <N> --merge` as its own command. Then watch `main`'s CI and Deploy go green
  before the next merge. Report after each PR and wait for the owner's go-ahead.

---

## Tools (scratchpad, written once by Task 1's implementer)

Write each with the Write tool into `$S/org/tools/`. None goes in the repository.

### `move.mjs`: move files and rewrite the specifiers that name them

```js
// Usage: node move.mjs <repoRoot> <moves.json> [--dry]
// moves.json is an array of [oldPath, newPath], repo-relative with forward slashes.
// Reads every tracked .js/.jsx/.mjs/.cjs/.css file under client/src, scripts and
// server/src; rewrites each relative specifier that resolves to a moved file, or that
// sits in a moved file; then `git mv`s each pair and writes the rewritten text to the
// new path. --dry prints the report and changes nothing.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [root, movesFile, flag] = process.argv.slice(2);
const dry = flag === "--dry";
const moves = new Map(JSON.parse(readFileSync(movesFile, "utf8")));
const tracked = execFileSync("git", ["ls-files", "client/src", "scripts", "server/src"], {
  cwd: root,
  encoding: "utf8"
})
  .split("\n")
  .filter(Boolean);
const known = new Set(tracked);
for (const [from] of moves) if (!known.has(from)) throw new Error(`not tracked: ${from}`);
const texts = tracked.filter((f) => /\.(js|jsx|mjs|cjs|css)$/.test(f));
const PROBES = ["", ".js", ".jsx", ".mjs", ".css", "/index.js", "/index.jsx"];
// A relative specifier after one of these openers, in either quote.
const SPEC =
  /(from\s*|import\(\s*|import\s+|vi\.(?:mock|doMock|unmock|importActual|importMock)\(\s*|require\(\s*|@import\s+|import\.meta\.glob\(\s*)(['"])(\.{1,2}\/[^'"\n]*)\2/g;
const moved = (f) => moves.get(f) ?? f;
const report = [];
const out = new Map();
for (const file of texts) {
  const text = readFileSync(path.join(root, file), "utf8");
  const fileNew = moved(file);
  let changes = 0;
  const next = text.replace(SPEC, (whole, opener, quote, spec) => {
    const [bare, query = ""] = spec.split(/(?=\?)/);
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), bare));
    const probe = PROBES.find((p) => known.has(base + p));
    const isGlob = /\*/.test(bare) || opener.startsWith("import.meta.glob");
    if (probe === undefined && !isGlob) {
      if (fileNew !== file) report.push(`UNRESOLVED in moved file ${file}: ${spec}`);
      return whole;
    }
    const target = probe === undefined ? base : base + probe;
    const targetNew = probe === undefined ? base : moved(target);
    if (fileNew === file && targetNew === target) return whole;
    let rel = path.posix.relative(path.posix.dirname(fileNew), targetNew);
    if (probe !== undefined && probe !== "" && probe !== ".css") rel = rel.slice(0, -probe.length);
    if (!rel.startsWith(".")) rel = `./${rel}`;
    if (rel === bare) return whole;
    changes += 1;
    if (isGlob) report.push(`GLOB ${file}: ${bare} -> ${rel}`);
    return `${opener}${quote}${rel}${query}${quote}`;
  });
  if (changes || fileNew !== file) out.set(file, next);
  if (changes) report.push(`${file}${fileNew !== file ? ` => ${fileNew}` : ""}: ${changes}`);
}
console.log(report.join("\n"));
console.log(`${moves.size} moves; ${[...out.keys()].length} files written`);
if (dry) process.exit(0);
for (const [from, to] of moves) {
  mkdirSync(path.join(root, path.posix.dirname(to)), { recursive: true });
  execFileSync("git", ["mv", from, to], { cwd: root });
}
for (const [file, text] of out) writeFileSync(path.join(root, moved(file)), text);
```

The specifier keeps its style: an extensionless `../app/units` becomes `../lib/units`, and a
`.js` one keeps its `.js`. A glob (`import.meta.glob`) is recomputed by path arithmetic, because
its target never moves here.

### `check-mocks.mjs`: every mock path names a file

```js
// Usage: node check-mocks.mjs <repoRoot>
// Lists each vi.mock / vi.doMock / vi.unmock / vi.importActual / vi.importMock call
// in client/src whose relative path resolves to no tracked file. A stale mock path
// does not fail a test: it stops mocking. Exits 1 if any is found.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.argv[2];
const tracked = execFileSync("git", ["ls-files", "client/src"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const known = new Set(tracked);
const PROBES = ["", ".js", ".jsx", "/index.js", "/index.jsx"];
const MOCK = /vi\.(?:mock|doMock|unmock|importActual|importMock)\(\s*(['"])(\.{1,2}\/[^'"]+)\1/g;
let calls = 0;
const stale = [];
for (const file of tracked.filter((f) => /\.(js|jsx)$/.test(f))) {
  for (const m of readFileSync(path.join(root, file), "utf8").matchAll(MOCK)) {
    calls += 1;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[2]));
    if (!PROBES.some((p) => known.has(base + p))) stale.push(`${file}: ${m[2]}`);
  }
}
console.log(stale.join("\n"));
console.log(`${calls} relative mock calls; ${stale.length} unresolved`);
process.exit(stale.length ? 1 : 0);
```

### `cov-compare.mjs`: coverage before and after, file by file

```js
// Usage: node cov-compare.mjs <before.json> <after.json> <repoRoot> [moves.json ...]
// Compares two coverage-summary.json files: the totals, and each file's
// statements / branches / functions / lines covered and total, pairing a moved
// file with its old path. Exits 1 on any difference.
import { readFileSync } from "node:fs";

const [beforeFile, afterFile, root, ...moveFiles] = process.argv.slice(2);
const back = new Map();
for (const f of moveFiles)
  for (const [from, to] of JSON.parse(readFileSync(f, "utf8"))) back.set(to, from);
const prefix = root.replace(/\\/g, "/").replace(/\/$/, "") + "/";
const load = (file, map) => {
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const rows = new Map();
  for (const [key, value] of Object.entries(raw)) {
    let name = key === "total" ? "total" : key.replace(/\\/g, "/");
    if (name.toLowerCase().startsWith(prefix.toLowerCase())) name = name.slice(prefix.length);
    if (map) name = back.get(name) ?? name;
    rows.set(name, value);
  }
  return rows;
};
const before = load(beforeFile, false);
const after = load(afterFile, true);
const METRICS = ["statements", "branches", "functions", "lines"];
const diffs = [];
for (const name of new Set([...before.keys(), ...after.keys()])) {
  const a = before.get(name);
  const b = after.get(name);
  if (!a || !b) {
    diffs.push(`${name}: only ${a ? "before" : "after"}`);
    continue;
  }
  for (const m of METRICS)
    if (a[m].covered !== b[m].covered || a[m].total !== b[m].total)
      diffs.push(`${name} ${m}: ${a[m].covered}/${a[m].total} -> ${b[m].covered}/${b[m].total}`);
}
console.log(diffs.join("\n"));
const t = after.get("total");
console.log(
  `${before.size - 1} files; ${diffs.length} difference(s); total ` +
    METRICS.map((m) => `${m} ${t[m].covered}/${t[m].total}`).join(", ")
);
process.exit(diffs.length ? 1 : 0);
```

### `build-compare.mjs`: the built JS and CSS, hashes normalised

```js
// Usage: node build-compare.mjs <distA> <distB> [renames.json]
// Pairs each assets/*.js and *.css file of two client builds by its name without
// the 8-character content hash (a hash may itself hold - or _), normalises every
// hashed asset name inside the text the same way, applies renames.json's
// [newWord, oldWord] pairs to B, and compares the texts byte for byte. Other files
// in dist are listed as same or differ, for information. Exits 1 on any JS or CSS
// difference, a file present on one side only, or a rename's old word found in A's
// assets where it should not be.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const [distA, distB, renamesFile] = process.argv.slice(2);
const renames = renamesFile ? JSON.parse(readFileSync(renamesFile, "utf8")) : [];
const HASHED = /([A-Za-z0-9_.]+?)-[A-Za-z0-9_-]{8}\.(js|css)\b/g;
const unhash = (s) => s.replace(HASHED, "$1.$2");
const listAssets = (dist) =>
  readdirSync(path.join(dist, "assets")).filter((f) => /\.(js|css)$/.test(f));
const keyed = (dist, renamed) => {
  const map = new Map();
  for (const f of listAssets(dist)) {
    let key = unhash(f);
    let text = unhash(readFileSync(path.join(dist, "assets", f), "utf8"));
    if (renamed)
      for (const [to, from] of renames) {
        key = key.split(to).join(from);
        text = text.split(to).join(from);
      }
    if (map.has(key)) throw new Error(`two files share the key ${key} in ${dist}`);
    map.set(key, text);
  }
  return map;
};
const a = keyed(distA, false);
const b = keyed(distB, true);
for (const [to] of renames)
  for (const [key, text] of a)
    if (text.includes(to)) console.log(`WARN ${to} already appears in A's ${key}`);
const problems = [];
for (const key of new Set([...a.keys(), ...b.keys()])) {
  if (!a.has(key) || !b.has(key)) problems.push(`${key}: only in ${a.has(key) ? "A" : "B"}`);
  else if (a.get(key) !== b.get(key)) problems.push(`${key}: differs`);
}
const walk = (dir, base = "") =>
  readdirSync(path.join(dir, base)).flatMap((f) => {
    const rel = path.posix.join(base, f);
    return statSync(path.join(dir, rel)).isDirectory() ? walk(dir, rel) : [rel];
  });
for (const rel of walk(distA).filter((f) => !f.startsWith("assets/"))) {
  const other = path.join(distB, rel);
  const same = existsSync(other) && readFileSync(path.join(distA, rel)).equals(readFileSync(other));
  console.log(`${same ? "same  " : "differ"} ${rel} (not compared strictly)`);
}
console.log(problems.join("\n"));
console.log(`${a.size} JS/CSS files in A, ${b.size} in B; ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
```

---

## Task 0: The spec and this plan

**Branch:** `docs/client-file-organisation-plan`.

- [ ] Commit `docs/specs/2026-12-14-client-file-organisation-design.md` and this plan, run
      `format:check` and `test:scripts`, push and open the PR.

---

## Task 1: `client/src/lib/`, the two hooks, the rule and its test

Spec section 1. **Branch:** `refactor/client-lib`.

**Files:**

- Move (first commit): 20 modules from `client/src/app/` to `client/src/lib/`, 25 tests from
  `client/src/app/__tests__/` to `client/src/lib/__tests__/`, and two hooks and their tests
  from `client/src/app/hooks/` to `client/src/hooks/` (the list is Step 3's mapping file).
- Modify (first commit): every file whose specifier the codemod rewrites (83 on `e0c2f73`);
  the prose that names a moved path in `client/src` (Step 6);
  `scripts/__tests__/repo-invariants.test.mjs:1099`;
  `server/src/services/dashboard/planPayloadService.js:5`,
  `server/src/services/dashboard/__tests__/planPayloadService.test.js:13`,
  `server/src/services/planning/progression.js:67`; `CLAUDE.md:144`, `:216-217`;
  `client/README.md`; `server/README.md:267-268`; `docs/adr/0001-absent-is-not-zero.md:95`,
  `docs/adr/0005-testing-across-the-wire.md:17-19`, `docs/adr/0014-what-to-test.md:26-27`,
  `docs/adr/0017-type-checking-through-jsdoc.md:68`, `:100`; `docs/code-readability-sop.md:167`.
- Modify (second commit): `CLAUDE.md` (the File Organization section);
  `scripts/__tests__/repo-invariants.test.mjs` (a new describe block).

- [ ] **Step 1: Write the tools.** Write the four files in the Tools section into
      `$S/org/tools/`. `$S/o1/` should be new; if it holds anything, move it to `$S/o1/old/`
      and say so.
- [ ] **Step 2: Measure `main`.** On the branch, before any change, with Postgres listening:

  ```bash
  cd "D:/ai-workout" && npm run build > "$S/o1/build-main.txt" 2>&1; echo "build exit=$?"
  cp -r client/dist "$S/o1/dist-main"
  npm run test:coverage -w client -- --coverage.reporter=json-summary > "$S/o1/cov-main-client.txt" 2>&1; echo "client cov exit=$?"
  cp client/coverage/coverage-summary.json "$S/o1/cov-main-client.json"
  npm run test:coverage -w server -- --coverage.reporter=json-summary > "$S/o1/cov-main-server.txt" 2>&1; echo "server cov exit=$?"
  cp server/coverage/coverage-summary.json "$S/o1/cov-main-server.json"
  ```

  Then prove the coverage is stable: run the client coverage a second time into
  `$S/o1/cov-main-client-2.json` and compare,
  `node "$S/org/tools/cov-compare.mjs" "$S/o1/cov-main-client.json" "$S/o1/cov-main-client-2.json" D:/ai-workout`.
  Expected exit 0. If it differs, stop and report: the compare cannot prove a move while the
  baseline moves on its own.

- [ ] **Step 3: Write the mapping,** `$S/o1/moves.json`. Build it with this, so nothing is
      typed by hand, and read it back:

  ```bash
  cd "D:/ai-workout" && node -e '
  const mods = ["activeSession","cache","classifySendFailure","connection","constants","dashboard","describeAge","events","exerciseSets","linePath","network","outbox","planSwaps","plans","profileMapping","requestBodies","sendLog","strava","units","workoutSession"];
  const tests = ["activeSession","cache","classifySendFailure","connection","constants","dashboard","describeAge","events.bodies","events.handlers","events.pdf","events","exerciseSets","linePath","network","outbox","planPayload.contract","planSwaps","plans","profileContract","profileMapping","requestBodies","sendLog","strava","units","workoutSession"];
  const a = "client/src/app/", l = "client/src/lib/";
  const pairs = [
    ...mods.map((m) => [a + m + ".js", l + m + ".js"]),
    ...tests.map((t) => [a + "__tests__/" + t + ".test.js", l + "__tests__/" + t + ".test.js"]),
    ...["useDashboardData", "useOptimisticLogs"].flatMap((h) => [
      [a + "hooks/" + h + ".js", "client/src/hooks/" + h + ".js"],
      [a + "hooks/__tests__/" + h + ".test.jsx", "client/src/hooks/__tests__/" + h + ".test.jsx"]
    ])
  ];
  require("fs").writeFileSync(process.argv[1], JSON.stringify(pairs, null, 2));
  console.log(pairs.length + " moves");
  ' "$S/o1/moves.json"
  ```

  Expected: `49 moves`. Every source path must exist: `git ls-files` each `oldPath`, or let
  Step 4's dry run fail on one that does not.

- [ ] **Step 4: Dry run.**
      `node "$S/org/tools/move.mjs" D:/ai-workout "$S/o1/moves.json" --dry > "$S/o1/move-dry.txt" 2>&1; echo "exit=$?"`.
      Expected exit 0, no `UNRESOLVED` line, no `GLOB` line (the two globs in moving tests keep
      their depth), and `49 moves; 132 files written`: the 49 moved and 83 others. Those are the
      figures on `e0c2f73`, measured when this plan was written. Report the counts and any
      `UNRESOLVED` or `GLOB` line; an `UNRESOLVED` line stops the task.
- [ ] **Step 5: Move.** Run the same command without `--dry` into `$S/o1/move.txt`. Then
      `git status --short | grep -c "^R"` must print 49, and
      `git ls-files client/src/app | grep -v -e "/components/" -e "/hooks/" -e "/styles/" -e "/assets/"`
      must list exactly `client/src/app/errorTracking.js`, `errorTrackingSdk.js`, `routing.js`
      and their two tests, `__tests__/errorTracking.test.js` and `__tests__/routing.test.js`.
- [ ] **Step 6: Fix the prose that names a moved path.** List it:

  ```bash
  cd "D:/ai-workout" && git grep -nE "app/(activeSession|cache|classifySendFailure|connection|constants|dashboard|describeAge|events|exerciseSets|linePath|network|outbox|planSwaps|plans|profileMapping|requestBodies|sendLog|strava|units|workoutSession|hooks/useDashboardData|hooks/useOptimisticLogs|__tests__/(constants|profileContract|planPayload\.contract|events|plans))\b" -- . ':!docs/plans' ':!docs/specs' > "$S/o1/prose.txt"; echo "exit=$?"
  ```

  On `e0c2f73` this matches 27 lines in `client/src` (comments, and the four test names in
  `client/src/__tests__/numericCoercion.contract.test.js`, such as `"toNumberOrNull (app/units)"`)
  and the files outside the client listed under **Files** above. In each, `app/` becomes
  `lib/` (`app/hooks/` becomes `hooks/`), and a full path `client/src/app/x.js` becomes
  `client/src/lib/x.js`. Change nothing else on those lines; re-wrap a comment only if
  Prettier asks. Re-run the grep: it must print nothing (exit 1).

- [ ] **Step 7: Check the mocks.**
      `node "$S/org/tools/check-mocks.mjs" D:/ai-workout > "$S/o1/mocks.txt" 2>&1; echo "exit=$?"`.
      Expected exit 0 and `0 unresolved`. Report the count of calls.
- [ ] **Step 8: Format, gates.** Prettier on every changed file
      (`git diff --name-only --diff-filter=AMR HEAD`), then every gate in the conventions into
      `$S/o1/`. Expected: all exit 0, the counts unchanged.
- [ ] **Step 9: Compare the build and the coverage.**

  ```bash
  cd "D:/ai-workout" && cp -r client/dist "$S/o1/dist-branch"
  node "$S/org/tools/build-compare.mjs" "$S/o1/dist-main" "$S/o1/dist-branch" > "$S/o1/build-compare.txt" 2>&1; echo "build-compare exit=$?"
  npm run test:coverage -w client -- --coverage.reporter=json-summary > "$S/o1/cov-branch-client.txt" 2>&1; echo "client cov exit=$?"
  cp client/coverage/coverage-summary.json "$S/o1/cov-branch-client.json"
  node "$S/org/tools/cov-compare.mjs" "$S/o1/cov-main-client.json" "$S/o1/cov-branch-client.json" D:/ai-workout "$S/o1/moves.json" > "$S/o1/cov-compare-client.txt" 2>&1; echo "client compare exit=$?"
  ```

  Then the same for the server, into `cov-branch-server.json` and `cov-compare-server.txt`.
  Expected: every compare exits 0. In `build-compare.txt`, `index.html` and the service worker
  may `differ`: they are listed, not compared.

  **If the build compare fails:** report the first differing file and the first 200 characters
  around the first difference. A module reordered inside a chunk is a real result: say so, and
  show that the chunk holds the same set of functions. Do not commit until the controller
  answers.

  **If the coverage compare fails:** a moved test is no longer reaching what it reached. The
  first suspect is a mock path; the second, a `vi.mock` factory that names a moved module's
  export through a string. Fix it in the first commit and re-run.

- [ ] **Step 10: Commit:**
      `refactor(client): move the shared modules out of app/ into lib/ and hooks/`. The body
      says the moves are `git mv` plus the path changes they force, and gives the counts.
- [ ] **Step 11: Write the rule into `CLAUDE.md`.** In the File Organization section, after the
      sentence that ends "(`useBodyScrollLock` serves `ModalPortal`).", insert:

  ```markdown
  `client/src/app/` is the **app shell**: what only `App.jsx`, `main.jsx` and other shell
  modules import (the app's own modals and error boundary, its routing, error tracking and
  the hooks only `App.jsx` calls). A plain module that a page or a shared module imports is in
  `client/src/lib/`, and a page's own helpers are in that page's `lib/`. Nothing outside `app/`
  imports from it; `scripts/__tests__/repo-invariants.test.mjs` checks that.
  ```

  Re-wrap the paragraph around it to the file's width. Then run `npm run test:scripts`: the
  `CLAUDE_MD_MAX_BYTES` test must still pass. If it fails, shorten this paragraph, not anything
  else.

- [ ] **Step 12: Add the test.** Append this block to `scripts/__tests__/repo-invariants.test.mjs`:

  ```js
  describe("the client's app shell", () => {
    // client/src/app is the shell: only App.jsx, main.jsx and other shell modules
    // import it. A module a page or a shared module imports belongs in lib/, so an
    // import into app/ from anywhere else is one that has drifted
    // (docs/specs/2026-12-14-client-file-organisation-design.md).
    const PROBES = ["", ".js", ".jsx", "/index.js", "/index.jsx"];
    const SPECIFIER = /(?:from\s*|import\(\s*|import\s+)(['"])(\.{1,2}\/[^'"\n]+)\1/g;
    const SHELL_ROOTS = new Set(["client/src/App.jsx", "client/src/main.jsx"]);
    const isTestPath = (file) => /\/__tests__\/|\.test\.|^client\/src\/test\//.test(file);
    // Lists "importer -> target" for each import into client/src/app/ from non-test
    // source outside it, given the tracked paths and a reader for each file's text.
    const shellLeaks = (files, read) => {
      const known = new Set(files);
      const leaks = [];
      for (const file of files) {
        if (!/\.jsx?$/.test(file) || isTestPath(file)) continue;
        if (file.startsWith("client/src/app/") || SHELL_ROOTS.has(file)) continue;
        for (const match of read(file).matchAll(SPECIFIER)) {
          const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[2]));
          const target = PROBES.map((probe) => base + probe).find((c) => known.has(c));
          if (target?.startsWith("client/src/app/")) leaks.push(`${file} -> ${target}`);
        }
      }
      return leaks;
    };
    const clientFiles = execFileSync("git", ["ls-files", "client/src"], {
      cwd: repoRoot,
      encoding: "utf8"
    })
      .split("\n")
      .filter((file) => file && existsSync(path.join(repoRoot, file)));
    const readRepo = (file) => readFileSync(path.join(repoRoot, file), "utf8");

    test("the sweep found the shell and its importers", () => {
      expect(clientFiles.length, "too few client files").toBeGreaterThan(300);
      expect(readRepo("client/src/App.jsx"), "App.jsx imports the shell").toMatch(
        /from "\.\/app\//
      );
    });

    test("nothing outside the shell imports from client/src/app", () => {
      expect(
        shellLeaks(clientFiles, readRepo),
        "move each imported module out of app/ into lib/ (or hooks/, components/)"
      ).toEqual([]);
    });

    test("client/src/lib holds plain modules, no components", () => {
      expect(clientFiles.filter((file) => /^client\/src\/lib\/[^_].*\.jsx$/.test(file))).toEqual(
        []
      );
    });

    test("the detector flags a page importing the shell and passes the rest", () => {
      // Without this the test above could pass because the matcher is broken.
      const files = [
        "client/src/app/routing.js",
        "client/src/lib/units.js",
        "client/src/pages/home/HomePage.jsx",
        "client/src/pages/home/__tests__/HomePage.test.jsx",
        "client/src/App.jsx"
      ];
      const text = {
        "client/src/pages/home/HomePage.jsx":
          'import { toKg } from "../../lib/units";\nimport { route } from "../../app/routing.js";',
        "client/src/pages/home/__tests__/HomePage.test.jsx": 'vi.mock("../../../app/routing");',
        "client/src/App.jsx": 'import { route } from "./app/routing";',
        "client/src/app/routing.js": "",
        "client/src/lib/units.js": ""
      };
      expect(shellLeaks(files, (file) => text[file])).toEqual([
        "client/src/pages/home/HomePage.jsx -> client/src/app/routing.js"
      ]);
    });
  });
  ```

  `existsSync` and `execFileSync` are already imported at the top of the file.

- [ ] **Step 13: Run it, format, gates, commit.** `npm run test:scripts` into
      `$S/o1/scripts.txt`: exit 0, 260 tests (256 and these four). Then Prettier on the two
      files, every gate, and commit:
      `test(scripts): only the shell imports client/src/app, and CLAUDE.md says so`.
- [ ] **Step 14: Mutate.** On the committed tree, add
      `import { resolveDashViewFromPath } from "../../app/routing";` as the first import of
      `client/src/pages/auth/AuthPage.jsx`. Run
      `npx vitest run scripts/__tests__/repo-invariants.test.mjs` into `$S/o1/mutant.txt`.
      Expected: "nothing outside the shell imports from client/src/app" fails and names
      `AuthPage.jsx -> client/src/app/routing.js`. Revert, and confirm `git status` is clean.

---

## Task 2: The page helpers' `lib/` folders and `WorkoutPage`

Spec section 2. **Branch:** `refactor/page-lib-and-workout-page`.

**Files:**

- Move (first commit): `client/src/pages/dashboard/{planUtils,planWeek,progress,wordMatch}.js`
  to `client/src/pages/dashboard/lib/`; their tests and
  `__tests__/progression.contract.test.js` to `pages/dashboard/lib/__tests__/`;
  `client/src/pages/workout/{clockText,restAlert}.js` to `pages/workout/lib/`, and
  `__tests__/restAlert.test.js` to `pages/workout/lib/__tests__/`.
- Move (second commit): `client/src/pages/workout/SessionPage.jsx`, `SessionPage.css`,
  `__tests__/SessionPage.test.jsx` to `WorkoutPage.*`.
- Modify: the files the codemod rewrites; the prose Step 4 lists; `CLAUDE.md:38`;
  `client/README.md` (`planUtils.js`, `pages/dashboard/planWeek.js`,
  `pages/dashboard/wordMatch.js`); in the second commit, `client/src/App.jsx:67`, `:677`,
  `client/src/__tests__/App.test.jsx` and the renamed files' own text.

- [ ] **Step 1: Measure `main`,** as Task 1's Step 2, into `$S/o2/` (`dist-main`,
      `cov-main-client.json`, `cov-main-server.json`). The stability run is not repeated unless
      `main` has changed since Task 1 measured it.
- [ ] **Step 2: Write the mapping,** `$S/o2/moves.json`:

  ```json
  [
    ["client/src/pages/dashboard/planUtils.js", "client/src/pages/dashboard/lib/planUtils.js"],
    ["client/src/pages/dashboard/planWeek.js", "client/src/pages/dashboard/lib/planWeek.js"],
    ["client/src/pages/dashboard/progress.js", "client/src/pages/dashboard/lib/progress.js"],
    ["client/src/pages/dashboard/wordMatch.js", "client/src/pages/dashboard/lib/wordMatch.js"],
    [
      "client/src/pages/dashboard/__tests__/planUtils.test.js",
      "client/src/pages/dashboard/lib/__tests__/planUtils.test.js"
    ],
    [
      "client/src/pages/dashboard/__tests__/planWeek.test.js",
      "client/src/pages/dashboard/lib/__tests__/planWeek.test.js"
    ],
    [
      "client/src/pages/dashboard/__tests__/progress.test.js",
      "client/src/pages/dashboard/lib/__tests__/progress.test.js"
    ],
    [
      "client/src/pages/dashboard/__tests__/wordMatch.test.js",
      "client/src/pages/dashboard/lib/__tests__/wordMatch.test.js"
    ],
    [
      "client/src/pages/dashboard/__tests__/progression.contract.test.js",
      "client/src/pages/dashboard/lib/__tests__/progression.contract.test.js"
    ],
    ["client/src/pages/workout/clockText.js", "client/src/pages/workout/lib/clockText.js"],
    ["client/src/pages/workout/restAlert.js", "client/src/pages/workout/lib/restAlert.js"],
    [
      "client/src/pages/workout/__tests__/restAlert.test.js",
      "client/src/pages/workout/lib/__tests__/restAlert.test.js"
    ]
  ]
  ```

- [ ] **Step 3: Dry run, then move,** as Task 1's Steps 4 and 5, into `$S/o2/`. Expected: no
      `UNRESOLVED` line, 12 renames, and one `GLOB` line, for `planUtils.test.js`, whose
      fixture glob gains one `../` because the test is one folder deeper. Report it.
- [ ] **Step 4: Fix the prose.** List it:

  ```bash
  cd "D:/ai-workout" && git grep -nE "dashboard/(planUtils|planWeek|progress|wordMatch)\.js|pages/dashboard/progress\b|workout/(clockText|restAlert)\b" -- . ':!docs/plans' ':!docs/specs' > "$S/o2/prose.txt"; echo "exit=$?"
  ```

  On `e0c2f73` this matches `CLAUDE.md:38` (`dashboard/planUtils.js`), `client/README.md`'s
  `pages/dashboard/planWeek.js` and `pages/dashboard/wordMatch.js`, and
  `client/src/__tests__/numericCoercion.contract.test.js:122`, `:126`
  (`pages/dashboard/progress`). Each gains `lib/` before the file name. Re-run the grep: it
  must print nothing.

- [ ] **Step 5: Check the mocks, format, gates, compare,** as Task 1's Steps 7 to 9, into
      `$S/o2/`, with `$S/o2/moves.json`. Expected: every compare exits 0.
- [ ] **Step 6: Commit:** `refactor(client): give the dashboard and workout pages a lib/ for
their own helpers`.
- [ ] **Step 7: Rename the page.** Write `$S/o2/rename.json`:

  ```json
  [
    ["client/src/pages/workout/SessionPage.jsx", "client/src/pages/workout/WorkoutPage.jsx"],
    ["client/src/pages/workout/SessionPage.css", "client/src/pages/workout/WorkoutPage.css"],
    [
      "client/src/pages/workout/__tests__/SessionPage.test.jsx",
      "client/src/pages/workout/__tests__/WorkoutPage.test.jsx"
    ]
  ]
  ```

  Dry run, then move, with `move.mjs`: 3 renames, and `App.jsx`'s lazy import and the
  page's own `import "./SessionPage.css"` rewritten. Then, by hand, every word `SessionPage`
  in `client/src` becomes `WorkoutPage` (the component, its `SessionPageProps` typedef, the
  test's two describe titles, `App.jsx:677`, and the stylesheet's opening comment), and the
  variable `sessionPage` in `client/src/__tests__/App.test.jsx` becomes `workoutPage`. The
  `.session-page` class names do not change. Then
  `git grep -n "SessionPage\|sessionPage" -- client/src e2e` must print nothing.

- [ ] **Step 8: Check the mocks, format, gates, compare.** As Task 1's Steps 7 to 9, into
      `$S/o2/`, comparing against `$S/o2/dist-main` and the coverage from Step 1, with both
      mapping files passed to `cov-compare.mjs`, and `build-compare.mjs` given
      `$S/o2/renames.json`:

  ```json
  [["WorkoutPage", "SessionPage"]]
  ```

  Expected: every compare exits 0, and no `WARN` line (no `WorkoutPage` in `main`'s build).

- [ ] **Step 9: Commit:** `refactor(client): the /workout page is WorkoutPage, as its route is`.

---

## Task 3: The docs index and its test

Spec section 3. **Branch:** `docs/index-and-guard`.

**Files:**

- Modify: `docs/README.md`; `scripts/__tests__/repo-invariants.test.mjs`.

- [ ] **Step 1: List what is missing.**

  ```bash
  cd "D:/ai-workout" && for f in $(git ls-files docs/plans docs/specs); do b=${f#docs/}; grep -q "]($b)" docs/README.md || echo "$b"; done > "$S/o3/missing.txt"; wc -l < "$S/o3/missing.txt"
  ```

  On `main` after Task 0 merges: 16 (the 14 the spec names, and this effort's plan and spec).

- [ ] **Step 2: Add the entries.** At the end of the Plans list, after the 2026-12-04 entry:

  ```markdown
  - [2026-12-07 — The loose ends' follow-ups](plans/2026-12-07-follow-ups.md)
  - [2026-12-08 — Theme ties and test gaps](plans/2026-12-08-theme-ties-and-test-gaps.md)
  - [2026-12-09 — Card copies and test pins](plans/2026-12-09-card-copies-and-test-pins.md)
  - [2026-12-09 — Height copies and Tips tests](plans/2026-12-09-height-copies-and-tips-tests.md)
  - [2026-12-09 — Stale-load tests and CSS no-ops](plans/2026-12-09-stale-load-tests-and-css-no-ops.md)
  - [2026-12-12 — Empty-state rules, stretch lines and the Tips describe](plans/2026-12-12-empty-state-rules-and-stretch-lines.md)
  - [2026-12-13 — The modal's stretch line, the repeated heights and the abort test](plans/2026-12-13-modal-stretch-and-height-repeats.md)
  - [2026-12-14 — Organising the client's files](plans/2026-12-14-client-file-organisation.md)
  ```

  At the end of the Specs list, after the 2026-12-04 entry:

  ```markdown
  - [2026-12-07 — The loose ends' follow-ups](specs/2026-12-07-follow-ups-design.md)
  - [2026-12-08 — Theme ties and test gaps](specs/2026-12-08-theme-ties-and-test-gaps-design.md)
  - [2026-12-09 — Card copies and test pins](specs/2026-12-09-card-copies-and-test-pins-design.md)
  - [2026-12-09 — Height copies and Tips tests](specs/2026-12-09-height-copies-and-tips-tests-design.md)
  - [2026-12-09 — Stale-load tests and CSS no-ops](specs/2026-12-09-stale-load-tests-and-css-no-ops-design.md)
  - [2026-12-12 — Empty-state rules, stretch lines and the Tips describe](specs/2026-12-12-empty-state-rules-and-stretch-lines-design.md)
  - [2026-12-13 — The modal's stretch line, the repeated heights and the abort test](specs/2026-12-13-modal-stretch-and-height-repeats-design.md)
  - [2026-12-14 — Organising the client's files](specs/2026-12-14-client-file-organisation-design.md)
  ```

  If Step 1 listed anything else (a plan merged since), add it the same way, in date order.

- [ ] **Step 3: Add the test.** Append to `scripts/__tests__/repo-invariants.test.mjs`:

  ```js
  describe("the docs index", () => {
    // docs/README.md is how a reader finds a plan or a spec. It drifted once: the
    // seven efforts dated 2026-12-07 to 2026-12-13 went unlisted until 2026-12-14.
    // That every link it holds resolves is checked by "relative links in the
    // living docs"; this checks the other way.
    const dated = execFileSync("git", ["ls-files", "docs/plans", "docs/specs"], {
      cwd: repoRoot,
      encoding: "utf8"
    })
      .split("\n")
      .filter((file) => file.endsWith(".md"))
      .map((file) => file.slice("docs/".length));
    const index = readFileSync(path.join(repoRoot, "docs", "README.md"), "utf8");
    // Lists each of the given docs-relative paths that has no link in the text.
    const unlisted = (paths, text) => paths.filter((rel) => !text.includes(`](${rel})`));

    test("the sweep found plans and specs", () => {
      expect(dated.filter((rel) => rel.startsWith("plans/")).length).toBeGreaterThan(40);
      expect(dated.filter((rel) => rel.startsWith("specs/")).length).toBeGreaterThan(30);
    });

    test("every plan and spec has a link in docs/README.md", () => {
      expect(unlisted(dated, index), "add a line for each to docs/README.md").toEqual([]);
    });

    test("the detector flags a plan with no link", () => {
      expect(
        unlisted(["plans/a.md", "specs/b.md"], "- [x](plans/a.md)\n- [y](specs/c.md)")
      ).toEqual(["specs/b.md"]);
    });
  });
  ```

- [ ] **Step 4: Run, format, commit.** `npm run test:scripts` into `$S/o3/scripts.txt`: exit 0,
      with three more tests than `main`. Prettier on both files, `format:check`, and commit:
      `docs: list every plan and spec in the docs index, and test that it stays so`.
- [ ] **Step 5: Mutate.** Delete the 2026-12-08 plan's line from `docs/README.md`, run
      `npx vitest run scripts/__tests__/repo-invariants.test.mjs`: "every plan and spec has a
      link in docs/README.md" fails naming `plans/2026-12-08-theme-ties-and-test-gaps.md`.
      Revert; `git status` clean.
- [ ] **Step 6: Gates.** `format:check`, `lint`, `knip` and `test:scripts` (no source changes,
      so `typecheck`, `build` and the client and server suites are not needed). Report each.

---

## Task 4: Close-out

**Branch:** `docs/client-file-organisation-close-out`. Branch it from `origin/main` if Task 0's
PR has merged, otherwise from Task 0's branch.

- [ ] **Step 1:** In this plan, set the status to done. Give each PR's number, tick every step,
      and list the departures and results, as the 2026-12-13 plan does.
- [ ] **Step 2:** In the spec, set the status to applied, correct anything the work found
      otherwise, and answer both "Not checked" items.
- [ ] **Step 3:** List anything found and left for the owner, each with whether it is safe to
      leave. Carry over the 2026-12-13 plan's seven owner items, and the open Dependabot alert
      #10 if its PR has not merged.
- [ ] **Step 4:** Have the close-out fact-checked by a reviewer before opening the PR. Format, run
      `format:check` and `test:scripts`, push and open the PR. Before it merges, add the merge
      commits of the earlier PRs; after, delete the local branches.
