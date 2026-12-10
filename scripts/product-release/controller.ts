import {
  incrementPatch,
  parseProductReleaseManifest,
  parseStableVersion,
  transitionProductReleaseManifest,
  type ProductReleaseManifest,
  type ReleaseStatus,
} from './model';
import type { ReleaseGitRepository } from './gitRepository';
import {
  ReleaseControllerLeaseExpiredError,
  type ReleasePlatform,
  type UnifiedReleaseRecord,
} from './githubPlatform';

const commitPattern = /^[0-9a-f]{40}$/;

export type ProductReleaseConfig = Readonly<{
  schemaVersion: 1;
  initialBaselineVersion: string;
  initialBaselineTag: string;
  desktopRepository: string;
  webRepository: string;
}>;

export type ProductReleaseControllerDependencies = Readonly<{
  platform: ReleasePlatform;
  repository: ReleaseGitRepository;
  config: ProductReleaseConfig;
  createReleaseId: () => string;
  now: () => string;
}>;

export type ControllerMode = 'release' | 'plan' | 'dry-run';
export type ControllerOptions = Readonly<{
  mode: ControllerMode;
  bootstrapCommit?: string;
  workflowRef?: string;
}>;

export type ReleaseSummary = Readonly<{
  productVersion: string;
  webCommit: string;
  status: ReleaseStatus;
}>;

export type ReleasePlanItem = Readonly<{
  productVersion: string;
  webCommit: string;
  previousWebCommit: string;
}>;

export type ReleasePlanFixture = Readonly<{
  lastPublishedVersion: string;
  previousWebCommit: string;
  commits: readonly string[];
}>;

function assertCommit(value: string, label: string): string {
  if (!commitPattern.test(value)) throw new Error(`${label} must be a full lowercase commit SHA: ${value}`);
  return value;
}

export function planFixtureReleases(fixture: ReleasePlanFixture): ReleasePlanItem[] {
  let version = parseStableVersion(fixture.lastPublishedVersion);
  let previousWebCommit = assertCommit(fixture.previousWebCommit, 'previousWebCommit');
  return fixture.commits.map((webCommit, index) => {
    version = incrementPatch(version);
    const item = {
      productVersion: version.value,
      webCommit: assertCommit(webCommit, `commits[${index}]`),
      previousWebCommit,
    };
    previousWebCommit = webCommit;
    return item;
  });
}

export type AuditedReleaseHistory = Readonly<{
  latestPublished: ProductReleaseManifest | null;
  unfinished: ProductReleaseManifest | null;
}>;

export function auditUnifiedReleaseHistory(
  records: readonly UnifiedReleaseRecord[],
  initialBaselineVersion: string,
  expectedWebCommits: readonly string[],
): AuditedReleaseHistory {
  const sorted = [...records].sort((left, right) => {
    const a = parseStableVersion(left.manifest.productVersion);
    const b = parseStableVersion(right.manifest.productVersion);
    return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
  });
  let expectedVersion = parseStableVersion(initialBaselineVersion);
  let latestPublished: ProductReleaseManifest | null = null;
  let unfinished: ProductReleaseManifest | null = null;

  for (const [index, record] of sorted.entries()) {
    expectedVersion = incrementPatch(expectedVersion);
    if (record.manifest.productVersion !== expectedVersion.value) {
      throw new Error(`Unified release history expected ${expectedVersion.value}, found ${record.manifest.productVersion}`);
    }
    const expectedCommit = expectedWebCommits[index];
    if (!expectedCommit || record.manifest.webCommit !== expectedCommit) {
      throw new Error(`Unified release ${record.manifest.productVersion} does not match the expected main first-parent commit`);
    }
    if (record.published) {
      if (record.manifest.status !== 'published') {
        throw new Error(`Published unified release ${record.manifest.productVersion} has status ${record.manifest.status}`);
      }
      if (unfinished) throw new Error('Published unified release exists after an unfinished reservation');
      latestPublished = record.manifest;
    } else {
      if (unfinished) throw new Error('Multiple unfinished unified release reservations exist');
      unfinished = record.manifest;
    }
  }
  return { latestPublished, unfinished };
}

function assertReservationIdentity(
  manifest: ProductReleaseManifest,
  productVersion: string,
  webCommit: string,
): void {
  if (manifest.productVersion !== productVersion || manifest.webCommit !== webCommit) {
    throw new Error(`Existing reservation identity conflicts with ${productVersion} for ${webCommit}`);
  }
}

async function dispatchDesktop(
  platform: ReleasePlatform,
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

async function dispatchProduction(
  platform: ReleasePlatform,
  config: ProductReleaseConfig,
  manifest: ProductReleaseManifest,
  previousWebCommit: string,
  dryRun: boolean,
  workflowRef: string,
): Promise<void> {
  const dispatch = await platform.dispatchWorkflow(config.webRepository, 'deploy-production.yml', workflowRef, {
    product_version: manifest.productVersion,
    web_commit: manifest.webCommit,
    previous_web_commit: previousWebCommit,
    desktop_commit: manifest.desktopCommit,
    desktop_protocol_version: manifest.desktopProtocolVersion,
    release_id: manifest.releaseId,
    dry_run: dryRun,
  });
  await platform.waitForWorkflow(config.webRepository, 'deploy-production.yml', manifest.releaseId, dispatch);
}

async function executeDryRun(
  dependencies: ProductReleaseControllerDependencies,
  productVersion: string,
  webCommit: string,
  previousWebCommit: string,
  workflowRef: string,
): Promise<ReleaseSummary> {
  const { platform, config } = dependencies;
  const desktop = await platform.readDesktopMainIdentity(config.desktopRepository);
  const manifest = parseProductReleaseManifest({
    schemaVersion: 1,
    status: 'reserved',
    productVersion,
    releaseId: dependencies.createReleaseId(),
    webCommit,
    desktopCommit: desktop.desktopCommit,
    desktopProtocolVersion: desktop.desktopProtocolVersion,
    createdAt: dependencies.now(),
    publishedAt: null,
  });
  await dispatchDesktop(platform, config, manifest, true);
  await dispatchProduction(platform, config, manifest, previousWebCommit, true, workflowRef);
  return { productVersion, webCommit, status: 'web_deployed' };
}

async function executeRelease(
  dependencies: ProductReleaseControllerDependencies,
  productVersion: string,
  webCommit: string,
  previousWebCommit: string,
): Promise<ReleaseSummary> {
  const { platform, config } = dependencies;
  let current = await platform.findReservation(config.webRepository, webCommit);

  if (current) {
    assertReservationIdentity(current, productVersion, webCommit);
    if (current.status === 'failed') {
      current = transitionProductReleaseManifest(current, 'reserved', dependencies.now());
    }
    await platform.putManifest(config.webRepository, current);
  } else {
    const desktop = await platform.readDesktopMainIdentity(config.desktopRepository);
    current = parseProductReleaseManifest({
      schemaVersion: 1,
      status: 'reserved',
      productVersion,
      releaseId: dependencies.createReleaseId(),
      webCommit,
      desktopCommit: desktop.desktopCommit,
      desktopProtocolVersion: desktop.desktopProtocolVersion,
      createdAt: dependencies.now(),
      publishedAt: null,
    });
    await platform.reserveStudioRelease(config.webRepository, current);
    await platform.putManifest(config.webRepository, current);
  }

  try {
    if (current.status === 'reserved') {
      await dispatchDesktop(platform, config, current, false);
      await platform.readDesktopDraft(config.desktopRepository, current);
      current = transitionProductReleaseManifest(current, 'desktop_ready', dependencies.now());
      await platform.putManifest(config.webRepository, current);
    }

    if (current.status === 'desktop_ready') {
      await dispatchProduction(platform, config, current, previousWebCommit, false, 'main');
      current = transitionProductReleaseManifest(current, 'web_deployed', dependencies.now());
      await platform.putManifest(config.webRepository, current);
    }

    if (current.status === 'web_deployed') {
      current = transitionProductReleaseManifest(current, 'published', dependencies.now());
      await platform.putManifest(config.webRepository, current);
      await platform.publishRelease(config.desktopRepository, current, 'desktop');
      await platform.publishRelease(config.webRepository, current, 'studio');
    } else if (current.status === 'published') {
      await platform.putManifest(config.webRepository, current);
      await platform.publishRelease(config.desktopRepository, current, 'desktop');
      await platform.publishRelease(config.webRepository, current, 'studio');
    }

    return { productVersion: current.productVersion, webCommit: current.webCommit, status: 'published' };
  } catch (error) {
    if (error instanceof ReleaseControllerLeaseExpiredError) throw error;
    if (current.status !== 'failed' && current.status !== 'web_deployed' && current.status !== 'published') {
      current = transitionProductReleaseManifest(current, 'failed', dependencies.now());
      await platform.putManifest(config.webRepository, current);
    }
    throw error;
  }
}

export async function runReleaseCatchUp(
  dependencies: ProductReleaseControllerDependencies,
  options: ControllerOptions,
): Promise<ReleaseSummary[]> {
  const { platform, repository, config } = dependencies;
  let latest: ProductReleaseManifest | null;
  let unfinished: ProductReleaseManifest | null;
  let auditedCommits: string[] | null = null;
  let baselineCommit: string | null = null;

  if (options.mode === 'dry-run') {
    latest = await platform.findLatestPublished(config.webRepository);
    unfinished = await platform.findUnfinishedReservation(config.webRepository);
  } else {
    baselineCommit = await repository.resolveRef(config.initialBaselineTag);
    await repository.refreshMain();
    const controllerCommit = await repository.findFirstControllerCommitAfter(baselineCommit);
    auditedCommits = [controllerCommit, ...await repository.listFirstParentCommitsAfter(controllerCommit)];
    const history = auditUnifiedReleaseHistory(
      await platform.listUnifiedReleases(config.webRepository),
      config.initialBaselineVersion,
      auditedCommits,
    );
    latest = history.latestPublished;
    unfinished = history.unfinished;
  }
  let currentVersion = parseStableVersion(latest?.productVersion ?? config.initialBaselineVersion);
  let previousWebCommit = latest?.webCommit ?? baselineCommit ?? await repository.resolveRef(config.initialBaselineTag);
  let pending: string[];

  if (auditedCommits) {
    const publishedCount = latest ? parseStableVersion(latest.productVersion).patch - parseStableVersion(config.initialBaselineVersion).patch : 0;
    pending = auditedCommits.slice(publishedCount);
  } else if (!latest) {
    let bootstrapCommit: string;
    if (unfinished) {
      bootstrapCommit = assertCommit(unfinished.webCommit, 'unfinished reservation webCommit');
    } else if (options.mode === 'dry-run') {
      bootstrapCommit = assertCommit(options.bootstrapCommit ?? await repository.readMainHead(), 'bootstrapCommit');
    } else {
      await repository.refreshMain();
      bootstrapCommit = await repository.findFirstControllerCommitAfter(previousWebCommit);
    }
    pending = [bootstrapCommit];
  } else {
    await repository.refreshMain();
    pending = await repository.listFirstParentCommitsAfter(previousWebCommit);
  }

  if (options.mode === 'plan') {
    return planFixtureReleases({
      lastPublishedVersion: currentVersion.value,
      previousWebCommit,
      commits: pending,
    }).map(item => ({ productVersion: item.productVersion, webCommit: item.webCommit, status: 'reserved' }));
  }

  if (options.mode === 'dry-run') {
    if (pending.length === 0) return [];
    if (!options.workflowRef) throw new Error('workflowRef is required for dry-run mode');
    const nextVersion = incrementPatch(currentVersion).value;
    return [await executeDryRun(dependencies, nextVersion, pending[0], previousWebCommit, options.workflowRef)];
  }

  const summaries: ReleaseSummary[] = [];
  while (pending.length > 0) {
    const webCommit = pending[0];
    const productVersion = incrementPatch(currentVersion).value;
    await platform.waitForCommitWorkflow(config.webRepository, 'ci.yml', webCommit);
    const summary = await executeRelease(dependencies, productVersion, webCommit, previousWebCommit);
    summaries.push(summary);
    currentVersion = parseStableVersion(productVersion);
    previousWebCommit = webCommit;

    await repository.refreshMain();
    pending = await repository.listFirstParentCommitsAfter(previousWebCommit);
  }
  return summaries;
}
