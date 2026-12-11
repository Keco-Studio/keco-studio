jest.mock('server-only', () => ({}));

import { GET } from './route';

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  KECO_PRODUCT_VERSION: process.env.KECO_PRODUCT_VERSION,
  KECO_WEB_COMMIT: process.env.KECO_WEB_COMMIT,
  KECO_DESKTOP_PROTOCOL_VERSION: process.env.KECO_DESKTOP_PROTOCOL_VERSION,
  KECO_RELEASE_ID: process.env.KECO_RELEASE_ID,
};

function setEnvironment(values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

describe('GET /api/build-info', () => {
  afterEach(() => setEnvironment(originalEnvironment));

  test('returns product version separately from the deployed web commit', async () => {
    setEnvironment({
      NODE_ENV: 'production',
      KECO_PRODUCT_VERSION: '0.5.1',
      KECO_WEB_COMMIT: '1111111111111111111111111111111111111111',
      KECO_DESKTOP_PROTOCOL_VERSION: '2',
      KECO_RELEASE_ID: '4e6908de-0e2b-48d8-a98c-7c5183807b9a',
    });

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      productVersion: '0.5.1',
      webCommit: '1111111111111111111111111111111111111111',
      desktopProtocolVersion: 2,
      releaseId: '4e6908de-0e2b-48d8-a98c-7c5183807b9a',
    });
  });

  test('allows release provenance to be absent before the Studio reservation is attached', async () => {
    setEnvironment({
      NODE_ENV: 'production',
      KECO_PRODUCT_VERSION: '0.5.0',
      KECO_WEB_COMMIT: '2222222222222222222222222222222222222222',
      KECO_DESKTOP_PROTOCOL_VERSION: '0',
      KECO_RELEASE_ID: '',
    });

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      productVersion: '0.5.0',
      webCommit: '2222222222222222222222222222222222222222',
      desktopProtocolVersion: null,
      releaseId: null,
    });
  });

  test('returns explicit development identity outside production', async () => {
    setEnvironment({
      NODE_ENV: 'test',
      KECO_PRODUCT_VERSION: undefined,
      KECO_WEB_COMMIT: undefined,
      KECO_DESKTOP_PROTOCOL_VERSION: undefined,
      KECO_RELEASE_ID: undefined,
    });

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      productVersion: 'development',
      webCommit: 'development',
      desktopProtocolVersion: null,
      releaseId: null,
    });
  });

  test.each([
    ['missing version', { KECO_PRODUCT_VERSION: undefined }],
    ['version with v prefix', { KECO_PRODUCT_VERSION: 'v0.5.1' }],
    ['short commit', { KECO_WEB_COMMIT: '1234' }],
      ['malformed protocol', { KECO_DESKTOP_PROTOCOL_VERSION: 'invalid' }],
    ['invalid release id', { KECO_RELEASE_ID: 'release-1' }],
  ])('fails closed for %s in production', async (_label, override) => {
    setEnvironment({
      NODE_ENV: 'production',
      KECO_PRODUCT_VERSION: '0.5.1',
      KECO_WEB_COMMIT: '1111111111111111111111111111111111111111',
      KECO_DESKTOP_PROTOCOL_VERSION: '2',
      KECO_RELEASE_ID: '4e6908de-0e2b-48d8-a98c-7c5183807b9a',
      ...override,
    });

    const response = await GET();

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ error: 'build_identity_unavailable' });
  });
});
