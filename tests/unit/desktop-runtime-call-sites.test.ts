import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const read = (relativePath: string) => readFileSync(path.join(process.cwd(), relativePath), 'utf8');

const productionSources = (directory = path.join(process.cwd(), 'src')): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return productionSources(absolute);
    return /\.[jt]sx?$/.test(entry.name) ? [absolute] : [];
  });

describe('desktop runtime call-site migration', () => {
  it('routes payment and support through the external-link adapter', () => {
    const source = read('src/components/billing/BillingPlansPage.tsx');
    expect(source).toContain("openExternalUrl(result.url, 'payment', 'same-window')");
    expect(source).toMatch(/openExternalUrl\(\s*`mailto:\$\{SALES_EMAIL\}/);
    expect(source).toMatch(/'support', 'same-window'/);
    expect(source).not.toMatch(/window\.location\.(?:assign|href)/);
  });

  it('routes media, document, assistant, and attachment links through the adapter', () => {
    const files = [
      'src/components/media/MediaFileUpload.tsx',
      'src/components/documents/MdxDocumentEditor.tsx',
      'src/components/agent/AssistantMarkdown.tsx',
      'src/components/agent/ChatMessage.tsx',
    ];
    for (const file of files) {
      const source = read(file);
      expect(source).toContain('openExternalUrl');
      expect(source).not.toContain('window.open(');
      expect(source).not.toMatch(/target=["']_blank["']/);
    }
  });

  it('routes document and table Blob exports through saveBlob', () => {
    for (const file of [
      'src/components/documents/DocumentEditor.tsx',
      'src/components/libraries/LibraryHeader.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain('saveBlob');
      expect(source).not.toContain('URL.createObjectURL(blob)');
      expect(source).not.toMatch(/\.click\(\)/);
    }
  });

  it('routes game asset and map URL downloads through saveUrl', () => {
    for (const file of [
      'src/components/admin/GameAssetsPage.tsx',
      'src/components/agent/MapToolResultCard.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain('saveUrl');
      expect(source).not.toMatch(/<a[^>]+download/);
    }
  });

  it('scans every production source for direct native and browser-sensitive actions', () => {
    const violations: string[] = [];
    for (const absolute of productionSources()) {
      const relative = path.relative(process.cwd(), absolute);
      if (relative === 'src/lib/desktopRuntime.ts') continue;
      const source = readFileSync(absolute, 'utf8');
      if (/window\.open\s*\(/.test(source)) violations.push(`${relative}: window.open`);
      if (/\.download\s*=/.test(source)) violations.push(`${relative}: imperative anchor download`);
      if (/<a\b[^>]*\bdownload(?:\s|=|>)/s.test(source)) violations.push(`${relative}: download anchor`);
      if (/URL\.createObjectURL\([\s\S]{0,800}?\.click\s*\(/.test(source)) {
        violations.push(`${relative}: object URL click download`);
      }
      if (/target=["']_blank["']/.test(source)) violations.push(`${relative}: unmanaged blank target`);
      if (/window\.zero/.test(source)) violations.push(`${relative}: raw desktop bridge`);
    }
    expect(violations).toEqual([]);
  });
});
