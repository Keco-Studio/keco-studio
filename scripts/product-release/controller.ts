import {
  compareStableVersions,
  parseProductReleaseManifest,
  parseStableReleaseTag,
  transitionProductReleaseManifest,
  type ProductReleaseManifest,
  type ReleaseStatus,
} from './model';
import type { ReleaseGitRepository } from './gitRepository';
import {
  ReleaseControllerLeaseExpiredError,
  type StableReleasePlatform,
} from './githubPlatform';

export type ProductReleaseConfig = Readonly<{
  schemaVersion: 1;
  desktopRepository: string;
  webRepository: string;
}>;

export type StableReleaseControllerDependencies = Readonly<{
  platform: StableReleasePlatform;
  repository: Pick<ReleaseGitRepository, 'refreshMain' | 'assertCommitOnMain'>;
  config: ProductReleaseConfig;
  createReleaseId: () => string;
  now: () => string;
}>;

export type StableReleaseOptions = Readonly<{
  tag: string;
  bootstrap?: boolean;
  dryRun?: boolean;
}>;

export type ReleaseSummary = Readonly<{
  productVersion: string;
  webCommit: string;
  status: ReleaseStatus;
}>;

async function dispatchDesktopBuild(
  platform: StableReleasePlatform,
  config: ProductReleaseConfig,
  manifest: ProductReleaseManifest,
  dryRun: boolean,
): Promise<void> {
  const dispatch = await platform.dispatchWorkflow(config.desktopRepository, 'release-desktop.yml', 'main', {
    product_version: manifest.productVersion,
    web_commit: manifest.webCommit,
    desktop_commit: manifest.desktopCommit,
    desktop_protocol_version: manifest.desktopProtocolVersion,
    release_id: manifest.releaseId,
    publish_mode: 'draft',
    dry_run: dryRun,
  });
  await platform.waitForWorkflow(config.desktopRepository, 'release-desktop.yml', manifest.releaseId, dispatch);
}

export async function runStableProductRelease(
  dependencies: StableReleaseControllerDependencies,
  options: StableReleaseOptions,
): Promise<ReleaseSummary> {
  const { platform, repository, config } = dependencies;
  const version = parseStableReleaseTag(options.tag).value;
  if (options.bootstrap && options.tag !== 'v0.5.0') {
    throw new Error('The one-time bootstrap only accepts v0.5.0');
  }
  await repository.refreshMain();
  const studioRelease = await platform.readStudioRelease(config.webRepository, options.tag);
  if (studioRelease.tag !== options.tag || studioRelease.draft || studioRelease.prerelease) {
    throw new Error(`Studio ${options.tag} must be a published stable release`);
  }
  await repository.assertCommitOnMain(studioRelease.webCommit);

  let current = await platform.findReservation(config.webRepository, studioRelease.webCommit);
  if (current) {
    if (current.productVersion !== version || current.webCommit !== studioRelease.webCommit) {
      throw new Error(`Existing Studio reservation conflicts with release ${options.tag}`);
    }
  } else {
    const previousVersion = await platform.findPreviousStableVersion(config.webRepository, options.tag);
    if (!options.bootstrap && previousVersion && compareStableVersions(version, previousVersion) <= 0) {
      throw new Error(`Studio release ${options.tag} must advance the latest stable version ${previousVersion}`);
    }
    const desktop = await platform.readDesktopMainIdentity(config.desktopRepository);
    current = parseProductReleaseManifest({
      schemaVersion: 1,
      status: 'reserved',
      productVersion: version,
      releaseId: dependencies.createReleaseId(),
      webCommit: studioRelease.webCommit,
      desktopCommit: desktop.desktopCommit,
      desktopProtocolVersion: desktop.desktopProtocolVersion,
      createdAt: dependencies.now(),
      publishedAt: null,
    });
    if (options.dryRun) {
      await dispatchDesktopBuild(platform, config, current, true);
      return { productVersion: version, webCommit: studioRelease.webCommit, status: 'reserved' };
    }
    await platform.putManifest(config.webRepository, current);
  }

  if (options.dryRun) {
    await dispatchDesktopBuild(platform, config, current, true);
    return { productVersion: current.productVersion, webCommit: current.webCommit, status: current.status };
  }
  if (current.status === 'failed') {
    current = transitionProductReleaseManifest(current, 'reserved', dependencies.now());
    await platform.putManifest(config.webRepository, current);
  }

  try {
    if (current.status === 'reserved') {
      await dispatchDesktopBuild(platform, config, current, false);
      await platform.readDesktopDraft(config.desktopRepository, current);
      current = transitionProductReleaseManifest(current, 'desktop_ready', dependencies.now());
      await platform.putManifest(config.webRepository, current);
    }

    if (current.status === 'desktop_ready') {
      await platform.publishRelease(config.desktopRepository, current, 'desktop');
      current = transitionProductReleaseManifest(current, 'published', dependencies.now());
      await platform.putManifest(config.webRepository, current);
    } else if (current.status === 'published') {
      await platform.publishRelease(config.desktopRepository, current, 'desktop');
    }

    return { productVersion: current.productVersion, webCommit: current.webCommit, status: current.status };
  } catch (error) {
    if (error instanceof ReleaseControllerLeaseExpiredError || current.status === 'desktop_ready' || current.status === 'published') {
      throw error;
    }
    current = transitionProductReleaseManifest(current, 'failed', dependencies.now());
    await platform.putManifest(config.webRepository, current);
    throw error;
  }
}
