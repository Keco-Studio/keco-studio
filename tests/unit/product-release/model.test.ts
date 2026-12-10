import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  incrementPatch,
  parseProductReleaseManifest,
  parseStableVersion,
  selectPendingCommits,
  transitionProductReleaseManifest,
} from '../../../scripts/product-release/model';

const commits = {
  baseline: '0000000000000000000000000000000000000000',
  first: '1111111111111111111111111111111111111111',
  second: '2222222222222222222222222222222222222222',
};

const releaseId = '4e6908de-0e2b-48d8-a98c-7c5183807b9a';

function reservedManifest() {
  return parseProductReleaseManifest({
    schemaVersion: 1,
    status: 'reserved',
    productVersion: '0.5.1',
    releaseId,
    webCommit: commits.first,
    desktopCommit: commits.second,
    desktopProtocolVersion: 2,
    createdAt: '2026-12-08T00:00:00.000Z',
    publishedAt: null,
  });
}

describe('stable product versions', () => {
  test('increments only the patch component', () => {
    expect(incrementPatch(parseStableVersion('0.5.0'))).toEqual({
      major: 0,
      minor: 5,
      patch: 1,
      value: '0.5.1',
    });
    expect(incrementPatch(parseStableVersion('12.34.99')).value).toBe('12.34.100');
  });

  test.each(['v0.5.1', '0.5.1-beta.1', '0.5.1+build.2', '01.5.1', '0.5'])('rejects non-stable version %s', value => {
    expect(() => parseStableVersion(value)).toThrow('stable SemVer');
  });
});

describe('product release manifest', () => {
  test('accepts the complete schema-version-1 reservation', () => {
    expect(reservedManifest()).toMatchObject({
      schemaVersion: 1,
      productVersion: '0.5.1',
      webCommit: commits.first,
      desktopProtocolVersion: 2,
    });
  });

  test.each([
    ['short web commit', { webCommit: '1234' }],
    ['invalid release id', { releaseId: 'release-1' }],
    ['zero protocol version', { desktopProtocolVersion: 0 }],
    ['unknown status', { status: 'ready' }],
  ])('rejects %s', (_label, patch) => {
    const base = reservedManifest();
    expect(() => parseProductReleaseManifest({ ...base, ...patch })).toThrow();
  });

  test('allows the release state machine and stamps publication', () => {
    const reserved = reservedManifest();
    const desktopReady = transitionProductReleaseManifest(reserved, 'desktop_ready', '2026-12-08T01:00:00.000Z');
    const webDeployed = transitionProductReleaseManifest(desktopReady, 'web_deployed', '2026-12-08T02:00:00.000Z');
    const published = transitionProductReleaseManifest(webDeployed, 'published', '2026-12-08T03:00:00.000Z');

    expect(published.status).toBe('published');
    expect(published.publishedAt).toBe('2026-12-08T03:00:00.000Z');
  });

  test('retries a failed release with the same immutable identity', () => {
    const reserved = reservedManifest();
    const failed = transitionProductReleaseManifest(reserved, 'failed', '2026-12-08T01:00:00.000Z');
    const retried = transitionProductReleaseManifest(failed, 'reserved', '2026-12-08T02:00:00.000Z');

    expect(retried).toEqual(reserved);
  });

  test('rejects skipped and backwards transitions', () => {
    const reserved = reservedManifest();
    expect(() => transitionProductReleaseManifest(reserved, 'web_deployed', '2026-12-08T01:00:00.000Z')).toThrow('transition');

    const desktopReady = transitionProductReleaseManifest(reserved, 'desktop_ready', '2026-12-08T01:00:00.000Z');
    expect(() => transitionProductReleaseManifest(desktopReady, 'reserved', '2026-12-08T02:00:00.000Z')).toThrow('transition');
  });
});

describe('first-parent release queue', () => {
  test('returns pending commits oldest first', () => {
    expect(selectPendingCommits([commits.baseline, commits.first, commits.second], commits.baseline)).toEqual([
      commits.first,
      commits.second,
    ]);
  });

  test('returns no work when the latest commit is already published', () => {
    expect(selectPendingCommits([commits.baseline, commits.first], commits.first)).toEqual([]);
  });

  test('fails closed when the published commit is absent from first-parent history', () => {
    expect(() => selectPendingCommits([commits.first, commits.second], commits.baseline)).toThrow('first-parent history');
  });
});

test('tracked Node manifests use an explicit development version', () => {
  const root = join(__dirname, '../../..');
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const packageLock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));

  expect(packageJson.version).toBe('0.0.0-development');
  expect(packageLock.version).toBe('0.0.0-development');
  expect(packageLock.packages[''].version).toBe('0.0.0-development');
});
