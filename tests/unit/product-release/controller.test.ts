import { runStableProductRelease, type ProductReleaseConfig, type StableReleaseControllerDependencies } from '../../../scripts/product-release/controller';
import type {
  DesktopMainIdentity,
  DesktopReleaseMetadata,
  StableReleasePlatform,
  WorkflowDispatch,
  WorkflowInputs,
  WorkflowRun,
} from '../../../scripts/product-release/githubPlatform';
import { parseProductReleaseManifest, type ProductReleaseManifest } from '../../../scripts/product-release/model';

const config: ProductReleaseConfig = {
  schemaVersion: 1,
  desktopRepository: 'Keco-Studio/keco-desktop',
  webRepository: 'Keco-Studio/keco-studio',
};
const webCommit = '1111111111111111111111111111111111111111';
const desktopCommit = '2222222222222222222222222222222222222222';
const releaseId = '4e6908de-0e2b-48d8-a98c-7c5183807b9a';

function manifest(status: ProductReleaseManifest['status'] = 'reserved') {
  return parseProductReleaseManifest({
    schemaVersion: 1,
    status,
    productVersion: '0.5.1',
    releaseId,
    webCommit,
    desktopCommit,
    desktopProtocolVersion: 2,
    createdAt: '2026-12-10T00:00:00.000Z',
    publishedAt: status === 'published' ? '2026-12-10T01:00:00.000Z' : null,
  });
}

function harness(options: { draft?: boolean; prerelease?: boolean; previousVersion?: string | null } = {}) {
  const events: string[] = [];
  const state: { manifest: ProductReleaseManifest | null; failPackaging: boolean } = { manifest: null, failPackaging: false };
  const platform: StableReleasePlatform = {
    async readStudioRelease(_repository, tag) {
      events.push(`studio:${tag}`);
      return { tag, webCommit, draft: options.draft ?? false, prerelease: options.prerelease ?? false };
    },
    async findPreviousStableVersion() { return options.previousVersion === undefined ? '0.5.0' : options.previousVersion; },
    async findReservation() { return state.manifest; },
    async readDesktopMainIdentity(): Promise<DesktopMainIdentity> {
      events.push('desktop-main');
      return { desktopCommit, desktopProtocolVersion: 2 };
    },
    async putManifest(_repository, next) {
      events.push(`manifest:${next.status}`);
      state.manifest = next;
    },
    async dispatchWorkflow(_repository, workflow, _ref, inputs: WorkflowInputs): Promise<WorkflowDispatch> {
      events.push(`dispatch:${workflow}`);
      events.push(`dry-run:${String(inputs.dry_run)}`);
      return { existingRunIds: [] };
    },
    async waitForWorkflow(_repository, workflow, _releaseId, _dispatch): Promise<WorkflowRun> {
      events.push(`wait:${workflow}`);
      if (state.failPackaging) throw new Error('desktop build failed');
      return { databaseId: 1, displayTitle: releaseId, status: 'completed', conclusion: 'success', url: 'https://github.test/run/1' };
    },
    async readDesktopDraft(_repository, identity): Promise<DesktopReleaseMetadata> {
      events.push('verify-draft');
      return {
        schemaVersion: 1,
        productVersion: identity.productVersion,
        releaseId: identity.releaseId,
        webCommit: identity.webCommit,
        desktopCommit: identity.desktopCommit,
        desktopProtocolVersion: identity.desktopProtocolVersion,
        releaseUrl: `https://github.com/Keco-Studio/keco-desktop/releases/tag/v${identity.productVersion}`,
        assets: [],
      };
    },
    async publishRelease(_repository, identity, kind) {
      events.push(`publish:${kind}:v${identity.productVersion}`);
    },
  };
  const dependencies: StableReleaseControllerDependencies = {
    platform,
    repository: {
      async refreshMain() { events.push('refresh-main'); },
      async assertCommitOnMain() { events.push('web-on-main'); },
    },
    config,
    createReleaseId: () => releaseId,
    now: () => '2026-12-10T00:00:00.000Z',
  };
  return { dependencies, events, state };
}

test('creates and publishes a same-version desktop release without deploying the web app', async () => {
  const { dependencies, events } = harness();

  await expect(runStableProductRelease(dependencies, { tag: 'v0.5.1' })).resolves.toEqual({
    productVersion: '0.5.1', webCommit, status: 'published',
  });
  expect(events).toEqual([
    'refresh-main', 'studio:v0.5.1', 'web-on-main', 'desktop-main', 'manifest:reserved',
    'dispatch:release-desktop.yml', 'dry-run:false', 'wait:release-desktop.yml', 'verify-draft',
    'manifest:desktop_ready', 'publish:desktop:v0.5.1', 'manifest:published',
  ]);
});

test('retries a reserved release with the original desktop commit after desktop main advances', async () => {
  const { dependencies, events, state } = harness();
  state.manifest = manifest('desktop_ready');

  await runStableProductRelease(dependencies, { tag: 'v0.5.1' });

  expect(events).not.toContain('desktop-main');
  expect(events).not.toContain('dispatch:release-desktop.yml');
  expect(events).toContain('publish:desktop:v0.5.1');
  expect(state.manifest).toMatchObject({ desktopCommit, desktopProtocolVersion: 2, status: 'published' });
});

test('persists a failed reservation and retries it without changing its identity', async () => {
  const { dependencies, events, state } = harness();
  state.failPackaging = true;

  await expect(runStableProductRelease(dependencies, { tag: 'v0.5.1' })).rejects.toThrow('desktop build failed');
  expect(state.manifest).toMatchObject({ status: 'failed', productVersion: '0.5.1', releaseId, desktopCommit });

  state.failPackaging = false;
  await runStableProductRelease(dependencies, { tag: 'v0.5.1' });

  expect(events.filter(event => event === 'desktop-main')).toHaveLength(1);
  expect(state.manifest).toMatchObject({ status: 'published', productVersion: '0.5.1', releaseId, desktopCommit });
});

test.each([
  ['draft', { draft: true }],
  ['prerelease', { prerelease: true }],
])('rejects a Studio %s before reserving a desktop build', async (_label, options) => {
  const { dependencies, events } = harness(options);

  await expect(runStableProductRelease(dependencies, { tag: 'v0.5.1' })).rejects.toThrow('published stable release');
  expect(events).not.toContain('desktop-main');
  expect(events.some(event => event.startsWith('manifest:'))).toBe(false);
});

test('rejects a stable tag that does not advance the latest release version', async () => {
  const { dependencies, events } = harness();

  await expect(runStableProductRelease(dependencies, { tag: 'v0.5.0' })).rejects.toThrow('must advance');
  expect(events).not.toContain('desktop-main');
});

test('allows the one-time v0.5.0 bootstrap and rejects a bootstrap for any other tag', async () => {
  const first = harness();
  await expect(runStableProductRelease(first.dependencies, { tag: 'v0.5.0', bootstrap: true, dryRun: true })).resolves.toMatchObject({
    productVersion: '0.5.0', status: 'reserved',
  });
  expect(first.events).not.toContain('manifest:reserved');

  const second = harness();
  await expect(runStableProductRelease(second.dependencies, { tag: 'v0.5.1', bootstrap: true })).rejects.toThrow('only accepts v0.5.0');
  expect(second.events).not.toContain('desktop-main');

  const third = harness();
  third.state.manifest = manifest('desktop_ready');
  await expect(runStableProductRelease(third.dependencies, { tag: 'v0.5.1', bootstrap: true })).rejects.toThrow('only accepts v0.5.0');
  expect(third.events).not.toContain('publish:desktop:v0.5.1');
});

test('dry-run builds and verifies desktop artifacts without reserving or publishing a release', async () => {
  const { dependencies, events, state } = harness();

  await expect(runStableProductRelease(dependencies, { tag: 'v0.5.1', dryRun: true })).resolves.toEqual({
    productVersion: '0.5.1', webCommit, status: 'reserved',
  });
  expect(events).toContain('dispatch:release-desktop.yml');
  expect(events).toContain('dry-run:true');
  expect(events).toContain('wait:release-desktop.yml');
  expect(events.some(event => event.startsWith('manifest:'))).toBe(false);
  expect(events.some(event => event.startsWith('publish:'))).toBe(false);
  expect(state.manifest).toBeNull();
});
