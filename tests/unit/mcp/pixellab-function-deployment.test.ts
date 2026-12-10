import { describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import path from "node:path";

const workflow = fs.readFileSync(
  path.join(process.cwd(), ".github/workflows/deploy-production.yml"),
  "utf8",
);

function workflowJob(name: string): string {
  const marker = `\n  ${name}:\n`;
  const start = workflow.indexOf(marker);
  expect(start).toBeGreaterThanOrEqual(0);
  const bodyStart = start + marker.length;
  const nextJob = workflow.slice(bodyStart).search(/\n  [a-zA-Z0-9_-]+:\n/);
  return workflow.slice(
    start,
    nextJob === -1 ? undefined : bodyStart + nextJob,
  );
}

describe("production paid-generation Edge Function deployment", () => {
  it("deploys both PixelLab providers before the MCP function", () => {
    const productionJob = workflowJob("deploy-mcp-function");
    const commands = [
      'supabase functions deploy pixellab-map --no-verify-jwt --project-ref "$PROJECT_REF"',
      'supabase functions deploy pixellab-character --no-verify-jwt --project-ref "$PROJECT_REF"',
      'supabase functions deploy mcp --no-verify-jwt --project-ref "$PROJECT_REF"',
    ];

    expect(productionJob).toContain("needs: [validate, migrate-production, deploy]");
    expect(productionJob).toContain("needs.validate.result == 'success'");
    expect(productionJob).toContain("needs.migrate-production.result == 'skipped'");
    expect(productionJob).toContain("needs.deploy.result == 'success'");

    const executableLines = productionJob
      .split("\n")
      .map((line) => line.trim());
    for (const command of commands) {
      expect(executableLines.filter((line) => line === command)).toHaveLength(
        1,
      );
    }

    expect(executableLines.indexOf(commands[0])).toBeLessThan(
      executableLines.indexOf(commands[2]),
    );
    expect(executableLines.indexOf(commands[1])).toBeLessThan(
      executableLines.indexOf(commands[2]),
    );
  });

  it("publishes one service-role credential to Vercel and Supabase", () => {
    const vercelJob = workflowJob("deploy");
    const productionJob = workflowJob("deploy-mcp-function");

    expect(vercelJob).toContain(
      "- name: Sync production PixelLab service role",
    );
    expect(vercelJob).toContain(
      "SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}",
    );
    expect(vercelJob).toContain(
      "vercel env add SUPABASE_SERVICE_ROLE_KEY production --force",
    );
    expect(
      vercelJob.indexOf("Sync production PixelLab service role"),
    ).toBeLessThan(vercelJob.indexOf("Pull Vercel Environment Information"));

    expect(productionJob).toContain(
      "SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}",
    );
    expect(productionJob).toContain(
      'KECO_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"',
    );
    expect(
      productionJob.indexOf('KECO_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"'),
    ).toBeLessThan(
      productionJob.indexOf("supabase functions deploy pixellab-character"),
    );
  });

  it("keeps the PixelLab provider secret synchronized without clearing it when CI is not configured", () => {
    const productionJob = workflowJob("deploy-mcp-function");

    expect(productionJob).toContain(
      "PIXELLAB_TOKEN: ${{ secrets.PIXELLAB_API_TOKEN }}",
    );
    expect(productionJob).toContain(
      'supabase secrets set PIXELLAB_API_TOKEN="$PIXELLAB_TOKEN"',
    );
    expect(productionJob).toMatch(
      /if \[ -n "\$PIXELLAB_TOKEN" \]; then supabase secrets set PIXELLAB_API_TOKEN="\$PIXELLAB_TOKEN"[^\n]+; fi/,
    );
    expect(
      productionJob.indexOf('supabase secrets set PIXELLAB_API_TOKEN="$PIXELLAB_TOKEN"'),
    ).toBeLessThan(productionJob.indexOf("supabase functions deploy pixellab-character"));
  });
});
