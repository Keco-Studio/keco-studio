import { createHash, createPrivateKey } from 'node:crypto';
import {
  chmod, lstat, mkdtemp, readFile, realpath, rename, rm, writeFile,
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
const OFFICIAL_SKILL_COUNT = 14;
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
  let before;
  try {
    before = await lstat(keyFile);
  } catch {
    fail();
  }
  if (before.isSymbolicLink() || !before.isFile() || before.size > MAX_KEY_BYTES) fail();

  let bytes;
  let after;
  try {
    bytes = await readFile(keyFile);
    after = await lstat(keyFile);
  } catch {
    fail();
  }
  if (after.isSymbolicLink() || !after.isFile() || before.dev !== after.dev || before.ino !== after.ino
    || before.size !== after.size || bytes.length !== before.size) {
    fail();
  }

  try {
    const key = createPrivateKey(bytes);
    if (key.asymmetricKeyType !== 'ed25519') fail();
  } catch {
    fail();
  }
  return bytes;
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

async function validateOutputPath(outputValue) {
  const output = path.resolve(outputValue);
  const parent = path.dirname(output);
  if (path.basename(output).length === 0) fail();

  let parentStat;
  let canonicalParent;
  try {
    parentStat = await lstat(parent);
    canonicalParent = await realpath(parent);
  } catch {
    fail();
  }
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory() || canonicalParent !== parent) fail();
  await assertMissing(output);
  return { output, parent };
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

async function buildArtifacts({ baseUrl, generatedAt, privateKeyPem, sequence, stagingDirectory }) {
  const skills = await readDistributionMetadata();
  const registryEntries = [];

  for (const metadata of skills) {
    const { archive, manifest } = await buildSkillPackage({ repositoryRoot, metadata });
    const archiveName = `${metadata.id}-${metadata.version}.zip`;
    const signature = signDetached(archive, privateKeyPem);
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
  const registrySignature = signDetached(registryBytes, privateKeyPem);
  await writeArtifact(stagingDirectory, 'registry-v1.json', registryBytes);
  await writeArtifact(stagingDirectory, 'registry-v1.json.sig', registrySignature);
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const sequence = parseSequence(args.sequence);
  if (args['base-url'] !== APPROVED_BASE_URL) fail();
  const generatedAt = parseGeneratedAt(process.env);
  const privateKeyPem = await readPrivateKey(path.resolve(args['key-file']));
  const { output, parent } = await validateOutputPath(args.output);

  let stagingDirectory;
  try {
    stagingDirectory = await mkdtemp(path.join(parent, `.${path.basename(output)}.tmp-`));
    await buildArtifacts({
      baseUrl: args['base-url'],
      generatedAt,
      privateKeyPem,
      sequence,
      stagingDirectory,
    });
    await assertMissing(output);
    await rename(stagingDirectory, output);
    stagingDirectory = undefined;
  } finally {
    if (stagingDirectory) await rm(stagingDirectory, { recursive: true, force: true });
  }
}

main().catch(() => {
  process.stderr.write('skill_registry_failed\n');
  process.exitCode = 1;
});
