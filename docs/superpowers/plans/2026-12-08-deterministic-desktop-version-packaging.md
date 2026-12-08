# Deterministic Desktop Version Packaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build reproducible draft desktop releases whose source metadata, binaries, installers, filenames, checksums, and release manifest all use the exact product version and desktop commit assigned by Keco Studio.

**Architecture:** Tracked manifests carry explicit development versions only. A tested release-contract module validates dispatch inputs, generates build manifests in temporary output directories, and creates checksummed release metadata. The desktop Actions workflow builds three platforms and creates an idempotent draft release but cannot publish it.

**Tech Stack:** Node.js 24 ESM, Node test runner, Zig 0.16.0, Native SDK 0.10.1, Inno Setup, GitHub Actions

**Spec:** `docs/superpowers/specs/2026-12-08-unified-web-desktop-release-design.md`

## Global Constraints

- Execute after `2026-12-08-desktop-runtime-update-compatibility.md`.
- Product input is strict stable SemVer without leading `v`; the first production input will be `0.5.1`.
- Tracked `keco-desktop/package.json` uses `0.0.0-development`; tracked `app.json` uses `0.0.0`.
- Release generation never edits tracked source files.
- Required artifacts are Windows x64, macOS x64, macOS arm64, and `desktop-release.json`.
- Normal draft production validates its release ID, product version, and web commit against the reserved `keco-studio` product release before building.
- Cross-repository validation uses GitHub App variable `KECO_RELEASE_APP_ID` and secret `KECO_RELEASE_APP_PRIVATE_KEY`; it never accepts a personal access token input.
- Release retries reuse a draft only when release ID, commits, protocol, checksums, and version agree.
- The desktop workflow never changes a draft to published; the Keco Studio controller owns publication.
- Do not rewrite historical tags `v0.1.4` through `v0.1.7`.

---

### Task 1: Centralize release input and artifact contracts

**Files:**
- Create in `keco-desktop`: `scripts/desktop-release-contract.mjs`
- Create in `keco-desktop`: `tests/desktop-release-contract.test.mjs`
- Modify in `keco-desktop`: `scripts/create-release-manifest.mjs`
- Modify in `keco-desktop`: `scripts/assert-release-assets.mjs`
- Modify in `keco-desktop`: `package.json`

**Interfaces:**
- Produces: `parseReleaseInputs({ productVersion, webCommit, desktopCommit, protocolVersion, releaseId })`.
- Produces: `expectedArtifactNames(productVersion): string[]`.
- Produces: `createGeneratedAppManifest(source, productVersion): object`.

- [ ] **Step 1: Write failing Node tests**

Test `0.5.1` acceptance and rejection of `v0.5.1`, prereleases, build metadata, incomplete SHAs, non-integer protocol versions, and non-UUID release IDs. Assert exactly four output asset names including `desktop-release.json`.

```js
assert.deepEqual(expectedArtifactNames('0.5.1'), [
  'Keco-Studio-0.5.1-macos-arm64.dmg',
  'Keco-Studio-0.5.1-macos-x64.dmg',
  'Keco-Studio-Setup-0.5.1-windows-x64.exe',
  'desktop-release.json',
]);
```

- [ ] **Step 2: Run tests and confirm the contract module is missing**

Run:

```bash
node --test tests/desktop-release-contract.test.mjs
```

Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement pure validation and reuse it from existing scripts**

Export stable functions from the contract module. Change `create-release-manifest.mjs` to read tracked `app.json` and write only the caller-provided output path. Change asset assertion to use `expectedArtifactNames` and reject extra files.

- [ ] **Step 4: Run Node tests and static checks**

Run:

```bash
node --test tests/desktop-release-contract.test.mjs
npm run test:static
```

Expected: all tests pass.

- [ ] **Step 5: Commit the release contract**

```bash
git add package.json scripts/create-release-manifest.mjs scripts/assert-release-assets.mjs scripts/desktop-release-contract.mjs tests/desktop-release-contract.test.mjs
git commit -m "refactor: centralize desktop release inputs"
```

### Task 2: Remove stale tracked and hard-coded release versions

**Files:**
- Modify in `keco-desktop`: `package.json`
- Modify in `keco-desktop`: `package-lock.json`
- Modify in `keco-desktop`: `app.json`
- Modify in `keco-desktop`: `build.zig`
- Modify in `keco-desktop`: `tests/desktop-shell-static.test.mjs`

**Interfaces:**
- Consumes: `-Dproduct-version` build option from the runtime plan.
- Produces: package output path containing the passed product version.

- [ ] **Step 1: Add failing assertions for development placeholders and no hard-coded legacy version**

```js
assert.equal(packageJson.version, '0.0.0-development');
assert.equal(manifest.version, '0.0.0');
assert.doesNotMatch(read('build.zig'), /0\.1\.0/);
assert.match(read('build.zig'), /product_version/);
```

- [ ] **Step 2: Run static tests and confirm stale-version failures**

Run `npm run test:static`.

Expected: FAIL on `0.1.0` in both manifests and `build.zig`.

- [ ] **Step 3: Apply placeholders and use the build option in the package path**

Update the lockfile mechanically with `npm install --package-lock-only`. Replace the package path formatter's literal with `build_options.product_version`, validating the option with the same stable SemVer rule before it reaches packaging.

- [ ] **Step 4: Run static and Zig tests**

Run:

```bash
npm run check
zig build test -Dproduct-version=0.5.1
```

Expected: all checks pass and no tracked `0.1.0` product version remains.

- [ ] **Step 5: Commit version cleanup**

```bash
git add package.json package-lock.json app.json build.zig tests/desktop-shell-static.test.mjs
git commit -m "fix: remove stale desktop release versions"
```

### Task 3: Generate checksummed desktop release metadata

**Files:**
- Create in `keco-desktop`: `scripts/create-desktop-release-metadata.mjs`
- Create in `keco-desktop`: `scripts/verify-desktop-release-metadata.mjs`
- Create in `keco-desktop`: `tests/desktop-release-metadata.test.mjs`

**Interfaces:**
- Produces: `desktop-release.json` schema version `1`.
- Consumes: the three installer files plus validated release inputs.

- [ ] **Step 1: Write failing metadata tests with temporary fixtures**

Assert deterministic sorted assets, SHA-256 hex digests, positive byte sizes, exact release URL, and rejection of missing, extra, renamed, or modified artifacts.

```json
{
  "schemaVersion": 1,
  "productVersion": "0.5.1",
  "releaseId": "4e6908de-0e2b-48d8-a98c-7c5183807b9a",
  "webCommit": "1111111111111111111111111111111111111111",
  "desktopCommit": "2222222222222222222222222222222222222222",
  "desktopProtocolVersion": 2,
  "releaseUrl": "https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.1",
  "assets": []
}
```

- [ ] **Step 2: Run tests and confirm scripts are missing**

Run `node --test tests/desktop-release-metadata.test.mjs`.

Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement generation and independent verification**

Use `node:crypto` streaming hashes and `fs.stat`. The verifier reparses inputs, recomputes all hashes and sizes, and rejects unknown top-level fields.

- [ ] **Step 4: Run metadata tests**

Run `node --test tests/desktop-release-metadata.test.mjs`.

Expected: all success and tampering cases pass.

- [ ] **Step 5: Commit metadata generation**

```bash
git add scripts/create-desktop-release-metadata.mjs scripts/verify-desktop-release-metadata.mjs tests/desktop-release-metadata.test.mjs
git commit -m "feat: generate desktop release metadata"
```

### Task 4: Validate embedded platform versions

**Files:**
- Create in `keco-desktop`: `scripts/verify-packaged-version.mjs`
- Create in `keco-desktop`: `tests/packaged-version-static.test.mjs`
- Modify in `keco-desktop`: `installer/KecoStudio.iss`
- Modify in `keco-desktop`: `build.zig`

**Interfaces:**
- Produces: command `node scripts/verify-packaged-version.mjs VERSION PLATFORM PACKAGE_PATH`.
- Consumes: Windows installer metadata, macOS `Info.plist`, generated app manifest, and compiled runtime-info strings.

- [ ] **Step 1: Add failing static fixture tests**

Use small fixture directories representing Windows and macOS packages. Assert matching versions pass and one mismatched location fails with the exact location name.

- [ ] **Step 2: Run the test and confirm verifier is missing**

Run `node --test tests/packaged-version-static.test.mjs`.

Expected: FAIL with module-not-found.

- [ ] **Step 3: Implement platform inspection and installer metadata wiring**

Keep `KECO_DESKTOP_VERSION` as the Inno Setup input and reject a missing value. On macOS read `CFBundleShortVersionString`; on unpacked Windows packages inspect generated manifest metadata and the binary runtime marker. Do not weaken architecture checks already present in the workflow.

- [ ] **Step 4: Run verifier and desktop tests**

Run:

```bash
node --test tests/packaged-version-static.test.mjs
npm run check
zig build test -Dproduct-version=0.5.1
```

Expected: all checks pass.

- [ ] **Step 5: Commit embedded version validation**

```bash
git add scripts/verify-packaged-version.mjs tests/packaged-version-static.test.mjs installer/KecoStudio.iss build.zig
git commit -m "test: verify packaged desktop versions"
```

### Task 5: Convert the desktop workflow to authenticated draft production

**Files:**
- Modify in `keco-desktop`: `.github/workflows/release-desktop.yml`
- Modify in `keco-desktop`: `tests/desktop-shell-static.test.mjs`
- Modify in `keco-desktop`: `docs/release.md`

**Interfaces:**
- Consumes dispatch inputs: `product_version`, `web_commit`, `desktop_commit`, `desktop_protocol_version`, `release_id`, `publish_mode`.
- Produces: idempotent draft GitHub Release whose tag is `v${productVersion}` and four verified assets.
- Does not produce: a published Release.

- [ ] **Step 1: Add failing workflow contract assertions**

Assert all six required inputs, `publish_mode == 'draft'`, strict SHA validation for `desktop_commit`, checkout pinned to that commit, ancestry beneath `keco-desktop/main`, `desktop_protocol_version` equality with `desktop-protocol.json`, normal-mode validation against the matching reserved `keco-studio` release manifest, generated manifests outside tracked paths, all build options forwarded to all three builds, metadata verification, draft creation, and absence of `--draft=false`.

- [ ] **Step 2: Run static tests and confirm old workflow behavior fails**

Run `npm run test:static`.

Expected: FAIL because the workflow has a single manual `version` input and publishes immediately.

- [ ] **Step 3: Implement the three-platform draft workflow**

Fetch `keco-desktop/main`, verify `desktop_commit` is its ancestor, and check out the exact input SHA. Read `desktop-protocol.json` after checkout and reject a dispatched protocol version that differs. In normal mode, create a GitHub App token scoped to both Keco repositories, find the draft `keco-studio` release by `release_id`, and require its `product-release.json` to match `product_version`, `web_commit`, `desktop_commit`, and status `reserved` or `desktop_ready`; `dry_run: true` skips this reservation lookup because it cannot create releases. Generate each platform manifest under the runner temp directory. After artifact download, create and verify `desktop-release.json`. If the tag formed by prefixing `product_version` with `v` already exists, fetch the authenticated draft and compare its metadata before reusing it; reject published or conflicting releases. Upload with no unvalidated overwrite.

- [ ] **Step 4: Run all local release checks**

Run:

```bash
node --test tests/desktop-release-contract.test.mjs tests/desktop-release-metadata.test.mjs tests/packaged-version-static.test.mjs
npm run check
zig build test -Dproduct-version=0.5.1 -Dweb-commit=1111111111111111111111111111111111111111 -Drelease-id=4e6908de-0e2b-48d8-a98c-7c5183807b9a
git diff --check
```

Expected: every command passes.

- [ ] **Step 5: Commit workflow and release documentation**

Before committing, classify desktop tags `v0.1.4` through `v0.1.7` in `docs/release.md` as immutable legacy records and state that unified allocation begins at `v0.5.1`.

```bash
git add .github/workflows/release-desktop.yml tests/desktop-shell-static.test.mjs docs/release.md
git commit -m "ci: build idempotent desktop draft releases"
```

### Task 6: Perform a non-publishing workflow dry run

**Files:**
- Modify in `keco-desktop`: `.github/workflows/release-desktop.yml`
- Modify in `keco-desktop`: `tests/desktop-shell-static.test.mjs`
- Create in `keco-desktop`: `docs/qa/unified-release-dry-run.md`

**Interfaces:**
- Consumes: a temporary dry-run product version such as `0.0.0` only in Actions artifacts, never as a GitHub Release.
- Produces: recorded workflow run URLs, artifact names, hashes, and platform test results.

- [ ] **Step 1: Add an explicit `dry_run` boolean input guarded from release creation**

Extend the workflow static test so `dry_run: true` uploads Actions artifacts and skips all `gh release create/upload/edit` commands.

- [ ] **Step 2: Run static verification**

Run `npm run test:static` and confirm the dry-run gate is covered.

- [ ] **Step 3: Stop and request authorization for the external dry run**

Present the local test results and exact branch head. Do not push the branch or dispatch GitHub Actions until the user explicitly authorizes those external changes.

- [ ] **Step 4: Push the exact implementation branch and trigger the dry run**

Run:

```bash
git push --set-upstream origin codex/unified-release-desktop
DESKTOP_COMMIT=$(git rev-parse codex/unified-release-desktop)
gh workflow run release-desktop.yml --repo Keco-Studio/keco-desktop --ref codex/unified-release-desktop \
  -f product_version=0.0.0 \
  -f web_commit=1111111111111111111111111111111111111111 \
  -f desktop_commit="$DESKTOP_COMMIT" \
  -f desktop_protocol_version=2 \
  -f release_id=4e6908de-0e2b-48d8-a98c-7c5183807b9a \
  -f publish_mode=draft \
  -f dry_run=true
```

Expected: all three build jobs succeed, four Actions artifacts validate, and no GitHub Release or tag is created.

- [ ] **Step 5: Record evidence and re-run local checks**

Record exact run and checksum evidence in `docs/qa/unified-release-dry-run.md`, then run `git diff --check`.

- [ ] **Step 6: Commit dry-run evidence**

```bash
git add .github/workflows/release-desktop.yml tests/desktop-shell-static.test.mjs docs/qa/unified-release-dry-run.md
git commit -m "docs: record desktop release dry run"
```
