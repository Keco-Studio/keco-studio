export type ScriptCreationMode = 'blank' | 'template' | 'agent' | 'import';

export type ScriptCreationRequest =
  | { mode: 'blank'; projectId: string; name: string }
  | { mode: 'template'; projectId: string; name: string; templateId: string; sourceText: string }
  | { mode: 'agent'; projectId: string; name: string; prompt: string }
  | { mode: 'import'; projectId: string; name: string; sourceText: string };

export type ScriptCreationResult = { documentId: string; libraryId: string };

export type ScriptCreationTemplate = {
  id: string;
  name: string;
  description: string;
  sourceText: string;
};

export const SCRIPT_CREATION_TEMPLATES: readonly ScriptCreationTemplate[] = [
  {
    id: 'dialogue',
    name: 'Dialogue scene',
    description: 'Characters take turns — for story and NPCs',
    sourceText: [
      '**New dialogue scene**',
      'Location: ____ · Trigger: ____',
      'Character A: Opening line…',
      'Character B: Reply…',
      'Character A: Set up the next goal.',
    ].join('\n'),
  },
  {
    id: 'branching-quest',
    name: 'Branching quest',
    description: 'Player choices decide path and rewards',
    sourceText: [
      '**Branching quest**',
      'Quest goal: ____',
      'Quest giver: Could you do me a favor?',
      '▸ Accept → Quest starts, reward 100 coins',
      '▸ Decline → Affinity -1, can accept later',
      '**Ending**',
      'Completion conditions and rewards.',
    ].join('\n'),
  },
  {
    id: 'pre-battle',
    name: 'Pre-battle dialogue',
    description: 'Rival appears, taunts, battle starts',
    sourceText: [
      '**Pre-battle dialogue**',
      'Rival: So you’re the famous rookie?',
      'Hero: Battle me and find out!',
      '▸ Win → Earn a badge',
      '▸ Lose → Return to the recovery point',
    ].join('\n'),
  },
  {
    id: 'cutscene',
    name: 'Cutscene storyboard',
    description: 'One line per shot: camera, frame, dialogue',
    sourceText: [
      '**Cutscene storyboard**',
      'Shot 1 · Wide · Town at dawn, slow tilt down',
      'Shot 2 · Medium · Hero steps out the door',
      'Shot 3 · Close-up · The keepsake glints in hand',
    ].join('\n'),
  },
] as const;

const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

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
  if (file.size > MAX_SOURCE_BYTES) {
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
