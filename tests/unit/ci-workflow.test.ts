import { describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';

const repoRoot = process.cwd();
const workflow = readFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), 'utf8');
const deployWorkflow = readFileSync(
  path.join(repoRoot, '.github/workflows/deploy-vercel.yml'),
  'utf8'
);
const productionDeployWorkflow = readFileSync(
  path.join(repoRoot, '.github/workflows/deploy-production.yml'),
  'utf8'
);
const playwrightWorkflow = readFileSync(
  path.join(repoRoot, '.github/workflows/playwright.yml'),
  'utf8'
);
const productionAcceptanceWorkflow = readFileSync(
  path.join(repoRoot, '.github/workflows/mcp-account-connections-production.yml'),
  'utf8'
);

function getWorkflowJob(
  source: string,
  jobName: string,
  nextJobName?: string
): string {
  source = source.replace(/\r\n/g, '\n');
  const startMarker = `\n  ${jobName}:\n`;
  const start = source.indexOf(startMarker);
  if (start === -1) {
    throw new Error(`Workflow job not found: ${jobName}`);
  }

  if (!nextJobName) {
    return source.slice(start);
  }

  const end = source.indexOf(`\n  ${nextJobName}:\n`, start + startMarker.length);
  if (end === -1) {
    throw new Error(`Workflow job not found: ${nextJobName}`);
  }

  return source.slice(start, end);
}

const checkMigrationsJob = getWorkflowJob(
  deployWorkflow,
  'check-migrations',
  'migrate-preview'
);
const migrateDatabaseJob = getWorkflowJob(
  deployWorkflow,
  'migrate-preview',
  'deploy-preview'
);
const deployMcpFunctionJob = getWorkflowJob(
  productionDeployWorkflow,
  'deploy-mcp-function'
);
const deployJob = getWorkflowJob(productionDeployWorkflow, 'deploy', 'deploy-mcp-function');
const previewDeployJob = getWorkflowJob(deployWorkflow, 'deploy-preview');
const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
};
const packageLock = JSON.parse(
  readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8')
) as {
  packages: Record<string, { version?: string }>;
};

describe('CI workflow gates', () => {
  it('checks the public desktop protocol without release credentials', () => {
    expect(workflow).not.toContain('actions/create-github-app-token');
    expect(workflow).not.toContain('KECO_RELEASE_APP_ID');
    expect(workflow).not.toContain('KECO_RELEASE_APP_PRIVATE_KEY');
    expect(workflow).toContain('repository: Keco-Studio/keco-desktop');
    expect(workflow).toContain('path: .ci/keco-desktop');
    expect(workflow).toContain(
      'node scripts/check-desktop-protocol-contract.mjs .ci/keco-desktop/desktop-protocol.json'
    );
  });

  it('builds fork pull requests with the isolated local database credentials', () => {
    const buildStep = workflow.split('- name: Build project')[1].split('- name: Stop Supabase')[0];
    expect(buildStep).toContain('NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:54321');
    expect(buildStep).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ steps.local-supabase.outputs.anon_key }}');
    expect(buildStep).toContain('SUPABASE_SERVICE_ROLE_KEY: ${{ steps.local-supabase.outputs.service_key }}');
    expect(buildStep).not.toContain('secrets.');
  });

  it('runs lint, unit tests, and build in CI', () => {
    expect(workflow).toContain('npm run lint');
    expect(workflow).toContain('npm run typecheck:api');
    expect(workflow).toContain('npm run test:unit');
    expect(workflow).toContain('npm run build');
  });

  it('keeps local validate aligned with CI gates', () => {
    expect(pkg.scripts.typecheck).toBe('tsc --noEmit');
    expect(pkg.scripts['typecheck:api']).toBe('tsc --noEmit -p tsconfig.api.json');
    expect(pkg.scripts.validate).toBe(
      'npm run lint && npm run typecheck && npm run typecheck:api && npm run check:mcp && npm run check:storage-writes && npm run test:edge && npm run test:unit && npm run test:unit:db && npm run build'
    );
  });

  it('runs the complete Edge and database gates in CI and local validate', () => {
    expect(workflow).toContain('npm run check:mcp');
    expect(workflow).toContain('npm run test:edge');
    expect(workflow).toContain('npm run test:unit:db');
    const apiTypecheck = workflow.indexOf('npm run typecheck:api');
    const mcpCheck = workflow.indexOf('npm run check:mcp');
    const edgeTest = workflow.indexOf('npm run test:edge');
    const unitTest = workflow.indexOf('npm run test:unit');
    const databaseTest = workflow.indexOf('npm run test:unit:db');
    expect(apiTypecheck).toBeLessThan(mcpCheck);
    expect(mcpCheck).toBeLessThan(edgeTest);
    expect(edgeTest).toBeLessThan(unitTest);
    expect(unitTest).toBeLessThan(databaseTest);
  });

  it('does not force unit tests to run serially', () => {
    // The live database suites run serially in the separate database gate.
    // Keep the remaining unit suite parallel for CI wall time.
    expect(workflow).not.toContain('--runInBand');
    expect(pkg.scripts.validate).not.toContain('--runInBand');
  });

  it('uses the ESLint CLI instead of the removed Next lint command', () => {
    expect(pkg.scripts.lint).toMatch(/^eslint \./);
    expect(pkg.scripts.lint).not.toContain('next lint');
  });

  it('pins the Deno MCP verification commands', () => {
    expect(pkg.scripts['check:mcp']).toBe(
      'deno check --config supabase/functions/mcp/deno.json supabase/functions/mcp/index.ts'
    );
    expect(pkg.scripts['test:mcp']).toBe(
      'deno test --config supabase/functions/mcp/deno.json --allow-env --allow-net supabase/functions/mcp'
    );
    expect(pkg.scripts['probe:mcp-performance']).toBe(
      'tsx scripts/probe-mcp-performance.ts'
    );
  });

  it('pins Supabase CLI versions instead of resolving latest during CI', () => {
    expect(workflow).toContain('version: 2.105.0');
    expect(playwrightWorkflow).toContain('version: 2.105.0');
    expect(deployWorkflow).toContain('version: 2.105.0');
    expect(productionDeployWorkflow).toContain('version: 2.105.0');
    expect(workflow).not.toContain('version: latest');
    expect(playwrightWorkflow).not.toContain('version: latest');
    expect(deployWorkflow).not.toContain('version: latest');
    expect(productionDeployWorkflow).not.toContain('version: latest');
  });

  it('runs the production acceptance Chromium installer on a supported Ubuntu image', () => {
    expect(productionAcceptanceWorkflow).toContain(
      'npx playwright install --with-deps chromium'
    );
    expect(productionAcceptanceWorkflow).toContain('runs-on: ubuntu-24.04');
    expect(productionAcceptanceWorkflow).not.toContain('runs-on: ubuntu-latest');
  });

  it('avoids the Playwright ZIP extraction hang on current Node runtimes', () => {
    const playwrightVersion =
      packageLock.packages['node_modules/@playwright/test']?.version;
    const [major, minor] = playwrightVersion?.split('.').map(Number) ?? [];

    expect(major).toBe(1);
    expect(minor).toBeGreaterThanOrEqual(60);
    expect(pkg.devDependencies['@playwright/test']).toBe('1.60.0');

    for (const browserWorkflow of [playwrightWorkflow, productionAcceptanceWorkflow]) {
      expect(browserWorkflow).toContain("node-version: '24'");
      expect(browserWorkflow).not.toContain('node-version: lts/*');
    }
  });

  it('verifies authenticated Realtime broadcast delivery before Playwright starts', () => {
    const preflight = playwrightWorkflow.indexOf('npm run supabase:realtime-preflight');
    const playwright = playwrightWorkflow.indexOf('npx playwright test --shard=');

    expect(preflight).toBeGreaterThan(-1);
    expect(playwright).toBeGreaterThan(preflight);
  });

  it('pins browser-installing jobs to a Playwright-supported Ubuntu runner', () => {
    expect(playwrightWorkflow).toContain('runs-on: ubuntu-24.04');
    expect(productionAcceptanceWorkflow).toContain('runs-on: ubuntu-24.04');
    expect(playwrightWorkflow).not.toContain('runs-on: ubuntu-latest');
    expect(productionAcceptanceWorkflow).not.toContain('runs-on: ubuntu-latest');
  });

  it('allows the isolated E2E shard enough time to finish', () => {
    const playwrightJob = getWorkflowJob(playwrightWorkflow, 'test');
    expect(playwrightJob).toContain('timeout-minutes: 120');
    expect(playwrightJob).not.toContain('timeout-minutes: 60');
  });

  it('uses the runner Chrome instead of downloading a Playwright browser in every shard', () => {
    const playwrightJob = getWorkflowJob(playwrightWorkflow, 'test');
    const config = readFileSync(path.join(repoRoot, 'playwright.config.ts'), 'utf8');

    expect(playwrightJob).toContain("PLAYWRIGHT_USE_SYSTEM_CHROME: '1'");
    expect(playwrightJob).toContain('google-chrome --version');
    expect(playwrightJob).not.toContain('playwright install');
    expect(playwrightJob).not.toContain('ms-playwright');
    expect(config).toContain("process.env.PLAYWRIGHT_USE_SYSTEM_CHROME === '1'");
    expect(config).toContain("channel: useSystemChrome ? 'chrome' : undefined");
  });

  it('deploys MCP before Vercel and synchronizes the production codec secret', () => {
    expect(deployMcpFunctionJob).toContain(
      'supabase functions deploy mcp --no-verify-jwt --project-ref "$PROJECT_REF"'
    );
    expect(deployJob).toContain(
      'needs: [validate, migrate-production]'
    );
    expect(deployMcpFunctionJob).toContain(
      'needs: [validate, migrate-production, deploy]'
    );
    expect(deployMcpFunctionJob).toContain("needs.validate.result == 'success'");
    expect(deployMcpFunctionJob).toContain("needs.migrate-production.result == 'skipped'");
    expect(deployMcpFunctionJob).toContain("needs.deploy.result == 'success'");
    expect(deployMcpFunctionJob).toContain('Production MCP codec health check failed');
    expect(deployMcpFunctionJob).toContain(
      'supabase secrets set MCP_CODEC_SECRET="$MCP_CODEC_SECRET"'
    );
    expect(deployJob).toContain('Sync production MCP codec secret');
    expect(deployJob).toContain('secrets.MCP_CODEC_SECRET');
    expect(deployJob).toContain(
      'vercel env add MCP_CODEC_SECRET production --force'
    );
  });

  it('verifies Stripe is present in the Vercel environment before building', () => {
    expect(deployJob).toContain('Verify Stripe Checkout environment');
    expect(deployJob).toContain('.vercel/.env.${TARGET_ENV}.local');
    expect(deployJob).toContain('STRIPE_SECRET_KEY is missing from');
    expect(deployJob).toContain('STRIPE_WEBHOOK_SECRET is missing from');
    expect(deployWorkflow).toContain('vercel env add "$name" preview "" --force --yes');
  });

  it('synchronizes current DeepSeek model IDs to the production deployment', () => {
    expect(deployJob).toContain('Sync production DeepSeek model IDs');
    expect(deployJob).toContain('MODEL_ID="deepseek-flash"');
    for (const name of [
      'LLM_MODEL',
      'DEEPSEEK_MODEL',
      'GAME_DESIGN_SYSTEM_LLM_MODEL',
      'GDD_GENERATION_LLM_MODEL',
      'CREATE_MAP_LLM_MODEL',
      'CREATE_MAP_VISION_MODEL',
    ]) {
      expect(deployJob).toContain(name);
    }
    expect(deployJob).toContain('--no-sensitive');
    expect(deployJob).not.toContain('MODEL_ENV_FILE');
    expect(deployJob).not.toContain('vercel env pull');

    const syncModels = deployJob.indexOf('Sync production DeepSeek model IDs');
    const pullEnvironment = deployJob.indexOf('Pull Vercel Environment Information');
    expect(syncModels).toBeGreaterThan(-1);
    expect(syncModels).toBeLessThan(pullEnvironment);
  });

  it('synchronizes the verified DeepSeek endpoint and credential to every production AI override', () => {
    expect(deployJob).toContain(
      'DEEPSEEK_API_URL: ${{ secrets.DEEPSEEK_API_URL }}'
    );
    expect(deployJob).toContain(
      'DEEPSEEK_API_KEY: ${{ secrets.DEEPSEEK_API_KEY }}'
    );
    expect(deployJob).toContain('--sensitive');

    for (const name of [
      'LLM_API_URL',
      'GAME_DESIGN_SYSTEM_LLM_API_URL',
      'GDD_GENERATION_LLM_API_URL',
      'CREATE_MAP_LLM_API_URL',
      'CREATE_MAP_VISION_API_URL',
      'LLM_API_KEY',
      'GAME_DESIGN_SYSTEM_LLM_API_KEY',
      'GDD_GENERATION_LLM_API_KEY',
      'CREATE_MAP_LLM_API_KEY',
      'CREATE_MAP_VISION_API_KEY',
    ]) {
      expect(deployJob).toContain(name);
    }
  });

  it('isolates Supabase ports for every Playwright shard', () => {
    expect(playwrightWorkflow).toContain('supabaseApiPort:');
    expect(playwrightWorkflow).toContain('supabaseDbPort:');
    expect(playwrightWorkflow).toContain('Configure isolated Supabase ports');
    expect(playwrightWorkflow).toContain(
      'NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:${{ matrix.supabaseApiPort }}'
    );
    expect(playwrightWorkflow).not.toContain(
      'curl -f -s http://127.0.0.1:54321/rest/v1/'
    );
  });

  it('does not kill unrelated runner processes while cleaning Supabase', () => {
    expect(playwrightWorkflow).not.toMatch(/fuser\s+-k/);
    expect(workflow).not.toMatch(/fuser\s+-k/);
  });

  it('selects another Supabase port block when the preferred API port is occupied', async () => {
    const listener = createServer();
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });

    try {
      const address = listener.address();
      if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
      const preferredShadowPort = address.port - 1;
      const output = execFileSync(
        'bash',
        [path.join(repoRoot, 'scripts/select-local-supabase-ports.sh'), String(preferredShadowPort)],
        { encoding: 'utf8' },
      );
      const ports = Object.fromEntries(
        output.trim().split('\n').map((line) => line.split('=')),
      );

      expect(Number(ports.SUPABASE_API_PORT)).not.toBe(address.port);
      expect(Number(ports.SUPABASE_API_PORT)).toBe(Number(ports.SUPABASE_SHADOW_PORT) + 1);
      expect(Number(ports.SUPABASE_DB_PORT)).toBe(Number(ports.SUPABASE_SHADOW_PORT) + 2);
      expect(Number(ports.SUPABASE_POOLER_PORT)).toBe(Number(ports.SUPABASE_SHADOW_PORT) + 9);
    } finally {
      await new Promise<void>((resolve, reject) => {
        listener.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  it('uses the local JWT anon key for Playwright Realtime authentication', () => {
    expect(playwrightWorkflow).toContain(".ANON_KEY // empty");
    expect(playwrightWorkflow).not.toContain(".PUBLISHABLE_KEY // empty");
    expect(workflow).toContain(".ANON_KEY // empty");
  });

  it('keeps pull request migrations isolated while deployment branches always retry', () => {
    expect(deployWorkflow).toContain(
      "push:\n    branches:\n      - 'release/**'"
    );
    expect(checkMigrationsJob).toContain(
      'BASE_COMMIT="${{ github.event.pull_request.base.sha }}"'
    );
    expect(checkMigrationsJob).toContain(
      'MIGRATION_FILES=$(bash scripts/detect-migration-changes.sh "$BASE_COMMIT")'
    );
    expect(checkMigrationsJob).not.toContain(
      'git diff --name-only "$BASE_BRANCH" HEAD | grep "^supabase/migrations/" || true'
    );
    expect(checkMigrationsJob).toContain(
      'echo "has-migrations=true" >> "$GITHUB_OUTPUT"'
    );
    expect(checkMigrationsJob).toContain(
      'echo "has-migrations=false" >> "$GITHUB_OUTPUT"'
    );
    expect(checkMigrationsJob).not.toContain(
      'Migration files detected (no changes, but unapplied migrations may exist)'
    );
    expect(migrateDatabaseJob).toContain(
      "startsWith(github.ref, 'refs/heads/release/')"
    );
    expect(migrateDatabaseJob).toContain('supabase db push --include-all --yes');
    expect(migrateDatabaseJob).toContain('continue-on-error: false');
    expect(previewDeployJob).toContain(
      "needs.check-migrations.result == 'success'"
    );
    expect(previewDeployJob).toContain(
      "(needs.migrate-preview.result == 'success' || needs.migrate-preview.result == 'skipped')"
    );
  });

  it('always pushes migrations from deployment branches but never from pull requests', () => {
    const condition = migrateDatabaseJob.match(
      /\n    if: \|\n(?<condition>(?: {6}.*\n)+)/
    )?.groups?.condition;

    expect(condition?.replace(/^ {6}/gm, '').trim()).toBe(
      [
        "(github.repository == 'Keco-Studio/keco-studio' || github.repository == 'xzy1124/keco-studio') &&",
        "github.event_name == 'push' && startsWith(github.ref, 'refs/heads/release/')",
      ].join('\n')
    );
  });
});
