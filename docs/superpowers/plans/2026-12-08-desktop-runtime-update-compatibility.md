# Desktop Runtime and Update Compatibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the online web application a capability-aware desktop adapter, trusted native runtime identity, and optional or required desktop update UI.

**Architecture:** The Native SDK shell exposes one origin-restricted `desktop.get_runtime_info` command backed by compile-time build values and a versioned capability contract. The Next.js application owns one adapter for all native calls, reads a server-validated desktop release manifest, and renders update state globally without trusting query parameters.

**Tech Stack:** Zig 0.16.0, Native SDK 0.10.1, Next.js 16, React 19, TypeScript 5.9, Zod, Jest, Node test runner

**Spec:** `docs/superpowers/specs/2026-12-08-unified-web-desktop-release-design.md`

## Global Constraints

- Work in `keco-desktop` from the completed desktop parity branch and in `keco-studio` from updated `dev-ting`; do not cherry-pick the old web parity branch wholesale.
- Keep Native SDK pinned to `0.10.1` and Zig pinned to `0.16.0`.
- Protocol version starts at integer `2`.
- Production bridge commands remain restricted to `https://keco-studio-main.vercel.app`.
- Never trust desktop version, protocol, platform, or capabilities from URL query parameters.
- Legacy clients without `desktop.get_runtime_info` are represented as `legacy-unknown`.
- Update notification opens official `Keco-Studio/keco-desktop` GitHub Releases only; automatic installation is out of scope.
- All added repository text must be English because CI rejects tracked Chinese characters.
- Do not publish a GitHub Release while executing this plan.

---

### Task 1: Declare and expose the native runtime protocol

**Files:**
- Create in `keco-desktop`: `desktop-protocol.json`
- Create in `keco-desktop`: `src/runtime_info.zig`
- Create in `keco-desktop`: `tests/runtime_info.test.zig`
- Modify in `keco-desktop`: `app.json`
- Modify in `keco-desktop`: `build.zig`
- Modify in `keco-desktop`: `src/main.zig`
- Modify in `keco-desktop`: `tests/desktop-shell-static.test.mjs`

**Interfaces:**
- Produces: bridge command `desktop.get_runtime_info` with payload `{}`.
- Produces: `RuntimeInfoResponse { productVersion, protocolVersion, platform, arch, capabilities }`.
- Produces: build options `product_version`, `web_commit`, and `release_id`, with development defaults.
- Produces: `desktop-protocol.json` as the machine-readable source for protocol version and capability names.

- [ ] **Step 1: Add failing static and Zig tests**

Add assertions that the manifest contains the origin-scoped command, the contract has protocol version `2`, every declared capability maps to manifest commands, and the serialized response contains product version, protocol, platform, architecture, and capabilities without secrets.

```js
assert.deepEqual(protocol, {
  schemaVersion: 1,
  protocolVersion: 2,
  capabilities: [
    'desktop.begin_google_oauth',
    'desktop.open_external_url',
    'desktop.save_file.v1',
  ],
});
assert.deepEqual(
  manifest.bridge.commands.find(({ name }) => name === 'desktop.get_runtime_info'),
  { name: 'desktop.get_runtime_info', origins: ['https://keco-studio-main.vercel.app'] },
);
```

- [ ] **Step 2: Run the tests and confirm the missing contract failure**

Run:

```bash
cd /home/ltt/project/keco-desktop
npm run test:static
zig build test
```

Expected: the Node test fails because `desktop-protocol.json` and the command do not exist; the Zig test fails because `runtime_info.zig` does not exist.

- [ ] **Step 3: Implement the protocol file and runtime response**

Use this exact JSON contract:

```json
{
  "schemaVersion": 1,
  "protocolVersion": 2,
  "capabilities": [
    "desktop.begin_google_oauth",
    "desktop.open_external_url",
    "desktop.save_file.v1"
  ]
}
```

Add build options with these development defaults:

```zig
options.addOption([]const u8, "product_version", b.option([]const u8, "product-version", "Product SemVer") orelse "0.0.0");
options.addOption([]const u8, "web_commit", b.option([]const u8, "web-commit", "Keco Studio web commit") orelse "development");
options.addOption([]const u8, "release_id", b.option([]const u8, "release-id", "Unified release correlation ID") orelse "development");
```

`runtime_info.zig` owns the response type and JSON serialization. `main.zig` registers one synchronous or async handler following the existing responder pattern and accepts only an empty object payload.

- [ ] **Step 4: Run focused desktop verification**

Run:

```bash
npm run test:static
zig build test
```

Expected: all static and Zig tests pass.

- [ ] **Step 5: Commit the desktop protocol**

```bash
git add desktop-protocol.json app.json build.zig src/main.zig src/runtime_info.zig tests/runtime_info.test.zig tests/desktop-shell-static.test.mjs
git commit -m "feat: expose desktop runtime capabilities"
```

### Task 2: Consolidate the web desktop adapter

**Files:**
- Create in `keco-studio`: `config/desktop-required-capabilities.json`
- Create in `keco-studio`: `src/lib/desktopRuntime.ts`
- Create in `keco-studio`: `tests/unit/desktop-runtime.test.ts`
- Modify in `keco-studio`: `src/lib/desktopGoogleOAuth.ts`
- Modify in `keco-studio`: `tests/unit/auth/desktop-google-oauth.test.ts`

**Interfaces:**
- Consumes: native `desktop.get_runtime_info` from Task 1.
- Produces: `getDesktopBridge(): DesktopBridge | undefined`.
- Produces: `getDesktopRuntimeInfo(): Promise<DesktopRuntimeState>`.
- Produces: `hasDesktopCapability(state, capability): boolean`.
- Produces: `config/desktop-required-capabilities.json` as the web source of minimum protocol version `2` and required capability names.
- Preserves: `openExternalUrl`, `saveBlob`, and `saveUrl` behavior from the reviewed parity implementation.

- [ ] **Step 1: Write adapter tests for native, browser, and legacy clients**

Define exact public types in the test imports:

```ts
type DesktopCapability =
  | 'desktop.begin_google_oauth'
  | 'desktop.open_external_url'
  | 'desktop.save_file.v1';

type DesktopRuntimeState =
  | { kind: 'browser' }
  | { kind: 'legacy-unknown' }
  | {
      kind: 'desktop';
      productVersion: string;
      protocolVersion: number;
      platform: 'windows' | 'macos';
      arch: 'x64' | 'arm64';
      capabilities: DesktopCapability[];
    };
```

Cover a valid response, missing `window.zero`, unknown-command rejection, malformed native data, capability membership, external-link fallback, sequential 256 KiB saves, cancellation, and the 64 MiB desktop-only limit.

- [ ] **Step 2: Run tests and confirm the module is missing**

Run:

```bash
npx jest --runInBand tests/unit/desktop-runtime.test.ts tests/unit/auth/desktop-google-oauth.test.ts
```

Expected: FAIL because `src/lib/desktopRuntime.ts` does not exist.

- [ ] **Step 3: Implement one adapter and migrate Google OAuth**

Port the reviewed open/save implementation from branch `codex/desktop-parity-0.1.8-web`, then add strict runtime-info parsing. An absent bridge returns `browser`; a bridge that rejects only the runtime-info command returns `legacy-unknown`; malformed successful data throws `DesktopRuntimeContractError` rather than being treated as current.

Use this exact web requirement contract and import it from the adapter so CI and runtime code share one source:

```json
{
  "schemaVersion": 1,
  "minimumProtocolVersion": 2,
  "capabilities": [
    "desktop.begin_google_oauth",
    "desktop.open_external_url",
    "desktop.save_file.v1"
  ]
}
```

`desktopGoogleOAuth.ts` imports `getDesktopBridge` and no longer declares its own global `Window.zero` type.

- [ ] **Step 4: Run adapter tests and typecheck**

Run:

```bash
npx jest --runInBand tests/unit/desktop-runtime.test.ts tests/unit/auth/desktop-google-oauth.test.ts
npm run typecheck
```

Expected: both suites and typecheck pass.

- [ ] **Step 5: Commit the web adapter**

```bash
git add config/desktop-required-capabilities.json src/lib/desktopRuntime.ts src/lib/desktopGoogleOAuth.ts tests/unit/desktop-runtime.test.ts tests/unit/auth/desktop-google-oauth.test.ts
git commit -m "feat: centralize desktop runtime access"
```

### Task 3: Route external navigation and downloads through the adapter

**Files:**
- Modify in `keco-studio`: `src/components/billing/BillingPlansPage.tsx`
- Modify in `keco-studio`: `src/components/media/MediaFileUpload.tsx`
- Modify in `keco-studio`: `src/components/documents/MdxDocumentEditor.tsx`
- Modify in `keco-studio`: `src/components/documents/DocumentEditor.tsx`
- Modify in `keco-studio`: `src/components/libraries/LibraryHeader.tsx`
- Modify in `keco-studio`: `src/components/admin/GameAssetsPage.tsx`
- Modify in `keco-studio`: `src/components/agent/AssistantMarkdown.tsx`
- Modify in `keco-studio`: `src/components/agent/ChatMessage.tsx`
- Modify in `keco-studio`: `src/components/agent/MapToolResultCard.tsx`
- Modify in `keco-studio`: `src/features/create-map/components/MapChatPanel.tsx`
- Create in `keco-studio`: `tests/unit/desktop-runtime-call-sites.test.ts`
- Modify in `keco-studio`: `tests/unit/media-file-upload-ui.test.ts`
- Modify in `keco-studio`: `tests/unit/media-file-delete.test.tsx`
- Modify in `keco-studio`: `tests/unit/media-file-preview-modal.test.tsx`
- Modify in `keco-studio`: `tests/unit/documents/document-editor-export.test.tsx`
- Modify in `keco-studio`: `tests/unit/documents/document-editor-media-link-controls.test.ts`
- Modify in `keco-studio`: `tests/unit/libraries/library-header-history.test.tsx`
- Modify in `keco-studio`: `tests/unit/admin-assets-page-upload-actions.test.tsx`
- Modify in `keco-studio`: `tests/unit/admin-assets-gallery-zoom.test.ts`
- Modify in `keco-studio`: `tests/unit/agent/assistant-markdown.test.tsx`
- Modify in `keco-studio`: `tests/unit/agent/assistant-message.test.tsx`
- Modify in `keco-studio`: `tests/unit/agent/document-confirmation-ui.test.tsx`
- Modify in `keco-studio`: `tests/unit/agent/map-tool-result-card.test.tsx`
- Modify in `keco-studio`: `tests/unit/create-map/map-chat-panel.test.tsx`

**Interfaces:**
- Consumes: `openExternalUrl`, `saveBlob`, `saveUrl`, and `isInAppUrl` from Task 2.
- Produces: no direct popup, imperative anchor download, or raw bridge calls outside `desktopRuntime.ts` and the runtime-info bootstrap.

- [ ] **Step 1: Add the production-source regression scan**

Recursively scan `src/**/*.{ts,tsx}` and report every direct `window.open`, `.download =`, `<a download>`, object-URL click download, unmanaged `target="_blank"`, and `window.zero` usage outside the adapter.

```ts
expect(violations).toEqual([]);
```

- [ ] **Step 2: Run the scan and record the current violations**

Run:

```bash
npx jest --runInBand tests/unit/desktop-runtime-call-sites.test.ts
```

Expected: FAIL with the current billing, media, document, library, agent, game-asset, and map call sites.

- [ ] **Step 3: Migrate each call site with user-visible errors**

Use `purpose: 'payment' | 'support' | 'content'` for external links. Preserve same-origin Next.js navigation. Use `saveBlob` for generated documents/tables and `saveUrl` for authenticated URL downloads. Cancellation is not an error; adapter failures render the existing toast or local error surface.

- [ ] **Step 4: Run focused and regression tests**

Run the call-site scan and the exact focused regression set:

```bash
npx jest --runInBand \
  tests/unit/desktop-runtime-call-sites.test.ts \
  tests/unit/media-file-upload-ui.test.ts \
  tests/unit/media-file-delete.test.tsx \
  tests/unit/media-file-preview-modal.test.tsx \
  tests/unit/documents/document-editor-export.test.tsx \
  tests/unit/documents/document-editor-media-link-controls.test.ts \
  tests/unit/libraries/library-header-history.test.tsx \
  tests/unit/admin-assets-page-upload-actions.test.tsx \
  tests/unit/admin-assets-gallery-zoom.test.ts \
  tests/unit/agent/assistant-markdown.test.tsx \
  tests/unit/agent/assistant-message.test.tsx \
  tests/unit/agent/document-confirmation-ui.test.tsx \
  tests/unit/agent/map-tool-result-card.test.tsx \
  tests/unit/create-map/map-chat-panel.test.tsx
npm run typecheck
```

Expected: no scan violations and no focused regression failures.

- [ ] **Step 5: Commit the call-site migration**

```bash
git add \
  src/components/billing/BillingPlansPage.tsx \
  src/components/media/MediaFileUpload.tsx \
  src/components/documents/MdxDocumentEditor.tsx \
  src/components/documents/DocumentEditor.tsx \
  src/components/libraries/LibraryHeader.tsx \
  src/components/admin/GameAssetsPage.tsx \
  src/components/agent/AssistantMarkdown.tsx \
  src/components/agent/ChatMessage.tsx \
  src/components/agent/MapToolResultCard.tsx \
  src/features/create-map/components/MapChatPanel.tsx \
  tests/unit/desktop-runtime-call-sites.test.ts \
  tests/unit/media-file-upload-ui.test.ts \
  tests/unit/media-file-delete.test.tsx \
  tests/unit/media-file-preview-modal.test.tsx \
  tests/unit/documents/document-editor-export.test.tsx \
  tests/unit/documents/document-editor-media-link-controls.test.ts \
  tests/unit/libraries/library-header-history.test.tsx \
  tests/unit/admin-assets-page-upload-actions.test.tsx \
  tests/unit/admin-assets-gallery-zoom.test.ts \
  tests/unit/agent/assistant-markdown.test.tsx \
  tests/unit/agent/assistant-message.test.tsx \
  tests/unit/agent/document-confirmation-ui.test.tsx \
  tests/unit/agent/map-tool-result-card.test.tsx \
  tests/unit/create-map/map-chat-panel.test.tsx
git commit -m "refactor: route desktop-sensitive browser actions"
```

### Task 4: Validate the published desktop update manifest

**Files:**
- Create in `keco-studio`: `config/desktop-update-policy.json`
- Create in `keco-studio`: `src/lib/desktopUpdateManifest.ts`
- Create in `keco-studio`: `src/app/api/desktop/version/route.ts`
- Create in `keco-studio`: `src/app/api/desktop/version/route.test.ts`

**Interfaces:**
- Produces: `GET /api/desktop/version`.
- Produces: `parseDesktopReleaseManifest(value: unknown): DesktopReleaseManifest`.
- Produces: `compareProductVersions(left, right): -1 | 0 | 1` with strict `major.minor.patch` values.
- Produces response: `{ latestVersion, minimumDesktopVersion, forceUpdate, desktopProtocolVersion, releaseUrl, webCommit }` with strings validated before serialization.
- Consumes: latest published `desktop-release.json` from `Keco-Studio/keco-desktop`.

- [ ] **Step 1: Write failing route and SemVer tests**

Cover exact comparison (`0.5.9 < 0.5.10`), malformed versions, draft or mismatched repository URLs, missing assets, GitHub failures, `requireLatest: false`, and resolution of `requireLatest: true` to `latestVersion`.

The reviewed source policy starts as:

```json
{
  "schemaVersion": 1,
  "minimumDesktopVersion": "0.5.0",
  "requireLatest": false
}
```

- [ ] **Step 2: Run the route test and confirm missing implementation**

Run:

```bash
npx jest --runInBand src/app/api/desktop/version/route.test.ts
```

Expected: FAIL because the parser and route do not exist.

- [ ] **Step 3: Implement server-only GitHub release retrieval**

Fetch the latest published release metadata server-side, locate exactly one `desktop-release.json`, fetch it, validate it with Zod, restrict `releaseUrl` to `https://github.com/Keco-Studio/keco-desktop/releases/tag/`, and return `Cache-Control: public, max-age=60, stale-while-revalidate=300`.

Return status `503` with `{ "error": "desktop_update_unavailable" }` when retrieval or validation fails. Never return a token or GitHub response body.

- [ ] **Step 4: Run route tests and API typecheck**

Run:

```bash
npx jest --runInBand src/app/api/desktop/version/route.test.ts
npm run typecheck:api
```

Expected: tests and API typecheck pass.

- [ ] **Step 5: Commit the update endpoint**

```bash
git add config/desktop-update-policy.json src/lib/desktopUpdateManifest.ts src/app/api/desktop/version/route.ts src/app/api/desktop/version/route.test.ts
git commit -m "feat: expose validated desktop update metadata"
```

### Task 5: Render optional and required update states globally

**Files:**
- Create in `keco-studio`: `src/components/desktop/DesktopUpdateGate.tsx`
- Create in `keco-studio`: `src/components/desktop/DesktopUpdateGate.module.css`
- Create in `keco-studio`: `tests/unit/desktop-update-gate.test.tsx`
- Modify in `keco-studio`: `src/app/layout.tsx`

**Interfaces:**
- Consumes: `getDesktopRuntimeInfo`, `openExternalUrl`, and `/api/desktop/version`.
- Produces: optional banner, blocking update screen, and legacy copyable URL fallback.
- Stores dismissed optional version under `keco-desktop-update-dismissed-version`.

- [ ] **Step 1: Write component tests for the decision matrix**

Test browser mode renders nothing; current desktop renders nothing; outdated supported desktop renders a dismissible banner; below-minimum desktop renders a blocking dialog; `legacy-unknown` is optional normally and blocking when `forceUpdate` is true; update-service failure does not claim current status; and legacy copy action writes the exact official URL.

- [ ] **Step 2: Run the component test and confirm the component is missing**

Run:

```bash
npx jest --runInBand tests/unit/desktop-update-gate.test.tsx
```

Expected: FAIL because `DesktopUpdateGate` does not exist.

- [ ] **Step 3: Implement and mount the gate**

Mount `<DesktopUpdateGate />` beside `DesktopModeMarker` inside the existing root `Suspense`. Use `role="status"` for the optional banner and `role="dialog" aria-modal="true"` for the required screen. New clients open the official release through the native external-link capability; legacy clients receive both a copy button and selectable plain URL.

- [ ] **Step 4: Run component, desktop-mode, and type tests**

Run:

```bash
npx jest --runInBand tests/unit/desktop-update-gate.test.tsx tests/unit/auth/desktop-mode.test.ts tests/unit/auth/desktop-ownership.test.ts
npm run typecheck
```

Expected: all tests and typecheck pass.

- [ ] **Step 5: Commit the update UI**

```bash
git add src/app/layout.tsx src/components/desktop/DesktopUpdateGate.tsx src/components/desktop/DesktopUpdateGate.module.css tests/unit/desktop-update-gate.test.tsx
git commit -m "feat: notify desktop users about updates"
```

### Task 6: Enforce the cross-repository protocol contract in CI

**Files:**
- Create in `keco-studio`: `scripts/check-desktop-protocol-contract.mjs`
- Create in `keco-studio`: `tests/unit/desktop-protocol-contract.test.ts`
- Create in `keco-studio`: `tests/fixtures/desktop-protocol/compatible.json`
- Create in `keco-studio`: `tests/fixtures/desktop-protocol/missing-capability.json`
- Create in `keco-studio`: `tests/fixtures/desktop-protocol/malformed.json`
- Create in `keco-studio`: `tests/fixtures/desktop-protocol/older-protocol.json`
- Modify in `keco-studio`: `.github/workflows/ci.yml`
- Modify in `keco-studio`: `tests/unit/ci-workflow.test.ts`
- Modify in `keco-studio`: `docs/desktop.md`
- Modify in `keco-desktop`: `docs/release.md`

**Interfaces:**
- Consumes: a checked-out `keco-desktop/main/desktop-protocol.json` path.
- Produces: exit `0` only when every web-required capability exists and the protocol version is supported.

- [ ] **Step 1: Write script and workflow static tests first**

Use the four exact fixture paths listed above. The compatible fixture copies the Task 1 contract; the missing-capability fixture omits `desktop.save_file.v1`; the malformed fixture sets `protocolVersion` to a string; and the older-protocol fixture sets it to `1`. Assert exit `0` only for `compatible.json`, and assert the other results name the failing field or exact missing capability. Assert CI creates a GitHub App token, checks out `Keco-Studio/keco-desktop` to `.ci/keco-desktop`, and runs:

```bash
node scripts/check-desktop-protocol-contract.mjs .ci/keco-desktop/desktop-protocol.json
```

- [ ] **Step 2: Run tests and confirm CI lacks the gate**

Run:

```bash
npx jest --runInBand tests/unit/desktop-protocol-contract.test.ts tests/unit/ci-workflow.test.ts
```

Expected: FAIL on the missing script and workflow step.

- [ ] **Step 3: Implement the checker and CI checkout**

Generate a GitHub App token using repository variables `KECO_RELEASE_APP_ID` and secret `KECO_RELEASE_APP_PRIVATE_KEY`, scoped read-only to `keco-desktop`. The checker reads `config/desktop-required-capabilities.json`, reads the desktop contract from its command-line path, and prints exact missing names without printing credentials.

- [ ] **Step 4: Run complete compatibility verification**

Run in `keco-studio`:

```bash
npx jest --runInBand tests/unit/desktop-protocol-contract.test.ts tests/unit/ci-workflow.test.ts tests/unit/desktop-runtime.test.ts tests/unit/desktop-runtime-call-sites.test.ts tests/unit/desktop-update-gate.test.tsx src/app/api/desktop/version/route.test.ts
npm run typecheck
npm run typecheck:api
```

Run in `keco-desktop`:

```bash
npm run check
zig build test
```

Expected: every command passes.

- [ ] **Step 5: Commit CI and documentation in each repository**

```bash
# keco-studio
git add .github/workflows/ci.yml config/desktop-required-capabilities.json docs/desktop.md scripts/check-desktop-protocol-contract.mjs \
  tests/fixtures/desktop-protocol/compatible.json \
  tests/fixtures/desktop-protocol/missing-capability.json \
  tests/fixtures/desktop-protocol/malformed.json \
  tests/fixtures/desktop-protocol/older-protocol.json \
  tests/unit/desktop-protocol-contract.test.ts tests/unit/ci-workflow.test.ts
git commit -m "ci: enforce desktop protocol compatibility"

# keco-desktop
git add docs/release.md
git commit -m "docs: define desktop protocol compatibility"
```
