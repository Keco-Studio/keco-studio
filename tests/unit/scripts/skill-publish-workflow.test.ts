import { readFileSync } from 'node:fs';

describe('official Skill catalog publication workflow', () => {
  it('publishes only signed bounded artifacts from a protected manual job', () => {
    const workflow = readFileSync('.github/workflows/publish-skills.yml', 'utf8');

    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('sequence:');
    const sequenceInput = workflow.match(
      /sequence:\n([\s\S]*?)(?=\n\n)/,
    )?.[0];
    expect(sequenceInput).toBeDefined();
    expect(sequenceInput).toContain('type: string');
    expect(workflow).toContain('permissions:');
    expect(workflow).toContain('contents: write');
    expect(workflow).toContain('environment: skill-catalog-production');
    expect(workflow).toContain("node-version: '24'");
    expect(workflow).toContain('KECO_SKILL_ED25519_PRIVATE_KEY_PEM');
    expect(workflow).toContain('KECO_SKILL_ED25519_PUBLIC_KEY_PEM');
    expect(workflow).toContain('npm ci');
    expect(workflow).toContain('npm run skills:package');
    expect(workflow).toContain('gh release upload skills-catalog');
    expect(workflow).toContain('registry-v1.json');
    expect(workflow).toContain('registry-v1.json.sig');
    expect(workflow).toContain('--clobber');
    expect(workflow).toContain('if: always()');
    expect(workflow).toContain('umask 077');
    expect(workflow).toContain('requested <= current.sequence');
    expect(workflow).toContain('vars.KECO_SKILL_ED25519_PUBLIC_KEY_PEM');
    expect(workflow).toContain("createPublicKey(process.env.KECO_SKILL_ED25519_PUBLIC_KEY_PEM ?? '')");
    const jobEnvironment = workflow.match(/    env:\n([\s\S]*?)\n\n    steps:/)?.[1];
    expect(jobEnvironment).toBeDefined();
    expect(jobEnvironment).not.toContain('KECO_SKILL_ED25519_PRIVATE_KEY_PEM');
    expect(jobEnvironment).not.toContain('runner.temp');
    const immutableUpload = workflow.match(
      /- name: Upload immutable versioned Skill archives[\s\S]*?(?=\n      - name:)/,
    )?.[0];
    expect(immutableUpload).toBeDefined();
    expect(immutableUpload).not.toContain('--clobber');
    expect(immutableUpload).toContain("gh release view skills-catalog --json assets");
    expect(immutableUpload).toContain('gh release download skills-catalog');
    expect(immutableUpload).toContain('cmp --');
    expect(immutableUpload).toContain('gh release upload skills-catalog "$artifact"');
    expect(workflow).toMatch(
      /Update signed rolling registry[\s\S]*?registry-v1\.json[\s\S]*?registry-v1\.json\.sig[\s\S]*?--clobber/,
    );
    expect(workflow).not.toMatch(/pull_request:|push:/);
    expect(workflow).not.toMatch(/set -x|echo .*PRIVATE_KEY/);
    expect(workflow.indexOf('Verify catalog sequence advances')).toBeLessThan(
      workflow.indexOf('Materialize protected signing key'),
    );
    expect(workflow).not.toContain('createPrivateKey');
  });
});
