import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync,
  statSync, symlinkSync, truncateSync, writeFileSync,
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
const signingModule = path.join(repositoryRoot, 'scripts', 'skill-packaging', 'signing.mjs');
const registryScript = path.join(repositoryRoot, 'scripts', 'build-skill-registry.mjs');
const testPrivateKeyPath = path.join(fixtureRoot, 'test-private-key.pem');
const testPublicKeyPath = path.join(fixtureRoot, 'test-public-key.pem');
const testPrivateKey = readFileSync(testPrivateKeyPath, 'utf8');
const testPublicKey = readFileSync(testPublicKeyPath, 'utf8');
const officialBaseUrl = 'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog';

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

function invokeSigning(functionName: 'signDetached' | 'verifyDetached', args: {
  bytes: Buffer;
  signature?: Buffer;
  key: string;
}): Buffer | boolean {
  const result = spawnSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { readFileSync } from 'node:fs';
     const signing = await import(process.argv[1]);
     try {
       const input = JSON.parse(readFileSync(0, 'utf8'));
       const output = signing[process.argv[2]](
         Buffer.from(input.bytes, 'base64'),
         ...(input.signature
           ? [Buffer.from(input.signature, 'base64'), input.key]
           : [input.key]),
       );
       console.log(Buffer.isBuffer(output) ? output.toString('base64') : JSON.stringify(output));
     } catch (error) { console.error(error.message); process.exitCode = 1; }`,
    signingModule,
    functionName,
  ], {
    input: JSON.stringify({
      bytes: args.bytes.toString('base64'),
      signature: args.signature?.toString('base64'),
      key: args.key,
    }),
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return functionName === 'signDetached'
    ? Buffer.from(result.stdout.trim(), 'base64')
    : JSON.parse(result.stdout) as boolean;
}

function signDetached(bytes: Buffer, privateKeyPem: string): Buffer {
  return invokeSigning('signDetached', { bytes, key: privateKeyPem }) as Buffer;
}

function verifyDetached(bytes: Buffer, signature: Buffer, publicKeyPem: string): boolean {
  return invokeSigning('verifyDetached', { bytes, signature, key: publicKeyPem }) as boolean;
}

function runRegistryCli(args: string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync(process.execPath, [registryScript, ...args], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function validRegistryArgs(output: string, keyFile = testPrivateKeyPath): string[] {
  return [
    '--sequence', '7',
    '--base-url', officialBaseUrl,
    '--key-file', keyFile,
    '--output', output,
  ];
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

function findDescendantByName(rootPid: number, processName: string): number | undefined {
  const pending = [rootPid];
  while (pending.length > 0) {
    const parentPid = pending.shift()!;
    let children: number[];
    try {
      const value = readFileSync(`/proc/${parentPid}/task/${parentPid}/children`, 'utf8').trim();
      children = value.length === 0 ? [] : value.split(/\s+/u).map(Number);
    } catch {
      continue;
    }
    for (const childPid of children) {
      try {
        if (readFileSync(`/proc/${childPid}/comm`, 'utf8').trim() === processName) return childPid;
      } catch {
        continue;
      }
      pending.push(childPid);
    }
  }
  return undefined;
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
  it('signs exact bytes and rejects one-byte tampering', () => {
    const bytes = Buffer.from('catalog');
    const signature = signDetached(bytes, testPrivateKey);

    expect(signature).toHaveLength(64);
    expect(verifyDetached(bytes, signature, testPublicKey)).toBe(true);
    expect(verifyDetached(Buffer.from('Catalog'), signature, testPublicKey)).toBe(false);
    expect(verifyDetached(bytes, Buffer.from(signature).fill(0, 0, 1), testPublicKey)).toBe(false);
  });

  it('emits all official packages and a sorted byte-deterministic signed registry', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-'));
    const firstOutput = path.join(root, 'first');
    const secondOutput = path.join(root, 'second');
    try {
      const first = runRegistryCli(validRegistryArgs(firstOutput), { SOURCE_DATE_EPOCH: '1797374400' });
      const second = runRegistryCli(validRegistryArgs(secondOutput), { SOURCE_DATE_EPOCH: '1797374400' });
      expect({ status: first.status, signal: first.signal }).toEqual({ status: 0, signal: null });
      expect({ status: second.status, signal: second.signal }).toEqual({ status: 0, signal: null });
      expect(first.stdout + first.stderr + second.stdout + second.stderr).not.toContain(testPrivateKey);
      expect(first.stdout + first.stderr + second.stdout + second.stderr).not.toContain(testPrivateKeyPath);

      const metadata = JSON.parse(readFileSync('plugins/keco-codex/skill-distribution.json', 'utf8')) as {
        skills: Array<{ id: string; version: string }>;
      };
      const expectedArtifacts = [
        'registry-v1.json',
        'registry-v1.json.sig',
        ...metadata.skills.flatMap(({ id, version }) => [`${id}-${version}.zip`, `${id}-${version}.zip.sig`]),
      ].sort();
      expect(readdirSync(firstOutput).sort()).toEqual(expectedArtifacts);
      expect(readdirSync(secondOutput).sort()).toEqual(expectedArtifacts);

      for (const artifact of expectedArtifacts) {
        const firstBytes = readFileSync(path.join(firstOutput, artifact));
        expect(firstBytes.equals(readFileSync(path.join(secondOutput, artifact)))).toBe(true);
        expect(statSync(path.join(firstOutput, artifact)).mode & 0o777).toBe(0o600);
      }

      const registryBytes = readFileSync(path.join(firstOutput, 'registry-v1.json'));
      const registrySignature = readFileSync(path.join(firstOutput, 'registry-v1.json.sig'));
      expect(registryBytes.length).toBeLessThanOrEqual(4 * 1024 * 1024);
      expect(registrySignature).toHaveLength(64);
      expect(verifyDetached(registryBytes, registrySignature, testPublicKey)).toBe(true);
      expect(verifyDetached(Buffer.concat([registryBytes, Buffer.from(' ')]), registrySignature, testPublicKey)).toBe(false);

      const registry = JSON.parse(registryBytes.toString('utf8')) as {
        schemaVersion: number;
        sequence: number;
        generatedAt: string;
        skills: Array<{
          id: string;
          latestVersion: string;
          archiveSha256: string;
          archiveUrl: string;
          signatureUrl: string;
        }>;
      };
      expect(() => invokeContract('validateRegistry', registry)).not.toThrow();
      expect(registry.sequence).toBe(7);
      expect(registry.generatedAt).toBe('2026-12-15T22:40:00.000Z');
      expect(registry.skills).toHaveLength(16);
      expect(registry.skills.map(({ id }) => id)).toEqual(metadata.skills.map(({ id }) => id).sort());

      for (const entry of registry.skills) {
        const archiveName = `${entry.id}-${entry.latestVersion}.zip`;
        const archiveBytes = readFileSync(path.join(firstOutput, archiveName));
        const archiveSignature = readFileSync(path.join(firstOutput, `${archiveName}.sig`));
        expect(entry.archiveSha256).toBe(`sha256:${createHash('sha256').update(archiveBytes).digest('hex')}`);
        expect(entry.archiveUrl).toBe(`${officialBaseUrl}/${archiveName}`);
        expect(entry.signatureUrl).toBe(`${officialBaseUrl}/${archiveName}.sig`);
        expect(archiveSignature).toHaveLength(64);
        expect(verifyDetached(archiveBytes, archiveSignature, testPublicKey)).toBe(true);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['missing flags', (_output: string) => []],
    ['unknown flag', (output: string) => [...validRegistryArgs(output), '--unknown', 'value']],
    ['unapproved key flag', (output: string) => [...validRegistryArgs(output), '--key', testPrivateKeyPath]],
    ['missing value', (output: string) => [...validRegistryArgs(output), '--sequence']],
    ['duplicate flag', (output: string) => [...validRegistryArgs(output), '--sequence', '8']],
  ])('rejects %s without creating output', (_case, createInvalidArgs) => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-args-'));
    const output = path.join(root, 'output');
    try {
      const result = runRegistryCli(createInvalidArgs(output));
      expect(result.status).not.toBe(0);
      expect(() => lstatSync(output)).toThrow();
      expect(result.stdout + result.stderr).not.toContain(testPrivateKey);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(['0', '-1', '1.0', '01', '9007199254740992', 'not-a-number'])(
    'rejects unsafe sequence %s',
    (sequence) => {
      const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-sequence-'));
      const output = path.join(root, 'output');
      try {
        const args = validRegistryArgs(output);
        args[1] = sequence;
        const result = runRegistryCli(args);
        expect(result.status).not.toBe(0);
        expect(() => lstatSync(output)).toThrow();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it.each([
    'http://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog',
    'https://user@github.com/Keco-Studio/keco-studio/releases/download/skills-catalog',
    'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog?asset=x',
    'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog#fragment',
    'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog/',
    'https://github.com/Keco-Studio/keco-studio/releases/download/other-tag',
    'https://github.com/Keco-Studio/keco-studio/releases/download/skills-catalog/%2e%2e',
  ])('rejects an unapproved base URL: %s', (baseUrl) => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-url-'));
    const output = path.join(root, 'output');
    try {
      const args = validRegistryArgs(output);
      args[3] = baseUrl;
      const result = runRegistryCli(args);
      expect(result.status).not.toBe(0);
      expect(() => lstatSync(output)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it.each(['', '-1', '1.5', '01', '8640000000001', 'not-a-number'])(
    'rejects invalid SOURCE_DATE_EPOCH %s',
    (sourceDateEpoch) => {
      const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-epoch-'));
      const output = path.join(root, 'output');
      try {
        const result = runRegistryCli(validRegistryArgs(output), { SOURCE_DATE_EPOCH: sourceDateEpoch });
        expect(result.status).not.toBe(0);
        expect(() => lstatSync(output)).toThrow();
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it('rejects symlink and non-regular key files without disclosing key details', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-key-'));
    const keyLink = path.join(root, 'linked-private-key.pem');
    const keyDirectory = path.join(root, 'key-directory');
    mkdirSync(keyDirectory);
    symlinkSync(testPrivateKeyPath, keyLink);
    try {
      for (const keyFile of [keyLink, keyDirectory]) {
        const output = path.join(root, `output-${path.basename(keyFile)}`);
        const result = runRegistryCli(validRegistryArgs(output, keyFile));
        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).not.toContain(keyFile);
        expect(result.stdout + result.stderr).not.toContain(testPrivateKey);
        expect(() => lstatSync(output)).toThrow();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects a FIFO key without blocking or disclosing its path', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-fifo-'));
    const fifo = path.join(root, 'private-key.fifo');
    const output = path.join(root, 'output');
    try {
      expect(spawnSync('/usr/bin/mkfifo', [fifo]).status).toBe(0);
      const result = spawnSync(process.execPath, [registryScript, ...validRegistryArgs(output, fifo)], {
        cwd: repositoryRoot,
        encoding: 'utf8',
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        timeout: 1_000,
      });
      expect(result.error).toBeUndefined();
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).not.toContain(fifo);
      expect(() => lstatSync(output)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('leaves no output or secret details when key parsing fails', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-cleanup-'));
    const invalidKeyPath = path.join(root, 'invalid-private-key.pem');
    const output = path.join(root, 'output');
    const secretMarker = 'TEST-PRIVATE-KEY-SECRET-MARKER';
    writeFileSync(invalidKeyPath, secretMarker, { mode: 0o600 });
    const before = readdirSync(root).sort();
    try {
      const result = runRegistryCli(validRegistryArgs(output, invalidKeyPath));
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).not.toContain(secretMarker);
      expect(result.stdout + result.stderr).not.toContain(invalidKeyPath);
      expect(readdirSync(root).sort()).toEqual(before);
      expect(() => lstatSync(output)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('cleans staging and refuses an output path created while packages are building', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-race-'));
    const output = path.join(root, 'output');
    const marker = path.join(output, 'keep.txt');
    try {
      const child = spawn(process.execPath, [registryScript, ...validRegistryArgs(output)], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      let collisionCreated = false;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const collision = setInterval(() => {
        if (collisionCreated) return;
        const stagingExists = readdirSync(root).some((name) => name.startsWith('.output.tmp-'));
        if (stagingExists) {
          mkdirSync(output);
          writeFileSync(marker, 'keep');
          collisionCreated = true;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(collision));

      expect(collisionCreated).toBe(true);
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(readFileSync(marker, 'utf8')).toBe('keep');
      expect(readdirSync(root)).toEqual(['output']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('atomically preserves a rival empty output directory created during the build', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-empty-race-'));
    const output = path.join(root, 'output');
    const trace = path.join(root, 'rename.trace');
    let rivalInode: bigint | undefined;
    let stagingMode: number | undefined;
    try {
      const child = spawn('/usr/bin/strace', [
        '-f', '-o', trace,
        '--trace=rename,renameat,renameat2',
        '--inject=rename:delay_enter=500ms',
        '--inject=renameat2:delay_enter=500ms',
        process.execPath, registryScript, ...validRegistryArgs(output),
      ], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const collision = setInterval(() => {
        if (rivalInode !== undefined) return;
        const staging = readdirSync(root).find((name) => name.startsWith('.output.tmp-'));
        if (staging && stagingMode === undefined) {
          stagingMode = statSync(path.join(root, staging)).mode & 0o777;
        }
        if (staging && /rename(?:at2|at)?\(/u.test(readFileSync(trace, 'utf8'))) {
          mkdirSync(output);
          rivalInode = lstatSync(output, { bigint: true }).ino;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(collision));

      expect(rivalInode).toBeDefined();
      expect(stagingMode).toBe(0o700);
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(lstatSync(output, { bigint: true }).ino).toBe(rivalInode);
      expect(readdirSync(output)).toEqual([]);
      expect(readdirSync(root).sort()).toEqual(['output', 'rename.trace']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('does not redirect writes when the bound output parent is replaced', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-parent-race-'));
    const trustedParent = path.join(root, 'trusted');
    const displacedParent = path.join(root, 'displaced');
    const attackerParent = path.join(root, 'attacker');
    const replacementLink = path.join(root, 'replacement-link');
    const output = path.join(trustedParent, 'output');
    mkdirSync(trustedParent);
    let stagingName: string | undefined;
    let raceError: unknown;
    try {
      const child = spawn(process.execPath, [registryScript, ...validRegistryArgs(output)], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const replacement = setInterval(() => {
        if (stagingName !== undefined || raceError !== undefined) return;
        try {
          const staging = readdirSync(trustedParent).find((name) => name.startsWith('.output.tmp-'));
          if (!staging) return;
          mkdirSync(attackerParent);
          mkdirSync(path.join(attackerParent, staging), { mode: 0o700 });
          symlinkSync(attackerParent, replacementLink);
          renameSync(trustedParent, displacedParent);
          renameSync(replacementLink, trustedParent);
          stagingName = staging;
        } catch (error) {
          raceError = error;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(replacement));

      expect(raceError).toBeUndefined();
      expect(stagingName).toBeDefined();
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(lstatSync(trustedParent).isSymbolicLink()).toBe(true);
      expect(readdirSync(attackerParent)).toEqual([stagingName]);
      expect(readdirSync(path.join(attackerParent, stagingName!))).toEqual([]);
      expect(readdirSync(displacedParent)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('fails when the original output parent is replaced after the final commit', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-late-parent-race-'));
    const trustedParent = path.join(root, 'trusted');
    const displacedParent = path.join(root, 'displaced');
    const attackerParent = path.join(root, 'attacker');
    const replacementLink = path.join(root, 'replacement-link');
    const output = path.join(trustedParent, 'output');
    const trace = path.join(root, 'rename.trace');
    mkdirSync(trustedParent);
    let parentReplaced = false;
    let raceError: unknown;
    try {
      const child = spawn('/usr/bin/strace', [
        '-f', '-o', trace,
        '--trace=renameat2',
        '--inject=renameat2:delay_exit=500ms',
        process.execPath, registryScript, ...validRegistryArgs(output),
      ], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const replacement = setInterval(() => {
        if (parentReplaced || raceError !== undefined) return;
        try {
          if (!lstatSync(output).isDirectory()) return;
          mkdirSync(attackerParent);
          symlinkSync(attackerParent, replacementLink);
          renameSync(trustedParent, displacedParent);
          renameSync(replacementLink, trustedParent);
          parentReplaced = true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') raceError = error;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(replacement));

      expect(raceError).toBeUndefined();
      expect(parentReplaced).toBe(true);
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(lstatSync(trustedParent).isSymbolicLink()).toBe(true);
      expect(readdirSync(attackerParent)).toEqual([]);
      expect(readdirSync(displacedParent)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('removes its committed output when the move process fails after rename', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-postcommit-failure-'));
    const output = path.join(root, 'output');
    const trace = path.join(root, 'rename.trace');
    let moveKilled = false;
    let raceError: unknown;
    try {
      const child = spawn('/usr/bin/strace', [
        '-f', '-o', trace,
        '--trace=renameat2',
        '--inject=renameat2:delay_exit=500ms',
        process.execPath, registryScript, ...validRegistryArgs(output),
      ], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const failure = setInterval(() => {
        if (moveKilled || raceError !== undefined) return;
        try {
          if (!lstatSync(output).isDirectory()) return;
          const movePid = findDescendantByName(child.pid!, 'mv');
          if (movePid === undefined) return;
          process.kill(movePid, 'SIGKILL');
          moveKilled = true;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') raceError = error;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(failure));

      expect(raceError).toBeUndefined();
      expect(moveKilled).toBe(true);
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(readdirSync(root)).toEqual(['rename.trace']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('fails closed and preserves a rival source moved to output', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-staging-race-'));
    const output = path.join(root, 'output');
    const displacedStaging = path.join(root, 'real-staging');
    const trace = path.join(root, 'rename.trace');
    let rivalMarker: string | undefined;
    let raceError: unknown;
    try {
      const child = spawn('/usr/bin/strace', [
        '-f', '-o', trace,
        '--trace=renameat2',
        '--inject=renameat2:delay_enter=500ms',
        process.execPath, registryScript, ...validRegistryArgs(output),
      ], {
        cwd: repositoryRoot,
        env: { ...process.env, SOURCE_DATE_EPOCH: '1797374400' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { stdout += chunk; });
      child.stderr.on('data', (chunk: string) => { stderr += chunk; });

      const replacement = setInterval(() => {
        if (rivalMarker !== undefined || raceError !== undefined) return;
        try {
          const stagingName = readdirSync(root).find((name) => name.startsWith('.output.tmp-'));
          if (!stagingName) return;
          const staging = path.join(root, stagingName);
          if (readdirSync(staging).length !== 34
            || !/renameat2\(/u.test(readFileSync(trace, 'utf8'))) return;
          renameSync(staging, displacedStaging);
          mkdirSync(staging, { mode: 0o700 });
          rivalMarker = path.join(staging, 'rival.txt');
          writeFileSync(rivalMarker, 'rival');
        } catch (error) {
          raceError = error;
        }
      }, 1);
      const status = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
      }).finally(() => clearInterval(replacement));

      expect(raceError).toBeUndefined();
      expect(rivalMarker).toBeDefined();
      expect(status).not.toBe(0);
      expect(stdout + stderr).not.toContain(testPrivateKey);
      expect(stdout + stderr).not.toContain(testPrivateKeyPath);
      expect(() => lstatSync(rivalMarker!)).toThrow();
      expect(readFileSync(path.join(output, 'rival.txt'), 'utf8')).toBe('rival');
      expect(readdirSync(displacedStaging)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 10_000);

  it('refuses existing and symlink output paths without overwriting them', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-output-'));
    const existingOutput = path.join(root, 'existing');
    const target = path.join(root, 'target');
    const linkedOutput = path.join(root, 'linked');
    mkdirSync(existingOutput);
    mkdirSync(target);
    writeFileSync(path.join(existingOutput, 'keep.txt'), 'keep');
    symlinkSync(target, linkedOutput);
    try {
      for (const output of [existingOutput, linkedOutput]) {
        const result = runRegistryCli(validRegistryArgs(output));
        expect(result.status).not.toBe(0);
        expect(result.stdout + result.stderr).not.toContain(output);
      }
      expect(readFileSync(path.join(existingOutput, 'keep.txt'), 'utf8')).toBe('keep');
      expect(lstatSync(linkedOutput).isSymbolicLink()).toBe(true);
      expect(readdirSync(target)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('rejects a symlinked output parent', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'keco-skill-registry-parent-'));
    const realParent = path.join(root, 'real-parent');
    const linkedParent = path.join(root, 'linked-parent');
    mkdirSync(realParent);
    symlinkSync(realParent, linkedParent);
    const output = path.join(linkedParent, 'output');
    try {
      const result = runRegistryCli(validRegistryArgs(output));
      expect(result.status).not.toBe(0);
      expect(readdirSync(realParent)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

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

  it('keeps archive bytes unchanged when Python runtime caches appear or change', async () => {
    const fixture = createFixturePackage();
    const scripts = path.join(fixture.skillRoot, 'scripts');
    const cache = path.join(scripts, '__pycache__');
    try {
      mkdirSync(scripts);
      writeFileSync(path.join(scripts, 'helper.py'), 'VALUE = 1\n');
      const clean = await buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata });
      mkdirSync(cache);
      const generatedFiles = [
        path.join(cache, 'helper.cpython-313.pyc'),
        path.join(cache, 'transient.tmp'),
        path.join(scripts, 'helper.pyc'),
        path.join(scripts, 'helper.pyo'),
      ];
      for (const file of generatedFiles) writeFileSync(file, 'first cached bytes');
      const cached = await buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata });
      expect(Object.keys(cached.manifest.files)).toEqual(Object.keys(clean.manifest.files));
      expect(cached.archive.equals(clean.archive)).toBe(true);

      for (const file of generatedFiles) writeFileSync(file, 'different cached bytes');
      const changed = await buildSkillPackage({ repositoryRoot: fixture.root, metadata: fixtureMetadata });
      expect(changed.archive.equals(clean.archive)).toBe(true);
      expect(changed.manifest.files['scripts/helper.py']).toBe(clean.manifest.files['scripts/helper.py']);
    } finally {
      fixture.cleanup();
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
