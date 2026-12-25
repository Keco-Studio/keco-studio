import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

const script = path.join(process.cwd(), 'scripts/check-desktop-protocol-contract.mjs');
const fixture = (name: string) => path.join(
  process.cwd(),
  'tests/fixtures/desktop-protocol',
  name,
);

describe('desktop protocol compatibility checker', () => {
  it('accepts the compatible desktop protocol', () => {
    expect(execFileSync(process.execPath, [script, fixture('compatible.json')], { encoding: 'utf8' }))
      .toContain('Desktop protocol contract is compatible');
  });

  it('does not require optional capabilities from the currently published desktop', () => {
    expect(execFileSync(process.execPath, [script, fixture('compatible.json')], { encoding: 'utf8' }))
      .toContain('Desktop protocol contract is compatible');
  });

  it.each([
    ['missing-capability.json', 'desktop.save_file.v1'],
    ['malformed.json', 'protocolVersion'],
    ['older-protocol.json', 'protocolVersion'],
  ])('rejects %s and names the incompatible field', (name, expected) => {
    const result = spawnSync(process.execPath, [script, fixture(name)], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain(expected);
  });
});
