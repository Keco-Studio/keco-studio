/** @jest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRef } from 'react';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type { ScriptConversationItem } from '@/lib/script-system/scriptConversationModel';
import { ScriptDialogueView, type ScriptDialogueViewHandle } from './ScriptDialogueView';
import type { ScriptConversationEditor } from './useScriptConversationEditor';

jest.mock('./ScriptDialogueView.module.css', () => ({}));

const characters: ScriptDialogueCharacter[] = [
  { name: 'Mara', letter: 'M', color: 'blue', speechType: '1' },
  { name: 'Ivo', letter: 'I', color: 'pink', speechType: '2' },
];

const items: ScriptConversationItem[] = [
  { kind: 'scene', id: 'scene-1', title: 'Moonlit dock', rowIds: ['scene-1'] },
  {
    kind: 'dialogue', id: 'line-1', speaker: 'Mara', action: '', dialogue: 'Wait here.',
    speechType: '1', rowIds: ['line-1'],
  },
  { kind: 'narration', id: 'note-1', text: 'The tide turns.', rowIds: ['note-1'] },
  {
    kind: 'choice', id: 'choice-1', rowIds: ['line-1'],
    options: [{ index: 0, text: 'Stay', targetLabel: 'Dock', commands: '' }],
  },
];

function editor(overrides: Partial<ScriptConversationEditor> = {}): ScriptConversationEditor {
  return {
    busy: false,
    canUndo: true,
    canRedo: true,
    error: null,
    retryable: false,
    flush: jest.fn(async () => true),
    insert: jest.fn(async () => true),
    split: jest.fn(async () => true),
    save: jest.fn(async () => true),
    saveChoice: jest.fn(async () => true),
    remove: jest.fn(async () => true),
    convert: jest.fn(async () => true),
    move: jest.fn(async () => true),
    changeSpeaker: jest.fn(async () => true),
    undo: jest.fn(async () => true),
    redo: jest.fn(async () => true),
    ...overrides,
  };
}

afterEach(cleanup);

describe('ScriptDialogueView', () => {
  it('renders existing rows as semantic presentation until edit is activated', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);

    const scene = document.querySelector('[data-block-kind="scene"]');
    const dialogue = document.querySelector('[data-block-kind="dialogue"]');
    const narration = document.querySelector('[data-block-kind="narration"]');
    expect(scene?.getAttribute('data-presentation')).toBe('divider');
    expect(scene?.querySelector('h2')?.textContent).toBe('Moonlit dock');
    expect(dialogue?.querySelector('p')?.textContent).toBe('Wait here.');
    expect(narration?.querySelector('p')?.textContent).toBe('The tide turns.');
    expect(within(scene as HTMLElement).queryByRole('textbox')).toBeNull();
    expect(within(dialogue as HTMLElement).queryByRole('textbox')).toBeNull();
    expect(within(dialogue as HTMLElement).queryByRole('combobox')).toBeNull();
    expect(within(narration as HTMLElement).queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Narration')).toBeNull();
  });

  it('activates row editing with pointer or keyboard without exposing controls by default', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);

    expect(screen.queryByLabelText('Edit narration')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit narration text' }));
    expect(screen.getByLabelText('Edit narration')).not.toBeNull();

    fireEvent.keyDown(screen.getByLabelText('Edit narration'), { key: 'Escape' });
    const dialogue = screen.getByRole('button', { name: 'Edit Mara dialogue' });
    fireEvent.keyDown(dialogue, { key: ' ' });
    expect(screen.getByLabelText('Edit Mara dialogue')).not.toBeNull();
  });

  it('shows every cast member as a pill with a default pixel avatar', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);

    for (const character of characters) {
      const pill = screen.getByRole('button', { name: `Cast character ${character.name}` });
      expect(pill.textContent).toContain(character.name);
      expect(pill.querySelector('[data-script-pixel-avatar="true"]')).not.toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Add or select character' })).not.toBeNull();
  });

  it('opens the existing-row speaker picker only after explicit activation', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    expect(screen.queryByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change speaker for Mara dialogue' }));
    const picker = screen.getByRole('combobox', { name: 'Choose speaker for Mara dialogue' });
    fireEvent.change(picker, { target: { value: 'Ivo' } });
    await waitFor(() => expect(api.changeSpeaker).toHaveBeenCalledWith('line-1', 'Ivo'));
    expect(screen.queryByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).toBeNull();
  });

  it('renders choices as compact cards with destinations and an inline add action', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);

    const option = document.querySelector('[data-choice-option-card="true"]');
    expect(option?.textContent).toContain('Stay');
    expect(option?.textContent).toContain('Dock');
    expect(screen.getByRole('button', { name: 'Add option' }).textContent).toContain('+');
  });

  it('focuses and flashes the conversation item owning a stable source row', () => {
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoView = jest.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const ref = createRef<ScriptDialogueViewHandle>();
    try {
      render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={editor()} />);

      act(() => {
        expect(ref.current?.focusSourceRow('line-1')).toBe(true);
      });

      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Mara dialogue' }));
      expect(document.querySelector('[data-source-row-ids~="line-1"]')?.getAttribute('data-source-flash'))
        .toBe('true');
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
      expect(ref.current?.focusSourceRow('missing-row')).toBe(false);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('uses the shared character picker for the cast and preserves the profile callback', () => {
    const onOpenCharacter = jest.fn();
    render(<ScriptDialogueView
      items={items}
      characters={characters}
      editor={editor()}
      onOpenCharacter={onOpenCharacter}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Add or select character' }));
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Characters' })).getByRole('option', { name: 'Ivo' }));

    expect(onOpenCharacter).toHaveBeenCalledWith(characters[1]);
  });

  it('submits composer dialogue on Enter and keeps Shift+Enter multiline', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');

    fireEvent.change(composer, { target: { value: 'Meet me at dawn.' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
    expect(api.insert).not.toHaveBeenCalled();
    fireEvent.keyDown(composer, { key: 'Enter' });

    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'dialogue', speaker: 'Mara', text: 'Meet me at dawn.',
    }));
  });

  it('does not submit an IME composition Enter', () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: '黎明' } });
    fireEvent.keyDown(composer, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('opens the speaker picker only for @ at the beginning', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: 'hello @' } });
    expect(screen.queryByRole('listbox', { name: 'Choose speaker' })).toBeNull();
    fireEvent.change(composer, { target: { value: '@' } });
    const picker = screen.getByRole('listbox', { name: 'Choose speaker' });
    expect(picker.closest('[data-picker-placement="top"]')).not.toBeNull();
    fireEvent.click(within(picker).getByRole('option', { name: 'Ivo' }));
    expect(screen.getByRole('button', { name: /current speaker ivo/i })).not.toBeNull();
  });

  it.each([
    ['Narration', { kind: 'narration', text: 'A bell rings.' }],
    ['Choice', { kind: 'choice', text: 'Follow the light.' }],
    ['Scene', { kind: 'scene', title: 'Upper hall' }],
  ] as const)('inserts %s from the add menu', async (label, expected) => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, {
      target: { value: label === 'Narration' ? 'A bell rings.' : label === 'Choice' ? 'Follow the light.' : 'Upper hall' },
    });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith(expected));
  });

  it('edits dialogue directly and removes an empty row with Backspace', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.doubleClick(screen.getByText('Wait here.'));
    const input = screen.getByLabelText('Edit Mara dialogue');
    fireEvent.change(input, { target: { value: 'Go now.' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('line-1', {
      kind: 'dialogue', speaker: 'Mara', action: '', text: 'Go now.',
    }));

    fireEvent.doubleClick(screen.getByText('Go now.'));
    const emptyInput = screen.getByLabelText('Edit Mara dialogue');
    fireEvent.change(emptyInput, { target: { value: '' } });
    fireEvent.keyDown(emptyInput, { key: 'Backspace' });
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('line-1'));
  });

  it('adds and removes individual choice options through saveChoice', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
    const option = screen.getByLabelText('New option');
    fireEvent.change(option, { target: { value: 'Leave' } });
    fireEvent.keyDown(option, { key: 'Enter' });
    await waitFor(() => expect(api.saveChoice).toHaveBeenCalledWith('line-1', {
      index: 1, text: 'Leave', commands: '',
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove option Stay' }));
    await waitFor(() => expect(api.saveChoice).toHaveBeenCalledWith('line-1', {
      index: 0, text: '', targetLabel: 'Dock', commands: '',
    }));
  });

  it('edits existing choice text and target', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit option Stay' }));
    fireEvent.change(screen.getByLabelText('Edit option Stay'), {
      target: { value: 'Leave now' },
    });
    fireEvent.change(screen.getByLabelText('Destination for Stay'), {
      target: { value: 'UpperHall' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save option Stay' }));

    await waitFor(() => expect(api.saveChoice).toHaveBeenCalledWith('line-1', {
      index: 0,
      text: 'Leave now',
      targetLabel: 'UpperHall',
      commands: '',
    }));
  });

  it('enters editing by keyboard, splits at the caret, and navigates edit controls', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const sceneEntry = screen.getByRole('button', { name: 'Edit scene Moonlit dock' });
    const dialogueEntry = screen.getByRole('button', { name: 'Edit Mara dialogue' });

    sceneEntry.focus();
    fireEvent.keyDown(sceneEntry, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(dialogueEntry);
    fireEvent.keyDown(dialogueEntry, { key: 'Enter' });
    const input = screen.getByLabelText('Edit Mara dialogue');
    (input as HTMLTextAreaElement).setSelectionRange(4, 4);
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => expect(api.split).toHaveBeenCalledWith('line-1', 'Wait', 'here.'));
  });

  it('edits and deletes a scene through production editor calls', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit scene Moonlit dock' }));
    const input = screen.getByLabelText('Edit scene');
    fireEvent.change(input, { target: { value: 'Upper hall' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('scene-1', {
      kind: 'scene', title: 'Upper hall',
    }));

    fireEvent.click(await screen.findByRole('button', { name: 'Edit scene Upper hall' }));
    const empty = screen.getByLabelText('Edit scene');
    fireEvent.change(empty, { target: { value: '' } });
    fireEvent.keyDown(empty, { key: 'Backspace' });
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('scene-1'));
  });

  it('offers production delete and dialogue-narration conversion from row controls', async () => {
    const convert = jest.fn<(
      itemId: string,
      kind: 'dialogue' | 'narration',
      speaker?: string,
    ) => Promise<boolean>>(async () => true);
    const api = Object.assign(editor(), { convert });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Delete scene' }));
    fireEvent.click(screen.getByRole('button', { name: 'Convert Mara dialogue to narration' }));
    fireEvent.click(screen.getByRole('button', { name: 'Convert narration to dialogue' }));

    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('scene-1'));
    expect(convert).toHaveBeenCalledWith('line-1', 'narration');
    expect(convert).toHaveBeenCalledWith('note-1', 'dialogue', 'Mara');
  });

  it('changes the speaker of an existing dialogue from its row control', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Change speaker for Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Choose speaker for Mara dialogue'), {
      target: { value: 'Ivo' },
    });

    await waitFor(() => expect(api.changeSpeaker).toHaveBeenCalledWith('line-1', 'Ivo'));
  });

  it('offers keyboard movement alternatives and undo/redo actions', () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Move Mara dialogue down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(api.move).toHaveBeenCalledWith('line-1', 1);
    expect(document.activeElement).toBe(screen.getByLabelText('Write the next line'));
    expect(api.undo).toHaveBeenCalledTimes(1);
    expect(api.redo).toHaveBeenCalledTimes(1);
  });

  it('anchors the keyboard insert-below action to the selected row', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Write the next line'), {
      target: { value: 'Right after this.' },
    });
    fireEvent.keyDown(screen.getByLabelText('Write the next line'), { key: 'Enter' });

    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'dialogue',
      speaker: 'Mara',
      text: 'Right after this.',
      afterItemId: 'line-1',
    }));
  });
});
