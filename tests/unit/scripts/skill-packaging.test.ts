import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const repositoryRoot = process.cwd();

const contractModule = path.join(repositoryRoot, 'scripts', 'skill-packaging', 'contracts.mjs');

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

describe('official Skill packaging contracts', () => {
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
