import { spawn } from 'node:child_process';
import { createHash, createPrivateKey } from 'node:crypto';
import { constants } from 'node:fs';
import {
  chmod, lstat, mkdtemp, open, readFile, readdir, rmdir, unlink, writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSkillPackage } from './skill-packaging/package-builder.mjs';
import { validateRegistry, validateSkillMetadata } from './skill-packaging/contracts.mjs';
import { signDetached } from './skill-packaging/signing.mjs';

const APPROVED_BASE_URL = 'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog';
const FLAGS = new Set(['--sequence', '--base-url', '--key-file', '--output']);
const MAX_KEY_BYTES = 64 * 1024;
const MAX_REGISTRY_BYTES = 4 * 1024 * 1024;
const MAX_REGISTRY_ENTRIES = 1000;
const OFFICIAL_SKILL_COUNT = 16;
const TRUSTED_MV = '/usr/bin/mv';
const repositoryRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function fail() {
  throw new Error('skill_registry_failed');
}

function parseArguments(argv) {
  if (argv.length !== FLAGS.size * 2) fail();
  const parsed = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!FLAGS.has(flag) || parsed.has(flag) || typeof value !== 'string'
      || value.length === 0 || value.startsWith('--')) {
      fail();
    }
    parsed.set(flag, value);
  }
  if (parsed.size !== FLAGS.size) fail();
  return Object.fromEntries([...parsed].map(([flag, value]) => [flag.slice(2), value]));
}

function parseSequence(value) {
  if (!/^[1-9]\d*$/u.test(value)) fail();
  const sequence = Number(value);
  if (!Number.isSafeInteger(sequence)) fail();
  return sequence;
}

function parseGeneratedAt(environment) {
  if (!Object.prototype.hasOwnProperty.call(environment, 'SOURCE_DATE_EPOCH')) {
    return new Date().toISOString();
  }
  const value = environment.SOURCE_DATE_EPOCH;
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/u.test(value)) fail();
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds) || seconds > 8_640_000_000_000) fail();
  try {
    return new Date(seconds * 1000).toISOString();
  } catch {
    fail();
  }
}

async function readPrivateKey(keyFile) {
  let handle;
  let bytes;
  try {
    handle = await open(
      keyFile,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const before = await handle.stat();
    if (!before.isFile() || before.size > MAX_KEY_BYTES) fail();

    bytes = Buffer.alloc(MAX_KEY_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    const after = await handle.stat();
    if (!after.isFile() || before.dev !== after.dev || before.ino !== after.ino
      || before.size !== after.size || length !== before.size || length > MAX_KEY_BYTES) {
      fail();
    }

    const key = createPrivateKey(bytes.subarray(0, length));
    if (key.asymmetricKeyType !== 'ed25519') fail();
    return key;
  } catch {
    fail();
  } finally {
    bytes?.fill(0);
    if (handle) await handle.close().catch(() => {});
  }
}

async function assertMissing(candidate) {
  try {
    await lstat(candidate);
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return;
    fail();
  }
  fail();
}

function sameFile(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

async function openOutputParent(outputValue) {
  const output = path.resolve(outputValue);
  const parent = path.dirname(output);
  const outputName = path.basename(output);
  if (outputName.length === 0) fail();

  let handle;
  try {
    handle = await open(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isDirectory()) fail();
    const boundParent = `/proc/${process.pid}/fd/${handle.fd}`;
    await assertMissing(path.join(boundParent, outputName));
    return { boundParent, handle, outputName, parent, stat };
  } catch {
    if (handle) await handle.close().catch(() => {});
    fail();
  }
}

async function assertParentUnchanged(parent, originalStat) {
  let handle;
  try {
    handle = await open(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const currentStat = await handle.stat();
    if (!currentStat.isDirectory() || !sameFile(currentStat, originalStat)) fail();
  } catch {
    fail();
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function runTrustedMove(source, destination) {
  return new Promise((resolve) => {
    const child = spawn(TRUSTED_MV, ['-T', '--no-clobber', '--', source, destination], {
      stdio: 'ignore',
    });
    child.once('error', () => resolve(null));
    child.once('close', (code, signal) => resolve(signal === null ? code : null));
  });
}

async function pathMissing(candidate) {
  try {
    await lstat(candidate);
    return false;
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return true;
    fail();
  }
}

async function commitNoReplace(stagingDirectory, output, stagingStat) {
  const currentStat = await lstat(stagingDirectory);
  if (!currentStat.isDirectory() || !sameFile(currentStat, stagingStat)) fail();
  const code = await runTrustedMove(stagingDirectory, output);
  if (code !== 0 || !(await pathMissing(stagingDirectory))) fail();
  let outputStat;
  try {
    outputStat = await lstat(output);
  } catch {
    fail();
  }
  if (!outputStat.isDirectory() || !sameFile(outputStat, stagingStat)) fail();
}

async function removeEmptyPathIfSame(candidate, expectedStat) {
  let currentStat;
  try {
    currentStat = await lstat(candidate);
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return;
    fail();
  }
  if (!currentStat.isDirectory() || !sameFile(currentStat, expectedStat)) return;
  try {
    await rmdir(candidate);
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return;
    fail();
  }
}

async function cleanupBoundStaging(boundDirectory, stagingDirectory, output, stagingStat) {
  const entries = await readdir(boundDirectory);
  for (const name of entries) await unlink(path.join(boundDirectory, name));
  await removeEmptyPathIfSame(stagingDirectory, stagingStat);
  await removeEmptyPathIfSame(output, stagingStat);
}

async function writeArtifact(directory, name, bytes) {
  const destination = path.join(directory, name);
  await writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
  await chmod(destination, 0o600);
}

function sha256(bytes) {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

async function readDistributionMetadata() {
  let metadata;
  try {
    metadata = JSON.parse(await readFile(
      path.join(repositoryRoot, 'plugins', 'keco-codex', 'skill-distribution.json'),
      'utf8',
    ));
  } catch {
    fail();
  }
  if (metadata?.schemaVersion !== 1 || !Array.isArray(metadata.skills)
    || metadata.skills.length !== OFFICIAL_SKILL_COUNT
    || metadata.skills.length > MAX_REGISTRY_ENTRIES) {
    fail();
  }
  for (const skill of metadata.skills) validateSkillMetadata(skill);
  const sorted = [...metadata.skills].sort((left, right) => Buffer.compare(
    Buffer.from(left.id, 'utf8'), Buffer.from(right.id, 'utf8'),
  ));
  if (new Set(sorted.map(({ id }) => id)).size !== sorted.length) fail();
  return sorted;
}

async function buildArtifacts({ baseUrl, generatedAt, privateKey, sequence, stagingDirectory }) {
  const skills = await readDistributionMetadata();
  const registryEntries = [];

  for (const metadata of skills) {
    const { archive, manifest } = await buildSkillPackage({ repositoryRoot, metadata });
    const archiveName = `${metadata.id}-${metadata.version}.zip`;
    const signature = signDetached(archive, privateKey);
    await writeArtifact(stagingDirectory, archiveName, archive);
    await writeArtifact(stagingDirectory, `${archiveName}.sig`, signature);
    registryEntries.push({
      id: metadata.id,
      name: manifest.displayName,
      description: metadata.description,
      latestVersion: metadata.version,
      archiveSha256: sha256(archive),
      archiveUrl: `${baseUrl}/${archiveName}`,
      signatureUrl: `${baseUrl}/${archiveName}.sig`,
      changelog: 'Initial release.',
    });
  }

  const registry = {
    schemaVersion: 1,
    sequence,
    generatedAt,
    skills: registryEntries,
  };
  validateRegistry(registry);
  const registryBytes = Buffer.from(`${JSON.stringify(registry, null, 2)}\n`, 'utf8');
  if (registryBytes.length > MAX_REGISTRY_BYTES) fail();
  const registrySignature = signDetached(registryBytes, privateKey);
  await writeArtifact(stagingDirectory, 'registry-v1.json', registryBytes);
  await writeArtifact(stagingDirectory, 'registry-v1.json.sig', registrySignature);
}

async function main() {
  if (process.platform !== 'linux') fail();
  const args = parseArguments(process.argv.slice(2));
  const sequence = parseSequence(args.sequence);
  if (args['base-url'] !== APPROVED_BASE_URL) fail();
  const generatedAt = parseGeneratedAt(process.env);
  const privateKey = await readPrivateKey(path.resolve(args['key-file']));
  const outputParent = await openOutputParent(args.output);
  const output = path.join(outputParent.boundParent, outputParent.outputName);

  let stagingDirectory;
  let stagingCreatedStat;
  let stagingHandle;
  let stagingStat;
  let boundStaging;
  let stagingVerified = false;
  let succeeded = false;
  try {
    stagingDirectory = await mkdtemp(path.join(
      outputParent.boundParent,
      `.${outputParent.outputName}.tmp-`,
    ));
    stagingCreatedStat = await lstat(stagingDirectory);
    stagingHandle = await open(
      stagingDirectory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    boundStaging = `/proc/${process.pid}/fd/${stagingHandle.fd}`;
    stagingStat = await stagingHandle.stat();
    if (!stagingStat.isDirectory() || !sameFile(stagingCreatedStat, stagingStat)) fail();
    await stagingHandle.chmod(0o700);
    const currentStagingStat = await lstat(stagingDirectory);
    if (!currentStagingStat.isDirectory() || !sameFile(currentStagingStat, stagingStat)) fail();
    stagingVerified = true;
    await buildArtifacts({
      baseUrl: args['base-url'],
      generatedAt,
      privateKey,
      sequence,
      stagingDirectory: boundStaging,
    });
    await assertParentUnchanged(outputParent.parent, outputParent.stat);
    await commitNoReplace(stagingDirectory, output, stagingStat);
    await assertParentUnchanged(outputParent.parent, outputParent.stat);
    succeeded = true;
  } finally {
    try {
      if (!succeeded && stagingDirectory) {
        if (stagingVerified) {
          await cleanupBoundStaging(boundStaging, stagingDirectory, output, stagingStat);
        } else if (stagingCreatedStat) {
          await removeEmptyPathIfSame(stagingDirectory, stagingCreatedStat);
        }
      }
    } finally {
      if (stagingHandle) await stagingHandle.close().catch(() => {});
      await outputParent.handle.close().catch(() => {});
    }
  }
}

main().catch(() => {
  process.stderr.write('skill_registry_failed\n');
  process.exitCode = 1;
});
