# Unified Web and Desktop Release Design

**Date:** 2026-12-08

## Goal

Treat every new first-parent commit on `keco-studio/main` as one product release. Each release must deploy the web application and publish Windows and macOS desktop installers with the same product version.

The desktop application remains a thin Native SDK WebView shell that loads the production Keco Studio URL. A desktop installer is still produced for every web release during development, even when the native shell source did not change.

This design also adds an update notice for installed desktop clients and a compatibility contract that prevents new web code from assuming unsupported native bridge capabilities.

## Confirmed Product Decisions

- `main` remains the production branch and accepts changes through pull requests with squash merge.
- Every commit merged to `main` produces a release, including documentation, tests, and CI-only changes.
- Every release increments the patch component only during the current development phase.
- A workflow rerun for the same web commit reuses its assigned version; it never allocates another version.
- A rollback is a new pull request and therefore a new patch release.
- The web and desktop repositories remain separate.
- Older desktop clients continue loading the latest deployed web application.
- Ordinary releases recommend an update but allow continued use. Compatibility or security releases can require the update.
- The initial unified release follows the current highest Keco Studio product tag, `v0.5.0`, so the first unified version is `v0.5.1`.

## Current-State Findings

The web and desktop repositories currently expose several conflicting version sources:

- `keco-studio` has product tags through `v0.5.0`, while its root `package.json` still reports `0.3.1`.
- `keco-desktop` source manifests report `0.1.0`.
- desktop tags `v0.1.4` through `v0.1.7` point at the same commit.
- the desktop release workflow accepts a manually entered version and mutates `app.json` only inside the workflow.
- `build.zig` contains a hard-coded `0.1.0` package path.
- the desktop shell loads `https://keco-studio-main.vercel.app/projects?desktop=1`, so deployed web behavior changes immediately for every installed desktop version.

The historical tags will not be deleted, moved, or rewritten. They remain legacy records. New unified releases are identified by a machine-readable release manifest, making them distinguishable from the historical schemes.

## Version Model

### Product version

The product version is the SemVer visible to users, for example `0.5.1`. It is shared by:

- the Keco Studio web deployment;
- the `keco-studio` Git tag and GitHub Release;
- the `keco-desktop` Git tag and GitHub Release;
- Windows and macOS installer filenames;
- the packaged desktop application manifest;
- the desktop runtime information response; and
- the update-channel manifest.

The authoritative mapping is the published or reserved release record in `keco-studio`, not either repository's source `package.json`.

Source manifests must stop pretending to be the published product version. Both private Node package manifests use the explicit development version `0.0.0-development`, and the desktop development `app.json` uses `0.0.0`. Release scripts materialize generated manifests with the reserved product version and never modify tracked files.

### Build identity

Every release also records identifiers that are not user-facing version numbers:

- `webCommit`: the exact `keco-studio/main` commit;
- `desktopCommit`: the exact `keco-desktop/main` commit used for packaging;
- `desktopProtocolVersion`: an integer native bridge protocol version; and
- `releaseId`: a correlation UUID used across both repositories' workflows.

Two releases may use the same `desktopCommit` because a fresh installer is intentionally rebuilt for every web release.

### Patch allocation

The release controller starts from the latest unified product version. For the migration, the explicitly approved baseline is legacy product tag `v0.5.0`. It increments only the patch component:

```text
v0.5.0 + first unpublished main commit = v0.5.1
v0.5.1 + next unpublished main commit  = v0.5.2
```

Once `v0.5.1` exists, future allocation considers only release records containing the unified release manifest. Unrelated or legacy tags cannot silently become a version source.

## Release Architecture

`keco-studio` owns the release controller. `keco-desktop` owns native validation and packaging.

```text
keco-studio/main commit
        |
        v
release controller reserves version and releaseId
        |
        +--> validates web + desktop protocol contract
        |
        +--> dispatches keco-desktop/main
                 |
                 +--> Windows x64 installer
                 +--> macOS x64 DMG
                 +--> macOS arm64 DMG
                 +--> draft desktop release + manifest
        |
        +--> verifies all draft desktop assets
        +--> deploys the exact web commit to production
        +--> publishes desktop release
        +--> publishes web product release
        +--> exposes the release through the update endpoint
```

Cross-repository operations use a narrowly scoped GitHub App installation token with Actions read/write and Contents/Releases write access only to `keco-studio` and `keco-desktop`. A personal access token is not used.

## Releasing Every Main Commit Reliably

GitHub Actions concurrency alone is insufficient because a concurrency group keeps at most one running and one pending workflow; later pushes can replace an older pending run. The controller therefore acts as a catch-up worker.

On `push` to `main` or manual dispatch, one controller run:

1. Reads the `webCommit` from the latest published unified release.
2. Lists every first-parent `main` commit after that commit, oldest first.
3. Releases the first unpublished commit completely.
4. Refreshes `origin/main` and repeats until no unpublished commits remain.
5. Stops at the first failed commit. It never skips a failed release to publish a later commit.

Runs share one `product-release-main` concurrency group with `cancel-in-progress: false`. Even if intermediate pending triggers are replaced, the running or latest pending worker discovers all unreleased commits.

The protected, squash-only `main` branch makes one first-parent commit equal to one merged pull request and one release unit.

## Release State Machine

Each web commit moves through these durable states:

```text
unassigned -> reserved -> desktop_ready -> web_deployed -> published
                         \-> failed
```

The state is stored in a `product-release.json` asset attached to a draft or published `keco-studio` GitHub Release. The tag points to the associated web commit. The record contains:

```json
{
  "schemaVersion": 1,
  "status": "published",
  "productVersion": "0.5.1",
  "releaseId": "4e6908de-0e2b-48d8-a98c-7c5183807b9a",
  "webCommit": "<40-character commit>",
  "desktopCommit": "<40-character commit>",
  "desktopProtocolVersion": 2,
  "createdAt": "2026-12-08T12:00:00Z",
  "publishedAt": "2026-12-08T12:30:00Z"
}
```

Before allocating a version, the controller searches draft and published records for the web commit. If one exists, the controller resumes that version and release ID. A conflicting tag, commit, version, or release ID fails closed and requires investigation.

Failed versions are retained and retried. They are not deleted and replaced with a higher version.

## Desktop Packaging Workflow

The desktop workflow is no longer a manually versioned production entry point. It accepts authenticated dispatch inputs:

- `productVersion`;
- `webCommit`;
- `desktopCommit`, resolved from `keco-desktop/main` by the controller;
- `desktopProtocolVersion`;
- `releaseId`; and
- `publishMode`, which must initially be `draft`.

`desktopProtocolVersion` is read from the versioned protocol contract on `keco-desktop/main`; it is not chosen manually by the web workflow. The desktop workflow rejects a dispatched value that differs from that contract. The workflow validates strict SemVer and commit formats, verifies that `desktopCommit` belongs to the protected `keco-desktop/main` history, checks out that exact commit, and generates release manifests in a temporary build directory. It must not edit or commit tracked source files.

The version is injected into:

- generated `app.json`;
- generated package metadata where the native packaging tool requires it;
- Zig build options returned by `desktop.get_runtime_info`;
- Windows installer metadata;
- macOS bundle metadata;
- artifact filenames; and
- `desktop-release.json`.

The hard-coded `0.1.0` path in `build.zig` is replaced by the generated version input. A validation script opens the produced packages and rejects any mismatched embedded version.

The workflow runs native tests before packaging and creates exactly these assets:

```text
Keco-Studio-Setup-0.5.1-windows-x64.exe
Keco-Studio-0.5.1-macos-x64.dmg
Keco-Studio-0.5.1-macos-arm64.dmg
desktop-release.json
```

The draft release is idempotent. A retry may reuse assets only when its release ID, product version, web commit, desktop commit, checksums, and protocol version match. Any mismatch fails rather than overwriting another build.

## Web Deployment

Production deployment is moved behind the release controller. Direct `push main -> production` deployment is removed from the existing Vercel workflow; pull-request preview deployment remains unchanged.

The production deployment receives immutable build inputs:

- `KECO_PRODUCT_VERSION`;
- `KECO_WEB_COMMIT`;
- `KECO_DESKTOP_PROTOCOL_VERSION`; and
- `KECO_RELEASE_ID`.

The application exposes those values through a server-rendered build-information endpoint for diagnostics. The deployment workflow verifies the production URL reports the expected version and commit before publication continues.

The controller publishes no installer until all three draft artifacts exist and the web deployment reports the reserved identity.

## Native Bridge Compatibility Contract

Web and native versions are synchronized, but old installed clients still load the newest web code. Version equality alone therefore cannot guarantee runtime compatibility.

The desktop shell adds a bridge command:

```text
desktop.get_runtime_info
```

It returns trusted values compiled into the binary:

```json
{
  "productVersion": "0.5.1",
  "protocolVersion": 2,
  "platform": "windows",
  "arch": "x64",
  "capabilities": [
    "desktop.begin_google_oauth",
    "desktop.open_external_url",
    "desktop.save_file.v1"
  ]
}
```

The web application routes every native operation through one `desktopRuntime` adapter. Production code outside that adapter may not invoke `window.zero`, `window.open`, imperative downloads, or native commands directly. A static test enforces this boundary.

Each web feature checks a named capability before using it:

- when a capability is present, use the native path;
- when a safe browser fallback exists, use it;
- when the feature requires native behavior, show the required-update UI; and
- never call an unsupported command and wait for failure as normal control flow.

Clients predating `desktop.get_runtime_info` are classified as `legacy-unknown`. They continue receiving the existing safe fallbacks and an update recommendation. A required-update policy treats `legacy-unknown` as below the minimum supported version.

Both repositories contain a protocol contract fixture. Web pull requests check out `keco-desktop/main` read-only and compare required web commands with declared native commands and capabilities. A web pull request requiring a new capability cannot merge until a backward-compatible desktop implementation is present on desktop `main`.

## Desktop Update Endpoint and UI

The web application provides:

```text
GET /api/desktop/version
```

The server reads the latest published `desktop-release.json`, validates its schema, and returns a short-cache response:

```json
{
  "latestVersion": "0.5.1",
  "minimumDesktopVersion": "0.5.0",
  "forceUpdate": false,
  "desktopProtocolVersion": 2,
  "releaseUrl": "https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.1",
  "webCommit": "<40-character commit>"
}
```

If the desktop repository is private, only the server uses the GitHub read token. Tokens and draft release details are never returned to the browser.

Update policy is stored in a reviewed `keco-studio` source configuration. The normal policy carries an explicit minimum version. A compatibility or security release can specify `requireLatest: true`; during publication the controller resolves that to the newly reserved product version. Because every `main` merge is a release, policy changes also receive an auditable product version.

The web UI compares valid SemVer values:

- below `latestVersion` but at or above `minimumDesktopVersion`: show a dismissible update banner;
- below `minimumDesktopVersion`, or `legacy-unknown` during a required release: show a blocking update screen;
- equal to `latestVersion`: show no prompt; and
- malformed server or runtime data: fail safely without claiming the client is current.

The banner can be dismissed only for the current latest version. The blocking screen cannot be dismissed.

This phase provides update notification and a link to the installer release; it does not silently install updates. New shells open the release URL through `desktop.open_external_url`. Legacy shells that cannot open external links receive a selectable, copyable URL so the bootstrap update remains possible.

## Publication Order and Failure Handling

Publication uses this order:

1. reserve the web release version;
2. run web validation and cross-repository protocol checks;
3. build and verify all desktop artifacts as a draft;
4. deploy and verify the exact web commit;
5. publish the desktop release and its update manifest;
6. publish the Keco Studio product release; and
7. continue to the next unpublished `main` commit.

Failure behavior is deterministic:

| Failure | Result |
| --- | --- |
| web or protocol tests fail | no desktop build, no production deployment |
| one desktop platform fails | draft remains incomplete; web is not deployed |
| web deployment fails | verified desktop draft remains private for retry |
| desktop publication fails after web deploy | retry the same version; capability gates protect old clients |
| product release publication fails | retry publication using the same already verified version |
| controller is cancelled | catch-up worker resumes the first unpublished commit |

Published releases and tags are immutable. A defective release is corrected by reverting through a new pull request and publishing the next patch version.

## Historical Cleanup and Bootstrap

Historical tags remain untouched because moving or deleting published tags breaks references and does not repair downloaded installers.

The migration performs these one-time actions:

1. document web tags through `v0.5.0` and desktop tags through `v0.1.7` as legacy version schemes;
2. replace stale tracked versions and hard-coded package paths with explicit development placeholders and generated release inputs;
3. merge the pending desktop parity work that provides external-link and file-save adapters;
4. add runtime information and update UI fallbacks;
5. dry-run the cross-repository workflow without publishing;
6. publish `v0.5.1` as the first unified web and desktop version; and
7. verify an installed legacy client displays a usable update notice.

The first unified release is a visible jump for desktop users from `0.1.x` to `0.5.1`. This is intentional: the number becomes the shared Keco Studio product version rather than a separate shell version.

## Security

- Cross-repository credentials are GitHub App installation tokens scoped to the two repositories.
- Workflow dispatch validates the calling release ID and rejects arbitrary publication inputs.
- Draft artifacts are not presented as updates.
- Release manifests are schema validated and include SHA-256 checksums for every artifact.
- The web application never trusts version or protocol query parameters as native identity.
- Native runtime information comes from compiled build options through an origin-restricted bridge command.
- Unknown capabilities are unavailable by default.
- Update URLs are restricted to the official `Keco-Studio/keco-desktop` release origin.

## Testing and Release Gates

Automated coverage includes:

- version allocation from `v0.5.0` and later unified manifests;
- reuse of a reserved version for workflow reruns;
- ordered catch-up across multiple unreleased `main` commits;
- refusal to skip a failed commit;
- manifest schema, correlation ID, checksum, and commit validation;
- generated source, package, installer, and bundle version equality;
- web/native command and capability contract equality;
- legacy, optional-update, and required-update UI behavior;
- invalid SemVer and unavailable update service behavior;
- production build identity verification; and
- Windows x64, macOS x64, and macOS arm64 package smoke tests.

Before the first unified publication, installed-application acceptance covers login, session restoration, external links, downloads, update banner behavior, required-update behavior, and the copyable legacy update URL on all supported platforms.

## Acceptance Criteria

- Every first-parent commit merged into `keco-studio/main` is eventually assigned exactly one patch version in order.
- The same web commit never receives two versions, including after retries or cancellations.
- A later main commit cannot publish before an earlier failed commit.
- Every published web version has desktop releases with the same version and all three required installers.
- Packaged applications report the same version shown in tags, release manifests, filenames, and the web build endpoint.
- Old desktop clients can load compatible web features and receive an update notice.
- Web code cannot merge when it requires native capabilities absent from desktop `main`.
- Compatibility and security releases can block unsupported desktop versions.
- Historical version records remain intact but cannot influence new unified version allocation.
- No release workflow writes version commits back to `main`.

## Out of Scope

- combining the repositories into a monorepo;
- bundling the Next.js application inside the desktop installer;
- pinning old desktop installations to historical web deployments;
- silent background download or automatic installer execution;
- delta updates and binary patch distribution;
- code signing and notarization changes beyond existing release requirements; and
- changing the protected squash-merge branch policy.
