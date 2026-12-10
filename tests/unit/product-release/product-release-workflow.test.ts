import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const workflow = readFileSync(path.join(root, '.github/workflows/product-release.yml'), 'utf8');

describe('unified product release worker', () => {
  test('runs for main pushes and explicit manual dry runs', () => {
    expect(workflow).toContain('push:');
    expect(workflow).toContain('- main');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('dry_run:');
    expect(workflow).toContain('type: boolean');
  });

  test('serializes catch-up workers without cancelling active releases', () => {
    expect(workflow).toContain('group: product-release-main');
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

  test('checks out full history and invokes the controller in the requested mode', () => {
    expect(workflow).toContain('fetch-depth: 0');
    expect(workflow).toContain("node-version: '24'");
    expect(workflow).toContain('npm ci --ignore-scripts');
    expect(workflow).toContain('npm run release:product-controller -- --dry-run');
    expect(workflow).toContain('npm run release:product-controller');
  });
});
