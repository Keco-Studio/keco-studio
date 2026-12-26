import {
  MAX_SCRIPT_CREATION_SOURCE_SIZE,
  type ScriptCreationTemplateId,
} from './scriptCreationTemplates';

export type ScriptCreationMode = 'blank' | 'template' | 'agent' | 'import';

export type ScriptCreationRequest =
  | { mode: 'blank'; projectId: string; name: string }
  | { mode: 'template'; projectId: string; name: string; templateId: ScriptCreationTemplateId }
  | { mode: 'agent'; projectId: string; name: string; prompt: string }
  | { mode: 'import'; projectId: string; name: string; sourceText: string };

export type ScriptCreationResult = { documentId: string; libraryId: string };

export {
  SCRIPT_CREATION_TEMPLATES,
  type ScriptCreationTemplate,
  type ScriptCreationTemplateId,
} from './scriptCreationTemplates';

export function summarizeScriptSource(sourceText: string) {
  const lines = sourceText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const dialogueLines = lines.filter((line) => /^[^：:]{1,40}[：:]\s*\S/.test(line)).length;
  return {
    dialogueLines,
    narrationLines: lines.length - dialogueLines,
    totalLines: lines.length,
  };
}

export async function readScriptSourceFile(file: File): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension !== 'txt' && extension !== 'md') {
    throw new Error('Choose a .txt or .md file');
  }
  if (file.size > MAX_SCRIPT_CREATION_SOURCE_SIZE) {
    throw new Error('File exceeds the 10 MB limit');
  }
  return file.text();
}

export async function createScriptWorkspace(
  input: ScriptCreationRequest
): Promise<ScriptCreationResult> {
  const response = await fetch(`/api/script-workspace/${input.projectId}/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => null)) as
    | { documentId?: unknown; libraryId?: unknown; error?: unknown }
    | null;
  if (!response.ok) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'Failed to create Script');
  }
  if (typeof payload?.documentId !== 'string' || typeof payload.libraryId !== 'string') {
    throw new Error('Script creation returned an invalid response');
  }
  return { documentId: payload.documentId, libraryId: payload.libraryId };
}
