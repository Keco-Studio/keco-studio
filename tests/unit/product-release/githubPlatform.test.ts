import type { CommandOptions, CommandResult, CommandRunner } from '../../../scripts/product-release/commandRunner';
import { ExecFileCommandRunner } from '../../../scripts/product-release/commandRunner';
import {
  GitHubReleasePlatform,
  ReleaseControllerLeaseExpiredError,
} from '../../../scripts/product-release/githubPlatform';
import { parseProductReleaseManifest, type ProductReleaseManifest } from '../../../scripts/product-release/model';

const webRepository = 'Keco-Studio/keco-studio';
const desktopRepository = 'Keco-Studio/keco-desktop';
const webCommit = '1111111111111111111111111111111111111111';
const desktopCommit = '2222222222222222222222222222222222222222';
const releaseId = '4e6908de-0e2b-48d8-a98c-7c5183807b9a';

type RecordedCall = { command: string; args: string[]; options?: CommandOptions };

class RecordingRunner implements CommandRunner {
  readonly calls: RecordedCall[] = [];
  constructor(private readonly results: Array<Partial<CommandResult> | Error>) {}

  async run(command: string, args: string[], options?: CommandOptions): Promise<CommandResult> {
    this.calls.push({ command, args, options });
    const result = this.results.shift();
    if (result instanceof Error) throw result;
    if (!result) throw new Error(`Unexpected command: ${command} ${args.join(' ')}`);
    return { stdout: result.stdout ?? '', stderr: result.stderr ?? '', exitCode: result.exitCode ?? 0 };
  }
}

function manifest(status: ProductReleaseManifest['status'] = 'reserved'): ProductReleaseManifest {
  return parseProductReleaseManifest({
    schemaVersion: 1,
    status,
    productVersion: '0.5.1',
    releaseId,
    webCommit,
    desktopCommit,
    desktopProtocolVersion: 2,
    createdAt: '2026-12-08T00:00:00.000Z',
    publishedAt: status === 'published' ? '2026-12-08T03:00:00.000Z' : null,
  });
}

function releaseList(release: Record<string, unknown>): string {
  return JSON.stringify([[release]]);
}

function githubRelease(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    tag_name: 'v0.5.1',
    target_commitish: webCommit,
    upload_url: 'https://uploads.github.test/repos/Keco-Studio/keco-studio/releases/10/assets{?name,label}',
    draft: true,
    prerelease: false,
    body: JSON.stringify(manifest()),
    assets: [],
    ...overrides,
  };
}

function exactTagRef(repository: string, commit: string) {
  return {
    ref: 'refs/tags/v0.5.1',
    object: {
      type: 'commit',
      sha: commit,
      url: `https://api.github.test/repos/${repository}/git/commits/${commit}`,
    },
  };
}

describe('GitHub release discovery', () => {
  test('reads the published Studio tag commit from its immutable tag reference', async () => {
    const runner = new RecordingRunner([
      { stdout: JSON.stringify(githubRelease({ draft: false })) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).readStudioRelease(webRepository, 'v0.5.1')).resolves.toEqual({
      tag: 'v0.5.1', webCommit, draft: false, prerelease: false,
    });
  });

  test('finds the highest stable release other than the current release tag', async () => {
    const releases = [
      { id: 20, tag_name: 'v0.5.10', draft: false, prerelease: false, assets: [] },
      { id: 19, tag_name: 'v0.5.9', draft: false, prerelease: false, assets: [] },
      { id: 18, tag_name: 'v0.6.0-rc.1', draft: false, prerelease: true, assets: [] },
    ];
    const runner = new RecordingRunner([{ stdout: JSON.stringify([releases]) }]);

    await expect(new GitHubReleasePlatform(runner).findPreviousStableVersion(webRepository, 'v0.5.10')).resolves.toBe('0.5.9');
  });

  test('rejects a published unified release whose real tag resolves to another commit', async () => {
    const published = {
      id: 10,
      tag_name: 'v0.5.1',
      target_commitish: webCommit,
      draft: false,
      prerelease: false,
      assets: [{ id: 101, name: 'product-release.json', url: 'https://api.github.test/assets/101' }],
    };
    const runner = new RecordingRunner([
      { stdout: releaseList(published) },
      { stdout: JSON.stringify(manifest('published')) },
      { stdout: JSON.stringify([exactTagRef(webRepository, desktopCommit)]) },
      { stdout: `${desktopCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findLatestPublished(webRepository)).rejects.toThrow(/tag.*webCommit/i);
  });

  test('rejects a draft reservation when a conflicting real tag already exists', async () => {
    const draft = githubRelease();
    const runner = new RecordingRunner([
      { stdout: releaseList(draft) },
      { stdout: JSON.stringify([exactTagRef(webRepository, desktopCommit)]) },
      { stdout: `${desktopCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findUnfinishedReservation(webRepository)).rejects.toThrow(/tag.*webCommit/i);
  });
  test('finds the highest stable published unified manifest', async () => {
    const first = { id: 10, tag_name: 'v0.5.1', target_commitish: webCommit, draft: false, prerelease: false, assets: [{ id: 101, name: 'product-release.json', url: 'https://api.github.test/assets/101' }] };
    const runner = new RecordingRunner([
      { stdout: releaseList(first) },
      { stdout: JSON.stringify(manifest('published')) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findLatestPublished(webRepository)).resolves.toEqual(manifest('published'));
    expect(runner.calls).toEqual([
      { command: 'gh', args: ['api', '--paginate', '--slurp', `repos/${webRepository}/releases?per_page=100`] },
      { command: 'gh', args: ['api', 'https://api.github.test/assets/101', '-H', 'Accept: application/octet-stream'] },
      { command: 'gh', args: ['api', `repos/${webRepository}/git/matching-refs/tags/v0.5.1`] },
      { command: 'gh', args: ['api', `repos/${webRepository}/commits/v0.5.1`, '--jq', '.sha'] },
    ]);
  });

  test('finds an existing draft reservation by web commit', async () => {
    const draft = { id: 11, tag_name: 'v0.5.1', target_commitish: webCommit, draft: true, prerelease: false, assets: [{ id: 102, name: 'product-release.json', url: 'https://api.github.test/assets/102' }] };
    const runner = new RecordingRunner([
      { stdout: releaseList(draft) },
      { stdout: JSON.stringify(manifest()) },
      { stdout: JSON.stringify([]) },
    ]);

    await expect(new GitHubReleasePlatform(runner).findReservation(webRepository, webCommit)).resolves.toEqual(manifest());
  });

  test('finds a published Studio release with desktop_ready manifest as an unfinished reservation', async () => {
    const release = {
      id: 12,
      tag_name: 'v0.5.1',
      target_commitish: webCommit,
      draft: false,
      prerelease: false,
      body: JSON.stringify(manifest('desktop_ready')),
      assets: [{ id: 103, name: 'product-release.json', url: 'https://api.github.test/assets/103' }],
    };
    const runner = new RecordingRunner([
      { stdout: releaseList(release) },
      { stdout: JSON.stringify(manifest('desktop_ready')) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findUnfinishedReservation(webRepository)).resolves.toEqual(manifest('desktop_ready'));
  });

  test('recovers a reservation from the release body when asset upload was interrupted', async () => {
    const reservation = manifest();
    const draft = {
      id: 13,
      tag_name: 'v0.5.1',
      target_commitish: webCommit,
      draft: true,
      prerelease: false,
      body: JSON.stringify(reservation),
      assets: [],
    };
    const runner = new RecordingRunner([
      { stdout: releaseList(draft) },
      { stdout: JSON.stringify([]) },
    ]);

    await expect(new GitHubReleasePlatform(runner).findReservation(webRepository, webCommit)).resolves.toEqual(reservation);
  });

  test('recovers a published reservation when its manifest asset upload was interrupted', async () => {
    const reservation = manifest();
    const published = githubRelease({
      draft: false,
      body: JSON.stringify(reservation),
      assets: [],
    });
    const runner = new RecordingRunner([
      { stdout: releaseList(published) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findReservation(webRepository, webCommit)).resolves.toEqual(reservation);
  });

  test('uses the manifest asset as canonical when only the draft body status update was interrupted', async () => {
    const body = parseProductReleaseManifest({ ...manifest(), status: 'desktop_ready' });
    const draft = githubRelease({
      body: JSON.stringify(body),
      assets: [{ id: 98, name: 'product-release.json', url: 'https://api.github.test/assets/98' }],
    });
    const runner = new RecordingRunner([
      { stdout: releaseList(draft) },
      { stdout: JSON.stringify(manifest()) },
      { stdout: JSON.stringify([]) },
    ]);

    await expect(new GitHubReleasePlatform(runner).findReservation(webRepository, webCommit)).resolves.toEqual(manifest());
  });

  test.each([
    ['tag', githubRelease({ tag_name: 'v9.9.9' }), /tag/i],
    ['prerelease state', githubRelease({ prerelease: true }), /prerelease/i],
  ])('rejects a unified release with conflicting %s identity', async (_label, release, error) => {
    const runner = new RecordingRunner([{ stdout: releaseList(release) }]);
    await expect(new GitHubReleasePlatform(runner).findUnfinishedReservation(webRepository)).rejects.toThrow(error);
  });

  test('accepts a public Studio release whose desktop manifest remains reserved', async () => {
    const release = githubRelease({
      draft: false,
      assets: [{ id: 99, name: 'product-release.json', url: 'https://api.github.test/assets/99' }],
    });
    const runner = new RecordingRunner([
      { stdout: releaseList(release) },
      { stdout: JSON.stringify(manifest()) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);
    await expect(new GitHubReleasePlatform(runner).findUnfinishedReservation(webRepository)).resolves.toEqual(manifest());
  });

  test('uses the immutable Studio tag commit instead of GitHub target_commitish metadata', async () => {
    const release = githubRelease({
      target_commitish: 'main',
      draft: false,
      assets: [{ id: 100, name: 'product-release.json', url: 'https://api.github.test/assets/100' }],
    });
    const runner = new RecordingRunner([
      { stdout: releaseList(release) },
      { stdout: JSON.stringify(manifest()) },
      { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
      { stdout: `${webCommit}\n` },
    ]);

    await expect(new GitHubReleasePlatform(runner).findReservation(webRepository, webCommit)).resolves.toEqual(manifest());
  });

  test('rejects a public unified release whose durable manifest asset is missing', async () => {
    const published = manifest('published');
    const release = githubRelease({ draft: false, body: JSON.stringify(published), assets: [] });
    const runner = new RecordingRunner([{ stdout: releaseList(release) }]);
    await expect(new GitHubReleasePlatform(runner).findLatestPublished(webRepository)).rejects.toThrow(/asset/i);
  });

  test('rejects duplicate product versions and release IDs across unified records', async () => {
    const duplicate = parseProductReleaseManifest({ ...manifest(), webCommit: desktopCommit });
    const releases = [[githubRelease(), githubRelease({ id: 11, target_commitish: desktopCommit, body: JSON.stringify(duplicate) })]];
    const runner = new RecordingRunner([
      { stdout: JSON.stringify(releases) },
      { stdout: JSON.stringify([]) },
      { stdout: JSON.stringify([]) },
    ]);

    await expect(new GitHubReleasePlatform(runner).findUnfinishedReservation(webRepository)).rejects.toThrow(/duplicate product version/i);
  });
});

test('reads the desktop main SHA and protocol contract at that exact SHA', async () => {
  const runner = new RecordingRunner([
    { stdout: `${desktopCommit}\n` },
    { stdout: JSON.stringify({ schemaVersion: 1, protocolVersion: 2, capabilities: [] }) },
  ]);

  await expect(new GitHubReleasePlatform(runner).readDesktopMainIdentity(desktopRepository)).resolves.toEqual({
    desktopCommit,
    desktopProtocolVersion: 2,
  });
  expect(runner.calls).toEqual([
    { command: 'gh', args: ['api', `repos/${desktopRepository}/commits/main`, '--jq', '.sha'] },
    {
      command: 'gh',
      args: ['api', `repos/${desktopRepository}/contents/desktop-protocol.json?ref=${desktopCommit}`, '-H', 'Accept: application/vnd.github.raw+json'],
    },
  ]);
});

test('creates an exact draft reservation and replaces only its manifest asset', async () => {
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([]) },
    { stdout: JSON.stringify({ id: 20 }) },
    { stdout: JSON.stringify({
      id: 20,
      tag_name: 'v0.5.1',
      target_commitish: webCommit,
      draft: true,
      prerelease: false,
      upload_url: 'https://uploads.github.test/repos/Keco-Studio/keco-studio/releases/20/assets{?name,label}',
      assets: [{ id: 201, name: 'product-release.json' }],
    }) },
    {},
    {},
    {},
    { stdout: JSON.stringify({
      id: 20,
      tag_name: 'v0.5.1',
      target_commitish: webCommit,
      draft: true,
      prerelease: false,
      assets: [{ id: 202, name: 'product-release.json', url: 'https://api.github.test/assets/202' }],
    }) },
    { stdout: JSON.stringify(manifest()) },
  ]);
  const platform = new GitHubReleasePlatform(runner);
  const reservation = manifest();

  await platform.reserveStudioRelease(webRepository, reservation);
  await platform.putManifest(webRepository, reservation);

  expect(runner.calls[0]).toEqual({
    command: 'gh',
    args: ['api', `repos/${webRepository}/git/matching-refs/tags/v0.5.1`],
  });
  expect(runner.calls[1]).toEqual({
    command: 'gh',
    args: [
      'api', '--method', 'POST', `repos/${webRepository}/releases`,
      '-f', 'tag_name=v0.5.1', '-f', `target_commitish=${webCommit}`,
      '-f', 'name=Keco Studio 0.5.1', '-F', 'draft=true', '-F', 'prerelease=false',
      '-f', `body=${JSON.stringify(reservation)}`,
    ],
  });
  expect(runner.calls[2]).toEqual({ command: 'gh', args: ['api', `repos/${webRepository}/releases/tags/v0.5.1`] });
  expect(runner.calls[3]).toEqual({
    command: 'gh',
    args: ['api', '--method', 'PATCH', `repos/${webRepository}/releases/20`, '-f', `body=${JSON.stringify(reservation)}`],
  });
  expect(runner.calls[4]).toEqual({ command: 'gh', args: ['api', '--method', 'DELETE', `repos/${webRepository}/releases/assets/201`] });
  expect(runner.calls[5]).toEqual({
    command: 'gh',
    args: expect.arrayContaining([
      'api', '--method', 'POST', 'https://uploads.github.test/repos/Keco-Studio/keco-studio/releases/20/assets?name=product-release.json',
      '-H', 'Content-Type: application/octet-stream', '--input', expect.stringMatching(/keco-product-release-[^/]+\/product-release\.json$/),
    ]),
  });
  expect(runner.calls[5].options).toBeUndefined();
  expect(runner.calls[6]).toEqual({ command: 'gh', args: ['api', `repos/${webRepository}/releases/tags/v0.5.1`] });
  expect(runner.calls[7]).toEqual({
    command: 'gh',
    args: ['api', 'https://api.github.test/assets/202', '-H', 'Accept: application/octet-stream'],
  });
});

test('refuses to reserve a Studio release when its exact tag already exists', async () => {
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([exactTagRef(webRepository, webCommit)]) },
  ]);

  await expect(new GitHubReleasePlatform(runner).reserveStudioRelease(webRepository, manifest())).rejects.toThrow(/tag.*already exists/i);
  expect(runner.calls).toHaveLength(1);
});

test('dispatches all workflow inputs deterministically and waits for the correlated success', async () => {
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([]) },
    {},
    { stdout: JSON.stringify([{ databaseId: 300, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'in_progress', conclusion: '', url: 'https://run/300' }]) },
    { stdout: JSON.stringify([{ databaseId: 300, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'success', url: 'https://run/300' }]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, { sleep: async () => undefined, maxPollAttempts: 3 });

  const dispatch = await platform.dispatchWorkflow(desktopRepository, 'release-desktop.yml', desktopCommit, {
    web_commit: webCommit,
    product_version: '0.5.1',
    release_id: releaseId,
    dry_run: false,
  });
  await expect(platform.waitForWorkflow(desktopRepository, 'release-desktop.yml', releaseId, dispatch)).resolves.toMatchObject({ databaseId: 300, conclusion: 'success' });

  expect(runner.calls[0]).toEqual({
    command: 'gh',
    args: [
      'run', 'list', '--repo', desktopRepository, '--workflow', 'release-desktop.yml', '--limit', '100',
      '--json', 'databaseId,displayTitle,status,conclusion,url',
    ],
  });
  expect(runner.calls[1]).toEqual({
    command: 'gh',
    args: [
      'workflow', 'run', 'release-desktop.yml', '--repo', desktopRepository, '--ref', desktopCommit,
      '-f', 'dry_run=false', '-f', `product_version=0.5.1`, '-f', `release_id=${releaseId}`, '-f', `web_commit=${webCommit}`,
    ],
  });
  expect(runner.calls[2].args).toEqual([
    'run', 'list', '--repo', desktopRepository, '--workflow', 'release-desktop.yml', '--limit', '100',
    '--json', 'databaseId,displayTitle,status,conclusion,url',
  ]);
});

test('does not accept a stale completed run while a retried dispatch is becoming visible', async () => {
  const stale = { databaseId: 300, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'failure', url: 'https://run/300' };
  const fresh = { databaseId: 301, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'success', url: 'https://run/301' };
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([stale]) },
    {},
    { stdout: JSON.stringify([stale]) },
    { stdout: JSON.stringify([fresh, stale]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, { sleep: async () => undefined, maxPollAttempts: 3 });

  const dispatch = await platform.dispatchWorkflow(desktopRepository, 'release-desktop.yml', 'main', { release_id: releaseId });

  await expect(platform.waitForWorkflow(desktopRepository, 'release-desktop.yml', releaseId, dispatch)).resolves.toMatchObject({
    databaseId: 301,
  });
  expect(runner.calls).toHaveLength(4);
});

test('reuses an existing in-progress workflow for the same release ID instead of dispatching a duplicate', async () => {
  const active = {
    databaseId: 302,
    displayTitle: `Desktop 0.5.1 · ${releaseId}`,
    status: 'in_progress',
    conclusion: null,
    url: 'https://run/302',
  };
  const completed = { ...active, status: 'completed', conclusion: 'success' };
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([active]) },
    { stdout: JSON.stringify([completed]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, { sleep: async () => undefined, maxPollAttempts: 2 });

  const dispatch = await platform.dispatchWorkflow(desktopRepository, 'release-desktop.yml', 'main', { release_id: releaseId });
  await expect(platform.waitForWorkflow(desktopRepository, 'release-desktop.yml', releaseId, dispatch)).resolves.toMatchObject({ databaseId: 302 });

  expect(dispatch).toEqual({ existingRunIds: [], expectedRunId: 302 });
  expect(runner.calls.some(call => call.args[0] === 'workflow' && call.args[1] === 'run')).toBe(false);
});

test('dispatches again when the newest correlated workflow failed even if an older one succeeded', async () => {
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([
      { databaseId: 303, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'failure', url: 'https://run/303' },
      { databaseId: 302, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'success', url: 'https://run/302' },
    ]) },
    {},
  ]);
  const platform = new GitHubReleasePlatform(runner);

  await expect(platform.dispatchWorkflow(desktopRepository, 'release-desktop.yml', 'main', { release_id: releaseId })).resolves.toEqual({
    existingRunIds: [303, 302],
  });
  expect(runner.calls[1].args.slice(0, 4)).toEqual(['workflow', 'run', 'release-desktop.yml', '--repo']);
});

test('waits for the newest run when the same release identity is retried', async () => {
  const runner = new RecordingRunner([{
    stdout: JSON.stringify([
      { databaseId: 300, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'failure', url: 'https://run/300' },
      { databaseId: 301, displayTitle: `Desktop 0.5.1 · ${releaseId}`, status: 'completed', conclusion: 'success', url: 'https://run/301' },
    ]),
  }]);

  await expect(new GitHubReleasePlatform(runner).waitForWorkflow(desktopRepository, 'release-desktop.yml', releaseId, { existingRunIds: [] })).resolves.toMatchObject({
    databaseId: 301,
    conclusion: 'success',
  });
});

test('waits for successful CI on the exact web commit', async () => {
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([{ databaseId: 500, headSha: webCommit, status: 'in_progress', conclusion: '', url: 'https://run/500' }]) },
    { stdout: JSON.stringify([{ databaseId: 500, headSha: webCommit, status: 'completed', conclusion: 'success', url: 'https://run/500' }]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, { sleep: async () => undefined, maxPollAttempts: 3 });

  await expect(platform.waitForCommitWorkflow(webRepository, 'CI', webCommit)).resolves.toMatchObject({
    databaseId: 500,
    headSha: webCommit,
    conclusion: 'success',
  });
  expect(runner.calls[0].args).toEqual([
    'run', 'list', '--repo', webRepository, '--workflow', 'CI', '--commit', webCommit,
    '--event', 'push', '--limit', '20', '--json', 'databaseId,headSha,status,conclusion,url',
  ]);
});

test('uses one absolute polling deadline instead of a fixed one-hour attempt cap', async () => {
  let now = 1_000;
  const active = {
    databaseId: 302,
    displayTitle: `Desktop 0.5.1 · ${releaseId}`,
    status: 'in_progress',
    conclusion: null,
    url: 'https://run/302',
  };
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([active]) },
    { stdout: JSON.stringify([active]) },
    { stdout: JSON.stringify([active]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, {
    now: () => now,
    sleep: async milliseconds => { now += milliseconds; },
    pollIntervalMs: 10,
    pollTimeoutMs: 25,
  });

  await expect(platform.waitForWorkflow(
    desktopRepository,
    'release-desktop.yml',
    releaseId,
    { existingRunIds: [], expectedRunId: active.databaseId },
  )).rejects.toBeInstanceOf(ReleaseControllerLeaseExpiredError);
  expect(runner.calls).toHaveLength(3);
});

test('does not dispatch a new workflow when less than the minimum controller lease remains', async () => {
  let now = 1_000;
  const runner = new RecordingRunner([
    { stdout: JSON.stringify([]) },
  ]);
  const platform = new GitHubReleasePlatform(runner, {
    now: () => now,
    pollTimeoutMs: 59 * 60_000,
  });

  await expect(platform.dispatchWorkflow(
    desktopRepository,
    'release-desktop.yml',
    'main',
    { release_id: releaseId },
  )).rejects.toBeInstanceOf(ReleaseControllerLeaseExpiredError);
  expect(runner.calls).toHaveLength(1);
  expect(runner.calls.some(call => call.args[0] === 'workflow' && call.args[1] === 'run')).toBe(false);
  now += 1;
});

test('validates an untagged desktop draft by release identity and publishes it on the product tag', async () => {
  const installerAssets = [
    { id: 401, name: 'Keco-Studio-0.5.1-macos-arm64.dmg', size: 11, digest: `sha256:${'a'.repeat(64)}` },
    { id: 402, name: 'Keco-Studio-0.5.1-macos-x64.dmg', size: 12, digest: `sha256:${'b'.repeat(64)}` },
    { id: 403, name: 'Keco-Studio-Setup-0.5.1-windows-x64.exe', size: 13, digest: `sha256:${'c'.repeat(64)}` },
  ];
  const metadataAsset = { id: 404, name: 'desktop-release.json', size: 500, url: 'https://api.github.test/assets/404' };
  const metadata = {
    schemaVersion: 1,
    productVersion: '0.5.1', releaseId, webCommit, desktopCommit, desktopProtocolVersion: 2,
    releaseUrl: 'https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.1',
    assets: installerAssets.map(({ name, size, digest }) => ({ name, size, sha256: digest.slice(7) })),
  };
  const release = {
    id: 40,
    tag_name: 'untagged-1234abcd',
    target_commitish: desktopCommit,
    draft: true,
    prerelease: false,
    body: JSON.stringify(metadata),
    assets: [...installerAssets, metadataAsset],
  };
  const runner = new RecordingRunner([
    { stdout: releaseList(release) },
    { stdout: JSON.stringify([]) },
    { stdout: JSON.stringify(metadata) },
    { stdout: releaseList(release) },
    { stdout: JSON.stringify([]) },
    { stdout: JSON.stringify(metadata) },
    { stdout: JSON.stringify([]) },
    {},
    { stdout: `${desktopCommit}\n` },
    {},
    { stdout: JSON.stringify([exactTagRef(desktopRepository, desktopCommit)]) },
    { stdout: `${desktopCommit}\n` },
  ]);
  const platform = new GitHubReleasePlatform(runner);

  await expect(platform.readDesktopDraft(desktopRepository, manifest())).resolves.toEqual(metadata);
  await platform.publishRelease(desktopRepository, manifest(), 'desktop');

  expect(runner.calls[7]).toEqual({
    command: 'gh',
    args: [
      'api', '--method', 'POST', `repos/${desktopRepository}/git/refs`,
      '-f', 'ref=refs/tags/v0.5.1', '-f', `sha=${desktopCommit}`,
    ],
  });
  expect(runner.calls[9]).toEqual({
    command: 'gh',
    args: [
      'api', '--method', 'PATCH', `repos/${desktopRepository}/releases/40`,
      '-F', 'draft=false', '-f', 'tag_name=v0.5.1',
    ],
  });
  expect(runner.calls.some(call => call.args.includes(`repos/${desktopRepository}/releases/tags/v0.5.1`))).toBe(false);
  expect(runner.calls.findIndex(call => call.args.includes(`repos/${desktopRepository}/git/refs`)))
    .toBeLessThan(runner.calls.findIndex(call => call.args.includes('draft=false')));
});

test('rejects an already-published desktop release whose immutable assets are incomplete', async () => {
  const release = {
    id: 40, tag_name: 'v0.5.1', target_commitish: desktopCommit,
    draft: false, prerelease: false, assets: [],
    body: JSON.stringify({
      schemaVersion: 1,
      productVersion: '0.5.1',
      releaseId,
      webCommit,
      desktopCommit,
      desktopProtocolVersion: 2,
      releaseUrl: 'https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.1',
      assets: [],
    }),
  };
  const runner = new RecordingRunner([
    { stdout: releaseList(release) },
    { stdout: JSON.stringify([exactTagRef(desktopRepository, desktopCommit)]) },
    { stdout: `${desktopCommit}\n` },
  ]);

  await expect(new GitHubReleasePlatform(runner).publishRelease(desktopRepository, manifest(), 'desktop')).rejects.toThrow(/asset/i);
});

test('redacts token, authorization, and private key material from command failures', async () => {
  const token = 'ghs_super_secret_token';
  const privateKey = '-----BEGIN PRIVATE KEY-----\nsecret-key-body\n-----END PRIVATE KEY-----';
  const runner = new ExecFileCommandRunner();

  await expect(runner.run(process.execPath, [
    '-e',
    `process.stderr.write(${JSON.stringify(`Authorization: Bearer ${token}\n${privateKey}`)}); process.exit(7)`,
  ], { env: { GH_TOKEN: token, KECO_RELEASE_APP_PRIVATE_KEY: privateKey } })).rejects.toThrow(/\[REDACTED\]/);

  try {
    await runner.run(process.execPath, ['-e', `process.stderr.write(${JSON.stringify(token)}); process.exit(7)`], { env: { GH_TOKEN: token } });
  } catch (error) {
    expect(String(error)).not.toContain(token);
    expect(String(error)).not.toContain('secret-key-body');
  }
});
