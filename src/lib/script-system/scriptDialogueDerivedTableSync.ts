import type { AssetRow } from '@/lib/types/libraryAssets';
import {
  buildScriptDialogueBlocks,
  resolveSpeechTypeForSpeaker,
  sourceTextForDialogueBlock,
  type ScriptDialogueBlock,
} from './scriptDialogueBlocks';
import {
  parseSourceDialogue,
  type ScriptDialogueDocumentCommand,
} from './scriptDialogueDocumentSync';
import { normalizeDialogueSourceText } from './scriptDialogueLineage';

export type DerivedDialogueFieldKeys = {
  typeKey: string;
  nameKey: string;
  contentKey: string;
  labelKey?: string;
};

export type DerivedDialogueCommandPlan =
  | {
      type: 'edit';
      block: ScriptDialogueBlock;
      values: { speaker: string; action: string; dialogue: string };
    }
  | {
      type: 'insert';
      afterRowId: string | null;
      insertAtStart?: boolean;
      values: { speaker: string; action: string; dialogue: string };
    }
  | { type: 'delete'; block: ScriptDialogueBlock }
  | { type: 'reorder'; expectedOrderIds: string[]; nextOrderIds: string[] };

type DerivedDialogueTableOperationFields = {
  libraryId: string;
  typeFieldId: string;
  nameFieldId: string;
  contentFieldId: string;
};

export type DerivedDialogueTableOperation =
  | (DerivedDialogueTableOperationFields & {
      type: 'edit';
      actionRowId: string | null;
      speechRowId: string | null;
      speaker: string;
      action: string;
      dialogue: string;
      speechType: '1' | '2' | '3' | '4';
      removeActionRow?: boolean;
    })
  | (DerivedDialogueTableOperationFields & {
      type: 'insert';
      actionRowId?: null;
      speechRowId?: string;
      afterRowId: string | null;
      insertAtStart: boolean;
      speaker: string;
      action: string;
      dialogue: string;
      speechType: '1' | '2' | '3' | '4';
    })
  | (DerivedDialogueTableOperationFields & {
      type: 'delete';
      actionRowId: string | null;
      speechRowId: string | null;
    })
  | (DerivedDialogueTableOperationFields & {
      type: 'reorder';
      expectedOrderIds: string[];
      nextOrderIds: string[];
    });

function normalized(value: string | undefined): string {
  return normalizeDialogueSourceText(value ?? '');
}

function uniqueBlock(
  blocks: ScriptDialogueBlock[],
  predicate: (block: ScriptDialogueBlock) => boolean,
): ScriptDialogueBlock | null {
  const matches = blocks.filter(predicate);
  return matches.length === 1 ? matches[0] : null;
}

function lastRowId(block: ScriptDialogueBlock): string | null {
  return block.speechRowId ?? block.actionRowId ?? null;
}

function blockMatchesSourceText(block: ScriptDialogueBlock, value: string): boolean {
  const target = normalized(value);
  return [
    block.action,
    block.dialogue ? `${block.speaker}：${block.dialogue}` : '',
    sourceTextForDialogueBlock(block, 'first'),
    sourceTextForDialogueBlock(block, 'last'),
  ].some((candidate) => normalized(candidate) === target);
}

function buildSceneOperation(
  libraryId: string,
  rows: AssetRow[],
  fields: DerivedDialogueFieldKeys,
  command: ScriptDialogueDocumentCommand,
): DerivedDialogueTableOperation | null | undefined {
  const labelKey = fields.labelKey;
  if (!labelKey) return undefined;
  if (command.type === 'insert' && command.speechType === '4') {
    const title = command.text.replace(/^\*\*([\s\S]*)\*\*$/, '$1').trim();
    if (!title) return null;
    const blocks = buildScriptDialogueBlocks(rows, fields);
    const scenes = rows.filter((row) => (
      String(row.propertyValues[fields.typeKey] ?? '').trim() === '4'
    ));
    const matchingRows = (text: string, edge: 'first' | 'last') => {
      const target = normalized(text);
      return [
        ...scenes
          .filter((row) => normalized(String(row.propertyValues[labelKey] ?? '')) === target)
          .map((row) => row.id),
        ...blocks
          .filter((block) => blockMatchesSourceText(block, text))
          .map((block) => edge === 'first'
            ? (block.actionRowId ?? block.speechRowId)
            : (block.speechRowId ?? block.actionRowId))
          .filter((rowId): rowId is string => Boolean(rowId)),
      ];
    };
    let afterRowId: string | null = null;
    let insertAtStart = false;
    if (command.afterText) {
      const matches = matchingRows(command.afterText, 'last');
      if (matches.length !== 1) return null;
      [afterRowId] = matches;
    } else if (command.beforeText) {
      const matches = matchingRows(command.beforeText, 'first');
      if (matches.length !== 1) return null;
      const orderedIds = [...rows]
        .sort((left, right) => (left.rowIndex ?? 0) - (right.rowIndex ?? 0))
        .map((row) => row.id);
      const beforeIndex = orderedIds.indexOf(matches[0]);
      if (beforeIndex < 0) return null;
      afterRowId = beforeIndex > 0 ? orderedIds[beforeIndex - 1] : null;
      insertAtStart = beforeIndex === 0;
    } else if (rows.length > 0) {
      afterRowId = [...rows]
        .sort((left, right) => (left.rowIndex ?? 0) - (right.rowIndex ?? 0))
        .at(-1)?.id ?? null;
    }
    return {
      type: 'insert',
      libraryId,
      typeFieldId: fields.typeKey,
      nameFieldId: labelKey,
      contentFieldId: fields.contentKey,
      actionRowId: null,
      speechRowId: command.blockId,
      afterRowId,
      insertAtStart,
      speaker: title,
      action: '',
      dialogue: command.derivedContent ?? '',
      speechType: '4',
    };
  }
  if (command.type !== 'edit' && command.type !== 'delete') return undefined;
  if (command.type === 'edit' && command.speechType) return undefined;
  if (command.type === 'edit' && command.role !== 'narration') return undefined;

  const scenes = rows.filter((row) => (
    String(row.propertyValues[fields.typeKey] ?? '').trim() === '4'
  ));
  const stable = command.blockId
    ? scenes.filter((row) => row.id === command.blockId)
    : [];
  const previousTexts = command.type === 'edit'
    ? [command.previousText]
    : command.previousTexts;
  const labels = previousTexts.map(normalized).filter(Boolean);
  const byLabel = labels.length === 1
    ? scenes.filter((row) => normalized(String(row.propertyValues[labelKey] ?? '')) === labels[0])
    : [];
  const matches = stable.length > 0 ? stable : byLabel;
  if (matches.length === 0) return undefined;
  if (matches.length !== 1) return null;
  const scene = matches[0];

  const operationFields: DerivedDialogueTableOperationFields = {
    libraryId,
    typeFieldId: fields.typeKey,
    nameFieldId: fields.nameKey,
    contentFieldId: fields.contentKey,
  };
  if (command.type === 'delete') {
    return {
      ...operationFields,
      type: 'delete',
      actionRowId: null,
      speechRowId: scene.id,
    };
  }
  return {
    ...operationFields,
    type: 'edit',
    nameFieldId: labelKey,
    actionRowId: null,
    speechRowId: scene.id,
    speaker: command.nextText.trim(),
    action: '',
    dialogue: String(scene.propertyValues[fields.contentKey] ?? ''),
    speechType: '4',
  };
}

export function planDerivedDialogueCommand(
  rows: AssetRow[],
  fields: DerivedDialogueFieldKeys,
  command: ScriptDialogueDocumentCommand,
): DerivedDialogueCommandPlan | null {
  const blocks = buildScriptDialogueBlocks(rows, fields);
  const identifiedBlock = command.type === 'edit' && command.blockId
    ? blocks.find((candidate) => candidate.id === command.blockId || candidate.actionRowId === command.blockId)
    : undefined;

  if (command.type === 'edit' && command.speechType) {
    const block = command.blockId
      ? blocks.find((candidate) => candidate.id === command.blockId)
      : undefined;
    if (!block) return null;
    const nextDialogue = command.speechType === '3'
      ? null
      : parseSourceDialogue(command.nextText);
    if (command.speechType !== '3' && !nextDialogue) return null;
    return {
      type: 'edit',
      block,
      values: {
        speaker: command.speaker?.trim() || nextDialogue?.speaker || block.speaker,
        action: command.speechType === '3' ? '' : nextDialogue!.cue,
        dialogue: command.speechType === '3' ? command.nextText : nextDialogue!.dialogue,
      },
    };
  }

  if (command.type === 'reorder') {
    const movingMatches = command.movingTexts.map((text) => (
      blocks.filter((block) => blockMatchesSourceText(block, text))
    ));
    const targetMatches = blocks.filter(
      (block) => blockMatchesSourceText(block, command.targetText),
    );
    if (
      movingMatches.length === 0
      || movingMatches.some((matches) => matches.length !== 1)
      || targetMatches.length !== 1
    ) {
      return null;
    }
    const movingIds = new Set(movingMatches.map((matches) => matches[0].id));
    const target = targetMatches[0];
    if (movingIds.has(target.id)) return null;

    const expectedOrderIds = [...rows]
      .sort((left, right) => (left.rowIndex ?? 0) - (right.rowIndex ?? 0))
      .map((row) => row.id);
    const movingRowIds = blocks
      .filter((block) => movingIds.has(block.id))
      .flatMap((block) => [block.actionRowId, block.speechRowId])
      .filter((id): id is string => Boolean(id));
    const movingRowIdSet = new Set(movingRowIds);
    const remaining = expectedOrderIds.filter((id) => !movingRowIdSet.has(id));
    const targetRowIds = [target.actionRowId, target.speechRowId]
      .filter((id): id is string => Boolean(id));
    const targetIndexes = targetRowIds.map((id) => remaining.indexOf(id)).filter((index) => index >= 0);
    if (targetIndexes.length === 0) return null;
    const insertIndex = command.edge === 'before'
      ? Math.min(...targetIndexes)
      : Math.max(...targetIndexes) + 1;
    const nextOrderIds = [...remaining];
    nextOrderIds.splice(insertIndex, 0, ...movingRowIds);
    return { type: 'reorder', expectedOrderIds, nextOrderIds };
  }

  if (command.type === 'edit' && command.role === 'narration') {
    const block = identifiedBlock?.speechType === '3' ? identifiedBlock : uniqueBlock(blocks, (candidate) => (
      candidate.speechType === '3'
      && normalized(candidate.dialogue) === normalized(command.previousText)
    ));
    if (!block) return null;
    return {
      type: 'edit',
      block,
      values: {
        speaker: block.speaker,
        action: '',
        dialogue: command.nextText,
      },
    };
  }

  if (command.type === 'edit' && command.role === 'action') {
    const previousSpeaker = command.previousSpeaker ?? command.speaker;
    let block = identifiedBlock ?? uniqueBlock(blocks, (candidate) => (
      (!previousSpeaker || normalized(candidate.speaker) === normalized(previousSpeaker))
      && normalized(candidate.action) === normalized(command.previousText)
      && normalized(candidate.dialogue) === normalized(
        command.previousDialogue ?? command.dialogue,
      )
    ));
    if (!block && previousSpeaker && command.previousText.trim() && command.previousDialogue !== undefined) {
      block = uniqueBlock(blocks, (candidate) => (
        normalized(candidate.speaker) === normalized(previousSpeaker)
        && !candidate.action.trim()
        && candidate.dialogue.replace(/\r\n?/g, '\n').trim()
          === `${command.previousText.trim()}\n${command.previousDialogue!.trim()}`
      ));
    }
    if (!block && previousSpeaker && (command.previousDialogue ?? command.dialogue)) {
      block = uniqueBlock(blocks, (candidate) => (
        normalized(candidate.speaker) === normalized(previousSpeaker)
        && normalized(candidate.dialogue) === normalized(
          command.previousDialogue ?? command.dialogue,
        )
      ));
    }
    if (!block && previousSpeaker && command.previousText.trim()) {
      block = uniqueBlock(blocks, (candidate) => (
        normalized(candidate.speaker) === normalized(previousSpeaker)
        && normalized(candidate.action) === normalized(command.previousText)
      ));
    }
    if (!block) return null;
    return {
      type: 'edit',
      block,
      values: {
        speaker: command.speaker?.trim() || block.speaker,
        action: command.nextText,
        dialogue: command.dialogue ?? block.dialogue,
      },
    };
  }

  if (command.type === 'edit' && command.role === 'speech') {
    const previous = parseSourceDialogue(command.previousText);
    const next = parseSourceDialogue(command.nextText);
    if (!previous || !next) return null;
    const block = uniqueBlock(blocks, (candidate) => (
      normalized(candidate.speaker) === normalized(previous.speaker)
      && normalized(candidate.dialogue) === normalized(previous.dialogue)
    ));
    if (!block) return null;
    return {
      type: 'edit',
      block,
      values: {
        speaker: next.speaker,
        action: block.action,
        dialogue: next.dialogue,
      },
    };
  }

  if (command.type === 'insert') {
    const parsed = parseSourceDialogue(command.text);
    if (!parsed) return null;

    let afterRowId: string | null = null;
    let insertAtStart = false;
    if (command.afterText) {
      const anchor = uniqueBlock(
        blocks,
        (candidate) => normalized(sourceTextForDialogueBlock(candidate, 'last'))
          === normalized(command.afterText),
      );
      if (!anchor) return null;
      afterRowId = lastRowId(anchor);
    } else if (command.beforeText) {
      const beforeIndex = blocks.findIndex(
        (candidate) => normalized(sourceTextForDialogueBlock(candidate, 'first'))
          === normalized(command.beforeText),
      );
      if (beforeIndex < 0) return null;
      afterRowId = beforeIndex > 0 ? lastRowId(blocks[beforeIndex - 1]) : null;
      insertAtStart = beforeIndex === 0;
    } else if (blocks.length > 0) {
      afterRowId = lastRowId(blocks[blocks.length - 1]);
    }

    return {
      type: 'insert',
      afterRowId,
      ...(insertAtStart ? { insertAtStart: true } : {}),
      values: {
        speaker: parsed.speaker,
        action: parsed.cue,
        dialogue: parsed.dialogue,
      },
    };
  }

  if (command.type === 'delete') {
    const previousTexts = command.previousTexts.map(normalized).filter(Boolean);
    const block = uniqueBlock(blocks, (candidate) => {
      const candidateTexts = new Set([
        normalized(candidate.action),
        normalized(candidate.dialogue ? `${candidate.speaker}：${candidate.dialogue}` : ''),
      ].filter(Boolean));
      return previousTexts.every((text) => candidateTexts.has(text));
    });
    return block ? { type: 'delete', block } : null;
  }

  return null;
}

export function buildDerivedDialogueTableOperation(
  libraryId: string,
  rows: AssetRow[],
  fields: DerivedDialogueFieldKeys,
  command: ScriptDialogueDocumentCommand,
): DerivedDialogueTableOperation | null {
  const sceneOperation = buildSceneOperation(libraryId, rows, fields, command);
  if (sceneOperation !== undefined) return sceneOperation;
  const plan = planDerivedDialogueCommand(rows, fields, command);
  if (!plan) return null;

  const operationFields: DerivedDialogueTableOperationFields = {
    libraryId,
    typeFieldId: fields.typeKey,
    nameFieldId: fields.nameKey,
    contentFieldId: fields.contentKey,
  };

  if (plan.type === 'delete') {
    return {
      ...operationFields,
      type: 'delete',
      actionRowId: plan.block.actionRowId ?? null,
      speechRowId: plan.block.speechRowId ?? null,
    };
  }

  if (plan.type === 'reorder') {
    return {
      ...operationFields,
      type: 'reorder',
      expectedOrderIds: plan.expectedOrderIds,
      nextOrderIds: plan.nextOrderIds,
    };
  }

  const speechType = command.type === 'edit' && command.speechType
    ? command.speechType
    : plan.type === 'edit' && plan.block.speechType === '3'
      ? '3'
      : resolveSpeechTypeForSpeaker(plan.values.speaker, rows, fields);
  if (plan.type === 'insert') {
    return {
      ...operationFields,
      type: 'insert',
      afterRowId: plan.afterRowId,
      insertAtStart: plan.insertAtStart ?? false,
      ...plan.values,
      speechType,
    };
  }

  return {
    ...operationFields,
    type: 'edit',
    actionRowId: plan.block.actionRowId ?? null,
    speechRowId: plan.block.speechRowId ?? null,
    ...plan.values,
    speechType,
    ...(command.type === 'edit'
      && command.speechType === '3'
      && plan.block.actionRowId
      && plan.block.speechRowId
      ? { removeActionRow: true }
      : {}),
  };
}
