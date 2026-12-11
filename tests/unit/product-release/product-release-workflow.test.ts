import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const workflow = readFileSync(path.join(root, '.github/workflows/product-release.yml'), 'utf8');

describe('unified product release worker', () => {
  test('runs product packaging only when a Studio Release is published', () => {
    expect(workflow).toContain('release:');
    expect(workflow).toContain('types: [published]');
    expect(workflow).not.toMatch(/\n  push:/);
    expect(workflow).toContain('release.tag_name');
  });

  test('allows only a dry run or the guarded v0.5.0 bootstrap by manual dispatch', () => {
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('bootstrap_v0_5_0:');
    expect(workflow).toContain('"$RELEASE_TAG" != "v0.5.0"');
    expect(workflow).toContain('dry_run:');
    expect(workflow).toContain('type: boolean');
  });

  test('serializes work per release tag without cancelling active packaging', () => {
    expect(workflow).toContain('group: product-release-${{ github.event.release.tag_name || inputs.tag }}');
    expect(workflow).toContain('cancel-in-progress: false');
    expect(workflow).toContain('timeout-minutes: 360');
  });

  test('gives the controller renewable two-repository GitHub App credentials', () => {
    expect(workflow).not.toContain('actions/create-github-app-token');
    expect(workflow).toContain('KECO_RELEASE_APP_ID: ${{ vars.KECO_RELEASE_APP_ID }}');
    expect(workflow).toContain('KECO_RELEASE_APP_PRIVATE_KEY: ${{ secrets.KECO_RELEASE_APP_PRIVATE_KEY }}');
    expect(workflow).toContain('KECO_RELEASE_APP_OWNER: Keco-Studio');
    expect(workflow).toContain('KECO_RELEASE_APP_REPOSITORIES: keco-studio,keco-desktop');
    expect(workflow).not.toContain('GH_TOKEN:');
    expect(workflow).not.toMatch(/PERSONAL|PAT|GH_PAT|GITHUB_PAT/);
  });

  test('passes the Studio release tag and requested safe mode to the controller', () => {
    expect(workflow).toContain("node-version: '24'");
    expect(workflow).toContain('npm ci --ignore-scripts');
    expect(workflow).toContain('npm run release:product-controller -- --tag "$RELEASE_TAG"');
    expect(workflow).toContain('--bootstrap');
    expect(workflow).toContain('--dry-run');
  });
});
