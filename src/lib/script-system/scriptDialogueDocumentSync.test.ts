import { applyScriptDialogueCommand } from './scriptDialogueDocumentSync';
import { listScriptSourceBlocks } from './scriptDocumentBlocks';

const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const D = '55555555-5555-4555-8555-555555555555';
const source = [
  `<BlockAnchor id="${A}" />Ada：Hello`,
  `<BlockAnchor id="${B}" />Rain falls.`,
  `<BlockAnchor id="${C}" />Ben：Wait`,
].join('\n\n');

describe('script dialogue document sync', () => {
  it('keeps ASCII unquoted dialogue syntax after a combined visual edit', () => {
    const result = applyScriptDialogueCommand(`<BlockAnchor id="${A}" />Ada: Hello`, {
      type: 'edit', role: 'action', previousText: '', previousDialogue: 'Hello',
      nextText: '', speaker: 'Ada', dialogue: 'Welcome',
    });
    expect(result.markdown).toContain('Ada: Welcome');
    expect(result.markdown).not.toContain('Ada：');
  });
  it('edits one source block by its previous visible text', () => {
    const result = applyScriptDialogueCommand(source, {
      type: 'edit',
      previousText: 'Ada：Hello',
      nextText: 'Ada：Good morning',
    });
    expect(result.markdown).toContain('Ada：Good morning');
    expect(result.changedBlockIds).toEqual([A]);
  });

  it('changes source emphasis explicitly while preserving the stable block id', () => {
    const dialogue = `<BlockAnchor id="${A}" />Ada：Hello`;
    const narration = applyScriptDialogueCommand(dialogue, {
      type: 'edit',
      role: 'narration',
      blockId: A,
      previousText: 'Ada：Hello',
      nextText: 'Hello',
      sourceFormat: 'emphasis',
      speechType: '3',
      speaker: 'Narrator',
    } as never);
    expect(narration.markdown).toContain(`<BlockAnchor id="${A}" />*Hello*`);

    const restored = applyScriptDialogueCommand(narration.markdown, {
      type: 'edit',
      role: 'narration',
      blockId: A,
      previousText: 'Hello',
      nextText: 'Ada：Hello',
      sourceFormat: 'plain',
      speechType: '2',
      speaker: 'Ada',
    } as never);
    expect(restored.markdown).toContain(`<BlockAnchor id="${A}" />Ada：Hello`);
    expect(restored.markdown).not.toContain('*Ada：Hello*');
  });

  it('deletes and exactly restores a legacy standalone dialogue cue', () => {
    const legacy = [
      `<BlockAnchor id="${D}" />waits`,
      `<BlockAnchor id="${A}" />Mara：Hello`,
    ].join('\n\n');
    const toNarration = {
      type: 'edit' as const,
      role: 'narration' as const,
      blockId: A,
      previousText: 'Mara（waits）：Hello',
      nextText: 'Hello',
      sourceFormat: 'emphasis' as const,
      speechType: '3' as const,
      speaker: 'Narrator',
      pairedCueBlockId: D,
      pairedCueText: 'waits',
      pairedSpeechText: 'Mara：Hello',
    };
    const narration = applyScriptDialogueCommand(legacy, toNarration as never);
    expect(listScriptSourceBlocks(narration.markdown).map(({ blockId, text }) => (
      { blockId, text }
    ))).toEqual([{ blockId: A, text: 'Hello' }]);

    const toDialogue = {
      ...toNarration,
      previousText: 'Hello',
      nextText: 'Mara（waits）：Hello',
      sourceFormat: 'plain' as const,
      speechType: '2' as const,
      speaker: 'Mara',
    };
    const restored = applyScriptDialogueCommand(narration.markdown, toDialogue as never);
    expect(listScriptSourceBlocks(restored.markdown).map(({ blockId, text }) => (
      { blockId, text }
    ))).toEqual([
      { blockId: D, text: 'waits' },
      { blockId: A, text: 'Mara：Hello' },
    ]);

    const restoredAgain = applyScriptDialogueCommand(restored.markdown, toDialogue as never);
    expect(listScriptSourceBlocks(restoredAgain.markdown).map(({ blockId }) => blockId))
      .toEqual([D, A]);
    const redone = applyScriptDialogueCommand(restored.markdown, toNarration as never);
    expect(listScriptSourceBlocks(redone.markdown).map(({ blockId }) => blockId))
      .toEqual([A]);
  });

  it('deletes only the matching source block', () => {
    const result = applyScriptDialogueCommand(source, {
      type: 'delete',
      previousTexts: ['Rain falls.'],
    });
    expect(result.markdown).not.toContain('Rain falls.');
    expect(result.markdown).toContain('Ada：Hello');
    expect(result.changedBlockIds).toEqual([B]);
  });

  it('edits dialogue while preserving the source speaker cue', () => {
    const document = source.replace('Ada：Hello', 'Ada（smiles）：Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'edit',
      role: 'speech',
      previousText: 'Ada：Hello',
      nextText: 'Ada：Good morning',
    });
    expect(result.markdown).toContain('Ada(smiles): Good morning');
    expect(result.changedBlockIds).toEqual([A]);
  });

  it('edits an action stored in the source speaker cue', () => {
    const document = source.replace('Ada：Hello', 'Ada（smiles）：Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'edit',
      role: 'action',
      previousText: 'smiles',
      nextText: 'waves',
      speaker: 'Ada',
      dialogue: 'Hello',
    });
    expect(result.markdown).toContain('Ada（waves）：Hello');
  });

  it('locates a source line with the previous speaker before renaming it', () => {
    const document = source.replace('Ada：Hello', 'Ada（smiles）：Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'edit',
      role: 'action',
      previousText: 'smiles',
      previousDialogue: 'Hello',
      previousSpeaker: 'Ada',
      nextText: 'waves',
      speaker: 'Bea',
      dialogue: 'Good morning',
    });

    expect(result.markdown).toContain('Bea（waves）：Good morning');
  });

  it('uses the previous speaker when renaming a legacy split action and speech pair', () => {
    const split = [
      `<BlockAnchor id="${A}" />smiles`,
      `<BlockAnchor id="${B}" />Ada：Hello`,
    ].join('\n\n');
    const result = applyScriptDialogueCommand(split, {
      type: 'edit',
      role: 'action',
      blockId: '66666666-6666-4666-8666-666666666666',
      previousText: 'smiles',
      previousDialogue: 'Hello',
      previousSpeaker: 'Ada',
      nextText: 'waves',
      speaker: 'Bea',
      dialogue: 'Good morning',
    });

    expect(result.markdown).toContain('Bea（waves）：Good morning');
    expect(result.markdown).not.toContain('Ada：Hello');
  });

  it('normalizes a cue written after the colon to speaker-cue-colon-dialogue', () => {
    const document = source.replace('Ada：Hello', 'Ada：（smiles）Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'edit',
      role: 'action',
      previousText: 'smiles',
      nextText: 'waves',
      speaker: 'Ada',
      dialogue: 'Hello',
    });

    expect(result.markdown).toContain('Ada（waves）：Hello');
    expect(result.markdown).not.toContain('Ada：（');
  });

  it('merges an adjacent legacy action and speech into one speaker line', () => {
    const result = applyScriptDialogueCommand(source, {
      type: 'edit',
      role: 'action',
      previousText: 'Rain falls.',
      nextText: 'looks outside',
      speaker: 'Ben',
      dialogue: 'Wait',
    });

    expect(result.markdown).toContain('Ben（looks outside）：Wait');
    expect(result.markdown).not.toContain('Rain falls.');
    expect(result.changedBlockIds).toEqual([B, C]);
  });

  it('deletes a combined action and speech source paragraph once', () => {
    const document = source.replace('Ada：Hello', 'Ada（smiles）：Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'delete',
      previousTexts: ['smiles', 'Ada：Hello'],
    });
    expect(result.markdown).not.toContain('Ada');
    expect(result.changedBlockIds).toEqual([A]);
  });

  it('clears speech while retaining a combined action as its own paragraph', () => {
    const document = source.replace('Ada：Hello', 'Ada（smiles）：Hello');
    const result = applyScriptDialogueCommand(document, {
      type: 'edit',
      role: 'speech',
      previousText: 'Ada：Hello',
      nextText: 'Ada：',
    });
    expect(result.markdown).toContain('smiles');
    expect(result.markdown).not.toContain('Hello');
  });

  it('refuses to append an inserted dialogue when its supplied neighbor cannot be mapped', () => {
    const inserted = '66666666-6666-4666-8666-666666666666';
    expect(() => applyScriptDialogueCommand(source, {
        type: 'insert',
        blockId: inserted,
        text: 'Ada：New line',
        afterText: 'Generated table text that is absent from the document',
      })).toThrow('SOURCE_MAPPING_AMBIGUOUS');
  });

  it('uses both surrounding lines to place an insertion among repeated text', () => {
    const inserted = '66666666-6666-4666-8666-666666666666';
    const repeated = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Rain falls.`,
      `<BlockAnchor id="${C}" />Ada：Hello`,
    ].join('\n\n');
    const result = applyScriptDialogueCommand(repeated, {
      type: 'insert',
      blockId: inserted,
      text: 'Ben：New line',
      afterText: 'Rain falls.',
      beforeText: 'Ada：Hello',
    });

    expect(result.markdown.indexOf(inserted)).toBeLessThan(result.markdown.indexOf(C));
  });

  it('uses the previous source neighbor when the table next neighbor is absent', () => {
    const inserted = '66666666-6666-4666-8666-666666666666';
    const result = applyScriptDialogueCommand(source, {
      type: 'insert',
      blockId: inserted,
      text: 'Cara：New line',
      afterText: 'Ada：Hello',
      beforeText: 'Generated next row absent from the document',
    });

    expect(result.markdown.indexOf(inserted)).toBeGreaterThan(result.markdown.indexOf(A));
    expect(result.markdown.indexOf(inserted)).toBeLessThan(result.markdown.indexOf(B));
  });

  it('uses the next source neighbor when the table previous neighbor is absent', () => {
    const inserted = '66666666-6666-4666-8666-666666666666';
    const result = applyScriptDialogueCommand(source, {
      type: 'insert',
      blockId: inserted,
      text: 'Cara：New line',
      afterText: 'Generated previous row absent from the document',
      beforeText: 'Ben：Wait',
    });

    expect(result.markdown.indexOf(inserted)).toBeGreaterThan(result.markdown.indexOf(B));
    expect(result.markdown.indexOf(inserted)).toBeLessThan(result.markdown.indexOf(C));
  });

  it('rejects an unsafe table-position fallback when source neighbors do not match', () => {
    const inserted = '66666666-6666-4666-8666-666666666666';
    expect(() => applyScriptDialogueCommand(source, {
      type: 'insert',
      blockId: inserted,
      text: 'Ben（looks outside）：',
      afterText: 'Generated previous row',
      beforeText: 'Generated next row',
      position: 2,
    })).toThrow('SOURCE_MAPPING_AMBIGUOUS');
  });

  it('fills speech into an action-only speaker line', () => {
    const actionOnly = source.replace('Ada：Hello', 'Ada（smiles）：');
    const result = applyScriptDialogueCommand(actionOnly, {
      type: 'edit',
      role: 'action',
      previousText: 'smiles',
      nextText: 'smiles',
      speaker: 'Ada',
      dialogue: 'Hello',
    });

    expect(result.markdown).toContain('Ada（smiles）：Hello');
  });

  it('combines a stable plain action block with the final dialogue draft', () => {
    const actionOnly = source.replace('Ada：Hello', 'smiles');
    const result = applyScriptDialogueCommand(actionOnly, {
      type: 'edit',
      blockId: A,
      role: 'action',
      previousText: 'smiles',
      nextText: 'waves',
      speaker: 'Ada',
      dialogue: 'Hello',
    });

    expect(result.markdown).toContain(`<BlockAnchor id="${A}" />Ada（waves）：Hello`);
    expect(result.changedBlockIds).toEqual([A]);
  });

  it('uses the previous dialogue to locate one line among the same speaker', () => {
    const repeatedSpeaker = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Ada：Other line`,
    ].join('\n\n');
    const result = applyScriptDialogueCommand(repeatedSpeaker, {
      type: 'edit',
      blockId: '66666666-6666-4666-8666-666666666666',
      role: 'action',
      previousText: '',
      previousDialogue: 'Hello',
      nextText: 'waves',
      speaker: 'Ada',
      dialogue: 'Changed',
    });

    expect(result.markdown).toContain(`<BlockAnchor id="${A}" />Ada（waves）：Changed`);
    expect(result.markdown).toContain(`<BlockAnchor id="${B}" />Ada：Other line`);
    expect(result.changedBlockIds).toEqual([A]);
  });

  it('merges repeated inserts for the same table row anchor', () => {
    const rowId = '66666666-6666-4666-8666-666666666666';
    const withSpeech = applyScriptDialogueCommand(source, {
      type: 'insert',
      blockId: rowId,
      text: 'Ada：New line',
    });
    const withAction = applyScriptDialogueCommand(withSpeech.markdown, {
      type: 'insert',
      blockId: rowId,
      text: 'Ada（smiles）：',
    });

    expect(withAction.markdown).toContain('Ada(smiles): New line');
    expect(withAction.markdown.match(new RegExp(rowId, 'g'))).toHaveLength(1);
  });

  it('deletes a unique adjacent action and speech pair even when each text repeats', () => {
    const firstAction = '66666666-6666-4666-8666-666666666666';
    const firstSpeech = '77777777-7777-4777-8777-777777777777';
    const secondAction = '88888888-8888-4888-8888-888888888888';
    const secondSpeech = '99999999-9999-4999-8999-999999999999';
    const document = [
      `<BlockAnchor id="${firstAction}" />2`,
      `<BlockAnchor id="${firstSpeech}" />Other：line`,
      `<BlockAnchor id="${secondAction}" />2`,
      `<BlockAnchor id="${secondSpeech}" />Ada：2`,
      `<BlockAnchor id="${A}" />Ada：2`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(document, {
      type: 'delete',
      previousTexts: ['2', 'Ada：2'],
    });

    expect(result.changedBlockIds).toEqual([secondAction, secondSpeech]);
    expect(result.markdown).toContain(firstAction);
    expect(result.markdown).toContain(A);
    expect(result.markdown).not.toContain(secondAction);
    expect(result.markdown).not.toContain(secondSpeech);
  });

  it('edits the stable source block when visible text is duplicated', () => {
    const duplicate = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Ada：Hello`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(duplicate, {
      type: 'edit',
      blockId: B,
      role: 'speech',
      previousText: 'Ada：Hello',
      nextText: 'Ada：Changed',
    });

    expect(result.changedBlockIds).toEqual([B]);
    expect(result.markdown).toContain(`<BlockAnchor id="${A}" />Ada：Hello`);
    expect(result.markdown).toContain(`<BlockAnchor id="${B}" />Ada: Changed`);
  });

  it('deletes the stable source block when visible text is duplicated', () => {
    const duplicate = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Ada：Hello`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(duplicate, {
      type: 'delete',
      blockId: B,
      previousTexts: ['Ada：Hello'],
    });

    expect(result.changedBlockIds).toEqual([B]);
    expect(result.markdown).toContain(A);
    expect(result.markdown).not.toContain(B);
  });

  it('repairs duplicate empty cue blocks created by legacy split saves', () => {
    const broken = [
      `<BlockAnchor id="${A}" />Ada：One`,
      `<BlockAnchor id="${B}" />Ada（old cue）：`,
      `<BlockAnchor id="${C}" />Ada（old cue）：`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(broken, {
      type: 'edit',
      blockId: '66666666-6666-4666-8666-666666666666',
      role: 'action',
      previousText: 'old cue',
      nextText: 'new cue',
      speaker: 'Ada',
      dialogue: 'One',
    });

    expect(result.markdown).toContain('Ada（new cue）：One');
    expect(result.markdown).not.toContain('old cue');
    expect(result.changedBlockIds).toEqual([A, B, C]);
  });

  it('deletes the contiguous legacy split-save cluster', () => {
    const broken = [
      `<BlockAnchor id="${A}" />Ada：One`,
      `<BlockAnchor id="${B}" />Ada（old cue）：`,
      `<BlockAnchor id="${C}" />Ada（old cue）：`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(broken, {
      type: 'delete',
      blockId: '66666666-6666-4666-8666-666666666666',
      previousTexts: ['old cue', 'Ada：One'],
    });

    expect(result.changedBlockIds).toEqual([A, B, C]);
    expect(result.markdown.trim()).toBe('');
  });

  it('inserts between dialogue neighbors when narration intervenes in the source', () => {
    const narration = '55555555-5555-4555-8555-555555555555';
    const inserted = '66666666-6666-4666-8666-666666666666';
    const document = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${narration}" />Rain keeps falling.`,
      `<BlockAnchor id="${C}" />Ben：Wait`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(document, {
      type: 'insert',
      blockId: inserted,
      text: 'Ada：New line',
      afterText: 'Ada：Hello',
      beforeText: 'Ben：Wait',
    });

    expect(result.markdown.indexOf(inserted)).toBeGreaterThan(result.markdown.indexOf(A));
    expect(result.markdown.indexOf(inserted)).toBeLessThan(result.markdown.indexOf(C));
    expect(result.markdown).toContain('Ada：New line');
  });

  it('deletes narration using the plain environment source text', () => {
    const document = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Rain keeps falling.`,
      `<BlockAnchor id="${C}" />Ben：Wait`,
    ].join('\n\n');

    const result = applyScriptDialogueCommand(document, {
      type: 'delete',
      blockId: '66666666-6666-4666-8666-666666666666',
      previousTexts: ['Rain keeps falling.'],
    });

    expect(result.changedBlockIds).toEqual([B]);
    expect(result.markdown).not.toContain('Rain keeps falling.');
    expect(result.markdown).toContain('Ada：Hello');
  });

  it('rejects a speaker-prefixed narration delete that does not exist in the source', () => {
    const document = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Rain keeps falling.`,
    ].join('\n\n');

    expect(() => applyScriptDialogueCommand(document, {
      type: 'delete',
      previousTexts: ['Narrator：Rain keeps falling.'],
    })).toThrow('SOURCE_MAPPING_AMBIGUOUS');
  });

  it('reorders one dialogue block without moving intervening narration', () => {
    const result = applyScriptDialogueCommand(source, {
      type: 'reorder',
      movingTexts: ['Ben：Wait'],
      targetText: 'Ada：Hello',
      edge: 'before',
    });

    expect(result.changedBlockIds).toEqual([C]);
    expect(result.markdown.indexOf(C)).toBeLessThan(result.markdown.indexOf(A));
    expect(result.markdown.indexOf(A)).toBeLessThan(result.markdown.indexOf(B));
  });

  it('rejects a reorder whose visible source text is ambiguous', () => {
    const duplicate = [
      `<BlockAnchor id="${A}" />Ada：Hello`,
      `<BlockAnchor id="${B}" />Ben：Wait`,
      `<BlockAnchor id="${C}" />Ben：Wait`,
    ].join('\n\n');

    expect(() => applyScriptDialogueCommand(duplicate, {
      type: 'reorder',
      movingTexts: ['Ben：Wait'],
      targetText: 'Ada：Hello',
      edge: 'before',
    })).toThrow('SOURCE_MAPPING_AMBIGUOUS');
  });
});
