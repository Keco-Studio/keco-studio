import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

const repositoryRoot = process.cwd();
const fixtureRoot = path.join(repositoryRoot, 'tests', 'fixtures', 'skill-packaging');
const fixtureMetadata = {
  id: 'good-skill',
  version: '1.0.0',
  description: 'Build a deterministic test Skill package.',
  requiredMcp: ['keco'],
  permissions: ['prompt:inject', 'mcp:keco:read'],
  sharedReferences: [{
    source: 'references/interaction-contract.md',
    destination: 'references/shared/interaction-contract.md',
    replace: {
      from: '../../references/interaction-contract.md',
      to: 'references/shared/interaction-contract.md',
    },
  }],
};

const contractModule = path.join(repositoryRoot, 'scripts', 'skill-packaging', 'contracts.mjs');
const portablePathModule = path.join(repositoryRoot, 'scripts', 'skill-packaging', 'portable-path.mjs');
const packageBuilderModule = path.join(repositoryRoot, 'scripts', 'skill-packaging', 'package-builder.mjs');

function invokeContract(functionName: string, value: unknown): void {
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { readFileSync } from 'node:fs';
     const contracts = await import(process.argv[1]);
     try { contracts[process.argv[2]](JSON.parse(readFileSync(0, 'utf8'))); }
     catch (error) { console.error(error.message); process.exitCode = 1; }`,
    contractModule,
    functionName,
  ], { input: JSON.stringify(value), encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr.trim());
}

function invokeModule<T>(modulePath: string, functionName: string, value: unknown): T {
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { readFileSync } from 'node:fs';
     const module = await import(process.argv[1]);
     try {
       const value = JSON.parse(readFileSync(0, 'utf8'));
       const output = await module[process.argv[2]](value);
       console.log(JSON.stringify(output?.archive
         ? { archive: output.archive.toString('base64'), manifest: output.manifest }
         : output));
     } catch (error) { console.error(error.message); process.exitCode = 1; }`,
    modulePath,
    functionName,
  ], { input: JSON.stringify(value), encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return JSON.parse(result.stdout) as T;
}

function normalizePortablePath(pathname: string): string {
  return invokeModule<string>(portablePathModule, 'normalizePortablePath', pathname);
}

function assertNoPortableCollisions(paths: string[]): void {
  invokeModule<void>(portablePathModule, 'assertNoPortableCollisions', paths);
}

async function buildSkillPackage(args: { repositoryRoot: string; metadata: typeof fixtureMetadata }) {
  const output = invokeModule<{ archive: string; manifest: { files: Record<string, string> } }>(
    packageBuilderModule,
    'buildSkillPackage',
    args,
  );
  return { archive: Buffer.from(output.archive, 'base64'), manifest: output.manifest };
}

function createFixturePackage(markdown = readFileSync(path.join(fixtureRoot, 'good-skill', 'SKILL.md'), 'utf8')) {
  const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-package-'));
  const skillRoot = path.join(root, 'good-skill');
  const sharedRoot = path.join(root, 'shared');
  mkdirSync(skillRoot, { recursive: true });
  mkdirSync(sharedRoot, { recursive: true });
  writeFileSync(path.join(skillRoot, 'SKILL.md'), markdown);
  writeFileSync(
    path.join(sharedRoot, 'interaction-contract.md'),
    readFileSync(path.join(fixtureRoot, 'shared', 'interaction-contract.md')),
  );
  return {
    root,
    skillRoot,
    sharedRoot,
    cleanup() { rmSync(root, { recursive: true, force: true }); },
  };
}

function localZipEntryNames(archive: Buffer): string[] {
  const names = [];
  let offset = 0;
  while (offset + 30 <= archive.length && archive.readUInt32LE(offset) === 0x04034B50) {
    const compressedSize = archive.readUInt32LE(offset + 18);
    const nameLength = archive.readUInt16LE(offset + 26);
    const extraLength = archive.readUInt16LE(offset + 28);
    names.push(archive.subarray(offset + 30, offset + 30 + nameLength).toString('utf8'));
    offset += 30 + nameLength + extraLength + compressedSize;
  }
  return names;
}

describe('official Skill packaging contracts', () => {
  it.each(['../escape', '/absolute', 'a\\b', 'CON', 'name.', 'a/'.repeat(300)])(
    'rejects non-portable path: %s',
    (name) => {
      expect(() => normalizePortablePath(name)).toThrow('invalid_package_path');
    },
  );

  it('returns a valid path exactly as supplied', () => {
    expect(normalizePortablePath('references/e\u0301.md')).toBe('references/e\u0301.md');
  });

  it.each([['Readme', 'README'], ['name', 'name.'], ['é.md', 'é.md']])(
    'rejects portable collision %s / %s', (left, right) => {
      expect(() => assertNoPortableCollisions([left, right])).toThrow('portable_path_collision');
    },
  );

  it('builds a byte-identical self-contained package', async () => {
    const first = await buildSkillPackage({ repositoryRoot: fixtureRoot, metadata: fixtureMetadata });
    const second = await buildSkillPackage({ repositoryRoot: fixtureRoot, metadata: fixtureMetadata });

    expect(first.archive.equals(second.archive)).toBe(true);
    expect(createHash('sha256').update(first.archive).digest('hex'))
      .toBe(createHash('sha256').update(second.archive).digest('hex'));

    const zip = await JSZip.loadAsync(first.archive);
    const skill = await zip.file('SKILL.md')!.async('text');
    expect(skill).toContain('references/shared/interaction-contract.md');
    expect(skill).not.toContain('../../references/interaction-contract.md');
    expect(zip.file('references/shared/interaction-contract.md')).not.toBeNull();

    const packagedFiles = Object.keys(zip.files)
      .filter((name) => !zip.files[name].dir && name !== 'keco-skill.json')
      .sort();
    expect(Object.keys(first.manifest.files).sort()).toEqual(packagedFiles);
    expect(JSON.parse(await zip.file('keco-skill.json')!.async('text'))).toEqual(first.manifest);
    expect(Object.values(zip.files).every((file) => !file.dir)).toBe(true);
    expect(Object.values(zip.files).every((file) => file.date.toISOString() === '2000-01-01T00:00:00.000Z')).toBe(true);
    expect(Object.values(zip.files).every((file) => file.unixPermissions === 0o100600)).toBe(true);
    for (const file of packagedFiles) {
      const bytes = await zip.file(file)!.async('nodebuffer');
      expect(first.manifest.files[file]).toBe(`sha256:${createHash('sha256').update(bytes).digest('hex')}`);
    }
  });

  it.each(['keco-skill.json', 'KECO-SKILL.JSON'])('rejects a portable collision with the generated manifest: %s', async (name) => {
    const fixture = createFixturePackage();
    try {
      writeFileSync(path.join(fixture.skillRoot, name), '{}');
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata }))
        .rejects.toThrow('reserved_package_path');
    } finally {
      fixture.cleanup();
    }
  });

  it.each([
    ['inline encoded absolute path', '[bad](%2FSKILL.md)', 'invalid_markdown_link'],
    ['reference-style encoded escape', '[bad]: %2e%2e/%2e%2e/SKILL.md', 'invalid_markdown_link'],
    ['reference-style unresolved path', '[bad]: missing.md', 'unresolved_markdown_link'],
    ['once-decoded encoded absolute path', '[bad](%252FSKILL.md)', 'unresolved_markdown_link'],
    ['encoded external scheme', '[bad](https%3A%2F%2Fexample.test)', 'unresolved_markdown_link'],
    ['indented multiline reference destination', '[bad]:\n  missing.md', 'unresolved_markdown_link'],
  ])('rejects %s after Markdown target decoding', async (_name, markdown, expectedError) => {
    const fixture = createFixturePackage(`${readFileSync(path.join(fixtureRoot, 'good-skill', 'SKILL.md'), 'utf8')}\n${markdown}\n`);
    try {
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata }))
        .rejects.toThrow(expectedError);
    } finally {
      fixture.cleanup();
    }
  });

  it('allows anchor and scheme-qualified external Markdown links', async () => {
    const fixture = createFixturePackage(`${readFileSync(path.join(fixtureRoot, 'good-skill', 'SKILL.md'), 'utf8')}\n[local](#heading) [web](https://example.test/a)\n`);
    try {
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata })).resolves.toBeDefined();
    } finally {
      fixture.cleanup();
    }
  });

  it('rejects an oversized Skill file before attempting to read it', async () => {
    const fixture = createFixturePackage();
    const oversized = path.join(fixture.skillRoot, 'oversized.bin');
    try {
      writeFileSync(oversized, '');
      truncateSync(oversized, (32 * 1024 * 1024) + 1);
      chmodSync(oversized, 0o000);
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata }))
        .rejects.toThrow('package_file_size_limit');
    } finally {
      chmodSync(oversized, 0o600);
      fixture.cleanup();
    }
  });

  it('rejects an oversized declared shared file before attempting to read it', async () => {
    const fixture = createFixturePackage();
    const oversized = path.join(fixture.sharedRoot, 'interaction-contract.md');
    try {
      truncateSync(oversized, (32 * 1024 * 1024) + 1);
      chmodSync(oversized, 0o000);
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata }))
        .rejects.toThrow('package_file_size_limit');
    } finally {
      chmodSync(oversized, 0o600);
      fixture.cleanup();
    }
  });

  it('rejects a manifest above the 256 KiB package limit', async () => {
    await expect(buildSkillPackage({
      repositoryRoot: fixtureRoot,
      metadata: { ...fixtureMetadata, description: 'x'.repeat((256 * 1024) + 1) },
    })).rejects.toThrow('package_manifest_size_limit');
  });

  it('rejects a substitution that makes the emitted Skill exceed the per-file limit', async () => {
    const fixture = createFixturePackage();
    const replacement = fixtureMetadata.sharedReferences[0].replace;
    const frontmatter = '---\nname: good-skill\ndescription: A fixture used to test deterministic Skill packaging.\n---\n\n';
    try {
      writeFileSync(
        path.join(fixture.skillRoot, 'SKILL.md'),
        `${frontmatter}${'a'.repeat((32 * 1024 * 1024) - Buffer.byteLength(frontmatter) - replacement.from.length)}${replacement.from}`,
      );
      await expect(buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata }))
        .rejects.toThrow('package_file_size_limit');
    } finally {
      fixture.cleanup();
    }
  });

  it('emits numeric root file names in UTF-8 lexical ZIP order', async () => {
    const fixture = createFixturePackage();
    try {
      writeFileSync(path.join(fixture.skillRoot, '2'), 'two');
      writeFileSync(path.join(fixture.skillRoot, '10'), 'ten');
      const result = await buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata });
      expect(localZipEntryNames(result.archive)).toEqual([
        '10', '2', 'SKILL.md', 'keco-skill.json', 'references/shared/interaction-contract.md',
      ]);
    } finally {
      fixture.cleanup();
    }
  });

  it('builds every reviewed official Skill package', async () => {
    const metadata = JSON.parse(readFileSync('plugins/keco-codex/skill-distribution.json', 'utf8')) as {
      skills: Array<typeof fixtureMetadata>;
    };
    for (const skill of metadata.skills) {
      await expect(buildSkillPackage({ repositoryRoot, metadata: skill })).resolves.toBeDefined();
    }
  });

  it('accounts for every official skill and uses closed capability names', () => {
    const skills = readdirSync('plugins/keco-codex/skills', { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    const metadata = JSON.parse(
      readFileSync('plugins/keco-codex/skill-distribution.json', 'utf8'),
    ) as { schemaVersion: number; skills: Array<{ id: string }> };

    expect(metadata.schemaVersion).toBe(1);
    expect(metadata.skills.map((skill) => skill.id).sort()).toEqual(skills);
    for (const skill of metadata.skills) expect(() => invokeContract('validateSkillMetadata', skill)).not.toThrow();
  });

  it('rejects metadata with unknown capabilities or undeclared fields', () => {
    const metadata = JSON.parse(
      readFileSync('plugins/keco-codex/skill-distribution.json', 'utf8'),
    ) as { skills: Array<Record<string, unknown>> };
    const skill = metadata.skills[0];

    expect(() => invokeContract('validateSkillMetadata', { ...skill, permissions: ['shell:execute'] })).toThrow('invalid_permission');
    expect(() => invokeContract('validateSkillMetadata', { ...skill, requiredMcp: ['other'] })).toThrow('invalid_mcp_server');
    expect(() => invokeContract('validateSkillMetadata', { ...skill, unexpected: true })).toThrow('invalid_skill_metadata');
  });

  it('requires stable versions, valid IDs, and exact reference substitutions', () => {
    const valid = {
      id: 'keco-test-skill',
      version: '1.2.3',
      description: 'Test skill.',
      requiredMcp: ['keco'],
      permissions: ['prompt:inject', 'mcp:keco:read'],
      sharedReferences: [{
        source: 'references/interaction-contract.md',
        destination: 'references/shared/interaction-contract.md',
        replace: {
          from: '../../references/interaction-contract.md',
          to: 'references/shared/interaction-contract.md',
        },
      }],
    };

    expect(() => invokeContract('validateSkillMetadata', valid)).not.toThrow();
    expect(() => invokeContract('validateSkillMetadata', { ...valid, id: 'Keco-Test' })).toThrow('invalid_skill_id');
    expect(() => invokeContract('validateSkillMetadata', { ...valid, version: '1.2.3-beta.1' })).toThrow('invalid_version');
    expect(() => invokeContract('validateSkillMetadata', {
      ...valid,
      sharedReferences: [{ ...valid.sharedReferences[0], replace: { from: '../../other.md', to: 'other.md' } }],
    })).toThrow('invalid_shared_reference');
    expect(() => invokeContract('validateSkillMetadata', {
      ...valid,
      sharedReferences: [{
        source: 'skills/keco-godot-slice-preflight/references/shared-contract.md',
        destination: 'references/shared/shared-contract.md',
        replace: {
          from: '../keco-godot-slice-preflight/references/shared-contract.md',
          to: 'references/shared/shared-contract.md',
        },
      }],
    })).not.toThrow();
    expect(() => invokeContract('validateSkillMetadata', {
      ...valid,
      sharedReferences: [{
        source: 'skills/not-official/references/shared-contract.md',
        destination: 'references/shared/shared-contract.md',
        replace: {
          from: '../not-official/references/shared-contract.md',
          to: 'references/shared/shared-contract.md',
        },
      }],
    })).toThrow('invalid_shared_reference');
  });

  it('validates the bounded closed registry contract', () => {
    const registry = {
      schemaVersion: 1,
      sequence: 42,
      generatedAt: '2026-12-15T20:00:00Z',
      skills: [{
        id: 'keco-test-skill',
        name: 'Keco Test Skill',
        description: 'Test skill.',
        latestVersion: '1.2.3',
        archiveSha256: `sha256:${'a'.repeat(64)}`,
        archiveUrl: 'https://github.com/Keco-Studio/keco-studio/releases/download/skills/keco-test-skill-1.2.3.zip',
        signatureUrl: 'https://github.com/Keco-Studio/keco-studio/releases/download/skills/keco-test-skill-1.2.3.zip.sig',
        changelog: 'Initial release.',
      }],
    };

    expect(() => invokeContract('validateRegistry', registry)).not.toThrow();
    expect(() => invokeContract('validateRegistry', { ...registry, sequence: -1 })).toThrow('invalid_registry_sequence');
    for (const generatedAt of ['2026-12-15', '2026-12-15T20:00:00']) {
      expect(() => invokeContract('validateRegistry', { ...registry, generatedAt })).toThrow('invalid_registry');
    }
    for (const generatedAt of ['2026-02-30T00:00:00Z', '2025-02-29T00:00:00Z']) {
      expect(() => invokeContract('validateRegistry', { ...registry, generatedAt })).toThrow('invalid_registry');
    }
    expect(() => invokeContract('validateRegistry', {
      ...registry,
      generatedAt: '2024-02-29T23:59:59.123+08:00',
    })).not.toThrow();
    expect(() => invokeContract('validateRegistry', { ...registry, unknown: true })).toThrow('invalid_registry');
    expect(() => invokeContract('validateRegistry', { ...registry, skills: [{ ...registry.skills[0], archiveSha256: 'sha256:not-a-digest' }] })).toThrow('invalid_registry_entry');
  });

  it('defines draft 2020-12 schemas with the complete closed required fields', () => {
    const manifest = JSON.parse(readFileSync('contracts/skills/keco-skill.schema.json', 'utf8'));
    const registry = JSON.parse(readFileSync('contracts/skills/registry-v1.schema.json', 'utf8'));

    expect(manifest.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(manifest.additionalProperties).toBe(false);
    expect(manifest.required).toEqual([
      'schemaVersion', 'id', 'displayName', 'version', 'description', 'entry',
      'minRuntimeVersion', 'requiredMcp', 'permissions', 'files',
    ]);
    expect(registry.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(registry.additionalProperties).toBe(false);
    expect(registry.required).toEqual(['schemaVersion', 'sequence', 'generatedAt', 'skills']);
  });
});
