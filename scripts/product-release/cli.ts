import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { ExecFileCommandRunner } from './commandRunner';
import { AppAuthenticatedCommandRunner, GitHubAppTokenProvider } from './appToken';
import { runStableProductRelease, type ProductReleaseConfig } from './controller';
import { GitReleaseRepository } from './gitRepository';
import { GitHubReleasePlatform } from './githubPlatform';

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(resolve(path), 'utf8')) as T;
}

async function main(): Promise<void> {
  const tag = readOption('--tag') ?? process.env.RELEASE_TAG;
  if (!tag) throw new Error('--tag or RELEASE_TAG is required');
  const dryRun = process.argv.includes('--dry-run');
  const bootstrap = process.argv.includes('--bootstrap');
  const config = await readJson<ProductReleaseConfig>('config/product-release.json');
  const appId = process.env.KECO_RELEASE_APP_ID;
  const privateKey = process.env.KECO_RELEASE_APP_PRIVATE_KEY;
  const owner = process.env.KECO_RELEASE_APP_OWNER;
  const repositories = process.env.KECO_RELEASE_APP_REPOSITORIES?.split(',').map(value => value.trim()).filter(Boolean);
  if (!appId || !privateKey || !owner || !repositories?.length) {
    throw new Error('KECO_RELEASE_APP_ID, KECO_RELEASE_APP_PRIVATE_KEY, KECO_RELEASE_APP_OWNER, and KECO_RELEASE_APP_REPOSITORIES are required');
  }
  const runner = new AppAuthenticatedCommandRunner(
    new ExecFileCommandRunner(),
    new GitHubAppTokenProvider({ appId, privateKey, owner, repositories }),
  );
  const repository = new GitReleaseRepository(runner);
  await repository.refreshMain();
  const summary = await runStableProductRelease({
    platform: new GitHubReleasePlatform(runner),
    repository,
    config,
    createReleaseId: randomUUID,
    now: () => new Date().toISOString(),
  }, { tag, bootstrap, dryRun });
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
