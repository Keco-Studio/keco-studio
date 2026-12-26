import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (file: string) =>
  readFileSync(path.join(process.cwd(), file), 'utf8');

const HELPER_COPY =
  'Choose a Studio document to add to Keco Script. After import you can edit it, then use Generate conversation to create a dialogue script and flow chart.';

describe('Keco Script Import Documentation wiring', () => {
  it('sidebar exposes Story Generator branding and Import navigation', () => {
    const source = read('src/components/script-system/ScriptSidebar.tsx');
    expect(source).toContain('<strong className={styles.brandTitle}>Story Generator</strong>');
    expect(source).toContain('aria-label="Story Generator workspace"');
    expect(source).not.toContain('Script Generator');
    expect(source).not.toContain('Keco Script</strong>');
    expect(source).toContain(
      'Turn design documents into editable dialogue scripts and branching flows.'
    );
    expect(source).toMatch(/Import/);
    expect(source).toContain('/script-system/');
    expect(source).toMatch(/router\.push|push\(/);
  });

  it('ImportDocumentationView has required copy, Select form, preview, and import flow', () => {
    const source = read(
      'src/components/script-system/ImportDocumentationView.tsx'
    );
    expect(source).toContain('Import Documentation');
    expect(source).toContain(HELPER_COPY);
    expect(source).toContain('Select form');
    expect(source).toContain('Import documentation');
    expect(source).toContain('STUDIO SOURCE DOCUMENTATION');
    expect(source).toContain('toScriptImportPlainText');
    expect(source).toContain('ReactMarkdown');
    expect(source).toContain('/api/script-workspace/');
    expect(source).toContain('/doc/');
    expect(source).toContain('writeScriptProjectPreference');
    expect(source).toContain('SelectDocumentModal');
  });

  it('ImportDocumentationView invalidates and refetches membership after successful POST', () => {
    const source = read(
      'src/components/script-system/ImportDocumentationView.tsx'
    );
    expect(source).toContain('useQueryClient');
    expect(source).toContain('invalidateQueries');
    expect(source).toContain('refetchQueries');
    const membershipQueryPattern =
      /queryKey:\s*(?:membershipKey|\[\s*['"]script-workspace['"]\s*,\s*projectId\s*\])/;
    expect(source).toMatch(membershipQueryPattern);
    expect(source).toContain('scriptWorkspaceDocumentQueryKey(projectId, selected.id)');
  });

  it('SelectDocumentModal lists project documents via listDocuments', () => {
    const source = read(
      'src/components/script-system/SelectDocumentModal.tsx'
    );
    expect(source).toMatch(/listDocuments|useSidebarDocuments/);
  });

  it('ScriptShell renders main content only; Sidebar is DashboardLayout chrome', () => {
    const shell = read('src/components/script-system/ScriptShell.tsx');
    const layout = read('src/components/layout/DashboardLayout.tsx');
    expect(shell).not.toContain('ScriptSidebar');
    expect(shell).toContain('children');
    expect(layout).toContain('ScriptSidebar');
  });

  it('ScriptShell flush content allows document scroll', () => {
    const css = read('src/components/script-system/ScriptShell.module.css');
    expect(css).toMatch(/\.contentFlush\s*\{[^}]*overflow:\s*auto/);
    expect(css).not.toMatch(/\.contentFlush\s*\{[^}]*overflow:\s*hidden/);
  });

  it('script-system routes wire landing, project import, and doc page', () => {
    const rootLayout = read(
      'src/app/(dashboard)/script-system/layout.tsx'
    );
    const landing = read('src/app/(dashboard)/script-system/page.tsx');
    const projectLayout = read(
      'src/app/(dashboard)/script-system/[projectId]/layout.tsx'
    );
    const importPage = read(
      'src/app/(dashboard)/script-system/[projectId]/page.tsx'
    );
    const docPage = read(
      'src/app/(dashboard)/script-system/[projectId]/doc/[documentId]/page.tsx'
    );

    expect(rootLayout).toMatch(/Script|script/i);
    expect(landing).toContain('readScriptProjectPreference');
    expect(landing).toContain('writeScriptProjectPreference');
    expect(landing).toContain('/script-system/');
    expect(landing).toContain('router.replace');
    expect(landing).not.toContain('Choose a project');
    expect(projectLayout).toContain('ScriptShell');
    expect(importPage).toContain('ImportDocumentationView');
    expect(docPage).toMatch(/documentId|Document/);
  });

  it('projects imported flow charts deterministically without AI plot planning', () => {
    const route = read('src/app/api/import-script/route.ts');
    const service = read('src/lib/server/scriptWorkspaceCreationService.ts');

    expect(route).toContain('resolveAndPersistScript');
    expect(service).toContain('enableAiPlotPlanning: false');
    expect(service).not.toContain('enableAiPlotPlanning: true');
  });

  it('uses the same deterministic plot projection for Agent script imports', () => {
    const source = read('src/lib/agent/tools/import-script.ts');

    expect(source).toContain('enableAiPlotPlanning: false');
    expect(source).not.toContain('enableAiPlotPlanning: true');
  });
});
