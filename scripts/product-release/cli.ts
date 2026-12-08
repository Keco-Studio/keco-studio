import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { ExecFileCommandRunner } from './commandRunner';
import { AppAuthenticatedCommandRunner, GitHubAppTokenProvider } from './appToken';
import {
  planFixtureReleases,
  runReleaseCatchUp,
  type ControllerMode,
  type ProductReleaseConfig,
  type ReleasePlanFixture,
} from './controller';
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
  const fixturePath = readOption('--fixture');
  if (fixturePath) {
    if (!process.argv.includes('--plan')) throw new Error('--fixture is allowed only with --plan');
    const fixture = await readJson<ReleasePlanFixture>(fixturePath);
    for (const item of planFixtureReleases(fixture)) {
      process.stdout.write(`${item.productVersion} ${item.webCommit} previous=${item.previousWebCommit}\n`);
    }
    return;
  }

  const mode: ControllerMode = process.argv.includes('--dry-run')
    ? 'dry-run'
    : process.argv.includes('--plan') ? 'plan' : 'release';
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
  const summaries = await runReleaseCatchUp({
    platform: new GitHubReleasePlatform(runner),
    repository,
    config,
    createReleaseId: randomUUID,
    now: () => new Date().toISOString(),
  }, {
    mode,
    bootstrapCommit: process.env.GITHUB_SHA,
    workflowRef: process.env.GITHUB_REF_NAME,
  });
  for (const summary of summaries) process.stdout.write(`${JSON.stringify(summary)}\n`);
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
