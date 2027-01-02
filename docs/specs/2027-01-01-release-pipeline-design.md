# Promoting one tested image through staging to production, design

Status: **proposed** 2027-01-01, nothing built. Plan:
[release pipeline](../plans/2027-01-01-release-pipeline.md). Facts about the repository were
read on `1c8025b`; facts about Render were read in its documentation the same day and on
2027-01-02.

## Where this comes from

On 2027-01-01 the owner asked for an overhaul of CI/CD: safer releases, faster feedback, less
to maintain, and work worth showing in a portfolio. That is three efforts, each with its own
spec:

1. **Build once and promote it** (this spec).
2. Tidy and speed up CI: shared setup, fewer repeated builds, less work for docs-only changes.
3. Release tags, image signing and a software bill of materials.

Something is added only if it also makes releases safer or CI faster.

## Today

CI runs seven checks side by side in about three minutes. Its container job builds the image,
runs it against Postgres, checks that it answers, and throws it away. When CI passes on
`main`, `deploy.yml` applies the migrations, posts Render's deploy hook and waits for a new
instance to report ready, while Render builds its own image from the repository.

Four things follow:

- What was tested is not what ships.
- The hook names no commit, so Render builds the newest commit on `main`. That can be newer
  than the one CI passed and the one the migrations came from.
- There is no staging: a release first runs as a release in production.
- Rollback is a button in Render, and nothing checks that a migration is safe to roll back
  past.

The second of these has since been fixed on `fix/deploy-tested-commit`, which the plan takes
as merged: the hook names the tested commit, an automatic run releases it only while it is
`main`'s newest, and a waiting run is queued rather than cancelled.

## Decisions

| Question                           | Decided                                                                     |
| ---------------------------------- | --------------------------------------------------------------------------- |
| What moves between stages          | The image CI tested, named by its digest                                    |
| Stages                             | Staging, then production, with no approval step                             |
| Rollback                           | Automatic after a failed production check, and by hand from a workflow      |
| Cost                               | Free tiers only                                                             |
| If the site's address would change | Stop, keep Render building from the repository, and promote commits instead |

The fallback in the last row keeps staging and the order of stages. Each deploy hook is given
`ref=<commit>` rather than an image.

## Design

### The image

- CI's container job builds the image, runs the migrations from it and checks it. On a push to
  `main` it then pushes that same image to `ghcr.io/kevinn0004/ai-workout:<commit>`. In CI only
  that job may write packages; the release jobs may too, to move the tags.
- A published image is not a release: another job may still fail. An automatic deploy needs
  all of CI to have passed. A run started by hand is not gated, as today.
- The image carries its commit, and `/api/health` and `/api/ready` report it.
- `VITE_SENTRY_DSN` is the only value fixed into the client at build time, and it is public,
  so one image serves both environments. CI reads it from a GitHub variable, and the runtime
  stage sets it as an environment variable too, so the bundle and the server's CSP read one
  value.
- The image is public, like the repository. It holds the server, the built client and the SQL,
  and `.dockerignore` keeps `.env` files out.

### Tags

| Tag                | Set when          | Means                                                   |
| ------------------ | ----------------- | ------------------------------------------------------- |
| `<commit>`         | CI pushes it      | Built and checked, not necessarily released             |
| `staging`          | Staging passes    | Staging's default image                                 |
| `production`       | Production passes | Production's default image: the last good release       |
| `release-<commit>` | Production passes | Has run in production; only these can be rolled back to |

Each Render service is set to its environment's tag, so whatever Render pulls by itself has
passed there. A deploy names a digest through the hook's `imgURL`.

### A deploy run

The logic is one script with tests, `scripts/release.mjs`, which reuses the hook call and the
wait of `scripts/manual-deploy.mjs`; the workflows only call it. A run has a staging job and
then a production job, each in its own GitHub environment. Each job does this:

1. **Stop if `main` has moved on.** An automatic run releases its commit only while it is
   `main`'s newest. Two quick merges can finish CI out of order, and an exact image would then
   put old code back. The newer commit has a run of its own; if that one's CI fails, nothing
   deploys until `main` passes again. A run started by hand has to be from `main`.
2. Turn the commit's tag into a digest, and use the digest from here on.
3. **Migrate** the environment's database with the runner inside the image. The job installs
   no packages.
4. Post the deploy hook with the image's digest.
5. Wait for a new instance that reports ready and this commit.
6. **Check it.**
   - Staging: sign up, log a workout, read it back, delete the account.
   - Production: read-only. Health reports the commit, ready says ready, the front page loads
     and an unknown `/api` path answers 404.
7. Move the environment's tag; production also adds `release-<commit>`.

Staging's secrets have their own names (`STAGING_DATABASE_URL`, `STAGING_DEPLOY_HOOK_URL`,
`STAGING_SERVICE_URL`), so a missing one fails instead of resolving to production's. The
conditions on an automatic run stay: a green CI run of a push to this repository, with
`AUTO_DEPLOY` set.

### When a step fails

| Failure                                          | What happens                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| Staging's migration, deploy or check             | The run stops; production is untouched; staging is redeployed from its tag |
| Production's migration                           | Nothing is deployed; the old release keeps serving                         |
| The new image never passes Render's health check | Render keeps the old one serving; the run redeploys it and fails           |
| A production check, once the new image is live   | The run redeploys `production`, still the previous release, and fails      |

In short: when a deploy never becomes ready, or fails its check, the environment's last release
is deployed again. The first release through the workflow has none to go back to.

### Rolling back by hand

A `Rollback` workflow, started by hand, takes a commit. By default it picks the nearest earlier
commit on `main` with a `release-` tag, and it refuses a commit without one. It runs no
migrations. It deploys that image, runs the production checks and moves `production`.

It does not change `main`, so the next merge would ship the bad commit again. The runbook will
say: set `AUTO_DEPLOY` to `false`, roll back, revert or fix on `main`, then turn it back on.

Deploy and rollback share one concurrency group with `queue: max`, so they never run at once,
and a newer run waits behind an older one instead of cancelling it.

### Keeping rollback safe

Rollback restores code, never the schema. The runbook already says to add first and remove in
a later release, and nothing enforces it.

**New check:** when a pull request changes `server/db/postgres`, CI takes the code of the live
release (the commit in the `production` image), adds the migration files that release lacks and
runs its server tests, in databases of their own. If the old code cannot work with the new schema, the pull
request fails, so a column can be dropped only after the live release has stopped using it. It
runs inside an existing required job, so branch protection does not change, and should add
about a minute to those pull requests.

What it does not cover:

- Only one release back is tested.
- Staging's database is empty, so a migration that fails only on real rows fails first in
  production. It fails before the deploy, and each file runs in its own transaction. Files
  applied earlier in the same run stay, which the rule above makes safe.

### Render

- The runbook creates the production service from a Blueprint. Blueprint Auto Sync is on by
  default: a push that edits `render.yaml` is applied, and a sync overwrites dashboard changes
  that disagree with the file. **Turn Auto Sync off before anything else.**
- After production is switched, `render.yaml` describes it as `runtime: image`, with
  `image.url` at the `production` tag. Staging is described in the runbook, not in
  `render.yaml`.
- Staging is a free web service with its own empty Neon database, not a branch of production,
  which holds people's health entries. It has no Redis (the server reports ready without one
  and keeps sessions in memory) and no Gemini, OpenAQ or Strava keys. Its browser errors reach
  the same Sentry project as production's, told apart by their URL.
- Render's documentation says an existing service's runtime can be changed in the dashboard,
  and that a deploy hook's `imgURL` must match the service's image apart from the tag or
  digest. It does not say whether the address survives the change.
- The two services share 750 free instance hours a month. Asleep they use none. If something
  keeps both awake, the hours run out around mid-month and Render suspends both.

### Deploying without Actions

`manual-deploy.mjs` checks its inputs and then runs the same release. If Actions cannot run,
new code has to be built and pushed first, from a machine with Docker and a token that can
write packages.

## Order of the switch

Each step is its own change and is safe to stop after.

| #   | Who            | Step                                                                                                                                                                                                                                                                 |
| --- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | PR             | The app reports its commit. CI migrates from the image and publishes it, also as `staging` for now. The `VITE_SENTRY_DSN` GitHub variable is set before the merge.                                                                                                   |
| 2   | Owner          | Turn Auto Sync off. Create staging's database, and its service from the repository. Add staging's secrets to GitHub. Make the published package public.                                                                                                              |
| 3   | Owner          | Rehearse: switch staging to the image at the `staging` tag and check that its address is unchanged. If it changed, stop and take the fallback.                                                                                                                       |
| 4   | PR             | Add the staging job, which takes over moving `staging`. Production still builds from the repository, now only after staging passes. Each success tags that commit's image `production` and `release-<commit>`, and a failed release puts the last one back.          |
| 5   | PR, then owner | Production image deploys, the Rollback workflow, the manual deploy script, the runbook and `render.yaml`. With `AUTO_DEPLOY` off: merge, switch production to the image at the `production` tag, delete its `VITE_SENTRY_DSN`, deploy by hand, then turn it back on. |
| 6   | PR             | The migration check.                                                                                                                                                                                                                                                 |

Since `production` already names what is live, step 5 changes how the code arrives, not which
code runs.

## Testing

- The script's decisions are unit tested with Render, the registry and git faked, as
  `manual-deploy.mjs` is now: it skips a commit `main` has moved past, redeploys after a failed
  check, moves a tag only on success, and refuses to roll back to an unreleased commit.
- Staging's check also runs in CI against the built image on every pull request.
- Before this is called done: give staging a wrong database password and see production left
  alone, then roll production back once and forward again.
- Two guards in `scripts/__tests__/repo-invariants.test.mjs` read `deploy.yml` as text: one
  checks the first job condition it finds, the other expects exactly one checkout. Both are
  widened to every job, keeping what they protect: only this repository's pushes deploy, and
  every checkout is the commit CI passed.

## Not verified

- That a service's `onrender.com` address survives changing its source from a repository to an
  image. Step 3 answers it.
- Whether a free instance waking from sleep pulls its image again. The design holds either
  way, except in the minutes between a deploy and its tag moving, when a pull would bring back
  the previous release.
- Whether GitHub creates the package private. Step 2 makes it public either way.

## Out of scope

Efforts 2 and 3 above, an approval step, copies of production data, and monitoring.
