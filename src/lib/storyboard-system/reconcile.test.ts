import type { FlowRow } from '@/lib/script-system/flow-editing/model';
import { reconcileStoryboard, storyboardFromScript } from './reconcile';
import { parseStoryboardContent } from './schema';

describe('Storyboard source reconciliation', () => {
  it('builds dialogue and branch targets from a saved Script snapshot', () => {
    const rows: FlowRow[] = [
      {
        id: 'row-a',
        values: {
          Label: 'A',
          Name: 'Narrator',
          Content: 'Someone knocks.',
          Option1: 'Open',
          Option1_Next: 'Jump B',
        },
      },
      {
        id: 'row-b',
        values: { Label: 'B', Name: 'Visitor', Content: 'A letter for you.', Commands: 'End' },
      },
    ];

    const content = storyboardFromScript(rows, new Map([['row-b', 'Doorway']]), {
      libraryId: '00000000-0000-4000-8000-000000000001',
      dialogueVersion: 'dialogue-4',
      flowVersion: 'flow-7',
      fingerprint: 'sha256:source',
    });

    expect(content.dialogue).toEqual([
      { sourceRowId: 'row-a', speaker: 'Narrator', text: 'Someone knocks.' },
      { sourceRowId: 'row-b', speaker: 'Visitor', text: 'A letter for you.' },
    ]);
    expect(content.shots[0].branches).toEqual([
      { choiceText: 'Open', targetShotId: 'row-b' },
    ]);
    expect(content.shots[1]).toMatchObject({ scene: 'Doorway', sourceRowId: 'row-b' });
  });

  it('updates source text and branches while preserving visual direction for stable rows', () => {
    const current = parseStoryboardContent({
      version: 1,
      name: 'Opening',
      directorNotes: 'Keep it tense',
      dialogue: [{ sourceRowId: 'row-a', speaker: 'Narrator', text: 'Old text' }],
      characters: [],
      source: null,
      shots: [
        {
          id: 'custom-shot-id',
          sourceRowId: 'row-a',
          scene: 'Custom hall',
          speaker: 'Narrator',
          dialogue: 'Old text',
          durationSeconds: 9,
          cameraMovement: 'pan-left',
          effects: ['camera-shake'],
          artwork: { path: 'project/storyboards/file/shots/row-a.png', mimeType: 'image/png' },
          branches: [],
        },
        {
          id: 'removed-shot',
          sourceRowId: 'row-removed',
          scene: 'Old',
          speaker: '',
          dialogue: '',
          durationSeconds: 3,
          cameraMovement: 'static',
          effects: [],
          branches: [],
        },
      ],
    });
    const source = storyboardFromScript(
      [
        { id: 'row-a', values: { Name: 'Narrator', Content: 'New text' } },
        { id: 'row-new', values: { Name: 'Visitor', Content: 'New arrival', Commands: 'End' } },
      ],
      new Map([['row-a', 'Source hall']]),
      {
        libraryId: '00000000-0000-4000-8000-000000000001',
        dialogueVersion: 'dialogue-5',
        flowVersion: 'flow-8',
        fingerprint: 'sha256:new-source',
      },
    );

    const result = reconcileStoryboard(current, source);

    expect(result.diff).toEqual({ added: 1, removed: 1, invalidated: 1 });
    expect(result.candidate.shots[0]).toMatchObject({
      id: 'custom-shot-id',
      scene: 'Custom hall',
      dialogue: 'New text',
      durationSeconds: 9,
      cameraMovement: 'pan-left',
      effects: ['camera-shake'],
      artwork: { path: 'project/storyboards/file/shots/row-a.png' },
    });
  });

  it('remaps imported branch targets to preserved custom shot identities', () => {
    const current = parseStoryboardContent({
      version: 1,
      name: 'Custom identities',
      directorNotes: '',
      dialogue: [],
      characters: [],
      source: null,
      shots: [
        {
          id: 'custom-a',
          sourceRowId: 'row-a',
          scene: 'Hall',
          speaker: '',
          dialogue: '',
          durationSeconds: 3,
          cameraMovement: 'static',
          effects: [],
          branches: [],
        },
      ],
    });
    const source = storyboardFromScript(
      [
        { id: 'row-a', values: { Label: 'A', Content: 'Start' } },
        { id: 'row-b', values: { Label: 'B', Content: 'Return', Commands: 'Jump A' } },
      ],
      new Map(),
      {
        libraryId: '00000000-0000-4000-8000-000000000001',
        dialogueVersion: '2',
        flowVersion: '2',
        fingerprint: '2',
      },
    );

    const result = reconcileStoryboard(current, source);

    expect(result.candidate.shots[1].branches).toEqual([
      { choiceText: '', targetShotId: 'custom-a' },
    ]);
  });
});
