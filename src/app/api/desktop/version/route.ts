import updatePolicy from '../../../../../config/desktop-update-policy.json';
import { parseDesktopReleaseManifest } from '@/lib/desktopUpdateManifest';

const GITHUB_RELEASE_URL = 'https://api.github.com/repos/Keco-Studio/keco-desktop/releases/latest';
const RELEASE_URL_PREFIX = 'https://github.com/Keco-Studio/keco-desktop/releases/tag/';
const DOWNLOAD_URL_PREFIX = 'https://github.com/Keco-Studio/keco-desktop/releases/download/';
const CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';

type GithubRelease = {
  draft?: unknown;
  prerelease?: unknown;
  html_url?: unknown;
  assets?: unknown;
};

type GithubAsset = {
  name?: unknown;
  browser_download_url?: unknown;
};

export async function GET(): Promise<Response> {
  try {
    const release = await fetchJson<GithubRelease>(GITHUB_RELEASE_URL);
    if (
      release.draft !== false
      || release.prerelease !== false
      || typeof release.html_url !== 'string'
      || !release.html_url.startsWith(RELEASE_URL_PREFIX)
    ) {
      throw new Error('Invalid desktop release');
    }

    const metadataAsset = findMetadataAsset(release.assets);
    const manifestValue = await fetchJson<unknown>(metadataAsset.browser_download_url);
    const manifest = parseDesktopReleaseManifest(manifestValue);
    if (manifest.releaseUrl !== release.html_url) throw new Error('Mismatched desktop release URL');

    return Response.json(
      {
        latestVersion: manifest.productVersion,
        minimumDesktopVersion: updatePolicy.minimumDesktopVersion,
        forceUpdate: updatePolicy.requireLatest,
        desktopProtocolVersion: manifest.desktopProtocolVersion,
        releaseUrl: manifest.releaseUrl,
        webCommit: manifest.webCommit,
      },
      { headers: { 'Cache-Control': CACHE_CONTROL } },
    );
  } catch {
    return Response.json(
      { error: 'desktop_update_unavailable' },
      { status: 503, headers: { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' } },
    );
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Desktop release lookup failed');
  return response.json() as Promise<T>;
}

function findMetadataAsset(value: unknown): { browser_download_url: string } {
  if (!Array.isArray(value)) throw new Error('Missing desktop release metadata');
  const matches = value.filter((asset): asset is GithubAsset => (
    asset !== null
    && typeof asset === 'object'
    && (asset as GithubAsset).name === 'desktop-release.json'
  ));
  if (
    matches.length !== 1
    || typeof matches[0].browser_download_url !== 'string'
    || !matches[0].browser_download_url.startsWith(DOWNLOAD_URL_PREFIX)
  ) {
    throw new Error('Invalid desktop release metadata asset');
  }
  return { browser_download_url: matches[0].browser_download_url };
}
