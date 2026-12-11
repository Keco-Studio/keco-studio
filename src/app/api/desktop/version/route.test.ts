import { GET } from './route';
import {
  compareProductVersions,
  parseDesktopReleaseManifest,
} from '@/lib/desktopUpdateManifest';

const releaseManifest = {
  schemaVersion: 1,
  productVersion: '0.5.10',
  releaseId: '4e6908de-0e2b-48d8-a98c-7c5183807b9a',
  webCommit: '1111111111111111111111111111111111111111',
  desktopCommit: '2222222222222222222222222222222222222222',
  desktopProtocolVersion: 2,
  releaseUrl: 'https://github.com/Keco-Studio/keco-desktop/releases/tag/v0.5.10',
  assets: [{
    name: 'Keco-Studio-0.5.10-windows-x64.exe',
    sha256: 'a'.repeat(64),
    size: 10,
    url: 'https://github.com/Keco-Studio/keco-desktop/releases/download/v0.5.10/Keco-Studio-0.5.10-windows-x64.exe',
  }],
};

function githubReleaseResponse(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    json: async () => ({
      draft: false,
      prerelease: false,
      html_url: releaseManifest.releaseUrl,
      assets: [{
        name: 'desktop-release.json',
        browser_download_url: 'https://github.com/Keco-Studio/keco-desktop/releases/download/v0.5.10/desktop-release.json',
      }],
      ...overrides,
    }),
  };
}

describe('desktop update manifest', () => {
  afterEach(() => jest.restoreAllMocks());

  it('compares strict product versions numerically', () => {
    expect(compareProductVersions('0.5.9', '0.5.10')).toBe(-1);
    expect(compareProductVersions('0.5.10', '0.5.10')).toBe(0);
    expect(compareProductVersions('1.0.0', '0.9.99')).toBe(1);
    expect(() => compareProductVersions('v0.5.1', '0.5.2')).toThrow();
    expect(() => compareProductVersions('0.5', '0.5.2')).toThrow();
  });

  it('rejects malformed release metadata and untrusted URLs', () => {
    expect(() => parseDesktopReleaseManifest({ ...releaseManifest, productVersion: 'v0.5.10' })).toThrow();
    expect(() => parseDesktopReleaseManifest({ ...releaseManifest, releaseUrl: 'https://example.com/release' })).toThrow();
    expect(() => parseDesktopReleaseManifest({ ...releaseManifest, assets: [] })).not.toThrow();
  });

  it('returns the validated latest desktop release', async () => {
    const fetchMock = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(githubReleaseResponse() as Response)
      .mockResolvedValueOnce({ ok: true, json: async () => releaseManifest } as Response);

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60, stale-while-revalidate=300');
    await expect(response.json()).resolves.toEqual({
      latestVersion: '0.5.10',
      minimumDesktopVersion: '0.5.0',
      forceUpdate: false,
      desktopProtocolVersion: 2,
      releaseUrl: releaseManifest.releaseUrl,
      webCommit: releaseManifest.webCommit,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects draft releases, mismatched repositories, and missing metadata assets', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(githubReleaseResponse({ draft: true }) as Response);
    expect((await GET()).status).toBe(503);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(githubReleaseResponse({
      html_url: 'https://github.com/other/repo/releases/tag/v0.5.10',
    }) as Response);
    expect((await GET()).status).toBe(503);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(githubReleaseResponse({ assets: [] }) as Response);
    expect((await GET()).status).toBe(503);
  });

  it('does not expose GitHub errors or upstream response bodies', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('token=secret'));
    const response = await GET();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: 'desktop_update_unavailable' });
  });
});
