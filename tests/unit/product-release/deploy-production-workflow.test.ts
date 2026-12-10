import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const previewWorkflow = readFileSync(path.join(root, '.github/workflows/deploy-vercel.yml'), 'utf8');
const productionWorkflow = readFileSync(path.join(root, '.github/workflows/deploy-production.yml'), 'utf8');

describe('identity-pinned production deployment workflow', () => {
  test('removes direct main production deployment from the preview workflow', () => {
    const trigger = previewWorkflow.slice(0, previewWorkflow.indexOf('\njobs:'));
    const pushTrigger = trigger.slice(trigger.indexOf('  push:'), trigger.indexOf('  pull_request:'));
    expect(trigger).toContain("- 'release/**'");
    expect(trigger).toContain('pull_request:');
    expect(pushTrigger).not.toContain('- main');
    expect(previewWorkflow).not.toContain('vercel build --prod');
    expect(previewWorkflow).not.toContain('vercel deploy --prebuilt --archive=tgz --prod');
  });

  test('accepts exact release identity inputs and checks out the requested commit', () => {
    expect(productionWorkflow).toContain('run-name: Production ${{ inputs.product_version }} · ${{ inputs.release_id }}');
    for (const input of [
      'product_version:', 'web_commit:', 'previous_web_commit:',
      'desktop_commit:', 'desktop_protocol_version:', 'release_id:', 'dry_run:',
    ]) {
      expect(productionWorkflow).toContain(input);
    }
    expect(productionWorkflow).toContain('ref: "${{ inputs.web_commit }}"');
    expect(productionWorkflow).toContain('fetch-depth: 0');
    expect(productionWorkflow).toContain('git merge-base --is-ancestor "$PREVIOUS_WEB_COMMIT" "$WEB_COMMIT"');
    expect(productionWorkflow).toContain('git merge-base --is-ancestor "$WEB_COMMIT" origin/main');
    expect(productionWorkflow).toContain('git rev-list --first-parent origin/main');
    expect(productionWorkflow).toContain('bash scripts/detect-migration-changes.sh "$PREVIOUS_WEB_COMMIT" "$WEB_COMMIT"');
  });

  test('authorizes non-dry-run deployment against the exact desktop-ready Studio reservation', () => {
    expect(productionWorkflow).toContain('actions/create-github-app-token@v2');
    expect(productionWorkflow).toContain('app-id: ${{ vars.KECO_RELEASE_APP_ID }}');
    expect(productionWorkflow).toContain('private-key: ${{ secrets.KECO_RELEASE_APP_PRIVATE_KEY }}');
    expect(productionWorkflow).toContain('gh release download "v${PRODUCT_VERSION}" --repo Keco-Studio/keco-studio');
    expect(productionWorkflow).toContain('repos/Keco-Studio/keco-studio/releases/tags/v${PRODUCT_VERSION}');
    expect(productionWorkflow).toContain('repos/Keco-Studio/keco-studio/git/matching-refs/tags/v${PRODUCT_VERSION}');
    expect(productionWorkflow).toContain('repos/Keco-Studio/keco-studio/commits/v${PRODUCT_VERSION}');
    for (const field of ['draft', 'prerelease', 'tag_name', 'target_commitish', 'assets']) {
      expect(productionWorkflow).toContain(field);
    }
    expect(productionWorkflow).toContain('permission-contents: read');
    expect(productionWorkflow).toContain("status: 'desktop_ready'");
    for (const field of ['productVersion', 'releaseId', 'webCommit', 'desktopCommit', 'desktopProtocolVersion']) {
      expect(productionWorkflow).toContain(field);
    }
  });

  test('preserves production migration, environment, Stripe, AI, codec, and MCP gates', () => {
    expect(productionWorkflow).toContain('supabase db push --include-all --yes');
    expect(productionWorkflow).toContain('version: 2.105.0');
    expect(productionWorkflow).toContain('Sync production DeepSeek model IDs and endpoint');
    expect(productionWorkflow).toContain('MODEL_ID="deepseek-flash"');
    expect(productionWorkflow).toContain('Verify Stripe Checkout environment');
    expect(productionWorkflow).toContain('Sync production MCP codec secret');
    expect(productionWorkflow).toContain('Production MCP codec health check failed');
    expect(productionWorkflow).toContain('supabase functions deploy pixellab-map --no-verify-jwt');
    expect(productionWorkflow).toContain('supabase functions deploy pixellab-character --no-verify-jwt');
    expect(productionWorkflow).toContain('supabase functions deploy mcp --no-verify-jwt');
  });

  test('dry-run builds and deploys a preview without production mutations', () => {
    expect(productionWorkflow).toContain("if: ${{ !inputs.dry_run }}");
    expect(productionWorkflow).toContain('if [[ "${{ inputs.dry_run }}" == "true" ]]');
    expect(productionWorkflow).toContain('vercel build --token="$VERCEL_TOKEN"');
    expect(productionWorkflow).toContain('vercel deploy --prebuilt --archive=tgz --token="$VERCEL_TOKEN"');
    expect(productionWorkflow).toContain('vercel build --prod --token="$VERCEL_TOKEN"');
    expect(productionWorkflow).toContain('vercel deploy --prebuilt --archive=tgz --prod --token="$VERCEL_TOKEN"');
  });

  test('injects and verifies the immutable build identity', () => {
    for (const name of [
      'KECO_PRODUCT_VERSION', 'KECO_WEB_COMMIT',
      'KECO_DESKTOP_PROTOCOL_VERSION', 'KECO_RELEASE_ID',
    ]) {
      expect(productionWorkflow).toContain(name);
      expect(productionWorkflow).toContain(`--env ${name}=`);
    }
    expect(productionWorkflow).toContain('/api/build-info');
    expect(productionWorkflow).toContain('build identity does not match release inputs');
    expect(productionWorkflow).toContain('if BUILD_INFO="$BODY" node --input-type=module');
    expect(productionWorkflow).toContain('then return 0; fi');
  });
});
