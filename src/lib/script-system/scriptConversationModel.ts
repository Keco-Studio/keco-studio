import type { ScriptColumns } from '@/components/libraries/components/VisualNovelScriptView';
import type { AssetRow } from '@/lib/types/libraryAssets';
import {
  buildScriptDialogueBlocks,
  scriptDialogueBlockRowIds,
  type ScriptDialogueBlock,
} from './scriptDialogueBlocks';
import {
  flowText,
  optionIndexes,
  targetLabel,
  type FlowRow,
} from './flow-editing/model';

export type ScriptChoiceOption = {
  index: number;
  text: string;
  targetLabel?: string;
  commands: string;
};

export type ScriptConversationItem =
  | { kind: 'scene'; id: string; title: string; rowIds: string[] }
  | {
    kind: 'dialogue';
    id: string;
    speaker: string;
    action: string;
    dialogue: string;
    rowIds: string[];
    speechType: '1' | '2';
  }
  | { kind: 'narration'; id: string; text: string; rowIds: string[] }
  | { kind: 'choice'; id: string; rowIds: string[]; options: ScriptChoiceOption[] };

type OptionColumns = {
  index: number;
  textKey: string;
  nextKey?: string;
  commandsKey?: string;
};

function legacyOptionColumns(columns: ScriptColumns): OptionColumns[] {
  return [
    [0, columns.option0Key, columns.option0NextKey, columns.option0CommandsKey],
    [1, columns.option1Key, columns.option1NextKey, columns.option1CommandsKey],
    [2, columns.option2Key, columns.option2NextKey, columns.option2CommandsKey],
  ].flatMap(([index, textKey, nextKey, commandsKey]) => (
    typeof index === 'number' && typeof textKey === 'string'
      ? [{
        index,
        textKey,
        nextKey: typeof nextKey === 'string' ? nextKey : undefined,
        commandsKey: typeof commandsKey === 'string' ? commandsKey : undefined,
      }]
      : []
  ));
}

function optionColumns(columns: ScriptColumns): OptionColumns[] {
  return columns.options ?? legacyOptionColumns(columns);
}

function flowRowForAssetRow(row: AssetRow, columns: ScriptColumns): FlowRow {
  const values: Record<string, unknown> = {};
  for (const option of optionColumns(columns)) {
    values[`Option${option.index}`] = row.propertyValues[option.textKey];
    if (option.nextKey) {
      values[`Option${option.index}_Next`] = row.propertyValues[option.nextKey];
    }
    if (option.commandsKey) {
      values[`Option${option.index}_Commands`] = row.propertyValues[option.commandsKey];
    }
  }
  return { id: row.id, values };
}

function choiceOptions(row: AssetRow, columns: ScriptColumns): ScriptChoiceOption[] {
  const flowRow = flowRowForAssetRow(row, columns);
  return optionIndexes(flowRow).flatMap((index) => {
    const text = flowText(flowRow.values[`Option${index}`]).trim();
    if (!text) return [];
    const target = targetLabel(flowRow.values[`Option${index}_Next`]);
    return [{
      index,
      text,
      ...(target ? { targetLabel: target } : {}),
      commands: flowText(flowRow.values[`Option${index}_Commands`]),
    }];
  });
}

function conversationItemForDialogueBlock(
  block: ScriptDialogueBlock,
): ScriptConversationItem {
  const rowIds = scriptDialogueBlockRowIds(block);
  if (block.speechType === '3') {
    return {
      kind: 'narration',
      id: block.id,
      text: block.dialogue,
      rowIds,
    };
  }
  return {
    kind: 'dialogue',
    id: block.id,
    speaker: block.speaker,
    action: block.action,
    dialogue: block.dialogue,
    rowIds,
    speechType: block.speechType,
  };
}

export function buildScriptConversationItems(
  rows: AssetRow[],
  columns: ScriptColumns,
): ScriptConversationItem[] {
  const dialogueBlocks = buildScriptDialogueBlocks(rows, columns);
  const dialogueBlockByFirstRowIndex = new Map(
    dialogueBlocks.map((block) => [block.rowIndexes[0], block]),
  );
  const items: ScriptConversationItem[] = [];

  rows.forEach((row, rowIndex) => {
    const type = flowText(columns.typeKey && row.propertyValues[columns.typeKey]).trim();
    const label = flowText(columns.labelKey && row.propertyValues[columns.labelKey]).trim();
    if (type === '4' && label) {
      items.push({ kind: 'scene', id: row.id, title: label, rowIds: [row.id] });
    }

    const dialogueBlock = dialogueBlockByFirstRowIndex.get(rowIndex);
    if (dialogueBlock) {
      items.push(conversationItemForDialogueBlock(dialogueBlock));
    }

    const options = choiceOptions(row, columns);
    if (options.length > 0) {
      const sourceHasPrimaryItem = items.some(
        (item) => item.kind !== 'choice' && item.rowIds.includes(row.id),
      );
      items.push({
        kind: 'choice',
        id: sourceHasPrimaryItem ? `${row.id}-choice` : row.id,
        rowIds: [row.id],
        options,
      });
    }
  });

  return items;
}

export function conversationItemForRowId(
  items: readonly ScriptConversationItem[],
  rowId: string,
): ScriptConversationItem | undefined {
  const matches = items.filter((item) => item.rowIds.includes(rowId));
  return matches.find((item) => item.kind !== 'choice') ?? matches[0];
}
