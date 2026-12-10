import type { CommandOptions, CommandResult, CommandRunner } from '../../../scripts/product-release/commandRunner';
import {
  auditUnifiedReleaseHistory,
  planFixtureReleases,
  runReleaseCatchUp,
  type ProductReleaseControllerDependencies,
} from '../../../scripts/product-release/controller';
import { GitReleaseRepository } from '../../../scripts/product-release/gitRepository';
import type {
  DesktopMainIdentity,
  DesktopReleaseMetadata,
  ReleasePlatform,
  WorkflowInputs,
  WorkflowDispatch,
  WorkflowRun,
} from '../../../scripts/product-release/githubPlatform';
import { ReleaseControllerLeaseExpiredError } from '../../../scripts/product-release/githubPlatform';
import { parseProductReleaseManifest, type ProductReleaseManifest } from '../../../scripts/product-release/model';

const config = {
  schemaVersion: 1 as const,
  initialBaselineVersion: '0.5.0',
  initialBaselineTag: 'v0.5.0',
  desktopRepository: 'Keco-Studio/keco-desktop',
  webRepository: 'Keco-Studio/keco-studio',
};
const commits = {
  baseline: '0000000000000000000000000000000000000000',
  first: '1111111111111111111111111111111111111111',
  second: '2222222222222222222222222222222222222222',
  third: '3333333333333333333333333333333333333333',
  fourth: '4444444444444444444444444444444444444444',
  desktop: 'dddddddddddddddddddddddddddddddddddddddd',
};

function release(productVersion: string, webCommit: string, status: ProductReleaseManifest['status'] = 'published') {
  return parseProductReleaseManifest({
    schemaVersion: 1,
    status,
    productVersion,
    releaseId: `${productVersion === '0.5.1' ? '1' : productVersion === '0.5.2' ? '2' : '3'}0000000-0000-4000-8000-000000000000`,
    webCommit,
    desktopCommit: commits.desktop,
    desktopProtocolVersion: 2,
    createdAt: '2026-12-08T00:00:00.000Z',
    publishedAt: status === 'published' ? '2026-12-08T01:00:00.000Z' : null,
  });
}

class FakeRepository {
  readonly events: string[] = [];
  constructor(private readonly queues: string[][], private readonly baselineCommit = commits.baseline) {}
  async refreshMain() { this.events.push('refresh'); }
  async resolveRef(ref: string) { this.events.push(`resolve:${ref}`); return this.baselineCommit; }
  async readMainHead() { return commits.first; }
  async findFirstControllerCommitAfter(commit: string) {
    this.events.push(`find controller:${commit}`);
    return commits.first;
  }
  async listFirstParentCommitsAfter(commit: string) {
    this.events.push(`list:${commit}`);
    return this.queues.shift() ?? [];
  }
}

class FakePlatform implements ReleasePlatform {
  readonly events: string[] = [];
  readonly dispatches: Array<{ repository: string; workflow: string; ref: string; inputs: WorkflowInputs }> = [];
  readonly reservations = new Map<string, ProductReleaseManifest>();
  latest: ProductReleaseManifest | null = null;
  failWorkflow: string | null = null;
  leaseExpiredWorkflow: string | null = null;
  failPublicationRepository: string | null = null;
  desktopIdentity: DesktopMainIdentity = { desktopCommit: commits.desktop, desktopProtocolVersion: 2 };

  async listUnifiedReleases() {
    const records = new Map<string, { manifest: ProductReleaseManifest; published: boolean }>();
    if (this.latest) records.set(this.latest.webCommit, { manifest: this.latest, published: true });
    for (const manifest of this.reservations.values()) {
      records.set(manifest.webCommit, { manifest, published: false });
    }
    return [...records.values()];
  }
  async findLatestPublished() { return this.latest; }
  async findUnfinishedReservation() {
    const unfinished = [...this.reservations.values()].filter(value => value.status !== 'published');
    if (unfinished.length > 1) throw new Error('multiple unfinished reservations');
    return unfinished[0] ?? null;
  }
  async findReservation(_repository: string, webCommit: string) { return this.reservations.get(webCommit) ?? null; }
  async readDesktopMainIdentity() { this.events.push('read desktop identity'); return this.desktopIdentity; }
  async reserveStudioRelease(_repository: string, manifest: ProductReleaseManifest) {
    this.events.push('reserve');
    this.reservations.set(manifest.webCommit, manifest);
  }
  async putManifest(_repository: string, manifest: ProductReleaseManifest) {
    this.events.push(`manifest:${manifest.status}`);
    this.reservations.set(manifest.webCommit, manifest);
  }
  async dispatchWorkflow(repository: string, workflow: string, ref: string, inputs: WorkflowInputs) {
    this.events.push(`dispatch:${workflow}`);
    this.dispatches.push({ repository, workflow, ref, inputs });
    return { existingRunIds: [] };
  }
  async waitForWorkflow(_repository: string, workflow: string, releaseId: string, _dispatch: WorkflowDispatch): Promise<WorkflowRun> {
    this.events.push(`wait:${workflow}`);
    if (workflow === this.leaseExpiredWorkflow) throw new ReleaseControllerLeaseExpiredError(workflow, releaseId);
    if (workflow === this.failWorkflow) throw new Error(`${workflow} failed`);
    return { databaseId: 1, displayTitle: releaseId, status: 'completed', conclusion: 'success', url: 'https://run/1' };
  }
  async waitForCommitWorkflow(_repository: string, workflow: string, commit: string) {
    this.events.push(`wait commit:${workflow}:${commit}`);
    return { databaseId: 9, headSha: commit, status: 'completed', conclusion: 'success', url: 'https://run/9' };
  }
  async readDesktopDraft(_repository: string, manifest: ProductReleaseManifest): Promise<DesktopReleaseMetadata> {
    this.events.push('verify desktop draft');
    return {
      schemaVersion: 1, productVersion: manifest.productVersion, releaseId: manifest.releaseId,
      webCommit: manifest.webCommit, desktopCommit: manifest.desktopCommit,
      desktopProtocolVersion: manifest.desktopProtocolVersion,
      releaseUrl: `https://github.com/Keco-Studio/keco-desktop/releases/tag/v${manifest.productVersion}`,
      assets: [],
    };
  }
  async publishRelease(repository: string, manifest: ProductReleaseManifest, _kind: 'desktop' | 'studio') {
    this.events.push(`publish:${repository}:${manifest.productVersion}`);
    if (repository === this.failPublicationRepository) throw new Error(`publish failed: ${repository}`);
  }
}

function dependencies(platform: FakePlatform, repository: FakeRepository): ProductReleaseControllerDependencies {
  let sequence = 0;
  return {
    platform,
    repository,
    config,
    createReleaseId: () => `${++sequence}0000000-0000-4000-8000-000000000000`,
    now: () => '2026-12-08T00:00:00.000Z',
  };
}

test('bootstraps only the controller-capable main commit as v0.5.1', async () => {
  const platform = new FakePlatform();
  const repository = new FakeRepository([[]]);

  const summaries = await runReleaseCatchUp(dependencies(platform, repository), {
    mode: 'release',
    bootstrapCommit: commits.first,
  });

  expect(summaries).toEqual([{ productVersion: '0.5.1', webCommit: commits.first, status: 'published' }]);
  expect(platform.events).toEqual([
    `wait commit:ci.yml:${commits.first}`, 'read desktop identity', 'reserve', 'manifest:reserved',
    'dispatch:release-desktop.yml', 'wait:release-desktop.yml', 'verify desktop draft', 'manifest:desktop_ready',
    'dispatch:deploy-production.yml', 'wait:deploy-production.yml', 'manifest:web_deployed',
    'manifest:published', `publish:${config.desktopRepository}:0.5.1`, `publish:${config.webRepository}:0.5.1`,
  ]);
  expect(repository.events).toEqual([
    'resolve:v0.5.0', 'refresh', `find controller:${commits.baseline}`, `list:${commits.first}`,
    'refresh', `list:${commits.first}`,
  ]);
  expect(platform.dispatches.map(({ workflow, ref }) => [workflow, ref])).toEqual([
    ['release-desktop.yml', 'main'],
    ['deploy-production.yml', 'main'],
  ]);
  expect(platform.dispatches.find(({ workflow }) => workflow === 'deploy-production.yml')?.inputs).toMatchObject({
    desktop_commit: commits.desktop,
  });
});

test('resumes the original v0.5.1 reservation when a newer main push starts the worker', async () => {
  const platform = new FakePlatform();
  const reserved = release('0.5.1', commits.first, 'desktop_ready');
  platform.reservations.set(commits.first, reserved);
  const repository = new FakeRepository([[]]);

  const summaries = await runReleaseCatchUp(dependencies(platform, repository), {
    mode: 'release', bootstrapCommit: commits.second,
  });

  expect(summaries).toEqual([{ productVersion: '0.5.1', webCommit: commits.first, status: 'published' }]);
  expect(platform.events).not.toContain('read desktop identity');
  expect(repository.events).toContain(`find controller:${commits.baseline}`);
});

test('releases queued first-parent commits oldest first and refreshes after each release', async () => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  const repository = new FakeRepository([
    [commits.second, commits.third],
    [commits.third, commits.fourth],
    [commits.fourth],
    [],
  ]);

  const summaries = await runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' });

  expect(summaries.map(({ productVersion, webCommit }) => [productVersion, webCommit])).toEqual([
    ['0.5.2', commits.second], ['0.5.3', commits.third], ['0.5.4', commits.fourth],
  ]);
  expect(repository.events.filter(event => event === 'refresh')).toHaveLength(4);
});

test('reuses a failed reservation identity and blocks newer commits when retry fails', async () => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  const failed = release('0.5.2', commits.second, 'failed');
  platform.reservations.set(commits.second, failed);
  platform.failWorkflow = 'release-desktop.yml';
  const repository = new FakeRepository([[commits.second, commits.third]]);

  await expect(runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' })).rejects.toThrow('release-desktop.yml failed');

  expect(platform.events).not.toContain('read desktop identity');
  expect(platform.reservations.get(commits.second)).toMatchObject({
    status: 'failed', productVersion: '0.5.2', releaseId: failed.releaseId,
  });
  expect(platform.reservations.has(commits.third)).toBe(false);
});

test('resumes desktop_ready without rebuilding desktop artifacts', async () => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  platform.reservations.set(commits.second, release('0.5.2', commits.second, 'desktop_ready'));
  const repository = new FakeRepository([[commits.second], []]);

  await runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' });

  expect(platform.events).toContain('manifest:desktop_ready');
  expect(platform.events.indexOf('manifest:desktop_ready')).toBeLessThan(platform.events.indexOf('dispatch:deploy-production.yml'));
  expect(platform.events).not.toContain('dispatch:release-desktop.yml');
  expect(platform.events).toContain('dispatch:deploy-production.yml');
});

test('history audit rejects skipped product versions before reserving another release', () => {
  expect(() => auditUnifiedReleaseHistory([
    { manifest: release('0.5.1', commits.first), published: true },
    { manifest: release('0.5.3', commits.second), published: true },
  ], config.initialBaselineVersion, [commits.first, commits.second])).toThrow(/expected 0\.5\.2/i);
});

test('history audit rejects a unified release assigned to the wrong first-parent commit', () => {
  expect(() => auditUnifiedReleaseHistory([
    { manifest: release('0.5.1', commits.first), published: true },
    { manifest: release('0.5.2', commits.third), published: false },
  ], config.initialBaselineVersion, [commits.first, commits.second, commits.third])).toThrow(/first-parent/i);
});

test('repairs the manifest asset when the release body reached published first', async () => {
  const platform = new FakePlatform();
  platform.reservations.set(commits.first, release('0.5.1', commits.first, 'published'));
  const repository = new FakeRepository([[]]);

  await runReleaseCatchUp(dependencies(platform, repository), {
    mode: 'release', bootstrapCommit: commits.first,
  });

  expect(platform.events).toContain('manifest:published');
  expect(platform.events).not.toContain('dispatch:release-desktop.yml');
  expect(platform.events).not.toContain('dispatch:deploy-production.yml');
});

test('persists failed state and stops when production verification fails', async () => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  platform.failWorkflow = 'deploy-production.yml';
  const repository = new FakeRepository([[commits.second, commits.third]]);

  await expect(runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' })).rejects.toThrow('deploy-production.yml failed');
  expect(platform.reservations.get(commits.second)?.status).toBe('failed');
  expect(platform.reservations.has(commits.third)).toBe(false);
});

test.each([
  { status: 'reserved' as const, workflow: 'release-desktop.yml' },
  { status: 'desktop_ready' as const, workflow: 'deploy-production.yml' },
])('preserves $status when the controller lease expires during $workflow', async ({ status, workflow }) => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  platform.reservations.set(commits.second, release('0.5.2', commits.second, status));
  platform.leaseExpiredWorkflow = workflow;
  const repository = new FakeRepository([[commits.second]]);

  await expect(runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' }))
    .rejects.toBeInstanceOf(ReleaseControllerLeaseExpiredError);

  expect(platform.reservations.get(commits.second)?.status).toBe(status);
  expect(platform.events).not.toContain('manifest:failed');
});

test('preserves web_deployed state when publication is interrupted so retry does not rebuild', async () => {
  const platform = new FakePlatform();
  platform.latest = release('0.5.1', commits.first);
  platform.reservations.set(commits.second, release('0.5.2', commits.second, 'web_deployed'));
  platform.failPublicationRepository = config.desktopRepository;
  const repository = new FakeRepository([[commits.second]]);

  await expect(runReleaseCatchUp(dependencies(platform, repository), { mode: 'release' })).rejects.toThrow('publish failed');

  expect(platform.reservations.get(commits.second)?.status).toBe('published');
  expect(platform.events).not.toContain('dispatch:release-desktop.yml');
  expect(platform.events).not.toContain('dispatch:deploy-production.yml');
});

test('dry-run dispatches only non-publishing workflows', async () => {
  const platform = new FakePlatform();
  const repository = new FakeRepository([]);

  const summaries = await runReleaseCatchUp(dependencies(platform, repository), {
    mode: 'dry-run', bootstrapCommit: commits.first, workflowRef: 'codex/unified-release-controller',
  });

  expect(summaries).toEqual([{ productVersion: '0.5.1', webCommit: commits.first, status: 'web_deployed' }]);
  expect(platform.events).toEqual([
    'read desktop identity',
    'dispatch:release-desktop.yml', 'wait:release-desktop.yml',
    'dispatch:deploy-production.yml', 'wait:deploy-production.yml',
  ]);
  expect(platform.dispatches.map(({ workflow, ref }) => [workflow, ref])).toEqual([
    ['release-desktop.yml', 'main'],
    ['deploy-production.yml', 'codex/unified-release-controller'],
  ]);
});

test('fixture plan maps commits to patch versions without platform or repository calls', () => {
  expect(planFixtureReleases({
    lastPublishedVersion: '0.5.0',
    previousWebCommit: commits.baseline,
    commits: [commits.first, commits.second, commits.third],
  })).toEqual([
    { productVersion: '0.5.1', webCommit: commits.first, previousWebCommit: commits.baseline },
    { productVersion: '0.5.2', webCommit: commits.second, previousWebCommit: commits.first },
    { productVersion: '0.5.3', webCommit: commits.third, previousWebCommit: commits.second },
  ]);
});

test('git repository uses argument-array first-parent commands', async () => {
  const calls: Array<{ command: string; args: string[]; options?: CommandOptions }> = [];
  const runner: CommandRunner = {
    async run(command, args, options): Promise<CommandResult> {
      calls.push({ command, args, options });
      if (args[0] === 'rev-parse') return { stdout: `${commits.baseline}\n`, stderr: '', exitCode: 0 };
      if (args[0] === 'rev-list' && args[1] === '--first-parent' && args[2] === 'origin/main') {
        return { stdout: `${commits.second}\n${commits.first}\n${commits.baseline}\n`, stderr: '', exitCode: 0 };
      }
      if (args[0] === 'rev-list') return { stdout: `${commits.first}\n${commits.second}\n`, stderr: '', exitCode: 0 };
      return { stdout: '', stderr: '', exitCode: 0 };
    },
  };
  const repository = new GitReleaseRepository(runner);

  await repository.refreshMain();
  await expect(repository.resolveRef('v0.5.0')).resolves.toBe(commits.baseline);
  await expect(repository.listFirstParentCommitsAfter(commits.baseline)).resolves.toEqual([commits.first, commits.second]);

  expect(calls).toEqual([
    { command: 'git', args: ['fetch', 'origin', 'main', '--prune'], options: undefined },
    { command: 'git', args: ['rev-parse', 'v0.5.0^{commit}'], options: undefined },
    { command: 'git', args: ['merge-base', '--is-ancestor', commits.baseline, 'origin/main'], options: undefined },
    { command: 'git', args: ['rev-list', '--first-parent', 'origin/main'], options: undefined },
    { command: 'git', args: ['rev-list', '--first-parent', '--reverse', `${commits.baseline}..origin/main`], options: undefined },
  ]);
});

test('git repository rejects a published commit that is not on the main first-parent chain', async () => {
  const runner: CommandRunner = {
    async run(_command, args): Promise<CommandResult> {
      if (args[0] === 'merge-base') return { stdout: '', stderr: '', exitCode: 0 };
      if (args[0] === 'rev-list') return { stdout: `${commits.second}\n${commits.baseline}\n`, stderr: '', exitCode: 0 };
      return { stdout: '', stderr: '', exitCode: 0 };
    },
  };

  await expect(new GitReleaseRepository(runner).listFirstParentCommitsAfter(commits.first)).rejects.toThrow(/first-parent/);
});
