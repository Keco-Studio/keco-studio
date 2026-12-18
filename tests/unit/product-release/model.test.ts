import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  compareStableVersions,
  parseProductReleaseManifest,
  parseStableReleaseTag,
  parseStableVersion,
  transitionProductReleaseManifest,
} from '../../../scripts/product-release/model';

const commits = {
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
  test('parses a stable release tag without its v prefix', () => {
    expect(parseStableReleaseTag('v0.5.1').value).toBe('0.5.1');
  });

  test.each(['0.5.1', 'v0.5.1-beta.1', 'v01.5.1', 'release-0.5.1'])('rejects non-stable release tag %s', tag => {
    expect(() => parseStableReleaseTag(tag)).toThrow();
  });

  test('compares stable versions by numeric components', () => {
    expect(compareStableVersions('0.5.10', '0.5.9')).toBe(1);
    expect(compareStableVersions('0.5.0', '0.5.0')).toBe(0);
    expect(compareStableVersions('1.0.0', '2.0.0')).toBe(-1);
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
    const published = transitionProductReleaseManifest(desktopReady, 'published', '2026-12-08T03:00:00.000Z');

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
    expect(() => transitionProductReleaseManifest(reserved, 'published', '2026-12-08T01:00:00.000Z')).toThrow('transition');

    const desktopReady = transitionProductReleaseManifest(reserved, 'desktop_ready', '2026-12-08T01:00:00.000Z');
    expect(() => transitionProductReleaseManifest(desktopReady, 'reserved', '2026-12-08T02:00:00.000Z')).toThrow('transition');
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
