import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

import { validateSkillMetadata } from './contracts.mjs';
import { assertNoPortableCollisions, normalizePortablePath } from './portable-path.mjs';

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 128 * 1024 * 1024;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_FILE_COUNT = 2048;
const MAX_MANIFEST_BYTES = 256 * 1024;
const FIXED_ZIP_DATE = new Date(Date.UTC(2000, 0, 1, 0, 0, 0));
const UTF8_LEXICAL_ORDER = (left, right) => Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });

function fail(code) {
  throw new Error(code);
}

function sha256(bytes) {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

function isContained(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function lstatDirectory(directory, code) {
  let stat;
  try {
    stat = await lstat(directory);
  } catch {
    fail(code);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail(code);
}

function createLimitTracker() {
  return { fileCount: 0, expandedBytes: 0 };
}

function accountFileLimits(limits, size) {
  if (size > MAX_FILE_BYTES) fail('package_file_size_limit');
  limits.fileCount += 1;
  if (limits.fileCount > MAX_FILE_COUNT) fail('package_file_count_limit');
  limits.expandedBytes += size;
  if (limits.expandedBytes > MAX_EXPANDED_BYTES) fail('package_expanded_size_limit');
}

async function readRegularFile(file, limits) {
  let before;
  try {
    before = await lstat(file);
  } catch {
    fail('invalid_package_source');
  }
  if (before.isSymbolicLink() || !before.isFile()) fail('invalid_package_source');
  accountFileLimits(limits, before.size);

  const bytes = await readFile(file);
  const after = await lstat(file);
  if (after.isSymbolicLink() || !after.isFile() || before.dev !== after.dev || before.ino !== after.ino
    || before.size !== after.size || before.size !== bytes.length) {
    fail('invalid_package_source');
  }
  return bytes;
}

async function collectSkillFiles(skillRoot, limits) {
  const files = [];

  async function visit(directory, prefix) {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => UTF8_LEXICAL_ORDER(left.name, right.name));
    for (const entry of entries) {
      if (entry.name === '__pycache__' || /\.py[co]$/u.test(entry.name)) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = path.join(directory, entry.name);
      const stat = await lstat(fullPath);
      if (stat.isSymbolicLink()) fail('invalid_package_source');
      if (stat.isDirectory()) {
        await visit(fullPath, relative);
      } else if (stat.isFile()) {
        const name = normalizePortablePath(relative);
        if (name === 'keco-skill.json') fail('reserved_package_path');
        files.push({ name, bytes: await readRegularFile(fullPath, limits) });
      } else {
        fail('invalid_package_source');
      }
    }
  }

  await lstatDirectory(skillRoot, 'invalid_package_source');
  await visit(skillRoot, '');
  return files;
}

async function resolveLayout(repositoryRoot, skillId) {
  const root = path.resolve(repositoryRoot);
  const officialRoot = path.join(root, 'plugins', 'keco-codex');
  const officialSkillRoot = path.join(officialRoot, 'skills', skillId);

  try {
    await lstatDirectory(officialRoot, 'invalid_package_source');
    await lstatDirectory(path.join(officialRoot, 'skills'), 'invalid_package_source');
    return { skillRoot: officialSkillRoot, sharedRoot: officialRoot, fixtureSharedRoot: null };
  } catch (error) {
    if (error instanceof Error && error.message !== 'invalid_package_source') throw error;
  }

  const fixtureSkillRoot = path.join(root, skillId);
  const fixtureSharedRoot = path.join(root, 'shared');
  await lstatDirectory(fixtureSkillRoot, 'invalid_package_source');
  await lstatDirectory(fixtureSharedRoot, 'invalid_package_source');
  return { skillRoot: fixtureSkillRoot, sharedRoot: root, fixtureSharedRoot };
}

async function collectDeclaredSharedFiles(layout, sharedReferences, limits) {
  const sharedFiles = [];
  for (const reference of sharedReferences) {
    const source = normalizePortablePath(reference.source);
    const destination = normalizePortablePath(reference.destination);
    let fullPath = path.resolve(layout.sharedRoot, source);
    if (!isContained(layout.sharedRoot, fullPath) || !(await pathExists(fullPath))) {
      if (!layout.fixtureSharedRoot) fail('missing_shared_reference');
      fullPath = path.resolve(layout.fixtureSharedRoot, path.basename(source));
      if (!isContained(layout.fixtureSharedRoot, fullPath)) fail('missing_shared_reference');
    }
    sharedFiles.push({ name: destination, bytes: await readRegularFile(fullPath, limits) });
  }
  return sharedFiles;
}

async function pathExists(candidate) {
  try {
    await lstat(candidate);
    return true;
  } catch {
    return false;
  }
}

function decodeUtf8(bytes, code) {
  try {
    return UTF8_DECODER.decode(bytes);
  } catch {
    fail(code);
  }
}

function replaceSharedReferences(skillBytes, sharedReferences) {
  let skill = decodeUtf8(skillBytes, 'invalid_skill_markdown');
  for (const reference of sharedReferences) {
    const { from, to } = reference.replace;
    const first = skill.indexOf(from);
    if (first === -1 || skill.indexOf(from, first + from.length) !== -1) {
      fail('invalid_shared_reference_substitution');
    }
    skill = `${skill.slice(0, first)}${to}${skill.slice(first + from.length)}`;
  }
  return Buffer.from(skill, 'utf8');
}

function parseSkillName(skillBytes) {
  const skill = decodeUtf8(skillBytes, 'invalid_skill_markdown');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(skill);
  const name = frontmatter && /^name:\s*([^\r\n]+?)\s*$/mu.exec(frontmatter[1]);
  if (!name) fail('invalid_skill_frontmatter');
  return name[1].replace(/^(?:"|')|(?:"|')$/gu, '');
}

function decodeLinkTarget(rawTarget) {
  try {
    return decodeURIComponent(rawTarget);
  } catch {
    fail('invalid_markdown_link');
  }
}

function resolveRelativeMarkdownTarget(from, target) {
  if (target.includes('\\') || target.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(target)) {
    fail('invalid_markdown_link');
  }
  const components = from.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (components.length === 0) fail('invalid_markdown_link');
      components.pop();
    } else {
      components.push(segment);
    }
  }
  if (components.length === 0) fail('invalid_markdown_link');
  return components.join('/');
}

function validateMarkdownLinks(files) {
  const available = new Set(files.map((file) => file.name));
  const markdownLink = /!?\[[^\]]*\]\(\s*(<[^>\r\n]+>|[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/gu;
  const referenceDefinition = /^[ \t]{0,3}\[[^\]]+\]:[ \t]*(?:\r?\n[ \t]+)?(<[^>\r\n]+>|[^\s]+)(?:[ \t]+.*)?$/gmu;

  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.md')) continue;
    const markdown = decodeUtf8(file.bytes, 'invalid_skill_markdown');
    const validateTarget = (rawTarget) => {
      let target = rawTarget;
      if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
      if (/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(target)) return;
      const decoded = decodeLinkTarget(target);
      const pathTarget = decoded.split(/[?#]/u, 1)[0];
      if (pathTarget === '') return;
      const resolved = resolveRelativeMarkdownTarget(file.name, pathTarget);
      if (!available.has(resolved)) fail('unresolved_markdown_link');
    };
    for (const match of markdown.matchAll(markdownLink)) {
      validateTarget(match[1]);
    }
    for (const match of markdown.matchAll(referenceDefinition)) {
      validateTarget(match[1]);
    }
  }
}

function assertFinalPackageLimits(files) {
  const limits = createLimitTracker();
  for (const file of files) accountFileLimits(limits, file.bytes.length);
}

function sortZipEntries(archive) {
  const endOfCentralDirectory = archive.lastIndexOf(Buffer.from([0x50, 0x4B, 0x05, 0x06]));
  if (endOfCentralDirectory < 0) fail('invalid_generated_zip');
  const centralOffset = archive.readUInt32LE(endOfCentralDirectory + 16);
  const centralSize = archive.readUInt32LE(endOfCentralDirectory + 12);
  const entries = [];
  let offset = centralOffset;
  while (offset < centralOffset + centralSize) {
    if (archive.readUInt32LE(offset) !== 0x02014B50) fail('invalid_generated_zip');
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const length = 46 + nameLength + extraLength + commentLength;
    const localOffset = archive.readUInt32LE(offset + 42);
    entries.push({
      name: archive.subarray(offset + 46, offset + 46 + nameLength).toString('utf8'),
      central: archive.subarray(offset, offset + length),
      localOffset,
    });
    offset += length;
  }
  const localOffsets = entries.map((entry) => entry.localOffset).sort((left, right) => left - right);
  const localEnd = new Map(localOffsets.map((start, index) => [start, localOffsets[index + 1] ?? centralOffset]));
  for (const entry of entries) entry.local = archive.subarray(entry.localOffset, localEnd.get(entry.localOffset));
  entries.sort((left, right) => UTF8_LEXICAL_ORDER(left.name, right.name));

  let nextLocalOffset = 0;
  const locals = [];
  const central = [];
  for (const entry of entries) {
    const record = Buffer.from(entry.central);
    record.writeUInt32LE(nextLocalOffset, 42);
    locals.push(entry.local);
    central.push(record);
    nextLocalOffset += entry.local.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.from(archive.subarray(endOfCentralDirectory));
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(nextLocalOffset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

function displayNameFor(id) {
  return id.split('-').map((part) => part === 'keco' ? 'Keco' : `${part[0].toUpperCase()}${part.slice(1)}`).join(' ');
}

export async function buildSkillPackage({ repositoryRoot, metadata }) {
  validateSkillMetadata(metadata);
  if (typeof repositoryRoot !== 'string' || repositoryRoot.length === 0) fail('invalid_package_source');

  const layout = await resolveLayout(repositoryRoot, metadata.id);
  const limits = createLimitTracker();
  const files = await collectSkillFiles(layout.skillRoot, limits);
  const skill = files.find((file) => file.name === 'SKILL.md');
  if (!skill || parseSkillName(skill.bytes) !== metadata.id) fail('invalid_skill_frontmatter');

  skill.bytes = replaceSharedReferences(skill.bytes, metadata.sharedReferences);
  files.push(...await collectDeclaredSharedFiles(layout, metadata.sharedReferences, limits));
  try {
    assertNoPortableCollisions([...files.map((file) => file.name), 'keco-skill.json']);
  } catch (error) {
    if (error instanceof Error && error.message === 'portable_path_collision') fail('reserved_package_path');
    throw error;
  }
  files.sort((left, right) => UTF8_LEXICAL_ORDER(left.name, right.name));
  validateMarkdownLinks(files);

  const manifest = {
    schemaVersion: 1,
    id: metadata.id,
    displayName: displayNameFor(metadata.id),
    version: metadata.version,
    description: metadata.description,
    entry: 'SKILL.md',
    minRuntimeVersion: '1.0.0',
    requiredMcp: metadata.requiredMcp,
    permissions: metadata.permissions,
    files: Object.fromEntries(files.map((file) => [file.name, sha256(file.bytes)])),
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  if (manifestBytes.length > MAX_MANIFEST_BYTES) fail('package_manifest_size_limit');
  const archiveFiles = [...files, { name: 'keco-skill.json', bytes: manifestBytes }]
    .sort((left, right) => UTF8_LEXICAL_ORDER(left.name, right.name));
  assertFinalPackageLimits(archiveFiles);

  const zip = new JSZip();
  for (const file of archiveFiles) {
    zip.file(file.name, file.bytes, {
      binary: true,
      createFolders: false,
      date: FIXED_ZIP_DATE,
      unixPermissions: 0o100600,
    });
  }
  const generatedArchive = await zip.generateAsync({
    type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE',
    compressionOptions: { level: 9 }, streamFiles: false,
  });
  if (generatedArchive.length > MAX_ARCHIVE_BYTES) fail('package_archive_size_limit');
  const archive = sortZipEntries(generatedArchive);

  return { archive, manifest };
}
