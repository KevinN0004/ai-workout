import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// knip.jsonc may hold comments, which JSON.parse rejects. Stripped with a
// scanner rather than a regex because the globs themselves contain "/*"
// ("scripts/**/*.test.mjs"), and the $schema URL contains "//" -- a regex
// would read both as comment openers.
const stripJsonComments = (text) => {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === "\\") {
        out += text[i + 1] ?? "";
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else if (char === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i === -1) throw new Error("Unterminated block comment");
      i += 1;
    } else {
      out += char;
    }
  }
  return out;
};

describe("qs stays on a patched release", () => {
  // The audit-ci gate is set to `high`, but the qs DoS advisories are
  // *moderate* -- so if a vulnerable qs ever came back, the gate would stay
  // green. Raising the whole gate to `moderate` would fail the build on
  // unrelated transitive noise, so the fix is pinned directly instead.
  //
  // This used to be a package.json override, because no Express 4 release
  // reached a patched qs (4.22.2 pinned ~6.15.1; the vulnerable range runs to
  // 6.15.3). Express 5 asks for ^6.14.0, which admits the patched line, so the
  // override was dropped as dead weight -- removing it changed nothing in the
  // lockfile. The assertion below was always the real guard: it fails if any
  // resolution ever lands below 6.16.0 again, override or not.
  const MINIMUM = [6, 16, 0];

  const atLeastMinimum = (version) => {
    const parts = version.split(".").map(Number);
    for (let i = 0; i < MINIMUM.length; i += 1) {
      if (parts[i] > MINIMUM[i]) return true;
      if (parts[i] < MINIMUM[i]) return false;
    }
    return true;
  };

  test("every resolved qs in the lockfile is at or above 6.16.0", () => {
    const lock = JSON.parse(readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));
    const resolved = Object.entries(lock.packages)
      // The qs package itself, at any depth. @types/qs, which @types/express
      // brings in, is declarations only and versioned on its own line.
      .filter(([name]) => /(^|\/)node_modules\/qs$/.test(name))
      .map(([name, entry]) => ({ name, version: entry.version }));

    // A lockfile with no qs at all would pass vacuously; express pulls it in.
    expect(resolved.length).toBeGreaterThan(0);

    const stale = resolved.filter((entry) => !atLeastMinimum(entry.version));
    expect(stale).toEqual([]);
  });
});

describe("effect stays on a patched release", () => {
  // GHSA-7589-6fvf-x4pw is a ReDoS in effect's Schema.TemplateLiteral, fixed in
  // 3.22.1. effect reaches the repository only through the prisma CLI, whose
  // @prisma/config pins it exactly (3.20.0 in 7.10.1), and no Prisma release
  // moves that pin, so package.json overrides it. The override is a workaround
  // that should not outlive its reason: once @prisma/config asks for a fixed
  // effect itself, the second test fails until the override is removed.
  const MINIMUM = [3, 22, 1];

  const atLeastMinimum = (version) => {
    const parts = version
      .replace(/^[\^~]/, "")
      .split(".")
      .map(Number);
    for (let i = 0; i < MINIMUM.length; i += 1) {
      if (parts[i] > MINIMUM[i]) return true;
      if (parts[i] < MINIMUM[i]) return false;
    }
    return true;
  };
  const lock = JSON.parse(readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));

  test("every resolved effect in the lockfile is at or above 3.22.1", () => {
    const resolved = Object.entries(lock.packages)
      .filter(([name]) => /(^|\/)node_modules\/effect$/.test(name))
      .map(([name, entry]) => ({ name, version: entry.version }));

    // A lockfile with no effect at all would pass vacuously; prisma pulls it in.
    expect(resolved.length).toBeGreaterThan(0);
    expect(resolved.filter((entry) => !atLeastMinimum(entry.version))).toEqual([]);
  });

  test("the override stays only while @prisma/config pins a vulnerable effect", () => {
    const pinned = lock.packages["node_modules/@prisma/config"]?.dependencies?.effect;
    expect(pinned, "@prisma/config no longer depends on effect: remove the override").toBeTypeOf(
      "string"
    );
    const override = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).overrides
      ?.effect;
    if (atLeastMinimum(pinned)) {
      expect(override, `@prisma/config now asks for effect ${pinned}: remove the override`).toBe(
        undefined
      );
    } else {
      expect(override, `@prisma/config pins effect ${pinned}: keep the override`).toBeTypeOf(
        "string"
      );
    }
  });
});

// Whether `version` (a resolved version, or a range's lower bound such as
// "^11.0.1") is at or above `minimum`, compared part by part.
const versionAtLeast = (version, minimum) => {
  const parts = String(version)
    .replace(/^[\^~]/, "")
    .split(".")
    .map(Number);
  for (let i = 0; i < minimum.length; i += 1) {
    if (parts[i] > minimum[i]) return true;
    if (parts[i] < minimum[i]) return false;
  }
  return true;
};

// Every resolution of the package `name` itself, at any depth, as
// { name, version }: `node_modules/@types/glob` or `eslint-plugin-glob` is not glob.
const resolutionsOf = (lock, name) =>
  Object.entries(lock.packages)
    .filter(([key]) => key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`))
    .map(([key, entry]) => ({ name: key, version: entry.version }));

describe("glob and minimatch stay on patched releases", () => {
  // GHSA-c6wh-w8c3-cv3g (glob <= 14.0.5) and the minimatch advisories
  // GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4 (together 7.0.0 to 11.0.7) are
  // moderate, below the audit gate's `high`, so the gate would not notice one
  // coming back. They reached the tree through vite-plugin-pwa's workbox-build,
  // which asks for glob ^11 (and glob 11 for minimatch 10), so package.json
  // overrides workbox-build's glob. Once workbox-build asks for a fixed glob
  // itself, the last test fails until the override is removed.
  const GLOB_MINIMUM = [14, 0, 6];
  const MINIMATCH_MINIMUM = [11, 0, 8];
  const lock = JSON.parse(readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));

  test("every resolved glob in the lockfile is at or above 14.0.6", () => {
    const resolved = resolutionsOf(lock, "glob");
    // A lockfile with no glob at all would pass vacuously; workbox-build pulls it in.
    expect(resolved.length).toBeGreaterThan(0);
    expect(resolved.filter((entry) => !versionAtLeast(entry.version, GLOB_MINIMUM))).toEqual([]);
  });

  test("no resolved minimatch is in the vulnerable 7.0.0 to 11.0.7 range", () => {
    const resolved = resolutionsOf(lock, "minimatch");
    expect(resolved.length).toBeGreaterThan(0);
    // 3.x and 5.x (eslint, filelist) are older than both advisories' ranges.
    const vulnerable = resolved.filter(
      (entry) =>
        versionAtLeast(entry.version, [7, 0, 0]) &&
        !versionAtLeast(entry.version, MINIMATCH_MINIMUM)
    );
    expect(vulnerable).toEqual([]);
  });

  test("the override stays only while workbox-build asks for a vulnerable glob", () => {
    const wanted = lock.packages["node_modules/workbox-build"]?.dependencies?.glob;
    expect(wanted, "workbox-build no longer depends on glob: remove the override").toBeTypeOf(
      "string"
    );
    const override = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"))
      .overrides?.["workbox-build"]?.glob;
    if (versionAtLeast(wanted, GLOB_MINIMUM)) {
      expect(override, `workbox-build now asks for glob ${wanted}: remove the override`).toBe(
        undefined
      );
    } else {
      expect(override, `workbox-build asks for glob ${wanted}: keep the override`).toBeTypeOf(
        "string"
      );
    }
  });
});

describe("mysql2 stays on a patched release", () => {
  // GHSA-f763-mv98-7rv9 is a SQL injection in mysql2 <= 3.24.6, fixed in 3.25.0.
  // mysql2 reaches the repository only through the prisma CLI, which pins it
  // exactly (3.24.4 in 7.10.1), so package.json overrides prisma's mysql2. Once
  // prisma pins a fixed mysql2 itself, the second test fails until the override
  // is removed.
  const MINIMUM = [3, 25, 0];
  const lock = JSON.parse(readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));

  test("every resolved mysql2 in the lockfile is at or above 3.25.0", () => {
    const resolved = resolutionsOf(lock, "mysql2");
    // A lockfile with no mysql2 at all would pass vacuously; prisma pulls it in.
    expect(resolved.length).toBeGreaterThan(0);
    expect(resolved.filter((entry) => !versionAtLeast(entry.version, MINIMUM))).toEqual([]);
  });

  test("the override stays only while prisma pins a vulnerable mysql2", () => {
    const pinned = lock.packages["node_modules/prisma"]?.dependencies?.mysql2;
    expect(pinned, "prisma no longer depends on mysql2: remove the override").toBeTypeOf("string");
    const override = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).overrides
      ?.prisma?.mysql2;
    if (versionAtLeast(pinned, MINIMUM)) {
      expect(override, `prisma now pins mysql2 ${pinned}: remove the override`).toBe(undefined);
    } else {
      expect(override, `prisma pins mysql2 ${pinned}: keep the override`).toBeTypeOf("string");
    }
  });
});

const readSourceFiles = (dir) => {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...readSourceFiles(full));
    else if (entry.name.endsWith(".js") && !entry.name.includes(".test.")) out.push(full);
  }
  return out;
};

describe("env.example stays in sync with the code", () => {
  // This was a manual two-direction grep in the implementation plan, which
  // means it only ran the once. The template drifting from the code is exactly
  // the failure it exists to prevent, so it is an assertion now.
  //
  // Two read patterns must both be covered: most modules use process.env.X,
  // but postgres.js and sessionService.js take an injected env object and read
  // env.X -- a process.env-only sweep would falsely flag POSTGRES_SSL and every
  // REDIS_* key as unused.
  const RUNTIME_SET = new Set(["NODE_ENV", "VITEST"]);

  const exampleKeys = new Set(
    (
      readFileSync(path.join(repoRoot, "env.example"), "utf8").match(/^[A-Z_0-9]+(?==)/gm) ?? []
    ).map((k) => k.trim())
  );

  const codeKeys = new Set(
    readSourceFiles(path.join(repoRoot, "server", "src"))
      .flatMap((file) => readFileSync(file, "utf8").match(/(?:process\.)?env\.[A-Z_0-9]+/g) ?? [])
      .map((match) => match.replace(/.*env\./, ""))
  );

  test("the sweep found something to compare", () => {
    expect(exampleKeys.size).toBeGreaterThan(20);
    expect(codeKeys.size).toBeGreaterThan(20);
  });

  test("every key in env.example is actually read by the server", () => {
    const unused = [...exampleKeys].filter((k) => !codeKeys.has(k)).sort();
    expect(unused).toEqual([]);
  });

  test("every variable the server reads is listed in env.example", () => {
    const missing = [...codeKeys].filter((k) => !exampleKeys.has(k) && !RUNTIME_SET.has(k)).sort();
    expect(missing).toEqual([]);
  });

  test("the README's environment tables list exactly env.example's keys", () => {
    // README.md's "Environment Variables" tables are a second, hand-kept copy of
    // env.example, so a key added to one alone drifts unseen: CLIENT_DIST_PATH was
    // missing from them until 2026-12-01. NODE_ENV has no row: the prose under
    // the tables covers it, so PROSE_ONLY leaves it out.
    const PROSE_ONLY = new Set(["NODE_ENV"]);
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
    const expected = [...exampleKeys].filter((key) => !PROSE_ONLY.has(key)).sort();
    expect(
      [...documented].sort(),
      "README.md's Environment Variables tables (received) against env.example's keys less PROSE_ONLY (expected)"
    ).toEqual(expected);
  });
});

describe("Claude Code hook wiring", () => {
  // `ruflo init` regenerates .claude/settings.json from a stock template that
  // knows nothing about this repo's scrub-junk-files.cjs rename, so it can
  // silently restore the stale .js path. A broken hook does not announce
  // itself -- CLAUDE.md says so explicitly -- so nothing but a check like this
  // would catch it.
  test("every scripts/ path referenced by settings.json exists on disk", () => {
    const settingsPath = path.join(repoRoot, ".claude", "settings.json");
    const raw = readFileSync(settingsPath, "utf8");
    const referenced = [...new Set(raw.match(/scripts\/[A-Za-z0-9_.-]+/g) ?? [])];

    // If this is empty the regex has drifted, not the repo -- fail loudly
    // rather than passing vacuously.
    expect(referenced.length).toBeGreaterThan(0);

    const missing = referenced.filter((rel) => !existsSync(path.join(repoRoot, rel)));
    expect(missing).toEqual([]);
  });
});

describe("hooks do not depend on untracked .claude/ scaffolding", () => {
  // .claude/agents|commands|helpers|skills are gitignored, so a fresh clone or
  // a cloud session has none of them. A hook that runs `node .claude/helpers/x`
  // directly fails with "Cannot find module" each time that hook fires. The only
  // sanctioned way to reach a helper is scripts/run-claude-helper.cjs, which
  // exits 0 when the file is absent.
  const settings = JSON.parse(
    readFileSync(path.join(repoRoot, ".claude", "settings.json"), "utf8")
  );
  const WRAPPER = "scripts/run-claude-helper.cjs";

  const commands = [
    ...Object.values(settings.hooks).flatMap((groups) =>
      groups.flatMap((group) => group.hooks.map((hook) => hook.command))
    ),
    settings.statusLine.command
  ];

  const trackedFiles = new Set(
    execFileSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8" }).split("\n")
  );

  // A command may name a .claude/ path only if it is tracked; everything else
  // under .claude/ must go through the wrapper as a bare helper file name.
  const unguarded = (command) =>
    (command.match(/\.claude\/[A-Za-z0-9_./-]+/g) ?? []).filter((rel) => !trackedFiles.has(rel));

  test("the sweep found hook commands and the wrapper is tracked", () => {
    expect(commands.length).toBeGreaterThan(10);
    expect(trackedFiles.has(WRAPPER)).toBe(true);
    expect(commands.some((command) => command.includes(WRAPPER))).toBe(true);
  });

  test("no hook command references an untracked .claude/ path directly", () => {
    const offenders = commands.filter((command) => unguarded(command).length > 0);
    expect(offenders).toEqual([]);
  });

  test("the detector flags a direct helper call and passes the wrapped one", () => {
    // Without this the test above could pass because the matcher is broken.
    expect(
      unguarded('node "${CLAUDE_PROJECT_DIR:-.}/.claude/helpers/hook-handler.cjs" status')
    ).toEqual([".claude/helpers/hook-handler.cjs"]);
    expect(
      unguarded(`node "\${CLAUDE_PROJECT_DIR:-.}/${WRAPPER}" hook-handler.cjs status`)
    ).toEqual([]);
  });
});

describe("scripts/run-claude-helper.cjs", () => {
  const wrapper = path.join(repoRoot, "scripts", "run-claude-helper.cjs");
  const run = (projectDir, args) =>
    spawnSync(process.execPath, [wrapper, ...args], {
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
      encoding: "utf8"
    });

  // Each test builds a throwaway project in the OS temp folder; all of them
  // are removed when this block finishes.
  const projects = [];
  afterAll(() => {
    for (const dir of projects) rmSync(dir, { recursive: true, force: true });
  });

  const projectWith = (source) => {
    const dir = mkdtempSync(path.join(tmpdir(), "run-claude-helper-"));
    projects.push(dir);
    mkdirSync(path.join(dir, ".claude", "helpers"), { recursive: true });
    if (source) writeFileSync(path.join(dir, ".claude", "helpers", "h.cjs"), source);
    return dir;
  };

  test("is a silent no-op when the helper is missing", () => {
    const result = run(projectWith(null), ["h.cjs", "status"]);
    expect([result.status, result.stdout, result.stderr]).toEqual([0, "", ""]);
  });

  test("runs a present helper with its arguments and passes the exit status through", () => {
    const dir = projectWith("console.log(process.argv.slice(2).join(','));process.exit(3);");
    const result = run(dir, ["h.cjs", "a", "b"]);
    expect(result.stdout).toBe("a,b\n");
    expect(result.status).toBe(3);
  });

  test("refuses a name that escapes .claude/helpers", () => {
    const dir = projectWith(null);
    writeFileSync(path.join(dir, "evil.cjs"), "console.log('ran');");
    const result = run(dir, ["../../evil.cjs"]);
    expect([result.status, result.stdout]).toEqual([0, ""]);
  });

  // A helper keeps its state under the folder it runs in, so one started while the
  // shell was in client/ or server/ left a .claude-flow/ folder there.
  test("runs the helper at the project root, wherever the shell is", () => {
    const dir = projectWith("console.log(process.cwd());");
    const elsewhere = path.join(dir, "client");
    mkdirSync(elsewhere);
    const result = spawnSync(process.execPath, [wrapper, "h.cjs"], {
      cwd: elsewhere,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      encoding: "utf8"
    });

    // Compared as real paths: Windows may name the temp folder the short way.
    expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(dir));
  });
});

describe("Neon agent-skills scaffolding stays out of the build", () => {
  // The Neon skill installer scaffolds a Neon project into this repo: a config
  // declaring Neon Auth, three object-storage buckets and a serverless
  // function, a sample function, and @neon/* added to the ROOT package.json as
  // runtime dependencies. This app uses Neon only as a managed Postgres host,
  // so nothing in client/src or server/src imports any of it.
  //
  // The files it creates are gitignored. These two checks exist because
  // .gitignore cannot help with package.json and knip.jsonc, which are tracked
  // -- and that is the case that actually matters. On its first run knip caught
  // the unused dependencies and failed CI, which is the system working. On its
  // second run the installer ALSO added ignoreDependencies to knip.json,
  // silencing that gate: a green build shipping two unused packages into the
  // image via `npm ci --omit=dev`.
  //
  // So the dangerous artefact is not the dependency, it is the suppression.

  const readJson = (relativePath) =>
    JSON.parse(stripJsonComments(readFileSync(path.join(repoRoot, relativePath), "utf8")));

  test("no workspace declares an @neon/* dependency", () => {
    const manifests = ["package.json", "client/package.json", "server/package.json"];

    const offenders = manifests.flatMap((manifest) => {
      const pkg = readJson(manifest);
      const declared = {
        ...(pkg.dependencies ?? {}),
        ...(pkg.devDependencies ?? {}),
        ...(pkg.optionalDependencies ?? {})
      };
      return Object.keys(declared)
        .filter((name) => name.startsWith("@neon/"))
        .map((name) => `${manifest}: ${name}`);
    });

    expect(offenders).toEqual([]);
  });

  test("knip.jsonc does not suppress an unused @neon/* dependency", () => {
    // Scoped to @neon rather than banning ignoreDependencies outright: a
    // genuine knip false positive is a legitimate reason to add one, and this
    // should not stand in the way of that. It exists to catch the entry being
    // re-added on our behalf.
    const knipConfig = readJson("knip.jsonc");

    const ignored = Object.values(knipConfig.workspaces ?? {}).flatMap(
      (workspace) => workspace.ignoreDependencies ?? []
    );

    expect(ignored.filter((name) => String(name).startsWith("@neon/"))).toEqual([]);
  });

  test("knip.jsonc is the only knip config", () => {
    // knip looks for knip.json BEFORE knip.jsonc, so a knip.json re-created
    // on our behalf would silently replace this config -- hook entries and
    // all -- rather than fail. It also merges a "knip" key from package.json
    // into whichever file it loads.
    const competitors = [
      "knip.json",
      ".knip.json",
      ".knip.jsonc",
      "knip.ts",
      "knip.js",
      "knip.config.ts",
      "knip.config.js"
    ].filter((name) => existsSync(path.join(repoRoot, name)));

    expect(competitors).toEqual([]);
    expect(existsSync(path.join(repoRoot, "knip.jsonc"))).toBe(true);
    expect(readJson("package.json").knip).toBeUndefined();
  });

  test("knip.jsonc still declares the hook scripts as entry points", () => {
    // Also proves the comment stripping leaves "/*" inside a string alone:
    // "scripts/**/*.test.mjs" would not survive a naive regex.
    const entries = readJson("knip.jsonc").workspaces["."].entry;

    expect(entries).toEqual(
      expect.arrayContaining([
        "scripts/run-claude-helper.cjs",
        "scripts/scrub-junk-files.cjs",
        "scripts/skill-router.mjs",
        "scripts/**/*.test.mjs"
      ])
    );
  });
});

describe("the rate-limit-redis / express-rate-limit pairing", () => {
  // The two move together: rate-limit-redis 5.x needs express-rate-limit >= 8.5
  // and 6.x needs >= 8.6. Bumping the store without the limiter fails `npm ci`
  // with ERESOLVE, which is loud and needs no help from here.
  //
  // The quiet direction is the other one. 4.x declared its peer as ">= 6", so
  // express-rate-limit 8 satisfied it and resolved cleanly -- while v8 renamed
  // `max` to `limit` and changed the Store contract rateLimitStore.js
  // implements. Nothing about resolution would have objected. This repo moved
  // to 6.x on 8.x together in e15c445, checked against a real Redis.
  //
  // Quieter still is a forced install: legacy-peer-deps, or an override on either
  // package, lets any mismatch through in silence. That is the same shape as the
  // Neon case above, where the dangerous artefact was not the dependency but the
  // thing hiding it.
  //
  // Majors this repo has actually run. Bumping either side fails here until the
  // table is updated, which is the point -- it forces the pairing to be re-checked
  // rather than assumed from a loose peer range.
  const KNOWN_GOOD_MAJORS = [
    { store: 4, limiter: [6, 7] },
    { store: 6, limiter: [8] }
  ];

  const lock = JSON.parse(readFileSync(path.join(repoRoot, "package-lock.json"), "utf8"));
  const entryFor = (name) => lock.packages[`node_modules/${name}`];
  const majorOf = (name) => Number(entryFor(name).version.split(".")[0]);

  test("both packages are in the lockfile", () => {
    // Without this the checks below would pass vacuously on a typo.
    expect(entryFor("express-rate-limit")?.version).toBeDefined();
    expect(entryFor("rate-limit-redis")?.version).toBeDefined();
  });

  test("the installed express-rate-limit satisfies the store's declared peer range", () => {
    const peer = entryFor("rate-limit-redis").peerDependencies?.["express-rate-limit"];
    expect(peer).toBeDefined();

    const minimumMajor = Number(peer.replace(/[^0-9.]/g, "").split(".")[0]);
    expect(Number.isInteger(minimumMajor)).toBe(true);
    expect(majorOf("express-rate-limit")).toBeGreaterThanOrEqual(minimumMajor);
  });

  test("the installed majors are a pairing recorded here", () => {
    const storeMajor = majorOf("rate-limit-redis");
    const limiterMajor = majorOf("express-rate-limit");

    const recorded = KNOWN_GOOD_MAJORS.find((row) => row.store === storeMajor);
    expect(
      recorded,
      `rate-limit-redis ${storeMajor}.x is not a pairing recorded in this test`
    ).toBeDefined();
    expect(recorded.limiter).toContain(limiterMajor);
  });

  test("nothing suppresses a peer mismatch", () => {
    const npmrc = readFileSync(path.join(repoRoot, ".npmrc"), "utf8");
    expect(npmrc).not.toMatch(/^\s*legacy-peer-deps\s*=\s*true/im);

    const overrides =
      JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")).overrides ?? {};
    expect(Object.keys(overrides)).not.toContain("express-rate-limit");
    expect(Object.keys(overrides)).not.toContain("rate-limit-redis");
  });
});

describe("the Deploy workflow deploys only this repository's own pushes", () => {
  // The repository is public, and deploy.yml's `branches: [main]` filter matches
  // the triggering CI run's head branch NAME -- a pull request from a fork whose
  // branch is called `main` matches too, and its CI run completes in this
  // repository's context, with the production secrets. The job condition is
  // what stops a stranger triggering production deploys. Read as text rather
  // than parsed: the yaml package is not a declared dependency, and knip would
  // rightly flag importing it.
  const workflow = readFileSync(path.join(repoRoot, ".github", "workflows", "deploy.yml"), "utf8");
  const condition = (
    (workflow.match(/^ {4}if: >-\r?\n([\s\S]*?)^ {4}environment:/m) || [])[1] ?? ""
  )
    .replace(/\s+/g, " ")
    .trim();
  const [manual, automatic = ""] = condition.split(" || (");

  test("the job condition was found", () => {
    // Guards the regex: if the block moves, the tests below must not pass
    // vacuously on an empty string.
    expect(manual).toBe("github.event_name == 'workflow_dispatch'");
    expect(automatic).not.toBe("");
  });

  test("an automatic deploy requires a green CI run for a push to this repository", () => {
    expect(automatic).toContain("vars.AUTO_DEPLOY == 'true'");
    expect(automatic).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(automatic).toContain("github.event.workflow_run.event == 'push'");
    expect(automatic).toContain(
      "github.event.workflow_run.head_repository.full_name == github.repository"
    );
  });

  test("those requirements are all required, not alternatives", () => {
    // One `||` inside the automatic branch would let any single check through.
    expect(automatic).not.toContain("||");
  });

  test("the checkout is pinned to the commit CI passed", () => {
    // Without a `ref`, a workflow_run event checks out main's current HEAD, so a
    // later push could have its migrations applied by an earlier commit's deploy.
    const checkouts = workflow.match(
      /uses: actions\/checkout@[^\r\n]*\r?\n(?: {8,}(?!uses:)[^\r\n]*\r?\n)*/g
    );
    expect(checkouts).toHaveLength(1);
    expect(checkouts[0]).toContain("ref: ${{ github.event.workflow_run.head_sha || github.sha }}");
  });

  const steps = workflow.split(/^ {6}- name: /m).slice(1);
  const stepAt = (name) => steps.findIndex((step) => step.startsWith(name));
  const COMMIT = "COMMIT: ${{ github.event.workflow_run.head_sha || github.sha }}";

  test("a waiting deploy is never cancelled by a newer one", () => {
    // By default a group keeps one waiting run, so a slower run for an older
    // commit could cancel the newer commit's and then stop itself.
    expect(workflow).toMatch(/^concurrency:\r?\n(?: {2}[^\r\n]*\r?\n)*? {2}queue: max\r?$/m);
  });

  test("the deploy hook is told the commit CI passed", () => {
    // With no ref, Render builds whatever is newest on main, which CI may not
    // have passed and whose migrations this run did not apply.
    const trigger = steps[stepAt("Trigger Render deploy")] ?? "";
    expect(trigger).toContain(COMMIT);
    expect(trigger).toContain("commit: process.env.COMMIT");
  });

  test("nothing changes production until the run is checked", () => {
    const check = stepAt("Check this run may still deploy");
    expect(steps.slice(0, check).map((step) => step.split(/\r?\n/)[0])).toEqual([
      "Checkout",
      "Setup Node"
    ]);
    expect(steps[check]).toContain(COMMIT);
    expect(steps[check]).toContain("judgeRun(");
    const later = steps.slice(check + 1);
    expect(later.length).toBeGreaterThan(0);
    const ungated = later.filter((s) => !s.includes("if: steps.check.outputs.deploy == 'true'"));
    expect(ungated.map((step) => step.split(/\r?\n/)[0])).toEqual([]);
  });
});

describe("every GitHub Action is pinned to a commit", () => {
  // A tag can be moved or replaced, and a moved tag changes what CI and the
  // deploy run without any change here: the deploy job holds the production
  // database URL. So every `uses:` names a full commit SHA, with the release in
  // a trailing comment that Dependabot rewrites alongside it.
  const dir = path.join(repoRoot, ".github", "workflows");
  const files = readdirSync(dir).filter((name) => /\.ya?ml$/.test(name));

  test.each(files)("%s", (name) => {
    const uses = readFileSync(path.join(dir, name), "utf8").match(/^\s*(?:-\s*)?uses:.*$/gm) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    const unpinned = uses.filter(
      (line) => !/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+\s*$/.test(line)
    );
    expect(unpinned).toEqual([]);
  });
});

describe("CI publishes the image it tested", () => {
  // What deploys is the image the container job built and ran, so it is pushed
  // only after those checks, only from main, and by the one job that may write
  // packages.
  const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
  const job = ci.split(/^ {2}container:\r?$/m)[1]?.split(/^ {2}[\w-]+:\r?$/m)[0] ?? "";
  const steps = job.split(/^ {6}- name: /m).slice(1);
  const stepAt = (name) => steps.findIndex((step) => step.startsWith(name));

  test("only the container job may write packages", () => {
    expect(ci.match(/packages: write/g)).toHaveLength(1);
    expect(job).toMatch(/^ {4}permissions:\r?\n(?: {6}[^\r\n]*\r?\n)*? {6}packages: write\r?$/m);
  });

  test("it publishes only a push to main, after the checks", () => {
    const publish = stepAt("Publish The Image");
    expect(publish).toBeGreaterThan(stepAt("Smoke The Deployable"));
    expect(steps[publish]).toContain(
      "if: github.event_name == 'push' && github.ref == 'refs/heads/main'"
    );
    expect(steps[publish]).toContain("docker push");
  });

  test("it migrates from the image, with nothing installed on the runner", () => {
    expect(job).toContain("ai-workout:ci npm run migrate:postgres -w server");
    expect(job).not.toContain("npm ci");
  });

  // With provenance attached, a newer Docker pushes an index rather than the
  // image, and a release reads the commit from the image's own label.
  test("it builds one plain image, so a release can read its commit", () => {
    expect(steps[stepAt("Build Image")]).toContain("docker build --provenance=false ");
  });
});

// npm test leaves the plan quality gate out, so CI is what makes it a gate.
describe("the plan quality gate", () => {
  test("CI runs npm run test:plans", () => {
    const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/^\s*run: npm run test:plans\s*$/m);
  });

  test("the command runs the gate's own config", () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    expect(pkg.scripts["test:plans"]).toBe("vitest run --config vitest.plans.config.js");
    expect(existsSync(path.join(repoRoot, "vitest.plans.config.js"))).toBe(true);
  });
});

describe("the secret scan", () => {
  const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
  const job = ci.slice(ci.indexOf("  secrets:"), ci.indexOf("  test:"));

  // The scan reads its config from security/. A moved or renamed file fails
  // the job (gitleaks exits 1 on a config path it cannot open), and the quick
  // "fix" of dropping GITLEAKS_CONFIG silently discards any allowlist in it.
  test("runs gitleaks with the config in security/", () => {
    expect(job).toContain("name: Secret scan");
    expect(job).toMatch(/uses: gitleaks\/gitleaks-action@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
    expect(job).toMatch(/GITLEAKS_CONFIG: security\/gitleaks\.toml/);
    expect(existsSync(path.join(repoRoot, "security", "gitleaks.toml"))).toBe(true);
  });

  // A config file replaces gitleaks' rules rather than adding to them, so one
  // without this block has no rules at all and the scan passes anything.
  test("the config extends gitleaks' default rules", () => {
    const config = readFileSync(path.join(repoRoot, "security", "gitleaks.toml"), "utf8");
    expect(config).toMatch(/^\[extend\]\r?\nuseDefault = true\r?$/m);
  });

  // gitleaks reads history, and a shallow checkout gives it one commit.
  test("checks out the full history for it", () => {
    expect(job).toContain("name: Secret scan");
    expect(job).toMatch(/fetch-depth: 0/);
  });
});

describe("every source file opens with a header comment", () => {
  // docs/code-readability-sop.md asks every non-test source file to open with a
  // comment of one to four lines saying what it is for. This checks that the
  // header is there and how long it is; whether it is any good is review's job.
  //
  // file-header-allowlist.json is empty, so every in-scope source file must
  // open with a header: a new file gets one, never an entry. ALLOWLIST_SIZE
  // pins the list's length, so an entry fails "the allowlist has exactly
  // ALLOWLIST_SIZE entries" unless the constant is raised in the same diff --
  // the line a reviewer should refuse. An entry for a file that has a header,
  // or that is not an in-scope file, fails the tests named for those cases.
  const ALLOWLIST_SIZE = 0;

  const IN_SCOPE_DIRS = ["client/src", "server/src", "server/scripts", "scripts", "e2e"];
  const isInScope = (file) =>
    /\.(js|jsx|mjs|cjs|css|ts)$/.test(file) &&
    !/\.(test|spec)\.|(^|\/)__tests__\/|^client\/src\/test\/setup\.js$/.test(file) &&
    (IN_SCOPE_DIRS.some((dir) => file.startsWith(`${dir}/`)) ||
      /(^|\/)[^/]+\.config\.js$/.test(file));
  // Tracked files, not a directory walk, so stray local files cannot fail it.
  const sources = execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter((file) => file && isInScope(file) && existsSync(path.join(repoRoot, file)));

  // A comment that only instructs a tool tells a reader nothing, so it is not a
  // header. The rule reads the comment's first line of content, which also
  // catches a directive split across lines ("/*\n eslint-disable */"). ESLint
  // reads a rule setting and a globals list only in a block comment, and
  // "global" only in JS, so "// global error handler" and a stylesheet's
  // "/* global tokens */" are both headers.
  const TOOL_DIRECTIVE =
    /^(eslint-(disable|enable|env)\b|prettier-ignore\b|(istanbul|c8|v8)\s+ignore\b|@ts-(check|nocheck|ignore|expect-error)\b|@vitest-environment\b)/;
  const BLOCK_ONLY_DIRECTIVE = /^eslint\s+[\w@/-]+\s*:/;
  const JS_BLOCK_ONLY_DIRECTIVE = /^globals?(\s|$)/;
  // The comment the text opens with, after a byte-order mark and a shebang
  // line: a run of `//` lines, or one block comment. `content` is its lines of
  // text, each without its comment marker; a line left empty is dropped, which
  // is rule 1's "a line holding only a delimiter does not count". Null when the
  // text opens with neither.
  const headerOf = (text) => {
    const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const body = withoutBom.replace(/^#!.*\r?\n/, "").trimStart();
    const isBlock = body.startsWith("/*");
    let lines;
    if (body.startsWith("//")) {
      lines = [];
      for (const line of body.split(/\r?\n/)) {
        if (!line.trimStart().startsWith("//")) break;
        lines.push(line.trimStart().slice(2));
      }
    } else if (isBlock) {
      const end = body.indexOf("*/", 2);
      lines = body.slice(2, end === -1 ? undefined : end).split(/\r?\n/);
    } else {
      return null;
    }
    const content = lines
      .map((line) => line.replace(/^\s*[*!]+/, "").trim())
      .filter((line) => line !== "");
    return { isBlock, content };
  };
  // True when the text opens with a comment whose first line of content is not
  // a tool directive.
  const hasHeaderText = (file, text) => {
    const header = headerOf(text);
    if (!header) return false;
    const first = header.content[0] ?? "";
    if (first === "" || TOOL_DIRECTIVE.test(first)) return false;
    if (!header.isBlock) return true;
    if (BLOCK_ONLY_DIRECTIVE.test(first)) return false;
    return !(/\.(js|jsx|mjs|cjs)$/.test(file) && JS_BLOCK_ONLY_DIRECTIVE.test(first));
  };
  const hasHeader = (file) => hasHeaderText(file, readFileSync(path.join(repoRoot, file), "utf8"));

  // Rule 1 allows one to four lines of text.
  const HEADER_MAX_LINES = 4;
  const headerLineCount = (text) => headerOf(text)?.content.length ?? 0;

  const allowlist = JSON.parse(
    readFileSync(path.join(repoRoot, "scripts", "__tests__", "file-header-allowlist.json"), "utf8")
  );
  const allowed = new Set(allowlist);
  const BOM = String.fromCharCode(0xfeff);

  test.each([
    ["a block comment", "a.js", '/**\n * Does a thing.\n */\nimport x from "y";\n', true],
    ["a line comment", "a.js", "// Does a thing.\nexport const a = 1;\n", true],
    ["a CSS comment after a byte-order mark", "a.css", `${BOM}/* The drawer. */\n.a {}\n`, true],
    ["a header after a shebang", "a.mjs", "#!/usr/bin/env node\n// A tool.\n", true],
    [
      "a byte-order mark, then a shebang, then a header",
      "a.mjs",
      `${BOM}#!/usr/bin/env node\n// A tool.\n`,
      true
    ],
    ["CRLF line endings", "a.js", "/**\r\n * Does a thing.\r\n */\r\n", true],
    ["a licence comment", "a.js", "/*! Licensed MIT */\n", true],
    [
      "a stylesheet header that starts with the word global",
      "a.css",
      "/* global resets and tokens */\n",
      true
    ],
    [
      "a line comment that starts with the word global",
      "a.js",
      "// global error handler for every route\n",
      true
    ],
    [
      "a line comment that starts with eslint and a colon",
      "a.js",
      "// eslint config: flat, scoped to defect classes\n",
      true
    ],
    ["an import first", "a.js", 'import x from "y";\n// late\n', false],
    [
      "a directive above the header",
      "a.js",
      "// eslint-disable-next-line no-console\n/** Header. */\n",
      false
    ],
    ["a directive split across lines", "a.js", "/*\n  eslint-disable no-console\n*/\n", false],
    ["an ESLint globals comment", "a.js", "/* globals window */\n", false],
    [
      "an ESLint globals comment broken after the keyword",
      "a.js",
      "/* globals\n  window */\n",
      false
    ],
    ["a coverage directive", "a.js", "/* v8 ignore next */\n", false],
    ["a TypeScript check directive", "a.js", "// @ts-check\n", false],
    ["an empty comment", "a.js", "//\nexport const a = 1;\n", false],
    ["use strict first", "a.cjs", '"use strict";\n// late\n', false],
    ["an empty file", "a.js", "", false]
  ])("the header rule: %s", (_label, file, text, expected) => {
    expect(hasHeaderText(file, text)).toBe(expected);
  });

  test("the sweep found the source tree", () => {
    // Guards the scope: a broken filter must not pass vacuously, so one file
    // from each part of it must be present.
    expect(sources.length).toBeGreaterThan(150);
    for (const file of [
      "server/src/index.js",
      "client/src/styles/base.css",
      "scripts/manual-deploy.mjs",
      "server/scripts/refuse-db-push.js",
      "playwright.config.js"
    ]) {
      expect(sources).toContain(file);
    }
  });

  test("every source file not on the allowlist opens with a header", () => {
    const missing = sources.filter((file) => !allowed.has(file) && !hasHeader(file));
    expect(
      missing,
      "give each file a header comment (docs/code-readability-sop.md, rule 1); never add it to file-header-allowlist.json"
    ).toEqual([]);
  });

  test.each([
    ["a four-line block", "/**\n * One.\n * Two.\n * Three.\n * Four.\n */\n", 4],
    ["a CSS block with text on its delimiter lines", "/* One.\n   Two.\n   Three. */\n", 3],
    ["a blank line inside a block", "/**\n * One.\n *\n * Two.\n */\n", 2],
    [
      "line comments, up to the first line that is not one",
      "// One.\n// Two.\n\n// Not the header.\n",
      2
    ],
    ["CRLF line endings", "/**\r\n * One.\r\n * Two.\r\n */\r\n", 2],
    ["a five-line block", "/**\n * 1.\n * 2.\n * 3.\n * 4.\n * 5.\n */\n", 5],
    ["no comment first", 'import x from "y";\n', 0]
  ])("the header's lines of text: %s", (_label, text, expected) => {
    expect(headerLineCount(text)).toBe(expected);
  });

  test("every source file's header is at most HEADER_MAX_LINES lines of text", () => {
    const long = sources
      .map((file) => [file, headerLineCount(readFileSync(path.join(repoRoot, file), "utf8"))])
      .filter(([, count]) => count > HEADER_MAX_LINES)
      .map(([file, count]) => `${file}: ${count} lines`);
    expect(
      long,
      "trim each header to four lines of text (docs/code-readability-sop.md, rule 1); move the rest to a comment below it"
    ).toEqual([]);
  });

  test("every allowlisted file still lacks one, so the list only shrinks", () => {
    const done = allowlist.filter((file) => sources.includes(file) && hasHeader(file));
    expect(
      done,
      "these files have a header now: delete them from file-header-allowlist.json and lower ALLOWLIST_SIZE"
    ).toEqual([]);
  });

  test("every allowlisted path is an in-scope tracked file, listed once", () => {
    const stale = allowlist.filter((file) => !sources.includes(file));
    expect(
      stale,
      "these are not in-scope tracked files: delete them from file-header-allowlist.json and lower ALLOWLIST_SIZE"
    ).toEqual([]);
    expect(allowed.size, "an entry is listed twice").toBe(allowlist.length);
  });

  test("the allowlist has exactly ALLOWLIST_SIZE entries", () => {
    expect(
      allowlist.length,
      "lower ALLOWLIST_SIZE when entries are removed; never raise it -- give the new file a header instead"
    ).toBe(ALLOWLIST_SIZE);
  });
});

describe("the coverage floors agree with their measurement notes", () => {
  // CLAUDE.md names no floor: it points at the two configs, where each side's
  // `thresholds` sits under a note giving the figures it was floored from,
  // "Measured <date> (statements / branches / functions / lines)", as
  // coverage-summary.json reports them, to two decimals. Each floor is its
  // figure truncated to one decimal, so a floor PR changes a note and its floors
  // together. This fails when one changes without the other, and when a figure
  // rose past a tenth and its floor was not raised with it.
  const CONFIGS = ["client/vite.config.js", "server/vitest.config.js"];
  const METRICS = ["statements", "branches", "functions", "lines"];

  // "98.86" -> 98.8, "99" -> 99. Done on the text, which is exact.
  const toTenths = (figure) => {
    const [whole, fraction = ""] = figure.split(".");
    return Number(`${whole}.${fraction.slice(0, 1) || "0"}`);
  };

  // Read as text rather than imported: the note is a comment, and importing
  // client/vite.config.js would load its Vite plugins for nothing.
  const readConfig = (file) => {
    const text = readFileSync(path.join(repoRoot, file), "utf8");
    const block = text.match(/thresholds:\s*\{([^}]*)\}/)?.[1] ?? "";
    const floors = METRICS.map((metric) => {
      const match = block.match(new RegExp(String.raw`\b${metric}:\s*(\d+(?:\.\d+)?)`));
      return match ? Number(match[1]) : undefined;
    });
    const note = text.match(
      /Measured \d{4}-\d{2}-\d{2} \((\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)\)/
    );
    return { floors, measured: note ? note.slice(1, 5) : [] };
  };
  const byMetric = (values) => Object.fromEntries(METRICS.map((metric, i) => [metric, values[i]]));

  test.each([
    ["98.86", 98.8],
    ["99.50", 99.5],
    ["88.29", 88.2],
    ["96.2", 96.2],
    ["99", 99]
  ])("a measured %s floors to %s", (figure, floor) => {
    expect(toTenths(figure)).toBe(floor);
  });

  test.each(CONFIGS)("%s has four floors and a measurement note", (file) => {
    // Guards the parsing: without it a moved note would pass the next test
    // vacuously, with nothing compared.
    const { floors, measured } = readConfig(file);
    expect(floors.every((floor) => Number.isFinite(floor))).toBe(true);
    expect(measured).toHaveLength(4);
  });

  test.each(CONFIGS)("%s: each floor is its measured figure truncated to one decimal", (file) => {
    const { floors, measured } = readConfig(file);
    expect(
      byMetric(floors),
      "a floor PR updates the note and the floors together (spec rule 3)"
    ).toEqual(byMetric(measured.map(toTenths)));
  });

  test("CLAUDE.md points at both configs for the floors", () => {
    const claude = readFileSync(path.join(repoRoot, "CLAUDE.md"), "utf8");
    for (const file of CONFIGS) expect(claude).toContain(`\`${file}\``);
  });
});

describe("the decision records", () => {
  // CLAUDE.md keeps each rule in a few lines and points at a record in docs/adr/
  // for the reasoning behind it. A pointer to a record that is not there loses
  // that reasoning without a sound, and a record left out of the index is one
  // nobody finds. The ceiling stops CLAUDE.md, which every agent session loads
  // whole, growing back: lower it freely, and raise it only in a PR that says why.
  const CLAUDE_MD_MAX_BYTES = 40_000;

  const adrDir = path.join(repoRoot, "docs", "adr");
  const RECORD = /^\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
  const entries = existsSync(adrDir)
    ? readdirSync(adrDir)
        .filter((name) => name !== "README.md")
        .sort()
    : [];
  const records = entries.filter((name) => RECORD.test(name));
  const indexPath = path.join(adrDir, "README.md");
  const index = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : "";
  // One table row per record, its first cell a link to the file.
  const listed = [...index.matchAll(/^\| \[\d{4}\]\((\d{4}-[a-z0-9-]+\.md)\) +\|/gm)].map(
    (match) => match[1]
  );

  test("docs/adr holds records, each named NNNN-kebab-name.md", () => {
    expect(records.length, "docs/adr holds no records").toBeGreaterThan(0);
    expect(
      entries.filter((name) => !RECORD.test(name)),
      "docs/adr holds only README.md and records named NNNN-kebab-name.md"
    ).toEqual([]);
  });

  test("the records are numbered from 0001 without a gap or a repeat", () => {
    expect(records.map((name) => Number(name.slice(0, 4)))).toEqual(records.map((_, i) => i + 1));
  });

  test("the index lists every record once, in number order", () => {
    expect(listed, "give each record one row in docs/adr/README.md, in order").toEqual(records);
  });

  test("every record path named in the repository exists", () => {
    // Plans and specs are dated records, so a path in one may name what has
    // since changed; everywhere else a pointer has to resolve.
    const TEXT = /\.(md|js|jsx|mjs|cjs|json|jsonc|ya?ml|css|html)$/;
    const scanned = execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" })
      .split("\0")
      .filter(
        (file) =>
          TEXT.test(file) &&
          file !== "package-lock.json" &&
          !/^docs\/(plans|specs)\//.test(file) &&
          existsSync(path.join(repoRoot, file))
      );
    const named = [];
    for (const file of scanned) {
      const text = readFileSync(path.join(repoRoot, file), "utf8");
      for (const match of text.matchAll(/\badr\/(\d{4}-[a-z0-9-]+\.md)/g)) {
        named.push({ file, record: match[1] });
      }
      // Inside docs/adr, records link to one another by bare file name.
      if (file.startsWith("docs/adr/")) {
        for (const match of text.matchAll(/\]\((\d{4}-[a-z0-9-]+\.md)\)/g)) {
          named.push({ file, record: match[1] });
        }
      }
    }
    // CLAUDE.md names records, so finding none means the sweep has drifted.
    expect(
      named.some(({ file }) => file === "CLAUDE.md"),
      "no record path found in CLAUDE.md"
    ).toBe(true);
    const missing = named
      .filter(({ record }) => !records.includes(record))
      .map(({ file, record }) => `${file} -> ${record}`);
    expect(missing, "each of these names a record that docs/adr does not hold").toEqual([]);
  });

  test("CLAUDE.md is at most CLAUDE_MD_MAX_BYTES", () => {
    const text = readFileSync(path.join(repoRoot, "CLAUDE.md"), "utf8").replace(/\r\n/g, "\n");
    expect(
      Buffer.byteLength(text, "utf8"),
      "keep the rule in CLAUDE.md and move the story behind it to a record in docs/adr/"
    ).toBeLessThanOrEqual(CLAUDE_MD_MAX_BYTES);
  });
});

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
    let checked = 0;
    for (const doc of docs) {
      const text = readFileSync(path.join(repoRoot, doc), "utf8");
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1].replace(/#.*$/, "");
        // An anchor in the same file, or a URL with a scheme.
        if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
        checked += 1;
        const resolved = path.posix
          .normalize(path.posix.join(path.posix.dirname(doc), target))
          .replace(/\/$/, "");
        if (!known.has(resolved)) {
          broken.push(`${doc} -> ${match[1]} (resolves to ${resolved})`);
        }
      }
    }
    expect(checked, "the sweep found too few links").toBeGreaterThanOrEqual(120);
    expect(broken, "point each link at a file the repository holds").toEqual([]);
  });
});

describe("type-checked files", () => {
  // Milestone M4 of lane D1: every file under client/src and server/src is checked,
  // by the source program or the test program, because checkJs is on in all four
  // configs. A pragma would now say nothing, so none is written
  // (docs/specs/2026-11-19-pages-tests-and-checkjs-design.md).
  const WORKSPACES = ["client", "server"];
  const CONFIGS = WORKSPACES.flatMap((workspace) =>
    ["tsconfig.json", "tsconfig.test.json"].map((name) => `${workspace}/${name}`)
  );

  const sources = execFileSync("git", ["ls-files", "-z", "--", "client/src", "server/src"], {
    cwd: repoRoot,
    encoding: "utf8"
  })
    .split("\0")
    .filter((file) => /\.(js|jsx|mjs|cjs)$/.test(file) && existsSync(path.join(repoRoot, file)))
    .map((file) => ({
      file,
      lines: readFileSync(path.join(repoRoot, file), "utf8").split(/\r?\n/)
    }));
  const isTest = (file) => /(?:^|\/)__tests__\/|\.test\.[cm]?jsx?$/.test(file);

  // A source config keeps the tests out, which the test config, extending it with
  // an empty exclude, takes in; strict and checkJs hold in both.
  test.each(CONFIGS)("%s checks every file it includes, strictly", (config) => {
    const raw = JSON.parse(stripJsonComments(readFileSync(path.join(repoRoot, config), "utf8")));
    const base = config.endsWith(".test.json")
      ? JSON.parse(
          stripJsonComments(readFileSync(path.join(repoRoot, config.replace(".test", "")), "utf8"))
        )
      : { compilerOptions: {} };
    const options = { ...base.compilerOptions, ...raw.compilerOptions };
    expect(options.strict, "strict is what makes the check worth having").toBe(true);
    expect(options.checkJs, "checkJs checks every file; nothing opts in").toBe(true);
    if (!config.endsWith(".test.json")) {
      expect(raw.exclude, "the tests are the test program's").toEqual(
        expect.arrayContaining(["src/**/*.test.js", "src/**/__tests__/**"])
      );
    }
  });

  test("no file under either src carries a type-check pragma", () => {
    expect(sources.length, "the sweep found too few files").toBeGreaterThanOrEqual(408);
    const marked = sources
      .filter(({ lines }) => lines.some((line) => /^\s*\/\/\s*@ts-(?:check|nocheck)\b/.test(line)))
      .map(({ file }) => file);
    expect(marked, "remove the pragma: checkJs checks the file already").toEqual([]);
  });

  // D1 phase 5: a parameter with a default is typed from it, and `= {}` types it
  // `{}`, which takes almost any argument, so the compiler checks nothing passed
  // there; a @param does (decided 2026-11-23, decision record 0017). Each helper with
  // parameters, `const name = (...) =>` or `function name(...)` at any depth, names
  // each one in a @param, or types itself with @type, in the JSDoc block directly
  // above it. Inline callbacks and object methods are left any.
  test("every named helper in a test file types its parameters", () => {
    const OPENER =
      /^\s*(?:export\s+)?(?:(?:const|let)\s+[\w$]+\s*=\s*(?:async\s+)?(?:\(|[A-Za-z_$][\w$]*\s*=>)|(?:async\s+)?function\s*\*?\s*[\w$]+\s*\()/;
    // The text between a helper's parameter brackets, or null for a call that
    // only looks like one (`const x = (a, b)` with no arrow or body after it).
    const paramsOf = (lines, index) => {
      const text = lines.slice(index, index + 30).join("\n");
      const bare = text.match(
        /^\s*(?:export\s+)?(?:const|let)\s+[\w$]+\s*=\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/
      );
      if (bare) return bare[1];
      const open = text.indexOf(
        "(",
        text.search(/=\s*(?:async\s+)?\(|function\s*\*?\s*[\w$]+\s*\(/)
      );
      for (let at = open, depth = 0; at < text.length; at += 1) {
        if ("([{".includes(text[at])) depth += 1;
        if (")]}".includes(text[at])) depth -= 1;
        if (depth === 0) {
          return /^(?:=>|\{)/.test(text.slice(at + 1).trimStart())
            ? text.slice(open + 1, at)
            : null;
        }
      }
      return null;
    };
    // Splits on the commas outside brackets.
    const split = (text) => {
      const parts = [""];
      let depth = 0;
      for (const ch of text) {
        if ("([{".includes(ch)) depth += 1;
        if (")]}".includes(ch)) depth -= 1;
        if (ch === "," && depth === 0) parts.push("");
        else parts[parts.length - 1] += ch;
      }
      return parts.map((part) => part.trim()).filter(Boolean);
    };
    const docAbove = (lines, index) => {
      if (!/\*\/\s*$/.test(lines[index - 1] ?? "")) return "";
      let start = index - 1;
      while (start > 0 && !lines[start].includes("/**")) start -= 1;
      return lines.slice(start, index).join("\n");
    };

    const tests = sources.filter(({ file }) => isTest(file));
    expect(tests.length, "the sweep found too few tests").toBeGreaterThanOrEqual(53);
    const helpers = tests.flatMap(({ file, lines }) =>
      lines.flatMap((line, index) => {
        const text = OPENER.test(line) ? paramsOf(lines, index) : null;
        return text === null
          ? []
          : [{ where: `${file}:${index + 1}`, params: split(text), doc: docAbove(lines, index) }];
      })
    );
    expect(helpers.length, "the sweep found too few helpers").toBeGreaterThanOrEqual(250);
    const untyped = helpers.flatMap(({ where, params, doc }) => {
      if (/@type\s*\{/.test(doc)) return [];
      const named = [...doc.matchAll(/@param\s+\{[\s\S]*?\}\s+\[?([\w$]+)/g)].map((m) => m[1]);
      const missing = params.filter((param, at) => {
        const name = param.match(/^(?:\.\.\.)?([A-Za-z_$][\w$]*)/)?.[1];
        return name ? !named.includes(name) : named.length <= at;
      });
      return missing.length ? [`${where} ${missing.join(", ")}`] : [];
    });
    expect(untyped, "add a /** @param {T} name */ block above each").toEqual([]);
  });

  // D1 phase 5: each answer the client reads is cast in place, the answer through
  // Wire (which fails the typecheck on a field JSON would not deliver as typed) and
  // a refusal to ErrorBody (docs/specs/2026-11-19-pages-tests-and-checkjs-design.md).
  // A read is a .json() call or a call to readJson or requestJson, and its cast is
  // the nearest @type before it in the same statement. Only a .json() read may be
  // an ErrorBody: readJson and requestJson read answers. Two reads in network.js
  // are left out, readJson's own .json() and requestJson's call to readJson: each
  // returns its read as unknown for its caller to cast.
  test("every JSON read in the client is cast", () => {
    const NETWORK = "client/src/lib/network.js";
    const reads = sources
      .filter(({ file }) => file.startsWith("client/src/") && !isTest(file))
      .flatMap(({ file, lines }) => {
        const text = lines.join("\n");
        return [...text.matchAll(/\.json\(\)|\b(?:readJson|requestJson)\(/g)].map((match) => {
          const before = text.slice(Math.max(0, match.index - 240), match.index);
          const statement = before.slice(before.lastIndexOf(";") + 1);
          const cast = [...statement.matchAll(/@type \{([^}]*)\}/g)].at(-1)?.[1] ?? null;
          const within = [...text.slice(0, match.index).matchAll(/export const (\w+) =/g)].at(
            -1
          )?.[1];
          return { file, kind: match[0], cast, within };
        });
      });
    const helperOwn = ({ file, kind, within }) =>
      file === NETWORK &&
      ((within === "readJson" && kind === ".json()") ||
        (within === "requestJson" && kind === "readJson("));
    expect(
      reads.filter(helperOwn).map(({ within, kind }) => `${within}: ${kind}`),
      "the two helper reads left out"
    ).toEqual(["readJson: .json()", "requestJson: readJson("]);
    const checked = reads.filter((read) => !helperOwn(read));
    // The floor catches a sweep that has stopped finding reads; it does not pin
    // the count, which was 30 when it was set.
    expect(checked.length, "the sweep found too few reads").toBeGreaterThanOrEqual(25);
    const bad = checked
      .filter(
        ({ kind, cast }) =>
          !cast || !(cast.includes("Wire<") || (kind === ".json()" && cast === "ErrorBody"))
      )
      .map(({ file, kind, cast }) => `${file}: ${kind} ${cast ?? "no cast"}`);
    expect(
      bad,
      "cast each answer to Wire<XResponse>, and only a refusal's .json() to ErrorBody"
    ).toEqual([]);
  });

  // Tests are checked exactly as strictly as source: the test program takes the
  // source program's options and sets none of its own.
  test.each(WORKSPACES)(
    "%s/tsconfig.test.json is the source program over the tests",
    (workspace) => {
      const file = path.join(repoRoot, workspace, "tsconfig.test.json");
      expect(existsSync(file), `${workspace}/tsconfig.test.json is missing`).toBe(true);
      const config = JSON.parse(stripJsonComments(readFileSync(file, "utf8")));
      expect(config.extends).toBe("./tsconfig.json");
      expect(config.compilerOptions, "the test program sets no option of its own").toBeUndefined();
      expect(config.exclude, "an inherited exclude would drop every test").toEqual([]);
      const pkg = JSON.parse(readFileSync(path.join(repoRoot, workspace, "package.json"), "utf8"));
      expect(pkg.scripts.typecheck).toBe("tsc -p tsconfig.json && tsc -p tsconfig.test.json");
    }
  );

  test("CI runs npm run typecheck", () => {
    const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/^\s*run: npm run typecheck\s*$/m);
  });

  // Decision 4 types the repositories from Prisma's generated client, which only
  // `prisma generate` writes, so the job that type-checks must generate it first
  // (docs/specs/2026-11-17-server-source-types-design.md, finding 14).
  test("CI generates the Prisma client before it type-checks", () => {
    const ci = readFileSync(path.join(repoRoot, ".github", "workflows", "ci.yml"), "utf8");
    const quality = ci.slice(ci.indexOf("  quality:"), ci.indexOf("  secrets:"));
    const generate = quality.indexOf("run: npm -w server run prisma:generate");
    expect(generate, "the quality job must run prisma:generate").toBeGreaterThan(-1);
    expect(generate, "and before npm run typecheck").toBeLessThan(
      quality.indexOf("run: npm run typecheck")
    );
  });

  // D1 phase 2: each body schema has a typedef of its declared fields, which
  // the client's request builders name (docs/specs/2026-11-14-api-body-types-design.md).
  const SCHEMA_FILES = [
    "server/src/services/http/apiSchemaService.js",
    "server/src/routes/dashboard/validation.js"
  ];
  const bodyTypedefs = SCHEMA_FILES.flatMap((file) => {
    const text = readFileSync(path.join(repoRoot, file), "utf8");
    const schemas = [...text.matchAll(/^export const (\w+BodySchema)\b/gm)].map((m) => m[1]);
    const typedefs = [
      ...text.matchAll(/@typedef \{[^}]*DeclaredBody<typeof (\w+BodySchema)>\} (\w+)/g)
    ].map((m) => ({ schema: m[1], name: m[2] }));
    return schemas.map((schema) => ({
      file,
      schema,
      name: typedefs.find((t) => t.schema === schema)?.name ?? null
    }));
  });

  test("every body schema has a DeclaredBody typedef", () => {
    expect(bodyTypedefs.length, "the sweep found no body schemas").toBeGreaterThan(0);
    const missing = bodyTypedefs.filter(({ name }) => !name).map((t) => `${t.file} ${t.schema}`);
    expect(missing, "add `@typedef {DeclaredBody<typeof xBodySchema>} XBody` below each").toEqual(
      []
    );
  });

  // A body type no client file names checks nothing: the client's builders in
  // requestBodies.js (and personalToProfile) are what it types.
  test("every body typedef is named by a client file", () => {
    const clientText = sources
      .filter(({ file }) => file.startsWith("client/") && !isTest(file))
      .map(({ lines }) => lines.join("\n"))
      .join("\n");
    const unnamed = bodyTypedefs
      .map(({ name }) => name)
      .filter((name) => name && !new RegExp(`\\.${name}\\b`).test(clientText));
    expect(unnamed, "name each body type in a client file").toEqual([]);
  });
});

describe("the client's app shell", () => {
  // client/src/app is the shell: only App.jsx, main.jsx and other shell modules
  // import it. A module a page or a shared module imports belongs in lib/, so an
  // import into app/ from anywhere else is one that has drifted
  // (docs/specs/2026-12-14-client-file-organisation-design.md). A JSDoc `import()`
  // type counts: it names the module as an import does.
  const PROBES = ["", ".js", ".jsx", "/index.js", "/index.jsx"];
  const SPECIFIER = /(?:from\s*|import\(\s*|import\s+)(['"])(\.{1,2}\/[^'"\n]+)\1/g;
  const SHELL_ROOTS = new Set(["client/src/App.jsx", "client/src/main.jsx"]);
  const isTestPath = (file) => /\/__tests__\/|\.test\.|^client\/src\/test\//.test(file);
  // Lists the client/src/app/ files that a file's text names, given the tracked paths.
  const shellTargets = (file, text, known) =>
    [...text.matchAll(SPECIFIER)]
      .map((match) => {
        const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), match[2]));
        return PROBES.map((probe) => base + probe).find((c) => known.has(c));
      })
      .filter((target) => target?.startsWith("client/src/app/"));
  // Lists "importer -> target" for each import into client/src/app/ from non-test
  // source outside it, given the tracked paths and a reader for each file's text.
  const shellLeaks = (files, read) => {
    const known = new Set(files);
    const leaks = [];
    for (const file of files) {
      if (!/\.jsx?$/.test(file) || isTestPath(file)) continue;
      if (file.startsWith("client/src/app/") || SHELL_ROOTS.has(file)) continue;
      for (const target of shellTargets(file, read(file), known)) {
        leaks.push(`${file} -> ${target}`);
      }
    }
    return leaks;
  };
  const clientFiles = execFileSync("git", ["ls-files", "-z", "client/src"], {
    cwd: repoRoot,
    encoding: "utf8"
  })
    .split("\0")
    .filter((file) => file && existsSync(path.join(repoRoot, file)));
  const readRepo = (file) => readFileSync(path.join(repoRoot, file), "utf8");

  test("the sweep found the shell and its importers", () => {
    expect(clientFiles.length, "the sweep found too few client files").toBeGreaterThan(300);
    const app = "client/src/App.jsx";
    expect(
      shellTargets(app, readRepo(app), new Set(clientFiles)).length,
      "the detector finds App.jsx's imports of the shell"
    ).toBeGreaterThan(0);
  });

  test("nothing outside the shell imports from client/src/app", () => {
    expect(
      shellLeaks(clientFiles, readRepo),
      "move each imported module out of app/ into lib/ (or hooks/, components/)"
    ).toEqual([]);
  });

  test("client/src/lib holds plain modules, no components", () => {
    expect(
      clientFiles.filter(
        (file) => file.startsWith("client/src/lib/") && file.endsWith(".jsx") && !isTestPath(file)
      ),
      "a component goes in components/ or in its page"
    ).toEqual([]);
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
      "client/src/pages/home/__tests__/HomePage.test.jsx":
        'import { route } from "../../../app/routing";',
      "client/src/App.jsx": 'import { route } from "./app/routing";',
      "client/src/app/routing.js": "",
      "client/src/lib/units.js": ""
    };
    expect(shellLeaks(files, (file) => text[file])).toEqual([
      "client/src/pages/home/HomePage.jsx -> client/src/app/routing.js"
    ]);
  });
});

describe("the docs index", () => {
  // docs/README.md is how a reader finds a plan or a spec. It drifted once: the
  // seven efforts dated 2026-12-07 to 2026-12-13 went unlisted until 2026-12-14.
  // That every link it holds resolves is checked by "relative links in the
  // living docs"; this checks the other way.
  const dated = execFileSync("git", ["ls-files", "-z", "docs/plans", "docs/specs"], {
    cwd: repoRoot,
    encoding: "utf8"
  })
    .split("\0")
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

  test("the detector flags an unlinked spec and passes a linked plan", () => {
    expect(unlisted(["plans/a.md", "specs/b.md"], "- [x](plans/a.md)\n- [y](specs/c.md)")).toEqual([
      "specs/b.md"
    ]);
  });
});
