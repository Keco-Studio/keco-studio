import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import type { CommandRunner } from './commandRunner';
import {
  compareStableVersions,
  parseProductReleaseManifest,
  parseStableReleaseTag,
  parseStableVersion,
  type ProductReleaseManifest,
} from './model';

const commitPattern = /^[0-9a-f]{40}$/;
const sha256Pattern = /^[0-9a-f]{64}$/;

const releaseAssetSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  url: z.string().url().optional(),
  size: z.number().int().nonnegative().optional(),
  digest: z.string().nullable().optional(),
}).passthrough();

const githubReleaseSchema = z.object({
  id: z.number().int().positive(),
  tag_name: z.string().min(1),
  target_commitish: z.string().optional(),
  upload_url: z.string().url().optional(),
  body: z.string().nullable().optional(),
  draft: z.boolean(),
  prerelease: z.boolean().default(false),
  assets: z.array(releaseAssetSchema).default([]),
}).passthrough();

const gitReferenceSchema = z.object({
  ref: z.string(),
  object: z.object({
    type: z.string(),
    sha: z.string().regex(commitPattern),
    url: z.string().url(),
  }).passthrough(),
}).passthrough();

const workflowRunSchema = z.object({
  databaseId: z.number().int().positive(),
  displayTitle: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  url: z.string().url(),
}).strict();

const commitWorkflowRunSchema = z.object({
  databaseId: z.number().int().positive(),
  headSha: z.string().regex(commitPattern),
  status: z.string(),
  conclusion: z.string().nullable(),
  url: z.string().url(),
}).strict();

const desktopMetadataSchema = z.object({
  schemaVersion: z.literal(1),
  productVersion: z.string(),
  releaseId: z.string().uuid(),
  webCommit: z.string().regex(commitPattern),
  desktopCommit: z.string().regex(commitPattern),
  desktopProtocolVersion: z.number().int().positive(),
  releaseUrl: z.string().url(),
  assets: z.array(z.object({
    name: z.string().min(1),
    size: z.number().int().positive(),
    sha256: z.string().regex(sha256Pattern),
  }).strict()),
}).strict();

export type DesktopReleaseMetadata = z.infer<typeof desktopMetadataSchema>;
export type WorkflowRun = z.infer<typeof workflowRunSchema>;
export type CommitWorkflowRun = z.infer<typeof commitWorkflowRunSchema>;
export type UnifiedReleaseRecord = Readonly<{
  manifest: ProductReleaseManifest;
  published: boolean;
}>;
export type WorkflowDispatch = Readonly<{
  existingRunIds: readonly number[];
  expectedRunId?: number;
}>;

export type DesktopMainIdentity = Readonly<{
  desktopCommit: string;
  desktopProtocolVersion: number;
}>;

export type StudioReleaseIdentity = Readonly<{
  tag: string;
  webCommit: string;
  draft: boolean;
  prerelease: boolean;
}>;

export type WorkflowInputs = Readonly<Record<string, string | number | boolean>>;

export class ReleaseControllerLeaseExpiredError extends Error {
  constructor(workflow: string, releaseId: string) {
    super(`Controller lease expired while waiting for ${workflow} release ID ${releaseId}`);
    this.name = 'ReleaseControllerLeaseExpiredError';
  }
}

export interface ReleasePlatform {
  listUnifiedReleases(repository: string): Promise<UnifiedReleaseRecord[]>;
  findLatestPublished(repository: string): Promise<ProductReleaseManifest | null>;
  findUnfinishedReservation(repository: string): Promise<ProductReleaseManifest | null>;
  findReservation(repository: string, webCommit: string): Promise<ProductReleaseManifest | null>;
  readDesktopMainIdentity(repository: string): Promise<DesktopMainIdentity>;
  reserveStudioRelease(repository: string, manifest: ProductReleaseManifest): Promise<void>;
  putManifest(repository: string, manifest: ProductReleaseManifest): Promise<void>;
  dispatchWorkflow(repository: string, workflow: string, ref: string, inputs: WorkflowInputs): Promise<WorkflowDispatch>;
  waitForWorkflow(repository: string, workflow: string, releaseId: string, dispatch: WorkflowDispatch): Promise<WorkflowRun>;
  waitForCommitWorkflow(repository: string, workflow: string, commit: string): Promise<CommitWorkflowRun>;
  readDesktopDraft(repository: string, manifest: ProductReleaseManifest): Promise<DesktopReleaseMetadata>;
  publishRelease(repository: string, manifest: ProductReleaseManifest, kind: 'desktop' | 'studio'): Promise<void>;
}

export type StableReleasePlatform = Pick<ReleasePlatform,
  | 'findReservation'
  | 'readDesktopMainIdentity'
  | 'putManifest'
  | 'dispatchWorkflow'
  | 'waitForWorkflow'
  | 'readDesktopDraft'
  | 'publishRelease'
> & Readonly<{
  readStudioRelease(repository: string, tag: string): Promise<StudioReleaseIdentity>;
  findPreviousStableVersion(repository: string, excludingTag: string): Promise<string | null>;
}>;

type PlatformOptions = Readonly<{
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  maxPollAttempts?: number;
  minimumDispatchLeaseMs?: number;
}>;

function expectedDesktopAssetNames(version: string): string[] {
  parseStableVersion(version);
  return [
    `Keco-Studio-${version}-macos-arm64.dmg`,
    `Keco-Studio-${version}-macos-x64.dmg`,
    `Keco-Studio-Setup-${version}-windows-x64.exe`,
    'desktop-release.json',
  ];
}

function assertExactNames(actual: readonly string[], expected: readonly string[], label: string): void {
  const left = [...actual].sort();
  const right = [...expected].sort();
  if (JSON.stringify(left) !== JSON.stringify(right)) {
    throw new Error(`${label} names do not match: expected ${right.join(', ')}; found ${left.join(', ')}`);
  }
}

function sameReleaseIdentity(actual: DesktopReleaseMetadata, expected: ProductReleaseManifest): void {
  const fields: Array<keyof Pick<ProductReleaseManifest, 'productVersion' | 'releaseId' | 'webCommit' | 'desktopCommit' | 'desktopProtocolVersion'>> = [
    'productVersion', 'releaseId', 'webCommit', 'desktopCommit', 'desktopProtocolVersion',
  ];
  for (const field of fields) {
    if (actual[field] !== expected[field]) {
      throw new Error(`Desktop release ${field} does not match the Studio reservation`);
    }
  }
}

export class GitHubReleasePlatform implements ReleasePlatform, StableReleasePlatform {
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly now: () => number;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;
  private readonly pollDeadlineMs: number;
  private readonly minimumDispatchLeaseMs: number;

  constructor(private readonly runner: CommandRunner, options: PlatformOptions = {}) {
    this.sleep = options.sleep ?? (milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)));
    this.now = options.now ?? Date.now;
    this.pollIntervalMs = options.pollIntervalMs ?? 10_000;
    this.maxPollAttempts = options.maxPollAttempts ?? Number.POSITIVE_INFINITY;
    this.pollDeadlineMs = this.now() + (options.pollTimeoutMs ?? 350 * 60_000);
    this.minimumDispatchLeaseMs = options.minimumDispatchLeaseMs ?? 60 * 60_000;
  }

  private async listReleases(repository: string) {
    const result = await this.runner.run('gh', ['api', '--paginate', '--slurp', `repos/${repository}/releases?per_page=100`]);
    const pages = z.array(z.array(githubReleaseSchema)).parse(JSON.parse(result.stdout));
    return pages.flat();
  }

  private async readManifestAsset(asset: z.infer<typeof releaseAssetSchema>): Promise<ProductReleaseManifest> {
    if (!asset.url) throw new Error('product-release.json asset has no API URL');
    const result = await this.runner.run('gh', ['api', asset.url, '-H', 'Accept: application/octet-stream']);
    return parseProductReleaseManifest(JSON.parse(result.stdout));
  }

  private async listExactTagReferences(repository: string, tagName: string) {
    const result = await this.runner.run('gh', [
      'api', `repos/${repository}/git/matching-refs/tags/${tagName}`,
    ]);
    return z.array(gitReferenceSchema).parse(JSON.parse(result.stdout))
      .filter(reference => reference.ref === `refs/tags/${tagName}`);
  }

  private async resolveTagCommit(repository: string, tagName: string): Promise<string> {
    const result = await this.runner.run('gh', [
      'api', `repos/${repository}/commits/${tagName}`, '--jq', '.sha',
    ]);
    const commit = result.stdout.trim();
    if (!commitPattern.test(commit)) throw new Error(`Tag ${tagName} resolved to an invalid commit: ${commit}`);
    return commit;
  }

  private async assertReleaseTag(
    repository: string,
    tagName: string,
    expectedCommit: string,
    required: boolean,
    commitLabel: 'webCommit' | 'desktopCommit',
  ): Promise<void> {
    const references = await this.listExactTagReferences(repository, tagName);
    if (references.length > 1) throw new Error(`Multiple exact Git references exist for tag ${tagName}`);
    if (references.length === 0) {
      if (required) throw new Error(`Published release tag ${tagName} does not exist`);
      return;
    }
    const actualCommit = await this.resolveTagCommit(repository, tagName);
    if (actualCommit !== expectedCommit) {
      throw new Error(`Release tag ${tagName} does not resolve to manifest ${commitLabel}`);
    }
  }

  private async lockReleaseTag(
    repository: string,
    tagName: string,
    expectedCommit: string,
    commitLabel: 'webCommit' | 'desktopCommit',
  ): Promise<void> {
    const references = await this.listExactTagReferences(repository, tagName);
    if (references.length > 1) throw new Error(`Multiple exact Git references exist for tag ${tagName}`);
    if (references.length === 0) {
      await this.runner.run('gh', [
        'api', '--method', 'POST', `repos/${repository}/git/refs`,
        '-f', `ref=refs/tags/${tagName}`, '-f', `sha=${expectedCommit}`,
      ]);
    }
    const actualCommit = await this.resolveTagCommit(repository, tagName);
    if (actualCommit !== expectedCommit) {
      throw new Error(`Release tag ${tagName} does not resolve to manifest ${commitLabel}`);
    }
  }

  private async assertTagAbsent(repository: string, tagName: string): Promise<void> {
    if ((await this.listExactTagReferences(repository, tagName)).length > 0) {
      throw new Error(`Release tag ${tagName} already exists`);
    }
  }

  private async readReleaseManifest(
    repository: string,
    release: z.infer<typeof githubReleaseSchema>,
  ): Promise<ProductReleaseManifest | null> {
    let bodyManifest: ProductReleaseManifest | null = null;
    if (release.body) {
      try {
        bodyManifest = parseProductReleaseManifest(JSON.parse(release.body));
      } catch {
        // Human-authored legacy release bodies are not unified manifests.
      }
    }
    const asset = release.assets.find(value => value.name === 'product-release.json');
    const assetManifest = asset ? await this.readManifestAsset(asset) : null;
    if (bodyManifest && assetManifest) {
      const identityFields: Array<keyof ProductReleaseManifest> = [
        'schemaVersion', 'productVersion', 'releaseId', 'webCommit', 'desktopCommit',
        'desktopProtocolVersion', 'createdAt',
      ];
      for (const field of identityFields) {
        if (bodyManifest[field] !== assetManifest[field]) {
          throw new Error(`Release ${release.tag_name} body and product-release.json asset identity conflict at ${field}`);
        }
      }
    }
    const manifest = assetManifest ?? bodyManifest;
    if (!manifest) return null;
    if (release.prerelease) throw new Error(`Unified release ${release.tag_name} cannot be a prerelease`);
    if (!release.draft && !asset && (!bodyManifest || bodyManifest.status === 'published')) {
      throw new Error(`Public release ${release.tag_name} is missing product-release.json asset`);
    }
    if (release.tag_name !== `v${manifest.productVersion}`) {
      throw new Error(`Release tag ${release.tag_name} does not match product version ${manifest.productVersion}`);
    }
    await this.assertReleaseTag(
      repository,
      release.tag_name,
      manifest.webCommit,
      !release.draft,
      'webCommit',
    );
    return manifest;
  }

  private async listUnifiedReleaseDetails(repository: string) {
    const records: Array<{ release: z.infer<typeof githubReleaseSchema>; manifest: ProductReleaseManifest }> = [];
    const versions = new Set<string>();
    const releaseIds = new Set<string>();
    const webCommits = new Set<string>();
    for (const release of await this.listReleases(repository)) {
      const manifest = await this.readReleaseManifest(repository, release);
      if (!manifest) continue;
      if (versions.has(manifest.productVersion)) throw new Error(`Duplicate product version ${manifest.productVersion}`);
      if (releaseIds.has(manifest.releaseId)) throw new Error(`Duplicate release ID ${manifest.releaseId}`);
      if (webCommits.has(manifest.webCommit)) throw new Error(`Duplicate web commit ${manifest.webCommit}`);
      versions.add(manifest.productVersion);
      releaseIds.add(manifest.releaseId);
      webCommits.add(manifest.webCommit);
      records.push({ release, manifest });
    }
    return records;
  }

  async listUnifiedReleases(repository: string): Promise<UnifiedReleaseRecord[]> {
    return (await this.listUnifiedReleaseDetails(repository)).map(({ release, manifest }) => ({
      manifest,
      published: !release.draft && manifest.status === 'published',
    }));
  }

  private async readReleaseByTag(repository: string, productVersion: string) {
    const version = parseStableVersion(productVersion).value;
    const result = await this.runner.run('gh', ['api', `repos/${repository}/releases/tags/v${version}`]);
    return githubReleaseSchema.parse(JSON.parse(result.stdout));
  }

  async readStudioRelease(repository: string, tag: string): Promise<StudioReleaseIdentity> {
    parseStableReleaseTag(tag);
    const release = await this.readReleaseByTag(repository, tag.slice(1));
    if (release.tag_name !== tag) throw new Error(`Studio release lookup returned ${release.tag_name} for ${tag}`);
    if (release.draft || release.prerelease) throw new Error(`Studio ${tag} must be a published stable release`);
    const references = await this.listExactTagReferences(repository, tag);
    if (references.length !== 1) throw new Error(`Published Studio release tag ${tag} must have exactly one tag reference`);
    const webCommit = await this.resolveTagCommit(repository, tag);
    return { tag, webCommit, draft: release.draft, prerelease: release.prerelease };
  }

  async findPreviousStableVersion(repository: string, excludingTag: string): Promise<string | null> {
    const versions: string[] = [];
    for (const release of await this.listReleases(repository)) {
      if (release.tag_name === excludingTag || release.draft || release.prerelease) continue;
      try {
        versions.push(parseStableReleaseTag(release.tag_name).value);
      } catch {
        // Releases with legacy or non-SemVer tags do not participate in product version ordering.
      }
    }
    versions.sort(compareStableVersions);
    return versions.at(-1) ?? null;
  }

  async findLatestPublished(repository: string): Promise<ProductReleaseManifest | null> {
    const candidates: ProductReleaseManifest[] = [];
    for (const { release, manifest } of await this.listUnifiedReleaseDetails(repository)) {
      if (release.draft || release.prerelease) continue;
      if (manifest.status !== 'published') continue;
      candidates.push(manifest);
    }
    candidates.sort((left, right) => {
      const a = parseStableVersion(left.productVersion);
      const b = parseStableVersion(right.productVersion);
      return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
    });
    return candidates.at(-1) ?? null;
  }

  async findUnfinishedReservation(repository: string): Promise<ProductReleaseManifest | null> {
    const candidates: ProductReleaseManifest[] = [];
    for (const { release, manifest } of await this.listUnifiedReleaseDetails(repository)) {
      if (release.draft || manifest.status !== 'published') candidates.push(manifest);
    }
    if (candidates.length > 1) throw new Error('Multiple unfinished unified release reservations exist');
    return candidates[0] ?? null;
  }

  async findReservation(repository: string, webCommit: string): Promise<ProductReleaseManifest | null> {
    if (!commitPattern.test(webCommit)) throw new Error(`Invalid web commit: ${webCommit}`);
    const matches: ProductReleaseManifest[] = [];
    for (const { manifest } of await this.listUnifiedReleaseDetails(repository)) {
      if (manifest.webCommit === webCommit) matches.push(manifest);
    }
    if (matches.length > 1) throw new Error(`Multiple unified release records exist for web commit ${webCommit}`);
    return matches[0] ?? null;
  }

  async readDesktopMainIdentity(repository: string): Promise<DesktopMainIdentity> {
    const commitResult = await this.runner.run('gh', ['api', `repos/${repository}/commits/main`, '--jq', '.sha']);
    const desktopCommit = commitResult.stdout.trim();
    if (!commitPattern.test(desktopCommit)) throw new Error(`Desktop main returned an invalid commit: ${desktopCommit}`);
    const contractResult = await this.runner.run('gh', [
      'api', `repos/${repository}/contents/desktop-protocol.json?ref=${desktopCommit}`,
      '-H', 'Accept: application/vnd.github.raw+json',
    ]);
    const contract = z.object({ protocolVersion: z.number().int().positive() }).passthrough().parse(JSON.parse(contractResult.stdout));
    return { desktopCommit, desktopProtocolVersion: contract.protocolVersion };
  }

  async reserveStudioRelease(repository: string, manifest: ProductReleaseManifest): Promise<void> {
    await this.assertTagAbsent(repository, `v${manifest.productVersion}`);
    await this.runner.run('gh', [
      'api', '--method', 'POST', `repos/${repository}/releases`,
      '-f', `tag_name=v${manifest.productVersion}`,
      '-f', `target_commitish=${manifest.webCommit}`,
      '-f', `name=Keco Studio ${manifest.productVersion}`,
      '-F', 'draft=true',
      '-F', 'prerelease=false',
      '-f', `body=${JSON.stringify(manifest)}`,
    ]);
  }

  async putManifest(repository: string, manifest: ProductReleaseManifest): Promise<void> {
    const release = await this.readReleaseByTag(repository, manifest.productVersion);
    if (!release.upload_url) throw new Error(`Release v${manifest.productVersion} has no upload_url`);
    const existing = release.assets.filter(asset => asset.name === 'product-release.json');
    if (existing.length > 1) throw new Error(`Release v${manifest.productVersion} has multiple product-release.json assets`);
    await this.runner.run('gh', [
      'api', '--method', 'PATCH', `repos/${repository}/releases/${release.id}`,
      '-f', `body=${JSON.stringify(manifest)}`,
    ]);
    if (existing[0]) {
      await this.runner.run('gh', ['api', '--method', 'DELETE', `repos/${repository}/releases/assets/${existing[0].id}`]);
    }
    const uploadUrl = release.upload_url.replace('{?name,label}', '?name=product-release.json');
    const temporaryDirectory = await mkdtemp(join(tmpdir(), 'keco-product-release-'));
    const temporaryManifest = join(temporaryDirectory, 'product-release.json');
    try {
      await writeFile(temporaryManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      await this.runner.run('gh', [
        'api', '--method', 'POST', uploadUrl,
        '-H', 'Content-Type: application/octet-stream', '--input', temporaryManifest,
      ]);
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
    const verifiedRelease = await this.readReleaseByTag(repository, manifest.productVersion);
    const verifiedAssets = verifiedRelease.assets.filter(asset => asset.name === 'product-release.json');
    if (verifiedAssets.length !== 1) throw new Error(`Release v${manifest.productVersion} must have exactly one product-release.json asset`);
    const verifiedManifest = await this.readManifestAsset(verifiedAssets[0]);
    if (JSON.stringify(verifiedManifest) !== JSON.stringify(manifest)) {
      throw new Error(`Release v${manifest.productVersion} product-release.json does not match the requested manifest`);
    }
  }

  async dispatchWorkflow(repository: string, workflow: string, ref: string, inputs: WorkflowInputs): Promise<WorkflowDispatch> {
    const existingRuns = await this.listWorkflowRuns(repository, workflow);
    const releaseId = String(inputs.release_id ?? '');
    const latestCorrelated = existingRuns
      .filter(run => releaseId.length > 0 && run.displayTitle.includes(releaseId))
      .sort((left, right) => right.databaseId - left.databaseId)[0];
    if (latestCorrelated && (latestCorrelated.status !== 'completed' || latestCorrelated.conclusion === 'success')) {
      return { existingRunIds: [], expectedRunId: latestCorrelated.databaseId };
    }
    if (this.pollDeadlineMs - this.now() < this.minimumDispatchLeaseMs) {
      throw new ReleaseControllerLeaseExpiredError(workflow, releaseId);
    }
    const existingRunIds = existingRuns.map(run => run.databaseId);
    const inputArgs = Object.entries(inputs)
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([name, value]) => ['-f', `${name}=${String(value)}`]);
    await this.runner.run('gh', ['workflow', 'run', workflow, '--repo', repository, '--ref', ref, ...inputArgs]);
    return { existingRunIds };
  }

  private async listWorkflowRuns(repository: string, workflow: string): Promise<WorkflowRun[]> {
    const result = await this.runner.run('gh', [
      'run', 'list', '--repo', repository, '--workflow', workflow, '--limit', '100',
      '--json', 'databaseId,displayTitle,status,conclusion,url',
    ]);
    return z.array(workflowRunSchema).parse(JSON.parse(result.stdout));
  }

  private async sleepUntilNextPoll(): Promise<void> {
    const remaining = this.pollDeadlineMs - this.now();
    if (remaining > 0) await this.sleep(Math.min(this.pollIntervalMs, remaining));
  }

  async waitForWorkflow(repository: string, workflow: string, releaseId: string, dispatch: WorkflowDispatch): Promise<WorkflowRun> {
    const existingRunIds = new Set(dispatch.existingRunIds);
    for (let attempt = 0; attempt < this.maxPollAttempts && this.now() < this.pollDeadlineMs; attempt += 1) {
      const runs = await this.listWorkflowRuns(repository, workflow);
      const latest = runs
        .filter(run => dispatch.expectedRunId === undefined
          ? !existingRunIds.has(run.databaseId) && run.displayTitle.includes(releaseId)
          : run.databaseId === dispatch.expectedRunId)
        .sort((left, right) => right.databaseId - left.databaseId)[0];
      if (latest?.status === 'completed') {
        if (latest.conclusion !== 'success') {
          throw new Error(`${workflow} failed for release ID ${releaseId}: ${latest.conclusion}`);
        }
        return latest;
      }
      if (attempt + 1 < this.maxPollAttempts) await this.sleepUntilNextPoll();
    }
    if (this.now() >= this.pollDeadlineMs) {
      throw new ReleaseControllerLeaseExpiredError(workflow, releaseId);
    }
    throw new Error(`Stopped waiting for ${workflow} release ID ${releaseId} after reaching the polling attempt limit`);
  }

  async waitForCommitWorkflow(repository: string, workflow: string, commit: string): Promise<CommitWorkflowRun> {
    if (!commitPattern.test(commit)) throw new Error(`Invalid workflow commit: ${commit}`);
    for (let attempt = 0; attempt < this.maxPollAttempts && this.now() < this.pollDeadlineMs; attempt += 1) {
      const result = await this.runner.run('gh', [
        'run', 'list', '--repo', repository, '--workflow', workflow, '--commit', commit,
        '--event', 'push', '--limit', '20', '--json', 'databaseId,headSha,status,conclusion,url',
      ]);
      const latest = z.array(commitWorkflowRunSchema).parse(JSON.parse(result.stdout))
        .filter(run => run.headSha === commit)
        .sort((left, right) => right.databaseId - left.databaseId)[0];
      if (latest?.status === 'completed') {
        if (latest.conclusion !== 'success') {
          throw new Error(`${workflow} failed for commit ${commit}: ${latest.conclusion}`);
        }
        return latest;
      }
      if (attempt + 1 < this.maxPollAttempts) await this.sleepUntilNextPoll();
    }
    throw new Error(`Timed out waiting for ${workflow} on commit ${commit}`);
  }

  private async readDesktopRelease(
    repository: string,
    manifest: ProductReleaseManifest,
    expectedDraft: boolean,
    existingRelease?: z.infer<typeof githubReleaseSchema>,
  ): Promise<DesktopReleaseMetadata> {
    const release = existingRelease ?? await this.findDesktopRelease(repository, manifest, expectedDraft);
    if (release.draft !== expectedDraft || release.prerelease) {
      throw new Error(`Desktop v${manifest.productVersion} is not the expected stable ${expectedDraft ? 'draft' : 'published release'}`);
    }
    if (release.target_commitish !== manifest.desktopCommit) throw new Error('Desktop release target does not match the reserved desktop commit');
    const expectedTag = `v${manifest.productVersion}`;
    if (release.draft) {
      if (release.tag_name !== expectedTag && !/^untagged-[a-f0-9]+$/.test(release.tag_name)) {
        throw new Error('Desktop draft tag is neither the product tag nor a GitHub draft placeholder');
      }
    } else if (release.tag_name !== expectedTag) {
      throw new Error('Published desktop release tag does not match the product version');
    }
    await this.assertReleaseTag(
      repository,
      expectedTag,
      manifest.desktopCommit,
      !release.draft,
      'desktopCommit',
    );
    assertExactNames(release.assets.map(asset => asset.name), expectedDesktopAssetNames(manifest.productVersion), 'Desktop release asset');

    const metadataAsset = release.assets.find(asset => asset.name === 'desktop-release.json');
    if (!metadataAsset?.url) throw new Error('Desktop release metadata asset has no API URL');
    const metadataResult = await this.runner.run('gh', ['api', metadataAsset.url, '-H', 'Accept: application/octet-stream']);
    const metadata = desktopMetadataSchema.parse(JSON.parse(metadataResult.stdout));
    sameReleaseIdentity(metadata, manifest);
    if (metadata.releaseUrl !== `https://github.com/${repository}/releases/tag/v${manifest.productVersion}`) {
      throw new Error('Desktop release URL does not match its repository and version');
    }

    const installerAssets = release.assets.filter(asset => asset.name !== 'desktop-release.json');
    assertExactNames(metadata.assets.map(asset => asset.name), installerAssets.map(asset => asset.name), 'Desktop metadata asset');
    for (const expected of metadata.assets) {
      const actual = installerAssets.find(asset => asset.name === expected.name);
      if (actual?.size !== expected.size || actual.digest !== `sha256:${expected.sha256}`) {
        throw new Error(`Desktop asset metadata does not match GitHub asset: ${expected.name}`);
      }
    }
    return metadata;
  }

  private async findDesktopRelease(
    repository: string,
    manifest: ProductReleaseManifest,
    expectedDraft?: boolean,
  ): Promise<z.infer<typeof githubReleaseSchema>> {
    const matches: Array<z.infer<typeof githubReleaseSchema>> = [];
    for (const release of await this.listReleases(repository)) {
      if (release.prerelease || release.target_commitish !== manifest.desktopCommit) continue;
      if (expectedDraft !== undefined && release.draft !== expectedDraft) continue;
      if (!release.draft && release.tag_name !== `v${manifest.productVersion}`) continue;
      if (!release.body) continue;
      try {
        const metadata = desktopMetadataSchema.parse(JSON.parse(release.body));
        const identityMatches = metadata.productVersion === manifest.productVersion
          && metadata.releaseId === manifest.releaseId
          && metadata.webCommit === manifest.webCommit
          && metadata.desktopCommit === manifest.desktopCommit
          && metadata.desktopProtocolVersion === manifest.desktopProtocolVersion;
        if (identityMatches) matches.push(release);
      } catch {
        // Human-authored and unrelated releases do not participate in desktop release recovery.
      }
    }
    if (matches.length !== 1) {
      throw new Error(`Expected exactly one correlated desktop release; found ${matches.length}`);
    }
    return matches[0];
  }

  async readDesktopDraft(repository: string, manifest: ProductReleaseManifest): Promise<DesktopReleaseMetadata> {
    return this.readDesktopRelease(repository, manifest, true);
  }

  async publishRelease(repository: string, manifest: ProductReleaseManifest, kind: 'desktop' | 'studio'): Promise<void> {
    const release = kind === 'desktop'
      ? await this.findDesktopRelease(repository, manifest)
      : await this.readReleaseByTag(repository, manifest.productVersion);
    if (!release.draft) {
      if (kind === 'desktop') {
        await this.readDesktopRelease(repository, manifest, false, release);
      } else {
        if (release.prerelease) throw new Error(`Studio v${manifest.productVersion} is a prerelease`);
        assertExactNames(release.assets.map(asset => asset.name), ['product-release.json'], 'Studio release asset');
        const actual = await this.readReleaseManifest(repository, release);
        if (!actual || JSON.stringify(actual) !== JSON.stringify(manifest)) {
          throw new Error(`Studio v${manifest.productVersion} manifest identity does not match`);
        }
      }
      return;
    }
    if (kind === 'desktop') {
      await this.readDesktopRelease(repository, manifest, true, release);
    } else {
      assertExactNames(release.assets.map(asset => asset.name), ['product-release.json'], 'Studio release asset');
      const actual = await this.readReleaseManifest(repository, release);
      if (!actual || JSON.stringify(actual) !== JSON.stringify(manifest)) {
        throw new Error(`Studio v${manifest.productVersion} manifest identity does not match`);
      }
    }
    await this.lockReleaseTag(
      repository,
      kind === 'desktop' ? `v${manifest.productVersion}` : release.tag_name,
      kind === 'desktop' ? manifest.desktopCommit : manifest.webCommit,
      kind === 'desktop' ? 'desktopCommit' : 'webCommit',
    );
    const publishArgs = ['api', '--method', 'PATCH', `repos/${repository}/releases/${release.id}`, '-F', 'draft=false'];
    if (kind === 'desktop') publishArgs.push('-f', `tag_name=v${manifest.productVersion}`);
    await this.runner.run('gh', publishArgs);
    await this.assertReleaseTag(
      repository,
      kind === 'desktop' ? `v${manifest.productVersion}` : release.tag_name,
      kind === 'desktop' ? manifest.desktopCommit : manifest.webCommit,
      true,
      kind === 'desktop' ? 'desktopCommit' : 'webCommit',
    );
  }
}
