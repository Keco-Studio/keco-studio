import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  SCRIPT_CREATION_TEMPLATES,
  createScriptWorkspace,
  readScriptSourceFile,
  summarizeScriptSource,
} from './scriptCreation';

describe('scriptCreation', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('summarizes dialogue and narration from pasted source', () => {
    expect(summarizeScriptSource('Guide: Welcome\nThe gate opens.\nHero：Let us go')).toEqual({
      dialogueLines: 2,
      narrationLines: 1,
      totalLines: 3,
    });
  });

  it('exposes the four editable demo templates as production source text', () => {
    expect(SCRIPT_CREATION_TEMPLATES.map((template) => template.id)).toEqual([
      'dialogue',
      'branching-quest',
      'pre-battle',
      'cutscene',
    ]);
    expect(SCRIPT_CREATION_TEMPLATES.every((template) => template.sourceText.trim().length > 0)).toBe(true);
  });

  it.each(['scene.txt', 'scene.md'])('reads supported %s files', async (name) => {
    const file = { name, size: 12, text: jest.fn(async () => 'Guide: Hello') } as unknown as File;

    await expect(readScriptSourceFile(file)).resolves.toBe('Guide: Hello');
  });

  it('rejects unsupported files before reading them', async () => {
    const text = jest.fn(async () => 'ignored');
    const file = { name: 'scene.pdf', size: 12, text } as unknown as File;

    await expect(readScriptSourceFile(file)).rejects.toThrow('Choose a .txt or .md file');
    expect(text).not.toHaveBeenCalled();
  });

  it('posts the validated creation request and returns canonical ids', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ documentId: 'document-1', libraryId: 'library-1' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(createScriptWorkspace({
      mode: 'agent',
      projectId: '22222222-2222-4222-8222-222222222222',
      name: 'Harbor scene',
      prompt: 'A ferryman offers the hero a dangerous shortcut.',
    })).resolves.toEqual({ documentId: 'document-1', libraryId: 'library-1' });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/script-workspace/22222222-2222-4222-8222-222222222222/create',
      expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'agent',
          projectId: '22222222-2222-4222-8222-222222222222',
          name: 'Harbor scene',
          prompt: 'A ferryman offers the hero a dangerous shortcut.',
        }),
      })
    );
  });

  it('surfaces the endpoint error without discarding the caller draft', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Conversion failed' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(createScriptWorkspace({
      mode: 'blank',
      projectId: '22222222-2222-4222-8222-222222222222',
      name: 'Retry me',
    })).rejects.toThrow('Conversion failed');
  });
});
