import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const previewWorkflow = readFileSync(path.join(root, '.github/workflows/deploy-vercel.yml'), 'utf8');
const productionWorkflow = readFileSync(path.join(root, '.github/workflows/deploy-production.yml'), 'utf8');

describe('main production deployment workflow', () => {
  test('removes direct main production deployment from the preview workflow', () => {
    const trigger = previewWorkflow.slice(0, previewWorkflow.indexOf('\njobs:'));
    const pushTrigger = trigger.slice(trigger.indexOf('  push:'), trigger.indexOf('  pull_request:'));
    expect(trigger).toContain("- 'release/**'");
    expect(trigger).toContain('pull_request:');
    expect(pushTrigger).not.toContain('- main');
    expect(previewWorkflow).not.toContain('vercel build --prod');
    expect(previewWorkflow).not.toContain('vercel deploy --prebuilt --archive=tgz --prod');
  });

  test('deploys the pushed main commit and resolves the latest stable product version', () => {
    expect(productionWorkflow).toContain('push:');
    expect(productionWorkflow).toContain('- main');
    expect(productionWorkflow).toContain('WEB_COMMIT: ${{ github.sha }}');
    expect(productionWorkflow).toContain('group: production-deploy-main');
    expect(productionWorkflow).toContain('Resolve latest stable Studio product version');
    expect(productionWorkflow).not.toContain('inputs.product_version');
    expect(productionWorkflow).not.toContain('inputs.desktop_commit');
    expect(productionWorkflow).toContain('ref: "${{ github.sha }}"');
    expect(productionWorkflow).toContain('fetch-depth: 0');
  });

  test('detects migration changes in the pushed commit range', () => {
    expect(productionWorkflow).toContain('github.event.before');
    expect(productionWorkflow).toContain('bash scripts/detect-migration-changes.sh "$BASE_COMMIT"');
  });

  test('reports real release provenance when a reservation manifest is available', () => {
    expect(productionWorkflow).toContain('gh release download "v${PRODUCT_VERSION}"');
    expect(productionWorkflow).toContain('HAS_MANIFEST=$(gh api');
    expect(productionWorkflow).toContain('if [ "$HAS_MANIFEST" = true ]; then');
    expect(productionWorkflow).toContain("manifest.productVersion !== process.env.PRODUCT_VERSION");
    expect(productionWorkflow).toContain('desktopProtocolVersion');
    expect(productionWorkflow).toContain('releaseId');
    expect(productionWorkflow).toContain('echo "desktop-protocol-version=$PROTOCOL_VERSION"');
    expect(productionWorkflow).toContain('echo "release-id=$RELEASE_ID"');
    expect(productionWorkflow).toContain('map(BigInt)');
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
    const edgeJob = productionWorkflow.slice(productionWorkflow.indexOf('  deploy-mcp-function:'));
    expect(edgeJob).toContain('always()');
    expect(edgeJob).toContain("needs.migrate-production.result == 'skipped'");
  });

  test('always builds and deploys the production target from main', () => {
    expect(productionWorkflow).toContain('vercel build --prod --token="$VERCEL_TOKEN"');
    expect(productionWorkflow).toContain('vercel deploy --prebuilt --archive=tgz --prod --token="$VERCEL_TOKEN"');
    expect(productionWorkflow).not.toContain('inputs.dry_run');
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
    expect(productionWorkflow).toContain('build identity does not match production inputs');
    expect(productionWorkflow).toContain('if BUILD_INFO="$BODY" node --input-type=module');
    expect(productionWorkflow).toContain('then return 0; fi');
  });
});
