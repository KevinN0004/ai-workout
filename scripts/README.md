# scripts

Repo-level tooling. Everything here runs under Node and is linted. The tests are in `__tests__/` and run with `npm run test:scripts`. Unlike `client/` and `server/`, `no-console` does not apply: these scripts print by design.

| Script                                 | What it does                                                                                                                                                                                                                                             | Run by                                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `check-audit-allowlist.mjs`            | Fails the build when an advisory in `security/audit-ci.json` has no review in `security/advisory-reviews.json`, or its review date has passed. audit-ci has no expiry of its own; see [`security/`](../security/README.md)                               | CI, before the audit                                                                                                            |
| `manual-deploy.mjs`                    | Does by hand what `.github/workflows/deploy.yml` does, in the same order: check the inputs, migrate, call the Render deploy hook, then wait for the _new_ instance to report ready                                                                       | You, when Actions cannot run (see [`docs/deploy-runbook.md`](../docs/deploy-runbook.md)); `deploy.yml` also imports its helpers |
| `setup-git-config.mjs`                 | Sets `core.hooksPath` (turns on the pre-commit guard) and `blame.ignoreRevsFile` (skips the Prettier reformat in `git blame`). Both live in `.git/config`, so a clone does not get them otherwise                                                        | `npm install`, through the `prepare` script                                                                                     |
| `skill-router.mjs`                     | Matches a prompt against keyword rules and names the Claude Code skill to start with                                                                                                                                                                     | Claude Code `UserPromptSubmit` hook                                                                                             |
| `scrub-junk-files.cjs`                 | Deletes stray 0-byte files with shell-fragment names that a background tool occasionally leaves in the working tree                                                                                                                                      | Claude Code `SessionStart` and `Stop` hooks                                                                                     |
| `run-claude-helper.cjs`                | Runs `.claude/helpers/<name>`, or silently does nothing when it is absent. That directory is gitignored scaffolding, so a fresh clone or cloud session lacks it                                                                                          | Every hook and the status line in `.claude/settings.json` that targets a helper                                                 |
| `evals/scorePlan.mjs` + `evals/`       | Scores a plan for the rule-based generator's quality gate: structure breaks, equipment the profile lacks, and exercises its injuries or pregnancy avoid. `evals/profiles.mjs` holds the named planner profiles whose saved Gemini plans are its fixtures | `evals/__tests__/generatePlan.gate.test.mjs`, in `npm test` ([spec](../docs/specs/2026-11-03-rule-based-plans-design.md))       |
| `codex-handoff.mjs` + `codex-handoff/` | Prepares a Claude → Codex handoff: picks a workflow, suggests the files involved and scores the context                                                                                                                                                  | Claude Code `Stop` hook (`--hook`)                                                                                              |

The four hook scripts are wired in `.claude/settings.json`, which knip cannot see. `knip.jsonc` therefore declares them as entry points; without that, knip reports all of them and their helpers as unused files.

`__tests__/repo-invariants.test.mjs` pins repository-wide facts that nothing else checks:

- every resolved `qs` stays on a patched release;
- every resolved `effect` stays on a patched release, and the `package.json` override stays
  only while `@prisma/config` pins a vulnerable one;
- `env.example` lists exactly the variables the server reads, and the README's environment
  tables list exactly its keys, less `NODE_ENV`;
- every `scripts/` path in `.claude/settings.json` exists, and no hook reaches an
  untracked `.claude/` file except through `run-claude-helper.cjs`, whose behaviour it
  also tests;
- no Neon scaffolding reaches a manifest, and `knip.jsonc` is the only knip config and
  still declares the hook scripts;
- the rate-limit store and limiter majors are a pairing this repo has actually run;
- the deploy workflow only deploys this repository's own pushes, from the commit CI
  passed;
- the secret scan runs gitleaks with the config in `security/`, which extends gitleaks'
  default rules, over a full-history checkout;
- every source file opens with a header of at most four lines of text
  ([`docs/code-readability-sop.md`](../docs/code-readability-sop.md), rule 1);
- each coverage floor is its config's measurement note truncated to one decimal, and
  `CLAUDE.md` points at both configs for them;
- every decision-record path named outside the dated plans and specs exists, and every
  relative link in a markdown file outside them resolves; `docs/adr/README.md` lists each
  record once and in order, and `CLAUDE.md` stays at or under `CLAUDE_MD_MAX_BYTES`;
- `strict` and `checkJs` are on in all four tsconfigs, so every file under `client/src` and
  `server/src` is checked and none carries a `// @ts-check` pragma; each workspace's
  `tsconfig.test.json` is its source program over the tests, with no option of its own, and
  its `typecheck` script runs both programs; CI runs `npm run typecheck`, after generating
  the Prisma client;
- in those two trees, every named helper in a test file types its parameters, every client
  `.json()` read is cast through `Wire` (or `ErrorBody` for a refusal), and every body schema
  has a `DeclaredBody` typedef that a client file names.

```bash
npm run test:scripts
```
