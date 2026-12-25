import { describe, expect, it } from '@jest/globals';
import type { AssetRow } from '@/lib/types/libraryAssets';
import {
  buildDerivedDialogueTableOperation,
  planDerivedDialogueCommand,
} from './scriptDialogueDerivedTableSync';

const fields = {
  typeKey: 'type',
  nameKey: 'name',
  contentKey: 'content',
  labelKey: 'label',
};

function row(
  id: string,
  type: string,
  name: string,
  content: string,
  rowIndex: number,
): AssetRow {
  return {
    id,
    libraryId: 'table',
    name,
    rowIndex,
    propertyValues: { type, name, content },
  };
}

const rows = [
  row('previous', '2', 'Lin', 'previous line', 1),
  row('action', '3', 'Lu', 'whispers', 2),
  row('speech', '2', 'Lu', 'original line', 3),
  row('next', '2', 'Lin', 'next line', 4),
];

describe('planDerivedDialogueCommand', () => {
  it('matches a source cue against a mirrored table that folded it into speech content', () => {
    const imported = [row('speech', '2', 'Lu', 'whispers\noriginal line', 1)];
    expect(buildDerivedDialogueTableOperation('table', imported, fields, {
      type: 'edit', role: 'action', blockId: 'origin-row',
      previousText: 'whispers', previousDialogue: 'original line',
      nextText: 'smiles', speaker: 'Lu', dialogue: 'original line',
    })).toMatchObject({
      type: 'edit', actionRowId: null, speechRowId: 'speech',
      action: 'smiles', dialogue: 'original line',
    });
  });

  it('does not guess between mirrored rows with identical folded expressions', () => {
    const imported = [
      row('speech-a', '2', 'Lu', 'whispers\noriginal line', 1),
      row('speech-b', '2', 'Lu', 'whispers\noriginal line', 2),
    ];
    expect(buildDerivedDialogueTableOperation('table', imported, fields, {
      type: 'edit', role: 'action', blockId: 'origin-row',
      previousText: 'whispers', previousDialogue: 'original line',
      nextText: 'smiles', speaker: 'Lu', dialogue: 'original line',
    })).toBeNull();
  });

  it('edits only the row-identified dialogue when the same speaker repeats identical lines', () => {
    const repeated = [
      row('speech-a', '1', 'Lin', 'Hello', 1),
      row('speech-b', '1', 'Lin', 'Hello', 2),
    ];
    expect(buildDerivedDialogueTableOperation('script', repeated, fields, {
      type: 'edit', role: 'action', blockId: 'speech-b',
      previousText: '', previousDialogue: 'Hello', nextText: 'smiles', speaker: 'Lin', dialogue: 'Hello again',
    })).toMatchObject({
      type: 'edit', actionRowId: null, speechRowId: 'speech-b',
      speaker: 'Lin', action: 'smiles', dialogue: 'Hello again',
    });
  });

  it('edits only the row-identified narration when environment text repeats', () => {
    const repeated = [
      row('rain-a', '3', 'Narrator', 'Rain falls.', 1),
      row('rain-b', '3', 'Narrator', 'Rain falls.', 2),
    ];
    expect(buildDerivedDialogueTableOperation('script', repeated, fields, {
      type: 'edit', role: 'narration', blockId: 'rain-b', previousText: 'Rain falls.', nextText: 'Rain stops.',
    })).toMatchObject({ type: 'edit', speechRowId: 'rain-b', dialogue: 'Rain stops.' });
    expect(buildDerivedDialogueTableOperation('script', repeated, fields, {
      type: 'edit', role: 'narration', blockId: 'unmapped-source-anchor', previousText: 'Rain falls.', nextText: 'Rain stops.',
    })).toBeNull();
  });

  it('retains unique text matching for sibling Tables with different physical row IDs', () => {
    expect(buildDerivedDialogueTableOperation('table-id', rows, fields, {
      type: 'edit', role: 'action', blockId: 'origin-script-row',
      previousText: 'whispers', previousDialogue: 'original line', nextText: 'smiles', speaker: 'Lu', dialogue: 'new line',
    })).toMatchObject({ type: 'edit', actionRowId: 'action', speechRowId: 'speech', dialogue: 'new line' });
  });

  it('matches an edit using the complete old dialogue block', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'edit',
      role: 'action',
      previousText: 'whispers',
      previousDialogue: 'original line',
      nextText: 'smiles',
      speaker: 'Lu',
      dialogue: 'new line',
    });

    expect(plan).toMatchObject({
      type: 'edit',
      block: { actionRowId: 'action', speechRowId: 'speech' },
      values: { speaker: 'Lu', action: 'smiles', dialogue: 'new line' },
    });
  });

  it('recovers a stale action value when speaker and dialogue still identify one block', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'edit',
      role: 'action',
      previousText: 'already changed in the document',
      previousDialogue: 'original line',
      nextText: 'smiles',
      speaker: 'Lu',
      dialogue: 'original line',
    });

    expect(plan).toMatchObject({
      type: 'edit',
      block: { actionRowId: 'action', speechRowId: 'speech' },
      values: { speaker: 'Lu', action: 'smiles', dialogue: 'original line' },
    });
  });

  it('recovers stale dialogue when speaker and action still identify one block', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'edit',
      role: 'action',
      previousText: 'whispers',
      previousDialogue: 'already changed in the conversation',
      nextText: 'whispers',
      speaker: 'Lu',
      dialogue: 'final line',
    });

    expect(plan).toMatchObject({
      type: 'edit',
      block: { actionRowId: 'action', speechRowId: 'speech' },
      values: { speaker: 'Lu', action: 'whispers', dialogue: 'final line' },
    });
  });

  it('uses the previous speaker to locate a block before renaming it', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'edit',
      role: 'action',
      previousText: 'whispers',
      previousDialogue: 'original line',
      previousSpeaker: 'Lu',
      nextText: 'whispers',
      speaker: 'Mira',
      dialogue: 'renamed line',
    });

    expect(plan).toMatchObject({
      type: 'edit',
      block: { actionRowId: 'action', speechRowId: 'speech' },
      values: { speaker: 'Mira', action: 'whispers', dialogue: 'renamed line' },
    });
  });

  it('does not recover a stale action when speaker and dialogue are ambiguous', () => {
    const duplicated = [
      ...rows,
      row('action-2', '3', 'Lu', 'looks away', 5),
      row('speech-2', '2', 'Lu', 'original line', 6),
    ];

    expect(planDerivedDialogueCommand(duplicated, fields, {
      type: 'edit',
      role: 'action',
      previousText: 'already changed in the document',
      previousDialogue: 'original line',
      nextText: 'smiles',
      speaker: 'Lu',
      dialogue: 'original line',
    })).toBeNull();
  });

  it('places an inserted block after the uniquely matching previous dialogue', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'insert',
      blockId: 'source-block',
      text: 'Lin（nods）：added line',
      afterText: 'Lu：original line',
      beforeText: 'Lin：next line',
    });

    expect(plan).toEqual({
      type: 'insert',
      afterRowId: 'speech',
      values: { speaker: 'Lin', action: 'nods', dialogue: 'added line' },
    });
  });

  it('marks an insertion before the first block as a table-start insertion', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'insert',
      blockId: 'source-block',
      text: 'Lin：opening line',
      beforeText: 'Lin：previous line',
    });

    expect(plan).toEqual({
      type: 'insert',
      afterRowId: null,
      insertAtStart: true,
      values: { speaker: 'Lin', action: '', dialogue: 'opening line' },
    });
  });

  it('deletes only a block matching both its action and speech text', () => {
    const plan = planDerivedDialogueCommand(rows, fields, {
      type: 'delete',
      previousTexts: ['whispers', 'Lu：original line'],
    });

    expect(plan).toMatchObject({
      type: 'delete',
      block: { actionRowId: 'action', speechRowId: 'speech' },
    });
  });

  it('builds a complete atomic mutation payload for a matched table', () => {
    const operation = buildDerivedDialogueTableOperation(
      'table-id',
      rows,
      fields,
      {
        type: 'edit',
        role: 'action',
        previousText: 'whispers',
        previousDialogue: 'original line',
        nextText: 'smiles',
        speaker: 'Lu',
        dialogue: 'new line',
      },
    );

    expect(operation).toEqual({
      type: 'edit',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'name',
      contentFieldId: 'content',
      actionRowId: 'action',
      speechRowId: 'speech',
      speaker: 'Lu',
      action: 'smiles',
      dialogue: 'new line',
      speechType: '2',
    });
  });

  it('builds a row-order mutation for a matched dialogue reorder', () => {
    const operation = buildDerivedDialogueTableOperation(
      'table-id',
      rows,
      fields,
      {
        type: 'reorder',
        movingTexts: ['Lu：original line'],
        targetText: 'Lin：previous line',
        edge: 'before',
      },
    );

    expect(operation).toEqual({
      type: 'reorder',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'name',
      contentFieldId: 'content',
      expectedOrderIds: ['previous', 'action', 'speech', 'next'],
      nextOrderIds: ['action', 'speech', 'previous', 'next'],
    });
  });

  it('maps a plain document narration edit to its environment row', () => {
    const environmentRows = [row('rain', '3', 'Speaker', 'Rain falls.', 1)];
    expect(buildDerivedDialogueTableOperation(
      'table-id',
      environmentRows,
      fields,
      {
        type: 'edit',
        role: 'narration',
        previousText: 'Rain falls.',
        nextText: 'Rain stops.',
      },
    )).toMatchObject({
      type: 'edit',
      actionRowId: null,
      speechRowId: 'rain',
      dialogue: 'Rain stops.',
    });
  });

  it('maps a scene edit by stable row identity and preserves its compiled content', () => {
    const scene = {
      ...row('scene-row', '4', 'Speaker', 'Night exterior', 1),
      propertyValues: {
        type: '4', name: 'Speaker', content: 'Night exterior', label: 'Moonlit dock',
      },
    };

    expect(buildDerivedDialogueTableOperation('table-id', [scene], fields, {
      type: 'edit',
      role: 'narration',
      blockId: 'scene-row',
      previousText: 'Moonlit dock',
      nextText: 'Upper hall',
    })).toEqual({
      type: 'edit',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'label',
      contentFieldId: 'content',
      actionRowId: null,
      speechRowId: 'scene-row',
      speaker: 'Upper hall',
      action: '',
      dialogue: 'Night exterior',
      speechType: '4',
    });
  });

  it('maps a scene delete by stable row identity', () => {
    const scene = {
      ...row('scene-row', '4', 'Speaker', 'Night exterior', 1),
      propertyValues: {
        type: '4', name: 'Speaker', content: 'Night exterior', label: 'Moonlit dock',
      },
    };

    expect(buildDerivedDialogueTableOperation('table-id', [scene], fields, {
      type: 'delete',
      blockId: 'scene-row',
      previousTexts: ['Moonlit dock'],
    })).toEqual({
      type: 'delete',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'name',
      contentFieldId: 'content',
      actionRowId: null,
      speechRowId: 'scene-row',
    });
  });

  it('restores a Type 4 scene with its stable id, compiled content, and position', () => {
    const previous = row('previous-row', '2', 'Lin', 'previous line', 1);
    const next = row('next-row', '2', 'Lin', 'next line', 2);

    expect(buildDerivedDialogueTableOperation('table-id', [previous, next], fields, {
      type: 'insert',
      blockId: 'scene-row',
      text: '**Moonlit dock**',
      afterText: 'Lin：previous line',
      beforeText: 'Lin：next line',
      speechType: '4',
      derivedContent: 'Night exterior',
    } as never)).toEqual({
      type: 'insert',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'label',
      contentFieldId: 'content',
      actionRowId: null,
      speechRowId: 'scene-row',
      afterRowId: 'previous-row',
      insertAtStart: false,
      speaker: 'Moonlit dock',
      action: '',
      dialogue: 'Night exterior',
      speechType: '4',
    });
  });

  it('converts a paired dialogue block to one Type 3 narration row', () => {
    expect(buildDerivedDialogueTableOperation('table-id', rows, fields, {
      type: 'edit',
      role: 'narration',
      blockId: 'speech',
      previousText: 'Lu（whispers）：original line',
      nextText: 'original line',
      sourceFormat: 'emphasis',
      speechType: '3',
      speaker: 'Narrator',
    } as never)).toEqual({
      type: 'edit',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'name',
      contentFieldId: 'content',
      actionRowId: 'action',
      speechRowId: 'speech',
      speaker: 'Narrator',
      action: '',
      dialogue: 'original line',
      speechType: '3',
      removeActionRow: true,
    });
  });

  it('uses conversion metadata instead of a coincidentally matching scene label', () => {
    const collidingScene = {
      ...row('scene-row', '4', 'Speaker', 'Night exterior', 1),
      propertyValues: {
        type: '4', name: 'Speaker', content: 'Night exterior', label: 'Lu（whispers）：original line',
      },
    };
    expect(buildDerivedDialogueTableOperation('table-id', [collidingScene, ...rows], fields, {
      type: 'edit',
      role: 'narration',
      blockId: 'speech',
      previousText: 'Lu（whispers）：original line',
      nextText: 'original line',
      sourceFormat: 'emphasis',
      speechType: '3',
      speaker: 'Narrator',
    })).toMatchObject({
      type: 'edit',
      speechRowId: 'speech',
      speechType: '3',
    });
  });

  it('restores a narration row to dialogue and recreates its source cue', () => {
    const narration = [row('speech', '3', 'Narrator', 'original line', 1)];
    expect(buildDerivedDialogueTableOperation('table-id', narration, fields, {
      type: 'edit',
      role: 'narration',
      blockId: 'speech',
      previousText: 'original line',
      nextText: 'Lu（whispers）：original line',
      sourceFormat: 'plain',
      speechType: '2',
      speaker: 'Lu',
    })).toEqual({
      type: 'edit',
      libraryId: 'table-id',
      typeFieldId: 'type',
      nameFieldId: 'name',
      contentFieldId: 'content',
      actionRowId: null,
      speechRowId: 'speech',
      speaker: 'Lu',
      action: 'whispers',
      dialogue: 'original line',
      speechType: '2',
    });
  });
});
