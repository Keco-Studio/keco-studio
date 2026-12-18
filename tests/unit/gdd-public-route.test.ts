import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

describe('GDD public route compatibility', () => {
  it('redirects legacy Game Design System page URLs to the canonical GDD route', async () => {
    const configUrl = pathToFileURL(path.join(process.cwd(), 'next.config.mjs')).href;
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `const config=(await import(${JSON.stringify(configUrl)})).default; process.stdout.write(JSON.stringify(await config.redirects?.() ?? null));`,
      ],
      { encoding: 'utf8' },
    );
    const redirects = JSON.parse(output || 'null');

    expect(redirects).toContainEqual({
      source: '/game-design-systems/:path*',
      destination: '/gdd/:path*',
      permanent: false,
    });
  });
});
