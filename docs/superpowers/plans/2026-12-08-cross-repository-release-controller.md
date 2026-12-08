# Cross-Repository Release Controller Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Release every first-parent `keco-studio/main` commit in order as one patch-versioned web deployment and matching published desktop release.

**Architecture:** A tested catch-up controller in `keco-studio` treats GitHub draft releases as durable reservations, dispatches the desktop draft workflow, dispatches an identity-pinned Vercel production workflow, and publishes both repositories only after verification. The worker re-enumerates unreleased first-parent commits after every release so GitHub concurrency replacement cannot lose merges.

**Tech Stack:** TypeScript 5.9, Node.js 20/24, `tsx`, GitHub CLI/API, GitHub Actions, Vercel CLI, Next.js 16, Jest

**Spec:** `docs/superpowers/specs/2026-12-08-unified-web-desktop-release-design.md`

## Global Constraints

- Execute only after the runtime compatibility and deterministic desktop packaging plans pass and their desktop changes are present on `keco-desktop/main`.
- The approved legacy baseline is `v0.5.0`; the first unified version is exactly `v0.5.1`.
- Every first-parent `main` commit receives one patch release, including docs, tests, and CI-only merges.
- Rerunning one web commit reuses its version and release ID.
- A failed commit blocks later commits; the controller never skips it.
- Production releases contain only stable `major.minor.patch` SemVer.
- Cross-repository writes use GitHub App variables `KECO_RELEASE_APP_ID` and secret `KECO_RELEASE_APP_PRIVATE_KEY`.
- The controller concurrency group is `product-release-main` with `cancel-in-progress: false`.
- No workflow creates a version commit on `main`.
- Tracked `keco-studio/package.json` and its root lockfile use `0.0.0-development`, never a published product version.
- Rollback is a new pull request and new patch release.
- Do not publish `v0.5.1` without the explicit human gate in Task 8.

---

### Task 1: Implement release versions, manifests, and commit queue as pure functions

**Files:**
- Create: `config/product-release.json`
- Create: `scripts/product-release/model.ts`
- Create: `tests/unit/product-release/model.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces: `parseStableVersion(value: string): ProductVersion`.
- Produces: `incrementPatch(value: ProductVersion): ProductVersion`.
- Produces: `parseProductReleaseManifest(value: unknown): ProductReleaseManifest`.
- Produces: `selectPendingCommits(firstParentCommits, lastPublishedWebCommit): string[]`.
- Produces type: `ReleaseStatus = 'reserved' | 'desktop_ready' | 'web_deployed' | 'published' | 'failed'`.

- [ ] **Step 1: Write failing pure unit tests**

Cover `0.5.0 -> 0.5.1`, patch carry without changing major/minor, rejection of `v0.5.1`, prerelease and build metadata, exact 40-character commits, UUID release IDs, allowed state transitions including retry from `failed` with unchanged identity, oldest-first commit selection, no-op when current, and an error when the published commit is absent from first-parent history. Add a static assertion that both the root package manifest and root lockfile report `0.0.0-development`.

```ts
expect(incrementPatch(parseStableVersion('0.5.0')).value).toBe('0.5.1');
expect(selectPendingCommits(['a', 'b', 'c'], 'a')).toEqual(['b', 'c']);
```

Use full SHA fixtures in the real test.

- [ ] **Step 2: Run the test and confirm the module is missing**

Run:

```bash
npx jest --runInBand tests/unit/product-release/model.test.ts
```

Expected: FAIL because `scripts/product-release/model.ts` does not exist.

- [ ] **Step 3: Implement exact schemas and baseline configuration**

Use this configuration:

```json
{
  "schemaVersion": 1,
  "initialBaselineVersion": "0.5.0",
  "initialBaselineTag": "v0.5.0",
  "desktopRepository": "Keco-Studio/keco-desktop",
  "webRepository": "Keco-Studio/keco-studio"
}
```

Implement manifest schema version `1` with status, productVersion, releaseId, webCommit, desktopCommit, desktopProtocolVersion, createdAt, and nullable publishedAt. Export types used by every later controller module.

Set the private root package version to `0.0.0-development`, then run `npm install --package-lock-only --ignore-scripts` so the root lockfile entry matches. Neither value is used for release allocation.

- [ ] **Step 4: Run tests and typecheck**

Run:

```bash
npx jest --runInBand tests/unit/product-release/model.test.ts
npm run typecheck
```

Expected: tests and typecheck pass.

- [ ] **Step 5: Commit the release model**

```bash
git add config/product-release.json scripts/product-release/model.ts tests/unit/product-release/model.test.ts package.json package-lock.json
git commit -m "feat: define unified product release model"
```

### Task 2: Add a testable GitHub operations adapter

**Files:**
- Create: `scripts/product-release/commandRunner.ts`
- Create: `scripts/product-release/githubPlatform.ts`
- Create: `tests/unit/product-release/githubPlatform.test.ts`

**Interfaces:**
- Consumes: `CommandRunner.run(command, args, options): Promise<CommandResult>`.
- Produces: `GitHubReleasePlatform` methods `findLatestPublished`, `findReservation`, `readDesktopMainIdentity`, `reserveStudioRelease`, `putManifest`, `dispatchWorkflow`, `waitForWorkflow`, `readDesktopDraft`, and `publishRelease`.
- Every method receives its repository and required identifiers explicitly; none reads implicit current repository state.

- [ ] **Step 1: Write failing command-construction tests**

Mock `CommandRunner` and assert exact `gh api`/`gh release` argument arrays for finding the latest published unified manifest, finding draft and published reservations, reading the exact `keco-desktop/main` SHA plus `desktop-protocol.json`, creating a draft tag at `webCommit`, uploading `product-release.json`, dispatching a workflow with all inputs, polling by `releaseId`, validating a desktop draft, and publishing by changing only `draft` state.

Assert command errors redact `GH_TOKEN`, response authorization headers, and private key material.

- [ ] **Step 2: Run the adapter test and confirm missing modules**

Run `npx jest --runInBand tests/unit/product-release/githubPlatform.test.ts`.

Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement the adapter without a new runtime dependency**

Use `node:child_process` `execFile` through the injected runner; never construct a shell command string. Parse all JSON through schemas from Task 1. `waitForWorkflow` polls runs whose `display_title` contains the exact release ID, requires one matching run, and accepts only `conclusion: success`.

- [ ] **Step 4: Run adapter tests and typecheck**

Run:

```bash
npx jest --runInBand tests/unit/product-release/githubPlatform.test.ts
npm run typecheck
```

Expected: all pass.

- [ ] **Step 5: Commit the GitHub adapter**

```bash
git add scripts/product-release/commandRunner.ts scripts/product-release/githubPlatform.ts tests/unit/product-release/githubPlatform.test.ts
git commit -m "feat: add release GitHub operations adapter"
```

### Task 3: Implement the resumable catch-up controller

**Files:**
- Create: `scripts/product-release/gitRepository.ts`
- Create: `scripts/product-release/controller.ts`
- Create: `scripts/product-release/cli.ts`
- Create: `tests/unit/product-release/controller.test.ts`
- Create: `tests/fixtures/product-release/three-commits.json`
- Modify: `package.json`

**Interfaces:**
- Consumes: `GitHubReleasePlatform` from Task 2.
- Produces: `runReleaseCatchUp(dependencies, options): Promise<ReleaseSummary[]>`.
- Produces npm script: `release:product-controller` invoking `tsx scripts/product-release/cli.ts`.
- Produces CLI modes: `--plan` for a read-only mapping and `--dry-run` for downstream non-publishing workflow verification.

- [ ] **Step 1: Write state-machine tests with fake dependencies**

Cover one commit, three queued commits, refresh discovering a fourth commit, reuse of an existing reservation, resume from `desktop_ready`, stop on desktop failure, stop on web failure, retry of the same failed reservation with its original version and release ID, refusal to skip that failed commit, and no-op when fully published. Assert the controller reads `desktopCommit` and `desktopProtocolVersion` from `keco-desktop/main` and copies them unchanged into both the reservation and workflow dispatch. Also cover fixture-backed `plan` mode performing no GitHub calls and `dry-run` mode dispatching only desktop and web workflows with `dry_run: true`, without reserving or publishing a release.

Assert the exact order:

```text
read desktop identity -> reserve -> desktop dispatch -> desktop verify -> production dispatch
-> production verify -> desktop publish -> studio publish -> refresh
```

- [ ] **Step 2: Run the controller test and confirm missing implementation**

Run `npx jest --runInBand tests/unit/product-release/controller.test.ts`.

Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement queue enumeration and durable transitions**

`gitRepository.ts` uses argument-array execution for:

```bash
git fetch origin main --prune
git rev-list --first-parent --reverse "$LAST_PUBLISHED_WEB_COMMIT..origin/main"
```

The release mode reads the desktop main identity, reserves before any external dispatch, writes a manifest after every successful transition, refreshes `origin/main` after publication, and exits nonzero at the first failure after persisting status `failed`. A later run finds that record first, preserves its version and release ID, and retries the same idempotent sequence before considering newer commits. Allocation starts from `initialBaselineVersion` only when no published schema-version-1 unified manifest exists; afterward it ignores legacy and unrelated tags. `--plan` prints the proposed version/commit mapping and performs no mutations; when `--fixture` is supplied it performs no `gh` call. `--dry-run` may perform read-only GitHub queries and dispatch the desktop and web workflows only with their `dry_run: true` inputs, then waits for and verifies their artifacts; it never creates a reservation, tag, GitHub Release, production deployment, production environment change, or database migration.

- [ ] **Step 4: Run controller tests, dry-run fixture, and typecheck**

Run:

```bash
npx jest --runInBand tests/unit/product-release/model.test.ts tests/unit/product-release/githubPlatform.test.ts tests/unit/product-release/controller.test.ts
npm run release:product-controller -- --plan --fixture tests/fixtures/product-release/three-commits.json
npm run typecheck
```

Expected: tests pass and plan mode prints `0.5.1`, `0.5.2`, and `0.5.3` without invoking `gh`.

- [ ] **Step 5: Commit the controller**

```bash
git add scripts/product-release/gitRepository.ts scripts/product-release/controller.ts scripts/product-release/cli.ts \
  tests/unit/product-release/controller.test.ts tests/fixtures/product-release/three-commits.json package.json
git commit -m "feat: add resumable product release controller"
```

### Task 4: Expose immutable web build identity

**Files:**
- Create: `src/lib/buildInfo.ts`
- Create: `src/app/api/build-info/route.ts`
- Create: `src/app/api/build-info/route.test.ts`

**Interfaces:**
- Consumes environment variables `KECO_PRODUCT_VERSION`, `KECO_WEB_COMMIT`, `KECO_DESKTOP_PROTOCOL_VERSION`, `KECO_RELEASE_ID`.
- Produces: `GET /api/build-info` with schema version `1` and no secrets.

- [ ] **Step 1: Write failing route tests**

Test a complete production identity, explicit `development` defaults outside production, and production rejection when any required variable is missing or malformed.

```json
{
  "schemaVersion": 1,
  "productVersion": "0.5.1",
  "webCommit": "1111111111111111111111111111111111111111",
  "desktopProtocolVersion": 2,
  "releaseId": "4e6908de-0e2b-48d8-a98c-7c5183807b9a"
}
```

- [ ] **Step 2: Run the route test and confirm missing route**

Run `npx jest --runInBand src/app/api/build-info/route.test.ts`.

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement strict server-only identity parsing**

Use the release model's stable version parser and Zod for the remaining fields. Return `Cache-Control: no-store`. In production, return status `500` with `{ "error": "build_identity_unavailable" }` instead of partial values.

- [ ] **Step 4: Run tests and API typecheck**

Run:

```bash
npx jest --runInBand src/app/api/build-info/route.test.ts
npm run typecheck:api
```

Expected: both pass.

- [ ] **Step 5: Commit build identity**

```bash
git add src/lib/buildInfo.ts src/app/api/build-info/route.ts src/app/api/build-info/route.test.ts
git commit -m "feat: expose web build identity"
```

### Task 5: Separate preview and identity-pinned production deployment

**Files:**
- Create: `.github/workflows/deploy-production.yml`
- Modify: `.github/workflows/deploy-vercel.yml`
- Modify: `tests/unit/ci-workflow.test.ts`
- Create: `tests/unit/product-release/deploy-production-workflow.test.ts`

**Interfaces:**
- Production workflow inputs: `product_version`, `web_commit`, `previous_web_commit`, `desktop_protocol_version`, `release_id`, `dry_run`.
- Produces: a workflow run titled with the release ID and a verified production `/api/build-info` response.
- Preview workflow no longer deploys production on `main` push.

- [ ] **Step 1: Add failing workflow ownership tests**

Assert `deploy-vercel.yml` retains pull-request/release preview behavior but has no `push main -> --prod` path. Assert `deploy-production.yml` checks out `web_commit`, detects migrations between `previous_web_commit..web_commit`, preserves the existing Supabase migration, MCP, Stripe, DeepSeek, and codec gates, injects all four build identity values, deploys with `--prod`, and compares `/api/build-info` to its inputs.

- [ ] **Step 2: Run workflow tests and confirm the current direct deployment fails them**

Run:

```bash
npx jest --runInBand tests/unit/ci-workflow.test.ts tests/unit/product-release/deploy-production-workflow.test.ts
```

Expected: FAIL because production is still triggered directly from `deploy-vercel.yml`.

- [ ] **Step 3: Extract the production workflow without dropping gates**

Move, do not duplicate, the production migration/deploy/MCP logic. `dry_run: true` executes validation and `vercel build` but deploys only a preview URL and does not mutate production Supabase or Vercel environment values. The normal path writes the identity values into the deployment environment before `vercel build --prod` and verifies the returned production alias.

- [ ] **Step 4: Run workflow tests and local validation**

Run:

```bash
npx jest --runInBand tests/unit/ci-workflow.test.ts tests/unit/product-release/deploy-production-workflow.test.ts src/app/api/build-info/route.test.ts
npm run typecheck
npm run typecheck:api
```

Expected: every test passes.

- [ ] **Step 5: Commit deployment separation**

```bash
git add .github/workflows/deploy-vercel.yml .github/workflows/deploy-production.yml tests/unit/ci-workflow.test.ts tests/unit/product-release/deploy-production-workflow.test.ts
git commit -m "ci: gate production deployment by release identity"
```

### Task 6: Wire the controller into GitHub Actions

**Files:**
- Create: `.github/workflows/product-release.yml`
- Create: `tests/unit/product-release/product-release-workflow.test.ts`
- Modify: `.github/workflows/README.md`
- Modify: `tests/unit/ci-workflow.test.ts`

**Interfaces:**
- Trigger: `push` to `main` and manual `workflow_dispatch` with `dry_run` boolean.
- Consumes: GitHub App installation token scoped to both Keco repositories.
- Runs: `npm run release:product-controller` in release mode for `main` pushes and with `--dry-run` for a manual dry run.

- [ ] **Step 1: Write failing workflow static tests**

Assert full-history checkout, Node setup, `npm ci --ignore-scripts`, GitHub App token creation for exactly `keco-studio,keco-desktop`, concurrency settings, `GH_TOKEN` masking, no personal token, controller invocation, and `dry_run` forwarding.

- [ ] **Step 2: Run the workflow tests and confirm the workflow is absent**

Run:

```bash
npx jest --runInBand tests/unit/product-release/product-release-workflow.test.ts tests/unit/ci-workflow.test.ts
```

Expected: FAIL because `product-release.yml` does not exist.

- [ ] **Step 3: Implement the catch-up worker workflow**

Use:

```yaml
concurrency:
  group: product-release-main
  cancel-in-progress: false
```

The workflow waits for the `CI` workflow on each target SHA to conclude successfully before controller dispatch. It gives the controller the App token through `GH_TOKEN`, not command-line arguments. A manual `dry_run: true` invocation passes `--dry-run`, and tests must prove that path cannot call reservation or publication methods. Set a timeout large enough for sequential Windows and macOS builds, and let a timeout leave the current release-mode reservation resumable.

- [ ] **Step 4: Run workflow, controller, and type tests**

Run:

```bash
npx jest --runInBand tests/unit/product-release tests/unit/ci-workflow.test.ts
npm run typecheck
git diff --check
```

Expected: all pass.

- [ ] **Step 5: Commit product release workflow**

```bash
git add .github/workflows/product-release.yml .github/workflows/README.md \
  tests/unit/product-release/product-release-workflow.test.ts tests/unit/ci-workflow.test.ts
git commit -m "ci: orchestrate unified product releases"
```

### Task 7: Verify an end-to-end non-publishing release

**Files:**
- Create: `docs/qa/unified-product-release-dry-run.md`
- Create: `docs/release/unified-product-release.md`
- Modify: `docs/desktop.md`

**Interfaces:**
- Consumes: desktop and production workflows with `dry_run: true`.
- Produces: evidence for one correlated simulation without reservations, tags, GitHub Releases, database migrations, or production mutations.

- [ ] **Step 1: Stop and request authorization for branch pushes and workflow dispatches**

Present the complete local verification results and exact branch heads. Do not push either branch or dispatch GitHub Actions until the user explicitly authorizes these external changes.

- [ ] **Step 2: Push the implementation branches without merging them**

Use exact branch names `codex/unified-release-controller` in `keco-studio` and `codex/unified-release-desktop` in `keco-desktop`. Confirm both branch heads in the evidence document.

```bash
git -C /home/ltt/project/keco-desktop push --set-upstream origin codex/unified-release-desktop
git -C /home/ltt/project/keco-studio/.worktrees/dev-ting-unified-release push --set-upstream origin codex/unified-release-controller
```

- [ ] **Step 3: Trigger the controller dry run**

Run:

```bash
gh workflow run product-release.yml --repo Keco-Studio/keco-studio \
  --ref codex/unified-release-controller -f dry_run=true
```

Expected: the controller discovers the proposed next version, dispatches only dry-run workflows, validates all three desktop artifacts and a Vercel preview build, and creates no tag or GitHub Release.

- [ ] **Step 4: Prove no publication occurred**

Record output of authenticated read-only checks for tags `v0.5.1`, desktop releases, studio releases, and the current production `/api/build-info`. The tag and release checks must report absent, and production identity must be unchanged.

In `docs/release/unified-product-release.md`, classify Keco Studio tags through `v0.5.0` and desktop tags through `v0.1.7` as immutable legacy schemes, and state that only schema-version-1 unified manifests participate in future allocation.

- [ ] **Step 5: Run complete local verification**

Run:

```bash
npm run lint
npm run typecheck
npm run typecheck:api
npx jest --runInBand tests/unit/product-release tests/unit/ci-workflow.test.ts src/app/api/build-info/route.test.ts src/app/api/desktop/version/route.test.ts tests/unit/desktop-update-gate.test.tsx
git diff --check
```

In `keco-desktop`, run:

```bash
npm run check
zig build test -Dproduct-version=0.5.1 -Dweb-commit=1111111111111111111111111111111111111111 -Drelease-id=4e6908de-0e2b-48d8-a98c-7c5183807b9a
git diff --check
```

Expected: every command passes.

- [ ] **Step 6: Commit dry-run evidence and operator documentation**

```bash
git add docs/qa/unified-product-release-dry-run.md docs/release/unified-product-release.md docs/desktop.md
git commit -m "docs: record unified release dry run"
```

### Task 8: Gate and publish the first unified release

**Files:**
- Create after execution: `docs/qa/unified-product-release-v0.5.1.md`

**Interfaces:**
- Produces: published `v0.5.1` in both repositories and production web build identity `0.5.1`.

- [ ] **Step 1: Stop and request explicit production authorization**

Present the dry-run evidence, exact `keco-studio/main` SHA, exact `keco-desktop/main` SHA, migration list, update policy, and three artifact checksums. Do not continue on inferred approval.

- [ ] **Step 2: Merge desktop compatibility and packaging first**

After approval, merge `codex/unified-release-desktop` to `keco-desktop/main`, verify its CI, then merge `codex/unified-release-controller` to `keco-studio/main`. This order ensures the web contract never requires a desktop capability absent from desktop `main`.

- [ ] **Step 3: Monitor the controller without manual version overrides**

Confirm the controller reserves `v0.5.1`, builds three desktop platforms, deploys the exact web SHA, and publishes desktop before studio. Do not manually rerun with a different version after failure; rerun the same controller reservation.

- [ ] **Step 4: Perform installed-app acceptance**

On Windows x64, macOS x64, and macOS arm64 verify reported version `0.5.1`, email/password and Google login, session restoration, external links, representative saves, optional update behavior, required-update behavior in a controlled policy preview, and legacy copyable update URL.

- [ ] **Step 5: Record and commit release evidence through a new pull request**

Create `docs/qa/unified-product-release-v0.5.1.md` with workflow URLs, production build identity, artifact checksums, installed-app results, and any accepted limitations. Commit it on a documentation pull request; under the approved policy that merge becomes the next patch release rather than modifying `v0.5.1`.
