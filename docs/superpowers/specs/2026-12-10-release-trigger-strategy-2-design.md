# Web-Release-Triggered Desktop Packaging Design

**Date:** 2026-12-10
**Status:** Approved in conversation; awaiting document review
**Supersedes:** `2026-12-08-unified-web-desktop-release-design.md` release cadence and deployment ownership decisions

## Goal

Use the Keco Studio formal GitHub Release as the product-version boundary. Every stable Studio Release automatically produces a desktop release with the same version. Ordinary merges to `keco-studio/main` continue deploying the web application but do not increment the product version or build desktop installers.

The desktop application remains a thin native WebView shell loading the live production Studio URL. Its interface therefore continues to follow production web deployments, including deployments after the desktop installer was published. The desktop binary version identifies the installer/release, not an immutable snapshot of the web interface.

## Approved Decisions

- Strategy 2 is the target: stable Studio Releases trigger desktop packaging; main pushes do not.
- The production web deployment flow remains attached to `main` and continues independently of product releases.
- Desktop packages continue loading the production URL. This design does not pin the WebView to a release snapshot.
- The Studio Release tag is the authoritative product version. No product version is allocated from the number of main commits.
- A stable release uses one version across the Studio tag, desktop tag, desktop installer metadata, installer filenames, runtime information, and release manifests.
- Desktop build retries preserve the original version, web tag commit, desktop source commit, and release ID.
- Existing published tags are immutable. The current Studio `v0.5.0` is the one-time migration target; the next ordinary product release is expected to be `v0.5.1`.
- This strategy does not guarantee that the WebView's current HTML/JavaScript is identical to the web commit recorded in desktop release metadata. It records release provenance while deliberately allowing live web updates.

## Current State

Read-only GitHub inspection on 2026-12-10 found:

- Latest stable Keco Studio release: `v0.5.0`.
- Latest stable Keco Desktop release: `v0.1.7`.
- The Studio `v0.5.0` release has no assets; the Desktop repository has no `v0.5.0` release.
- The current unified release workflow in `keco-studio` runs on every push to `main`. Its catch-up controller enumerates first-parent commits and assigns each pending commit a patch version.
- The desktop shell loads `https://keco-studio-main.vercel.app/projects?desktop=1`.
- Desktop package versions are build inputs; the source package manifest is not the installed runtime version authority.

The existing `2026-12-08-unified-web-desktop-release-design.md` and its implementation plan describe strategy 1. Their per-main-commit version allocation, catch-up release loop, and controller-owned web production deployment are withdrawn by this design. Historical tags and the earlier design remain unchanged for auditability.

## Version and Identity Model

### Product version

The stable Studio Release tag, such as `v0.5.1`, supplies the product version. The release workflow validates a stable SemVer tag and uses its numeric value unchanged for the matching Desktop Release and all desktop artifacts. A main commit does not change this value.

### Release provenance

Each product release records:

- `productVersion`: the version derived from the Studio tag;
- `webCommit`: the exact Studio commit resolved from that tag;
- `desktopCommit`: the exact `keco-desktop/main` commit selected when the release is first reserved;
- `desktopProtocolVersion`: the protocol contract version at `desktopCommit`;
- `releaseId`: a correlation UUID; and
- release timestamps and durable status.

The web build identity remains separate from the product version. `/api/build-info` must report the actual deployed `webCommit` and the latest stable Studio product version as distinct fields. The desktop reports its embedded installer version and native protocol. The WebView must not infer its current source commit from the desktop version.

### Version ordering

The version attached to a new stable Studio Release must be greater than the latest stable product release. Patch versions are the normal development cadence, so after the migration release `v0.5.0`, the next planned version is `v0.5.1`. Explicit stable Studio tags remain the sole allocator; workflow retries never choose a new version.

## Release Flow

```text
merge to keco-studio/main
        |
        +--> existing production web deployment
        +--> no product version allocation or desktop build

publish stable Studio Release vX.Y.Z
        |
        v
validate tag and resolve exact web commit
        |
        v
reserve product-release.json on the published Studio Release
        |  (version, web commit, desktop commit, protocol, release ID)
        v
dispatch desktop workflow with the reserved identity
        |
        +--> build Windows x64 installer
        +--> build macOS x64 DMG
        +--> build macOS arm64 DMG
        +--> create or resume matching Desktop draft
        |
        v
verify all assets and desktop-release.json
        |
        v
publish Desktop Release with the same vX.Y.Z tag
        |
        v
mark Studio product-release.json complete
```

The Studio release workflow reacts only to a newly published stable Release. It rejects drafts, prereleases, malformed tags, mismatched tag references, and versions that do not advance the latest stable product release. The tag commit must be reachable from Studio `main`. The workflow does not redeploy the web application: the normal `main` deployment remains responsible for web production.

The published Studio Release becomes the durable reservation record. Before dispatching desktop packaging, the controller attaches `product-release.json` containing the selected desktop commit and release ID. The Desktop workflow validates this record and creates or resumes a draft. The controller publishes the desktop release only after its assets and metadata pass verification, then updates the Studio manifest to the completed state.

## State, Retries, and Failure Handling

The durable release states are:

```text
reserved -> desktop_ready -> published
    |             |
    +-----------> failed
                   |
                   +-- retry resumes the earliest incomplete stage
```

The Studio web release is already public before desktop packaging starts. A failed desktop build does not roll back the website or delete the Studio Release. It leaves the release manifest and any desktop draft in place. Rerunning the controller for that Studio Release reuses its `productVersion`, `webCommit`, `desktopCommit`, protocol version, and `releaseId`.

If a matching desktop draft exists, it is reusable only when all identity fields and the expected artifact names, sizes, and checksums agree. A conflicting release, tag, or asset fails closed for investigation. The failed status retains the last verified stage so a retry resumes the earliest incomplete stage without changing release identity. A failed release is never skipped in favor of publishing a later desktop version.

For a release event whose manifest is absent, the first run creates the reservation before dispatch. Concurrent runs serialize on the product release identity. A retry after reservation must not resolve `desktop/main` again.

## One-Time Migration

The existing web `v0.5.0` release predates the unified manifest and is already published. Migration uses a guarded, manually dispatched bootstrap for exactly `v0.5.0`:

1. Resolve `webCommit` from the existing Studio `v0.5.0` tag.
2. Resolve the current desktop main commit and protocol version once.
3. Attach the initial product release manifest to the existing Studio `v0.5.0` release.
4. Build, verify, and publish Desktop `v0.5.0` from that reserved desktop commit.
5. Mark the Studio release manifest complete.

The bootstrap must refuse to move a tag or replace unrelated release assets. It may add the missing manifest to the existing Studio `v0.5.0` release and create the missing Desktop `v0.5.0` release, but must fail closed if either tag points to an unexpected commit or a conflicting Desktop release already exists. It must be idempotent after reservation and must not start a new web production deployment. The desktop application produced by the bootstrap still loads the live production web URL; it is not a frozen copy of the September `v0.5.0` page. Subsequent Studio stable Releases use the normal release-published trigger and version sequence.

## Web and Desktop Version Reporting

- The Studio product version shown to users comes from the latest stable Studio Release, not the source `package.json` or number of main commits.
- Studio build diagnostics report the actual production web commit separately from that product version.
- The desktop runtime reports its compiled product version, native protocol, platform, architecture, and capabilities.
- The desktop update endpoint reports the latest completed Desktop Release. A newly published Studio Release must not claim a desktop installer is downloadable until the matching Desktop Release is published.
- Old desktop installations continue to load the latest production web interface. Native compatibility remains governed by the protocol/capability contract, not by equal product version strings.

## Testing and Release Gates

Automated tests must cover:

- main push does not invoke product version allocation or desktop packaging;
- stable Studio Release publication triggers one matching desktop build;
- drafts, prereleases, invalid SemVer, non-advancing versions, and tags outside Studio main are rejected;
- version and exact web/desktop commit identities are reserved before dispatch;
- a retry reuses the same release identity after desktop main advances;
- failed Windows/macOS packaging leaves the web Release intact and resumes without a version jump;
- matching desktop drafts are reused only when metadata and checksums match;
- release publication occurs only after all required desktop assets verify;
- the `v0.5.0` bootstrap is restricted to the existing Studio release and is idempotent;
- the web build reports product version separately from actual web commit;
- desktop runtime and installer metadata report the same version as the tags; and
- update API behavior while a Studio Release exists but its desktop Release is not yet complete.

Before publishing the bootstrap, dry-run the packaging workflow for Windows x64, macOS x64, and macOS arm64. Then install the artifacts and verify embedded version `0.5.0`, sign-in/session handoff, external navigation, file saves, and update behavior.

## Acceptance Criteria

- Merging any pull request to Studio `main` deploys the website through the existing deployment workflow and does not change product version or produce a desktop package.
- Publishing a stable Studio Release automatically creates a Desktop Release with the identical version.
- The desktop package and release metadata identify the exact commits used to create the release.
- Desktop build failures are retryable without publishing a different version or changing the reserved desktop commit.
- Studio and Desktop tags remain immutable; the migration fills the existing `v0.5.0` gap without moving historical refs.
- Desktop users continue receiving live web deployments between product Releases.
- The product version is not presented as the current web deployment commit.

## Out of Scope

- Pinning desktop WebViews to versioned or archived web deployments (strategy 3).
- Building a desktop installer for every merge to `main` (strategy 1).
- Bundling the web application inside the installer.
- Silent background installation or binary delta updates.
- Reverting a published Studio web Release when desktop packaging fails.
- Rewriting or deleting historical tags or GitHub Releases.
