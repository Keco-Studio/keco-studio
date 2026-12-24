import type { ScriptColumns } from '@/components/libraries/components/VisualNovelScriptView';
import type { AssetRow } from '@/lib/types/libraryAssets';
import {
  buildScriptConversationItems,
  conversationItemForRowId,
} from './scriptConversationModel';

const columns: ScriptColumns = {
  labelKey: 'label',
  typeKey: 'type',
  nameKey: 'name',
  contentKey: 'content',
  commandsKey: 'commands',
  options: [
    {
      index: 0,
      textKey: 'option-0',
      nextKey: 'option-0-next',
      commandsKey: 'option-0-commands',
    },
  ],
};

function row(id: string, propertyValues: Record<string, unknown>): AssetRow {
  return { id, libraryId: 'script', name: id, propertyValues };
}

describe('script conversation model', () => {
  it('projects production rows into scene, dialogue, narration, and choice items', () => {
    const rows = [
      row('scene-1', { label: 'Dock', type: '4', content: '' }),
      row('action-1', { type: '3', name: 'Mara', content: 'waves' }),
      row('speech-1', { type: '1', name: 'Mara', content: 'Hello' }),
      row('speech-2', { type: '1', name: 'Mara', content: 'Are you coming?' }),
      row('speech-3', { type: '2', name: 'Ivo', content: 'In a minute.' }),
      row('narration-1', { type: '3', name: 'Speaker', content: 'Rain starts.' }),
      row('choice-1', {
        type: '4',
        'option-0': 'Stay',
        'option-0-next': 'Jump StayPath',
        'option-0-commands': '',
      }),
    ];

    expect(buildScriptConversationItems(rows, columns)).toEqual([
      { kind: 'scene', id: 'scene-1', title: 'Dock', rowIds: ['scene-1'] },
      {
        kind: 'dialogue',
        id: 'speech-1',
        speaker: 'Mara',
        action: 'waves',
        dialogue: 'Hello',
        rowIds: ['action-1', 'speech-1'],
        speechType: '1',
      },
      {
        kind: 'dialogue',
        id: 'speech-2',
        speaker: 'Mara',
        action: '',
        dialogue: 'Are you coming?',
        rowIds: ['speech-2'],
        speechType: '1',
      },
      {
        kind: 'dialogue',
        id: 'speech-3',
        speaker: 'Ivo',
        action: '',
        dialogue: 'In a minute.',
        rowIds: ['speech-3'],
        speechType: '2',
      },
      {
        kind: 'narration',
        id: 'narration-1',
        text: 'Rain starts.',
        rowIds: ['narration-1'],
      },
      {
        kind: 'choice',
        id: 'choice-1',
        rowIds: ['choice-1'],
        options: [
          {
            index: 0,
            text: 'Stay',
            targetLabel: 'StayPath',
            commands: '',
          },
        ],
      },
    ]);
  });

  it('resolves every constituent row to the same visible conversation item', () => {
    const items = buildScriptConversationItems([
      row('action-1', { type: '3', name: 'Mara', content: 'waves' }),
      row('speech-1', { type: '1', name: 'Mara', content: 'Hello' }),
    ], columns);

    expect(conversationItemForRowId(items, 'action-1')).toBe(items[0]);
    expect(conversationItemForRowId(items, 'speech-1')).toBe(items[0]);
    expect(conversationItemForRowId(items, 'missing')).toBeUndefined();
  });

  it('keeps co-located scene and choice identities distinct and focuses the scene', () => {
    const items = buildScriptConversationItems([
      row('scene-choice', {
        label: 'Crossroads',
        type: '4',
        'option-0': 'Take the bridge',
        'option-0-next': 'BridgePath',
      }),
    ], columns);

    expect(items).toEqual([
      {
        kind: 'scene',
        id: 'scene-choice',
        title: 'Crossroads',
        rowIds: ['scene-choice'],
      },
      {
        kind: 'choice',
        id: 'scene-choice-choice',
        rowIds: ['scene-choice'],
        options: [{
          index: 0,
          text: 'Take the bridge',
          targetLabel: 'BridgePath',
          commands: '',
        }],
      },
    ]);
    expect(conversationItemForRowId([...items].reverse(), 'scene-choice')).toBe(items[0]);
  });

  it('keeps co-located dialogue and choice identities distinct and focuses the dialogue', () => {
    const items = buildScriptConversationItems([
      row('dialogue-choice', {
        type: '2',
        name: 'Ivo',
        content: 'Which way?',
        'option-0': 'Wait',
        'option-0-next': 'WaitPath',
      }),
    ], columns);

    expect(items).toEqual([
      {
        kind: 'dialogue',
        id: 'dialogue-choice',
        speaker: 'Ivo',
        action: '',
        dialogue: 'Which way?',
        rowIds: ['dialogue-choice'],
        speechType: '2',
      },
      {
        kind: 'choice',
        id: 'dialogue-choice-choice',
        rowIds: ['dialogue-choice'],
        options: [{
          index: 0,
          text: 'Wait',
          targetLabel: 'WaitPath',
          commands: '',
        }],
      },
    ]);
    expect(conversationItemForRowId([...items].reverse(), 'dialogue-choice')).toBe(items[0]);
  });

  it('reserves every source row id before deriving a co-located choice id', () => {
    const items = buildScriptConversationItems([
      row('foo', {
        label: 'First',
        type: '4',
        'option-0': 'Continue',
        'option-0-next': 'NextPath',
      }),
      row('foo-choice', {
        'option-0': 'Standalone',
        'option-0-next': 'OtherPath',
      }),
    ], columns);

    expect(items.map(({ kind, id, rowIds }) => ({ kind, id, rowIds }))).toEqual([
      { kind: 'scene', id: 'foo', rowIds: ['foo'] },
      { kind: 'choice', id: 'foo-choice-choice', rowIds: ['foo'] },
      { kind: 'choice', id: 'foo-choice', rowIds: ['foo-choice'] },
    ]);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });

  it('keeps sparse persisted choices and does not infer graph topology', () => {
    const sparseColumns: ScriptColumns = {
      ...columns,
      options: [
        { index: 0, textKey: 'option-0', nextKey: 'option-0-next' },
        { index: 12, textKey: 'option-12', nextKey: 'option-12-next', commandsKey: 'option-12-commands' },
      ],
    };

    expect(buildScriptConversationItems([
      row('choice-1', {
        'option-0-next': 'Jump Hidden',
        'option-12': 'Wait',
        'option-12-next': 'not a valid label',
        'option-12-commands': 'Score +1',
      }),
    ], sparseColumns)).toEqual([
      {
        kind: 'choice',
        id: 'choice-1',
        rowIds: ['choice-1'],
        options: [{ index: 12, text: 'Wait', commands: 'Score +1' }],
      },
    ]);
  });
});
