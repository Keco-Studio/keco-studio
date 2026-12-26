import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { StoryDocument } from '@/lib/story-ir/schema';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/services/documentService', () => ({
  createDocument: jest.fn(),
  deleteDocument: jest.fn(),
}));
jest.mock('@/lib/script-system/scriptWorkspaceService', () => ({
  upsertScriptWorkspaceDocument: jest.fn(),
  deleteScriptWorkspaceDocument: jest.fn(),
}));
jest.mock('@/lib/server/documentExportSourceService', () => ({
  getDocumentExportSource: jest.fn(),
}));
jest.mock('@/lib/services/scriptConversionService', () => ({ resolveStoryForImport: jest.fn() }));
jest.mock('@/lib/services/scriptImportService', () => ({
  importStoryDocument: jest.fn(),
  createEmptyDerivedScript: jest.fn(),
}));
jest.mock('@/lib/server/syncConvertedScriptSource', () => ({ syncConvertedScriptSource: jest.fn() }));
jest.mock('@/lib/ai-usage/recorder', () => ({ createAuthenticatedAiUsageRecorder: jest.fn(() => jest.fn()) }));

import { createDocument, deleteDocument } from '@/lib/services/documentService';
import {
  deleteScriptWorkspaceDocument,
  upsertScriptWorkspaceDocument,
} from '@/lib/script-system/scriptWorkspaceService';
import { getDocumentExportSource } from '@/lib/server/documentExportSourceService';
import { resolveStoryForImport } from '@/lib/services/scriptConversionService';
import {
  createEmptyDerivedScript,
  importStoryDocument,
} from '@/lib/services/scriptImportService';
import { syncConvertedScriptSource } from '@/lib/server/syncConvertedScriptSource';
import { resetStoryConversionCache } from '@/lib/import-script-conversion-cache';
import { SCRIPT_CREATION_TEMPLATES } from '@/lib/script-system/scriptCreationTemplates';
import {
  createScriptWorkspace,
  type CreateScriptWorkspaceInput,
} from './scriptWorkspaceCreationService';

const client = {} as SupabaseClient;
const projectId = '22222222-2222-4222-8222-222222222222';
const userId = '44444444-4444-4444-8444-444444444444';
const documentId = '55555555-5555-4555-8555-555555555555';
const ref = { sourceId: 'src', unitId: 'src:0', start: 0, end: 5 };
const story: StoryDocument = {
  version: 1,
  entryLabel: 'Start',
  nodes: [{ label: 'Start', type: 'narration', content: 'Story', commands: [], options: [], sourceRefs: [ref] }],
};
const plotPlan = { version: 1, entryLabel: 'Start', sections: [] } as never;

describe('scriptWorkspaceCreationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetStoryConversionCache();
    jest.mocked(createDocument).mockResolvedValue({ id: documentId, name: 'New Script' } as never);
    jest.mocked(upsertScriptWorkspaceDocument).mockResolvedValue(undefined);
    jest.mocked(deleteScriptWorkspaceDocument).mockResolvedValue(undefined);
    jest.mocked(deleteDocument).mockResolvedValue(undefined);
    jest.mocked(getDocumentExportSource).mockResolvedValue({
      documentId,
      documentName: 'New Script',
      projectId,
      folderId: null,
      markdown: 'Guide: Hello',
      token: { epoch: 0, revision: 0 },
      snapshotToken: 'signed',
    });
    jest.mocked(resolveStoryForImport).mockResolvedValue({
      document: story,
      plotPlan,
      scriptText: 'Guide: Hello',
      fallback: false,
    } as never);
    jest.mocked(importStoryDocument).mockResolvedValue({ libraryId: 'library-1', rowCount: 1, fieldCount: 17 });
    jest.mocked(createEmptyDerivedScript).mockResolvedValue({ libraryId: 'library-empty', rowCount: 0, fieldCount: 17 });
    jest.mocked(syncConvertedScriptSource).mockResolvedValue({} as never);
  });

  it.each([
    ['agent', { prompt: 'A guide greets the player.' }],
    ['import', { sourceText: 'Guide: Hello' }],
  ] as const)('uses the single production resolver once for %s mode', async (mode, modeInput) => {
    const creationInput = {
      supabase: client,
      userId,
      projectId,
      name: 'New Script',
      mode,
      ...modeInput,
    } as CreateScriptWorkspaceInput;
    const result = await createScriptWorkspace(creationInput);

    expect(result).toEqual({ documentId, libraryId: 'library-1' });
    const sourceText = mode === 'agent' ? modeInput.prompt : modeInput.sourceText;
    expect(resolveStoryForImport).toHaveBeenCalledTimes(1);
    expect(resolveStoryForImport).toHaveBeenCalledWith(sourceText, expect.objectContaining({
      scriptTextSyntax: true,
      enableAiPlotPlanning: false,
      creativeExpansion: mode === 'agent',
      trustedScriptSyntax: false,
    }));
    expect(importStoryDocument).toHaveBeenCalledTimes(1);
    expect(importStoryDocument).toHaveBeenCalledWith(client, expect.objectContaining({
      documentSource: { sourceDocumentId: documentId, exportType: 'script' },
      plotPlan,
    }));
    expect(upsertScriptWorkspaceDocument).toHaveBeenCalledWith(client, {
      projectId,
      documentId,
      userId,
    });
  });

  it('resolves template source from the server catalog and ignores caller text', async () => {
    const result = await createScriptWorkspace({
      supabase: client,
      userId,
      projectId,
      name: 'Dialogue scene',
      mode: 'template',
      templateId: 'dialogue',
      sourceText: 'Attacker: This must never be converted',
    } as CreateScriptWorkspaceInput);

    expect(result).toEqual({ documentId, libraryId: 'library-1' });
    expect(resolveStoryForImport).toHaveBeenCalledWith(
      expect.stringContaining('Character A: Opening line'),
      expect.objectContaining({ scriptTextSyntax: true, trustedScriptSyntax: true })
    );
    expect(resolveStoryForImport).not.toHaveBeenCalledWith(
      expect.stringContaining('Attacker:'),
      expect.anything()
    );
    expect(createDocument).toHaveBeenCalledWith(client, expect.objectContaining({
      content: expect.stringContaining('Character A: Opening line'),
    }));
  });

  it('rejects an unknown template identity before persistence', async () => {
    await expect(createScriptWorkspace({
      supabase: client,
      userId,
      projectId,
      name: 'Unknown Template',
      mode: 'template',
      templateId: 'caller-invented-template',
    } as unknown as CreateScriptWorkspaceInput)).rejects.toThrow('Unknown Script template');

    expect(createDocument).not.toHaveBeenCalled();
    expect(resolveStoryForImport).not.toHaveBeenCalled();
  });

  it('rejects an oversized server template before persistence', async () => {
    const template = SCRIPT_CREATION_TEMPLATES.find((candidate) => candidate.id === 'dialogue')!;
    const originalSource = template.sourceText;
    Object.defineProperty(template, 'sourceText', {
      configurable: true,
      value: 'x'.repeat((10 * 1024 * 1024) + 1),
    });

    try {
      await expect(createScriptWorkspace({
        supabase: client,
        userId,
        projectId,
        name: 'Oversized Template',
        mode: 'template',
        templateId: 'dialogue',
      })).rejects.toThrow('10 MB limit');
    } finally {
      Object.defineProperty(template, 'sourceText', {
        configurable: true,
        value: originalSource,
      });
    }

    expect(createDocument).not.toHaveBeenCalled();
    expect(resolveStoryForImport).not.toHaveBeenCalled();
  });

  it('creates blank mode through the explicit zero-row path without resolving source text', async () => {
    const result = await createScriptWorkspace({
      supabase: client,
      userId,
      projectId,
      name: 'Empty Scene',
      mode: 'blank',
    });

    expect(result).toEqual({ documentId, libraryId: 'library-empty' });
    expect(resolveStoryForImport).not.toHaveBeenCalled();
    expect(importStoryDocument).not.toHaveBeenCalled();
    expect(createEmptyDerivedScript).toHaveBeenCalledWith(client, expect.objectContaining({
      libraryName: 'Empty Scene',
      documentSource: { sourceDocumentId: documentId, exportType: 'script' },
    }));
  });

  it('reports the invalid generated label and cleans up without persisting a fallback brief', async () => {
    jest.mocked(resolveStoryForImport).mockResolvedValueOnce({
      document: story,
      plotPlan,
      fallback: true,
      validationError: 'Branch or merge "Oend" has no story content.',
    } as never);

    await expect(createScriptWorkspace({
      supabase: client,
      userId,
      projectId,
      name: 'Incomplete Agent Script',
      mode: 'agent',
      prompt: 'Foreign forces attack the empire',
    })).rejects.toThrow('Oend');

    expect(importStoryDocument).not.toHaveBeenCalled();
    expect(syncConvertedScriptSource).not.toHaveBeenCalled();
    expect(deleteScriptWorkspaceDocument).toHaveBeenCalledWith(client, { projectId, documentId });
    expect(deleteDocument).toHaveBeenCalledWith(client, documentId);
  });

  it('removes membership and the backing document when conversion fails', async () => {
    jest.mocked(resolveStoryForImport).mockRejectedValueOnce(new Error('Conversion failed'));

    await expect(createScriptWorkspace({
      supabase: client,
      userId,
      projectId,
      name: 'Retry Scene',
      mode: 'import',
      sourceText: 'Guide: Hello',
    })).rejects.toThrow('Conversion failed');

    expect(deleteScriptWorkspaceDocument).toHaveBeenCalledWith(client, { projectId, documentId });
    expect(deleteDocument).toHaveBeenCalledWith(client, documentId);
  });
});
