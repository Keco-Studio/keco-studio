/** @jest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRef } from 'react';
import userEvent from '@testing-library/user-event';
import type { ScriptDialogueCharacter } from '@/lib/script-system/scriptDialogueBlocks';
import type { ScriptConversationItem } from '@/lib/script-system/scriptConversationModel';
import type { ScriptCharacterPickerProps, ScriptCharacterProfile } from './ScriptCharacterPicker';
import { ScriptDialogueView, type ScriptDialogueViewHandle } from './ScriptDialogueView';
import type { ConversationInsert, ScriptConversationEditor } from './useScriptConversationEditor';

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
    reorder: jest.fn(async () => true),
    changeSpeaker: jest.fn(async () => true),
    changeSpeakerSide: jest.fn(async () => true),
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

  it('opens the full character creation modal without inserting a dialogue row', () => {
    const api = editor();
    const onChangeCharacterProfile = jest.fn<(character: ScriptCharacterProfile) => void>();
    render(<ScriptDialogueView
      items={items}
      characters={characters}
      editor={api}
      onChangeCharacterProfile={onChangeCharacterProfile}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Add or select character' }));

    expect(screen.getByRole('dialog', { name: 'Add character' })).not.toBeNull();
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('keeps the same character avatar when speaker positioning changes', () => {
    const api = editor();
    const { rerender } = render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const avatar = () => screen.getByRole('button', { name: 'Switch Mara character' })
      .querySelector('[data-script-pixel-avatar="true"]');
    expect(avatar()).not.toBeNull();
    const original = avatar()?.outerHTML;

    const leftItems = items.map((item): ScriptConversationItem => item.kind === 'dialogue'
      ? { ...item, speechType: '2' } : item);
    const leftCharacters = characters.map((character): ScriptDialogueCharacter => character.name === 'Mara'
      ? { ...character, speechType: '2', color: 'orange' } : character);
    rerender(<ScriptDialogueView items={leftItems} characters={leftCharacters} editor={api} />);
    expect(avatar()?.outerHTML).toBe(original);

    rerender(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    expect(avatar()?.outerHTML).toBe(original);
  });

  it('uses the same default avatar in the cast, dialogue and inserted dialogue', () => {
    const ivoItems = items.map((item): ScriptConversationItem => item.kind === 'dialogue'
      ? { ...item, speaker: 'Ivo', speechType: '2' } : item);
    render(<ScriptDialogueView items={ivoItems} characters={characters} editor={editor()} />);
    const castAvatar = screen.getByRole('button', { name: 'Cast character Ivo' })
      .querySelector('[data-script-pixel-avatar="true"]');
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Ivo dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const draft = screen.getByLabelText('New dialogue below Ivo dialogue').closest('section');
    const draftAvatar = draft?.querySelector('[data-script-pixel-avatar="true"]');
    expect(draft?.textContent).toContain('Ivo');
    expect(draftAvatar).not.toBeNull();
    expect(draftAvatar?.outerHTML).toBe(castAvatar?.outerHTML);
    expect(screen.getByRole('button', { name: 'Switch Ivo character' })
      .querySelector('[data-script-pixel-avatar="true"]')?.outerHTML).toBe(castAvatar?.outerHTML);
  });

  it('preserves custom avatar appearance in existing and inserted dialogue', () => {
    const profile: ScriptCharacterProfile = {
      id: 'mara', name: 'Mara', appearance: 'Red coat',
      avatarPreset: 'hat', hairColor: '#26202b', clothingColor: '#c2410c',
    };
    render(<ScriptDialogueView items={items} characters={[characters[0]]} editor={editor()}
      characterProfiles={[profile]} />);
    const castAvatar = screen.getByRole('button', { name: 'Cast character Mara' })
      .querySelector('[data-script-pixel-avatar="true"]');
    const rowAvatar = screen.getByRole('button', { name: 'Switch Mara character' })
      .querySelector('[data-script-pixel-avatar="true"]');
    expect(rowAvatar?.outerHTML).toBe(castAvatar?.outerHTML);

    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const draft = screen.getByLabelText('New dialogue below Mara dialogue').closest('section');
    expect(draft?.querySelector('[data-script-pixel-avatar="true"]')?.outerHTML).toBe(castAvatar?.outerHTML);
  });

  it('exposes portrait editing for existing characters and renders uploaded images in dialogue', () => {
    const onGenerateCharacterPortrait = jest.fn<NonNullable<ScriptCharacterPickerProps['onGenerateReference']>>();
    const onUploadCharacterPortrait = jest.fn<NonNullable<ScriptCharacterPickerProps['onUploadReference']>>();
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()}
      characterProfiles={[{ id: 'mara', name: 'Mara', appearance: 'Red coat', portraitUrl: '/api/script-character-profiles/mara/portrait?assetId=image-1' }]}
      onChangeCharacterProfile={jest.fn<(character: ScriptCharacterProfile) => void>()} onGenerateCharacterPortrait={onGenerateCharacterPortrait}
      onUploadCharacterPortrait={onUploadCharacterPortrait} />);
    expect(screen.getAllByAltText('Mara portrait')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Edit profile for Mara' }));
    expect(screen.getAllByRole('img', { name: 'Mara reference' })[0].getAttribute('src')).toContain('/api/script-character-profiles/mara/portrait');
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate portrait for Mara' }));
    expect(onGenerateCharacterPortrait).toHaveBeenCalledWith('mara', expect.objectContaining({
      id: 'mara', name: 'Mara', appearance: 'Red coat',
    }));
    const file = new File(['image'], 'mara.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Upload portrait'), { target: { files: [file] } });
    expect(onUploadCharacterPortrait).toHaveBeenCalledWith('mara', file, expect.objectContaining({
      id: 'mara', name: 'Mara', appearance: 'Red coat',
    }));
  });

  it('opens the existing-row speaker picker only after explicit activation', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    expect(screen.queryByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change speaker for Mara dialogue' }));
    const picker = screen.getByRole('combobox', { name: 'Choose speaker for Mara dialogue' });
    fireEvent.change(picker, { target: { value: 'Ivo' } });
    await waitFor(() => expect(api.changeSpeaker).toHaveBeenCalledWith('line-1', 'Ivo'));
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).toBeNull());
  });

  it('renders choices as directly editable two-line cards with an inline add action', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);

    const option = document.querySelector('[data-choice-option-card="true"]');
    expect((within(option as HTMLElement).getByRole('textbox', { name: 'Edit option Stay' }) as HTMLInputElement).value).toBe('Stay');
    expect((within(option as HTMLElement).getByRole('textbox', { name: 'Destination for Stay' }) as HTMLInputElement).value).toBe('Dock');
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
      kind: 'dialogue', speaker: 'Ivo', text: 'Meet me at dawn.',
    }));
  });

  it('does not submit an IME composition Enter', () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: 'Dawn' } });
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
    ['Choice', { kind: 'choice', text: 'Follow the light.', options: [
      { text: 'Follow the light.', targetLabel: '', commands: '' },
      { text: 'Option B', targetLabel: '', commands: '' },
    ] }],
    ['Scene', { kind: 'scene', title: 'Upper hall' }],
  ] satisfies Array<[string, ConversationInsert]>)('inserts %s from the add menu', async (label, expected) => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    const draft = screen.getByRole('textbox', { name: `New ${expected.kind} below conversation` });
    expect(document.activeElement).toBe(draft);
    fireEvent.change(draft, {
      target: { value: label === 'Narration' ? 'A bell rings.' : label === 'Choice' ? 'Follow the light.' : 'Upper hall' },
    });
    fireEvent.keyDown(draft, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith(expected));
  });

  it.each(['Dialogue', 'Narration', 'Choice', 'Scene'])('opens a local %s row from the footer without persisting it immediately', (label) => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    const draft = screen.getByRole('textbox', { name: `New ${label.toLowerCase()} below conversation` });
    expect((draft as HTMLInputElement | HTMLTextAreaElement).value).toBe(label === 'Choice' ? 'Option A' : '');
    expect(document.activeElement).toBe(draft);
    expect(draft.closest('section')?.previousElementSibling?.getAttribute('aria-label')).toBe('Player choice');
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('can open and cancel the first blank dialogue without losing the footer text', () => {
    const api = editor();
    render(<ScriptDialogueView items={[]} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: 'Keep this draft.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    expect(screen.queryByText('No conversation yet.')).toBeNull();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'New dialogue below conversation' }), { key: 'Escape' });
    expect((composer as HTMLTextAreaElement).value).toBe('Keep this draft.');
    expect(document.activeElement).toBe(composer);
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('keeps a failed footer insertion and blocks a view switch until it saves', async () => {
    const api = editor({ insert: jest.fn(async () => false) });
    const ref = createRef<ScriptDialogueViewHandle>();
    render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const draft = screen.getByRole('textbox', { name: 'New dialogue below conversation' });
    fireEvent.change(draft, { target: { value: 'Not saved yet.' } });
    await act(async () => expect(await ref.current?.flushDraft()).toBe(false));
    expect((draft as HTMLTextAreaElement).value).toBe('Not saved yet.');
    expect(api.insert).toHaveBeenCalledWith({ kind: 'dialogue', speaker: 'Ivo', text: 'Not saved yet.' });
  });

  it('opens the next dialogue in place when Enter is pressed at the end of a row', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mara dialogue' }));
    const input = screen.getByLabelText('Edit Mara dialogue') as HTMLTextAreaElement;
    input.setSelectionRange(input.value.length, input.value.length);
    fireEvent.keyDown(input, { key: 'Enter' });
    const draft = await screen.findByRole('textbox', { name: 'New dialogue below Mara dialogue' });
    expect(document.activeElement).toBe(draft);
    expect(within(draft.closest('section') as HTMLElement).getByRole('button', { name: 'Ivo' })).not.toBeNull();
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('returns to the last editable row on an empty footer Backspace without deleting it', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.keyDown(screen.getByLabelText('Write the next line'), { key: 'Backspace' });
    const input = await screen.findByLabelText('Edit narration');
    expect(document.activeElement).toBe(input);
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('saves the Narrator picker selection as narration instead of character dialogue', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: '@' } });
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Choose speaker' })).getByRole('option', { name: 'Narrator' }));
    fireEvent.change(composer, { target: { value: 'The sun rises.' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({ kind: 'narration', text: 'The sun rises.' }));
  });

  it('alternates the footer speaker after a successful dialogue and preserves explicit choice until submission', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: '@' } });
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Choose speaker' })).getByRole('option', { name: 'Mara' }));
    fireEvent.change(composer, { target: { value: 'My turn.' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({ kind: 'dialogue', speaker: 'Mara', text: 'My turn.' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Current speaker Ivo' })).not.toBeNull());
  });

  it('supports keyboard navigation and Escape in the footer block menu', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);
    const trigger = screen.getByRole('button', { name: 'Add block' });
    fireEvent.click(trigger);
    const first = screen.getByRole('menuitem', { name: 'Dialogue' });
    expect(document.activeElement).toBe(first);
    expect(first.querySelector('svg')).not.toBeNull();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Narration' }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Add block type' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('tracks the last different speaker across source refreshes instead of using cast order', () => {
    const nia: ScriptDialogueCharacter = { name: 'Nia', letter: 'N', color: 'green', speechType: '2' };
    const preceding: ScriptConversationItem[] = [
      { kind: 'dialogue', id: 'nia-1', speaker: 'Nia', action: '', dialogue: 'Ready?', speechType: '2', rowIds: ['nia-1'] },
      { kind: 'dialogue', id: 'ivo-1', speaker: 'Ivo', action: '', dialogue: 'Yes.', speechType: '2', rowIds: ['ivo-1'] },
    ];
    const api = editor();
    const { rerender } = render(<ScriptDialogueView items={preceding} characters={[...characters, nia]} editor={api} />);
    expect(screen.getByRole('button', { name: 'Current speaker Nia' })).not.toBeNull();
    rerender(<ScriptDialogueView items={[...preceding, { ...preceding[0], id: 'nia-2', rowIds: ['nia-2'] }]} characters={[...characters, nia]} editor={api} />);
    expect(screen.getByRole('button', { name: 'Current speaker Ivo' })).not.toBeNull();
  });

  it('dismisses the footer menu on an outside pointer press and disables it while saving', () => {
    const api = editor();
    const { rerender } = render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.pointerDown(screen.getByLabelText('Write the next line'));
    expect(screen.queryByRole('menu', { name: 'Add block type' })).toBeNull();
    rerender(<ScriptDialogueView items={items} characters={characters} editor={{ ...api, busy: true }} />);
    expect((screen.getByRole('button', { name: 'Add block' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('deduplicates a rapid footer submission while row drafts are being flushed', async () => {
    let resolveInsert!: (saved: boolean) => void;
    const insert = jest.fn(() => new Promise<boolean>((resolve) => { resolveInsert = resolve; }));
    const api = editor({ insert });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    const composer = screen.getByLabelText('Write the next line');
    fireEvent.change(composer, { target: { value: 'Only once.' } });
    fireEvent.keyDown(composer, { key: 'Enter' });
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() => expect(insert).toHaveBeenCalled());
    expect(insert).toHaveBeenCalledTimes(1);
    await act(async () => resolveInsert(true));
  });

  it('flushes a populated inline draft and footer text exactly once each on a view switch', async () => {
    const api = editor();
    const ref = createRef<ScriptDialogueViewHandle>();
    render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={api} />);
    fireEvent.change(screen.getByLabelText('Write the next line'), { target: { value: 'Footer line.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add block' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Narration' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New narration below conversation' }), { target: { value: 'Inline line.' } });
    await act(async () => expect(await ref.current?.flushDraft()).toBe(true));
    expect(api.insert).toHaveBeenCalledTimes(2);
    expect(api.insert).toHaveBeenNthCalledWith(1, { kind: 'narration', text: 'Inline line.' });
    expect(api.insert).toHaveBeenNthCalledWith(2, { kind: 'dialogue', speaker: 'Ivo', text: 'Footer line.' });
  });

  it('opens the footer menu after a populated insertion finishes its blur save', async () => {
    let resolveInsert!: (saved: boolean) => void;
    const insert = jest.fn(() => new Promise<boolean>((resolve) => { resolveInsert = resolve; }));
    const api = editor({ insert });
    const user = userEvent.setup();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    await user.click(screen.getByRole('button', { name: 'Add block' }));
    await user.click(screen.getByRole('menuitem', { name: 'Narration' }));
    await user.type(screen.getByRole('textbox', { name: 'New narration below conversation' }), 'Save before opening.');
    await user.click(screen.getByRole('button', { name: 'Add block' }));
    expect(insert).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu', { name: 'Add block type' })).toBeNull();
    await act(async () => resolveInsert(true));
    expect(await screen.findByRole('menu', { name: 'Add block type' })).not.toBeNull();
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('cancels a deferred footer-menu opening with Escape without stealing focus when saving finishes', async () => {
    let resolveInsert!: (saved: boolean) => void;
    const insert = jest.fn(() => new Promise<boolean>((resolve) => { resolveInsert = resolve; }));
    const api = editor({ insert });
    const user = userEvent.setup();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    await user.click(screen.getByRole('button', { name: 'Add block' }));
    await user.click(screen.getByRole('menuitem', { name: 'Narration' }));
    await user.type(screen.getByRole('textbox', { name: 'New narration below conversation' }), 'Save first.');
    await user.click(screen.getByRole('button', { name: 'Add block' }));
    await user.keyboard('{Escape}');
    const composer = screen.getByLabelText('Write the next line');
    await user.click(composer);
    await act(async () => resolveInsert(true));
    expect(screen.queryByRole('menu', { name: 'Add block type' })).toBeNull();
    expect(document.activeElement).toBe(composer);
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
    await screen.findByRole('textbox', { name: 'New dialogue below Mara dialogue' });

    fireEvent.doubleClick(screen.getByText('Go now.'));
    const emptyInput = await screen.findByRole('textbox', { name: 'Edit Mara dialogue' });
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

    fireEvent.change(screen.getByLabelText('Edit option Stay'), {
      target: { value: 'Leave now' },
    });
    fireEvent.change(screen.getByLabelText('Destination for Stay'), {
      target: { value: 'UpperHall' },
    });
    fireEvent.keyDown(screen.getByLabelText('Destination for Stay'), { key: 'Enter' });

    await waitFor(() => expect(api.saveChoice).toHaveBeenCalledWith('line-1', {
      index: 0,
      text: 'Leave now',
      targetLabel: 'UpperHall',
      commands: '',
    }));
  });

  it('does not submit an existing option twice when blur and view flushing overlap', async () => {
    let finishSave!: (saved: boolean) => void;
    const saveChoice = jest.fn<ScriptConversationEditor['saveChoice']>(() => new Promise((resolve) => { finishSave = resolve; }));
    const ref = createRef<ScriptDialogueViewHandle>();
    render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={editor({ saveChoice })} />);
    const input = screen.getByLabelText('Edit option Stay');
    fireEvent.change(input, { target: { value: 'Wait' } });
    fireEvent.blur(input, { relatedTarget: document.body });
    let flushed!: Promise<boolean>;
    act(() => { flushed = ref.current!.flushDraft(); });
    await waitFor(() => expect(saveChoice).toHaveBeenCalled());
    expect(saveChoice).toHaveBeenCalledTimes(1);
    await act(async () => { finishSave(true); expect(await flushed).toBe(true); });
  });

  it('adds an option through a two-line draft card with an optional destination', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add option' }));
    const input = screen.getByLabelText('New option');
    const card = input.closest('[data-choice-option-card="true"]');
    expect(card).not.toBeNull();
    fireEvent.change(input, { target: { value: 'Leave' } });
    fireEvent.change(within(card as HTMLElement).getByLabelText('Destination for new option'), { target: { value: 'Dock' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.saveChoice).toHaveBeenCalledWith('line-1', {
      index: 1, text: 'Leave', targetLabel: 'Dock', commands: '',
    }));
  });

  it('opens a branch as two compact option cards and saves both together', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choice' }));

    const draft = screen.getByRole('region', { name: 'New choice row' });
    const options = draft.querySelectorAll('[data-choice-option-card="true"]');
    expect(options).toHaveLength(2);
    expect(draft.querySelector('textarea')).toBeNull();
    const first = within(draft).getByLabelText('New choice below Mara dialogue');
    expect((first as HTMLInputElement).value).toBe('Option A');
    expect(document.activeElement).toBe(first);
    expect((within(draft).getByLabelText('New choice option 2') as HTMLInputElement).value).toBe('Option B');
    expect(within(draft).getAllByPlaceholderText('What happens next')).toHaveLength(2);

    fireEvent.change(within(draft).getByLabelText('New choice option 2'), { target: { value: 'Leave' } });
    fireEvent.change(within(draft).getByLabelText('Destination for new option 2'), { target: { value: 'Dock' } });
    fireEvent.keyDown(first, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'choice', text: 'Option A', afterItemId: 'line-1',
      options: [
        { text: 'Option A', targetLabel: '', commands: '' },
        { text: 'Leave', targetLabel: 'Dock', commands: '' },
      ],
    }));
  });

  it('keeps branch cards editable after a failed save and cancels without saving on Escape', async () => {
    const api = editor({ insert: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Choice' }));
    const draft = screen.getByRole('region', { name: 'New choice row' });
    fireEvent.click(within(draft).getByRole('button', { name: 'Add option' }));
    expect(draft.querySelectorAll('[data-choice-option-card="true"]')).toHaveLength(3);
    fireEvent.change(within(draft).getByLabelText('New choice option 3'), { target: { value: 'Ask for help' } });
    fireEvent.click(within(draft).getByRole('button', { name: 'Remove new option 2' }));
    expect(draft.querySelectorAll('[data-choice-option-card="true"]')).toHaveLength(2);
    const first = within(draft).getByLabelText('New choice below Mara dialogue');
    fireEvent.keyDown(first, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(api.insert).not.toHaveBeenCalled();
    fireEvent.keyDown(first, { key: 'Enter' });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('draft is kept'));
    expect((within(draft).getByLabelText('New choice option 2') as HTMLInputElement).value).toBe('Ask for help');
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'New choice row' })).toBeNull();
    expect(api.insert).toHaveBeenCalledTimes(1);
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
    const empty = await screen.findByRole('textbox', { name: 'Edit scene' });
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

    fireEvent.click(screen.getByRole('button', { name: 'More actions for scene' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete scene' }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Convert Mara dialogue to narration' }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for narration' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Convert narration to dialogue' }));

    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('scene-1'));
    expect(convert).toHaveBeenCalledWith('line-1', 'narration');
    expect(convert).toHaveBeenCalledWith('note-1', 'dialogue', 'Ivo');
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

  it('changes the speaker from the dialogue avatar rather than opening a profile', async () => {
    const api = editor();
    const onOpenCharacter = jest.fn();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} onOpenCharacter={onOpenCharacter} />);

    fireEvent.click(screen.getByRole('button', { name: 'Switch Mara character' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Choose speaker for Mara dialogue' }), {
      target: { value: 'Ivo' },
    });

    await waitFor(() => expect(api.changeSpeaker).toHaveBeenCalledWith('line-1', 'Ivo'));
    expect(onOpenCharacter).not.toHaveBeenCalled();
  });

  it('offers profile-only characters and keeps a failed speaker selection available for retry', async () => {
    const api = editor({ changeSpeaker: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} characterProfiles={[
      { id: 'new-profile', name: 'Nia', appearance: '' },
    ]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch Mara character' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Choose speaker for Mara dialogue' }), { target: { value: 'Nia' } });
    await waitFor(() => expect(api.changeSpeaker).toHaveBeenCalledWith('line-1', 'Nia'));
    expect(screen.getByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).not.toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('Unable to change speaker');
  });

  it('edits an action from the expression button without replacing the dialogue', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Action or expression'), { target: { value: 'Looks away' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save action' }));

    await waitFor(() => expect(api.save).toHaveBeenCalledWith('line-1', {
      kind: 'dialogue', speaker: 'Mara', action: 'Looks away', text: 'Wait here.',
    }));
    expect(screen.getByRole('button', { name: 'Edit action for Mara dialogue' }).textContent).toBe('Looks away');
  });

  it('keeps a failed action draft available for retry and view-switch flushing', async () => {
    const api = editor({ save: jest.fn(async () => false) });
    const ref = createRef<ScriptDialogueViewHandle>();
    render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Action or expression'), { target: { value: 'Waves' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save action' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect((screen.getByLabelText('Action or expression') as HTMLInputElement).value).toBe('Waves');
    await act(async () => expect(await ref.current?.flushDraft()).toBe(false));
  });

  it('reflects persisted action changes after undo instead of retaining a local override', async () => {
    const api = editor();
    const { rerender } = render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Smiles' }));
    await screen.findByRole('button', { name: 'Edit action for Mara dialogue' });

    const savedItems = items.map((item): ScriptConversationItem => item.kind === 'dialogue' ? { ...item, action: 'Smiles' } : item);
    rerender(<ScriptDialogueView items={savedItems} characters={characters} editor={api} />);
    rerender(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    expect(screen.queryByRole('button', { name: 'Edit action for Mara dialogue' })).toBeNull();
  });

  it('waits for an in-flight blur save before opening actions without saving twice', async () => {
    let finishSave: (saved: boolean) => void;
    const api = editor({ save: jest.fn(() => new Promise<boolean>((resolve) => { finishSave = resolve; })) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mara dialogue' }));
    const input = screen.getByLabelText('Edit Mara dialogue');
    fireEvent.change(input, { target: { value: 'Stay close.' } });
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    expect(screen.queryByLabelText('Action or expression')).toBeNull();

    await act(async () => finishSave(true));
    await screen.findByLabelText('Action or expression');
    expect(api.save).toHaveBeenCalledTimes(1);
  });

  it('restores speaker positioning from the row menu and keeps a keyboard drag handle', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    expect(screen.getByRole('button', { name: 'Drag to reorder Mara dialogue' }).getAttribute('aria-roledescription')).toBe('sortable');
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Place speaker on right' }));
    await waitFor(() => expect(api.changeSpeakerSide).toHaveBeenCalledWith('Mara', 'right'));
  });

  it('closes row menus with Escape and restores focus to the trigger', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);
    const trigger = screen.getByRole('button', { name: 'More actions for Mara dialogue' });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Mara dialogue row menu' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the inline insert draft on failure and ignores composition Enter', async () => {
    const api = editor({ insert: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Narration' }));
    const input = screen.getByLabelText('New narration below Mara dialogue');
    fireEvent.change(input, { target: { value: 'The rain stopped' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(api.insert).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({ kind: 'narration', text: 'The rain stopped', afterItemId: 'line-1' }));
    expect((screen.getByLabelText('New narration below Mara dialogue') as HTMLTextAreaElement).value).toBe('The rain stopped');
  });

  it('does not block a view switch just because an empty insert panel is open', async () => {
    const api = editor();
    const ref = createRef<ScriptDialogueViewHandle>();
    render(<ScriptDialogueView ref={ref} items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    await act(async () => expect(await ref.current?.flushDraft()).toBe(true));
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('saves an action draft before undo and blocks undo if saving fails', async () => {
    const api = editor({ save: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Action or expression'), { target: { value: 'Looks away' } });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('line-1', {
      kind: 'dialogue', speaker: 'Mara', action: 'Looks away', text: 'Wait here.',
    }));
    expect(api.undo).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Action or expression') as HTMLInputElement).value).toBe('Looks away');
  });

  it('keeps a rejected dialogue draft when attempting to change the speaker', async () => {
    const api = editor({ save: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Edit Mara dialogue'), { target: { value: 'Stay close.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch Mara character' }));
    await waitFor(() => expect(api.save).toHaveBeenCalled());
    expect(screen.queryByRole('combobox', { name: 'Choose speaker for Mara dialogue' })).toBeNull();
    expect((screen.getByLabelText('Edit Mara dialogue') as HTMLTextAreaElement).value).toBe('Stay close.');
  });

  it('saves a pending action before opening the dialogue editor and preserves it on save failure', async () => {
    const api = editor({ save: jest.fn(async () => false) });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Action or expression for Mara dialogue' }));
    fireEvent.change(screen.getByLabelText('Action or expression'), { target: { value: 'Looks away' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mara dialogue' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith('line-1', {
      kind: 'dialogue', speaker: 'Mara', action: 'Looks away', text: 'Wait here.',
    }));
    expect(screen.queryByRole('textbox', { name: 'Edit Mara dialogue' })).toBeNull();
    expect((screen.getByLabelText('Action or expression') as HTMLInputElement).value).toBe('Looks away');
  });

  it('disables row operations while the production editor is busy', () => {
    const api = editor({ busy: true });
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    for (const label of ['Drag to reorder Mara dialogue', 'Switch Mara character', 'Action or expression for Mara dialogue', 'More actions for Mara dialogue', 'Insert below Mara dialogue']) {
      expect((screen.getByRole('button', { name: label }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('offers movement alternatives in the row menu and undo/redo actions', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    expect(screen.queryByRole('menuitem', { name: 'Move Mara dialogue down' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move Mara dialogue down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(api.move).toHaveBeenCalledWith('line-1', 1));
    expect(api.undo).toHaveBeenCalledTimes(1);
    expect(api.redo).toHaveBeenCalledTimes(1);
  });

  it('inserts below the selected row without moving to the bottom composer', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);

    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    fireEvent.change(screen.getByLabelText('New dialogue below Mara dialogue'), {
      target: { value: 'Right after this.' },
    });
    fireEvent.keyDown(screen.getByLabelText('New dialogue below Mara dialogue'), { key: 'Enter' });

    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'dialogue',
      speaker: 'Mara',
      text: 'Right after this.',
      afterItemId: 'line-1',
    }));
    expect((screen.getByLabelText('Write the next line') as HTMLTextAreaElement).value).toBe('');
  });

  it('shows the four block types with icons in the inline add menu', () => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    const menu = screen.getByRole('menu', { name: 'Insert below Mara dialogue' });
    for (const name of ['Dialogue', 'Narration', 'Choice', 'Scene']) {
      expect(within(menu).getByRole('menuitem', { name }).querySelector('svg')).not.toBeNull();
    }
  });

  it.each(['Dialogue', 'Narration', 'Choice', 'Scene'])('opens %s as an editable row directly after the anchor, not a floating form', (name) => {
    render(<ScriptDialogueView items={items} characters={characters} editor={editor()} />);
    const anchor = screen.getByRole('button', { name: 'Edit Mara dialogue' }).closest('section');
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name }));
    const input = screen.getByRole('textbox', { name: `New ${name.toLowerCase()} below Mara dialogue` });
    expect(input.closest('section')).toBe(anchor?.nextElementSibling);
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('dialog', { name: 'Insert below Mara dialogue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Insert here' })).toBeNull();
  });

  it('saves a populated inline insertion when focus leaves the new row', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const input = screen.getByRole('textbox', { name: 'New dialogue below Mara dialogue' });
    fireEvent.change(input, { target: { value: 'Stay close.' } });
    fireEvent.blur(input, { relatedTarget: screen.getByRole('button', { name: 'Undo' }) });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'dialogue', speaker: 'Mara', text: 'Stay close.', afterItemId: 'line-1',
    }));
  });

  it('cancels an inline insertion with Escape without persisting it', () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const input = screen.getByRole('textbox', { name: 'New dialogue below Mara dialogue' });
    fireEvent.change(input, { target: { value: 'Not saved.' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'New dialogue below Mara dialogue' })).toBeNull();
    expect(api.insert).not.toHaveBeenCalled();
  });

  it('changes the inline draft speaker without saving until editing is finished', async () => {
    const api = editor();
    render(<ScriptDialogueView items={items} characters={characters} editor={api} />);
    fireEvent.click(screen.getByRole('button', { name: 'Insert below Mara dialogue' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dialogue' }));
    const input = screen.getByRole('textbox', { name: 'New dialogue below Mara dialogue' });
    fireEvent.change(input, { target: { value: 'I will go.' } });
    const avatar = screen.getByRole('button', { name: 'Change speaker for new dialogue' });
    fireEvent.blur(input, { relatedTarget: avatar });
    fireEvent.click(avatar);
    fireEvent.change(screen.getByRole('combobox', { name: 'Speaker for new dialogue' }), { target: { value: 'Ivo' } });
    expect(api.insert).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.insert).toHaveBeenCalledWith({
      kind: 'dialogue', speaker: 'Ivo', text: 'I will go.', afterItemId: 'line-1',
    }));
  });
});
