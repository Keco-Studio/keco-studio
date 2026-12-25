import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAuthenticatedAiUsageRecorder } from '@/lib/ai-usage/recorder';
import { toScriptImportPlainText } from '@/lib/documents/scriptImportPlainText';
import { getOrResolveStory } from '@/lib/import-script-conversion-cache';
import type { ScriptCreationRequest } from '@/lib/script-system/scriptCreation';
import { resolveScriptCreationTemplateSource } from '@/lib/script-system/scriptCreationTemplates';
import {
  deleteScriptWorkspaceDocument,
  upsertScriptWorkspaceDocument,
} from '@/lib/script-system/scriptWorkspaceService';
import { createDocument, deleteDocument } from '@/lib/services/documentService';
import {
  createEmptyDerivedScript,
  importStoryDocument,
  type ImportScriptResult,
} from '@/lib/services/scriptImportService';
import {
  resolveStoryForImport,
  type ImportProgressEvent,
} from '@/lib/services/scriptConversionService';
import { getDocumentExportSource } from '@/lib/server/documentExportSourceService';
import type { DocumentExportSnapshot } from '@/lib/server/documentExportSnapshotSigning';
import { syncConvertedScriptSource } from '@/lib/server/syncConvertedScriptSource';

export type ResolveAndPersistScriptInput = {
  userId: string;
  projectId: string;
  folderId: string | null;
  libraryName: string;
  fileName: string;
  sourceText: string;
  documentSource?: { sourceDocumentId: string; exportType: 'table' | 'script' };
  sourceSnapshot?: DocumentExportSnapshot;
  skipSemanticAuditAfterValidation?: boolean;
  creativeExpansion?: boolean;
  trustedScriptSyntax?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgressEvent) => void;
};

export type CreateScriptWorkspaceInput = ScriptCreationRequest & {
  supabase: SupabaseClient;
  userId: string;
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgressEvent) => void;
};

export async function resolveAndPersistScript(
  supabase: SupabaseClient,
  input: ResolveAndPersistScriptInput
): Promise<ImportScriptResult> {
  const sourceText = toScriptImportPlainText(input.sourceText);
  const skipSemanticAuditAfterValidation = Boolean(input.skipSemanticAuditAfterValidation);
  const usageBinding = {
    context: {
      actorUserId: input.userId,
      projectId: input.projectId,
      feature: 'script_import' as const,
      operation: 'extractor',
      correlationId: `script_import:${crypto.randomUUID()}`,
    },
    recorder: createAuthenticatedAiUsageRecorder(supabase),
  };
  const conversion = await getOrResolveStory(
    sourceText,
    (content) => resolveStoryForImport(content, {
      sourceId: `modal:${crypto.randomUUID()}`,
      signal: input.signal,
      skipSemanticAuditAfterValidation,
      enableAiPlotPlanning: false,
      scriptTextSyntax: true,
      creativeExpansion: Boolean(input.creativeExpansion),
      trustedScriptSyntax: Boolean(input.trustedScriptSyntax),
      usageBinding,
      onProgress: input.onProgress,
      onLlmTelemetry: (event) => console.info('[import-script:llm]', event),
    }),
    {
      shouldCache: (value) => !('fallback' in value && value.fallback),
      variant: input.trustedScriptSyntax
        ? 'trusted-script-text-v1'
        : input.creativeExpansion
          ? 'agent-script-text-v1'
          : skipSemanticAuditAfterValidation
            ? 'document-script-text-v3'
            : 'import-script-text-v3',
    }
  );
  if (conversion.cacheHit) {
    input.onProgress?.({ phase: 'conversion', message: 'Reusing converted script' });
  }
  const resolved = conversion.value;
  if ('fallback' in resolved && resolved.fallback) {
    const detail = 'validationError' in resolved && typeof resolved.validationError === 'string'
      ? ` ${resolved.validationError}`
      : '';
    throw new Error(`AI Script conversion could not be validated. The source document is unchanged; please retry.${detail}`);
  }
  if (input.signal?.aborted) {
    throw input.signal.reason ?? new DOMException('Aborted', 'AbortError');
  }
  input.onProgress?.({ phase: 'table_compile', message: 'Compiling script table' });
  input.onProgress?.({ phase: 'database_write', message: 'Writing script library' });
  const result = await importStoryDocument(supabase, {
    userId: input.userId,
    projectId: input.projectId,
    folderId: input.folderId,
    libraryName: input.libraryName,
    document: resolved.document,
    plotPlan: resolved.plotPlan,
    fileName: input.fileName,
    ...(input.documentSource ? { documentSource: input.documentSource } : {}),
  });

  if (
    input.sourceSnapshot
    && input.documentSource?.exportType === 'script'
    && 'scriptText' in resolved
    && typeof resolved.scriptText === 'string'
  ) {
    try {
      await syncConvertedScriptSource(
        supabase,
        input.userId,
        input.sourceSnapshot,
        resolved.scriptText
      );
    } catch (error) {
      const cleanup = await supabase
        .from('libraries')
        .delete()
        .eq('id', result.libraryId)
        .eq('project_id', input.projectId);
      if (cleanup.error) {
        throw new Error('Source synchronization failed and the new Script could not be removed. Please retry after refreshing.');
      }
      throw error;
    }
  }
  return result;
}

export async function createScriptWorkspace(
  input: CreateScriptWorkspaceInput
): Promise<{ documentId: string; libraryId: string }> {
  const { supabase, userId, projectId, name, mode } = input;
  const sourceText = mode === 'agent'
    ? input.prompt
    : mode === 'template'
      ? resolveScriptCreationTemplateSource(input.templateId)
      : mode === 'import'
      ? input.sourceText
      : '';
  const document = await createDocument(supabase, {
    projectId,
    name,
    content: sourceText,
  });
  let membershipCreated = false;
  try {
    await upsertScriptWorkspaceDocument(supabase, {
      projectId,
      documentId: document.id,
      userId,
    });
    membershipCreated = true;
    const documentSource = { sourceDocumentId: document.id, exportType: 'script' as const };
    const result = mode === 'blank'
      ? await createEmptyDerivedScript(supabase, {
          userId,
          projectId,
          folderId: null,
          libraryName: name,
          fileName: `${name}.txt`,
          documentSource,
        })
      : await resolveAndPersistScript(supabase, {
          userId,
          projectId,
          folderId: null,
          libraryName: name,
          fileName: `${name}.txt`,
          sourceText,
          documentSource,
          sourceSnapshot: await getDocumentExportSource(supabase, userId, document.id, 'script'),
          skipSemanticAuditAfterValidation: true,
          creativeExpansion: mode === 'agent',
          trustedScriptSyntax: mode === 'template',
          signal: input.signal,
          onProgress: input.onProgress,
        });
    return { documentId: document.id, libraryId: result.libraryId };
  } catch (error) {
    const cleanupErrors: string[] = [];
    if (membershipCreated) {
      try {
        await deleteScriptWorkspaceDocument(supabase, { projectId, documentId: document.id });
      } catch (cleanupError) {
        cleanupErrors.push(errorMessage(cleanupError));
      }
    }
    try {
      await deleteDocument(supabase, document.id);
    } catch (cleanupError) {
      cleanupErrors.push(errorMessage(cleanupError));
    }
    if (cleanupErrors.length > 0) {
      throw new Error(`${errorMessage(error)}; cleanup failed: ${cleanupErrors.join('; ')}`);
    }
    throw error;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Script workspace creation failed';
}
