/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ScriptCharacterPicker } from './ScriptCharacterPicker';

const characters = [
  { id: 'mara', name: 'Mara', appearance: 'A weathered red coat' },
  {
    id: 'ivo',
    name: 'Ivo',
    appearance: 'Round glasses',
    reference: { path: 'private/ivo.png', mimeType: 'image/png' as const },
  },
];

describe('ScriptCharacterPicker', () => {
  it('opens the cast pencil editor outside the scrolling cast container', () => {
    render(<div data-testid="scrolling-cast" style={{ overflowX: 'auto', height: 66 }}>
      <ScriptCharacterPicker characters={characters} variant="strip" onSelect={jest.fn()}
        onChangeProfile={jest.fn()} onGenerateReference={jest.fn()} onUploadReference={jest.fn()} />
    </div>);

    fireEvent.click(screen.getByRole('button', { name: 'Edit profile for Mara' }));

    const dialog = screen.getByRole('dialog', { name: 'Mara profile' });
    expect(screen.getByTestId('scrolling-cast').contains(dialog)).toBe(false);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(within(dialog).getByLabelText('Upload portrait')).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Generate portrait for Mara' })).not.toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('focuses the pencil editor, traps Tab, and restores the pencil focus on Escape', () => {
    render(<ScriptCharacterPicker characters={characters} variant="strip" onSelect={jest.fn()}
      onChangeProfile={jest.fn()} onGenerateReference={jest.fn()} />);
    const pencil = screen.getByRole('button', { name: 'Edit profile for Mara' });
    pencil.focus();
    fireEvent.click(pencil);
    const dialog = screen.getByRole('dialog', { name: 'Mara profile' });
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Name'));

    const close = within(dialog).getByRole('button', { name: 'Close character profile' });
    const generate = within(dialog).getByRole('button', { name: 'Generate portrait for Mara' });
    generate.focus();
    fireEvent.keyDown(generate, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(generate);

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Mara profile' })).toBeNull();
    expect(document.activeElement).toBe(pencil);
  });

  it('saves from the pencil modal and closes on Cancel or the backdrop without opening a cast menu', () => {
    const onChangeProfile = jest.fn();
    render(<ScriptCharacterPicker characters={characters} variant="strip" onSelect={jest.fn()}
      onChangeProfile={onChangeProfile} onGenerateReference={jest.fn()} />);
    const pencil = screen.getByRole('button', { name: 'Edit profile for Mara' });
    fireEvent.click(pencil);
    fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: 'A blue field coat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(onChangeProfile).toHaveBeenCalledWith(expect.objectContaining({ id: 'mara', appearance: 'A blue field coat' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(pencil);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(pencil);
    fireEvent.mouseDown(screen.getByRole('dialog', { name: 'Mara profile' }).parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps character avatars unchanged when cast order changes', () => {
    const onSelect = jest.fn();
    const { rerender } = render(<ScriptCharacterPicker characters={characters} onSelect={onSelect} variant="strip" />);
    const avatar = () => screen.getByRole('button', { name: 'Cast character Mara' })
      .querySelector('[data-script-pixel-avatar="true"]');
    expect(avatar()).not.toBeNull();
    const original = avatar()?.outerHTML;
    rerender(<ScriptCharacterPicker characters={[...characters].reverse()} onSelect={onSelect} variant="strip" />);
    expect(avatar()?.outerHTML).toBe(original);
  });

  it('creates a portrait automatically by default and offers explicit upload and generation', async () => {
    const onCreateCharacter = jest.fn().mockResolvedValue(undefined);
    render(<ScriptCharacterPicker characters={[]} onSelect={jest.fn()}
      onChangeProfile={jest.fn()} {...{ onCreateCharacter }} variant="strip" />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose character' }));
    const dialog = screen.getByRole('dialog', { name: 'Add character' });
    expect(within(dialog).getByLabelText('Upload portrait')).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Generate portrait' })).not.toBeNull();
    expect((within(dialog).getByLabelText('Generate portrait automatically') as HTMLInputElement).checked).toBe(true);
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Sol' } });
    fireEvent.change(within(dialog).getByLabelText('Appearance notes'), { target: { value: 'A fisher in a yellow hat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(onCreateCharacter).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Sol', appearance: 'A fisher in a yellow hat' }),
      { generate: true, file: undefined },
    ));
  });

  it('uses the uploaded portrait instead of generating and preserves the dialog after a failure', async () => {
    const onCreateCharacter = jest.fn().mockRejectedValue(new Error('Upload failed. Try again.'));
    render(<ScriptCharacterPicker characters={[]} onSelect={jest.fn()}
      onChangeProfile={jest.fn()} {...{ onCreateCharacter }} variant="strip" />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose character' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sol' } });
    const file = new File(['portrait'], 'sol.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Upload portrait'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Upload failed'));
    expect(onCreateCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: 'Sol' }), { generate: false, file });
    expect(screen.getByRole('dialog', { name: 'Add character' })).not.toBeNull();
  });

  it('renders the complete cast as a strip and opens the demo character modal from its add control', () => {
    const onSelect = jest.fn();
    const onChangeProfile = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={onSelect}
      onChangeProfile={onChangeProfile}
      variant="strip"
      triggerLabel="Add or select character"
    />);

    expect(screen.getByRole('button', { name: 'Cast character Mara' })
      .querySelector('[data-script-pixel-avatar="true"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Cast character Ivo' })
      .querySelector('[data-script-pixel-avatar="true"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cast character Ivo' }));
    expect(onSelect).toHaveBeenCalledWith('Ivo');
    fireEvent.click(screen.getByRole('button', { name: 'Add or select character' }));
    expect(screen.getByRole('dialog', { name: 'Add character' })).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Create' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Choose from Library' })).not.toBeNull();
  });

  it('starts with one avatar appearance selected and saves the demo look controls', () => {
    const onChangeProfile = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={onChangeProfile}
      variant="strip"
      triggerLabel="Add or select character"
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Add or select character' }));
    const dialog = screen.getByRole('dialog', { name: 'Add character' });
    expect(within(dialog).getAllByRole('button', { name: /Appearance / })
      .filter((button) => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: 'Position Auto' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Sol' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hair 2' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clothing 3' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Position Right' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));

    expect(onChangeProfile).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Sol',
      avatarPreset: expect.any(String),
      hairColor: '#26202b',
      clothingColor: '#15803d',
      staging: 'right',
    }));
  });

  it('selects characters and Narrator with the keyboard', () => {
    const onSelect = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      allowNarrator
      onSelect={onSelect}
      onChangeProfile={jest.fn()}
      onGenerateReference={jest.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Choose character' }));
    const narrator = screen.getByRole('option', { name: 'Narrator' });
    fireEvent.focus(narrator);
    fireEvent.keyDown(narrator, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('option', { name: 'Mara' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith('Mara');

    fireEvent.click(screen.getByRole('button', { name: 'Choose character' }));
    fireEvent.click(screen.getByRole('option', { name: 'Narrator' }));
    expect(onSelect).toHaveBeenLastCalledWith('Narrator');
  });

  it('selects the option that actually has keyboard focus', () => {
    const onSelect = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={onSelect}
      onChangeProfile={jest.fn()}
      onGenerateReference={jest.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Choose character' }));
    const ivo = screen.getByRole('option', { name: 'Ivo' });
    fireEvent.focus(ivo);
    fireEvent.keyDown(ivo, { key: 'Enter' });

    expect(onSelect).toHaveBeenCalledWith('Ivo');
  });

  it('creates a character and edits an existing appearance in the attached panel', () => {
    const onChangeProfile = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={onChangeProfile}
      onGenerateReference={jest.fn()}
      openByDefault
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Add character' }));
    const createPanel = screen.getByRole('dialog', { name: 'New character profile' });
    fireEvent.change(within(createPanel).getByLabelText('Name'), { target: { value: 'Sol' } });
    fireEvent.change(within(createPanel).getByLabelText('Appearance'), { target: { value: 'Silver braid' } });
    fireEvent.click(within(createPanel).getByRole('button', { name: 'Save profile' }));
    expect(onChangeProfile).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Sol', appearance: 'Silver braid',
    }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit profile' })[0]);
    const editPanel = screen.getByRole('dialog', { name: 'Mara profile' });
    fireEvent.change(within(editPanel).getByLabelText('Appearance'), { target: { value: 'Green field coat' } });
    fireEvent.click(within(editPanel).getByRole('button', { name: 'Save profile' }));
    expect(onChangeProfile).toHaveBeenLastCalledWith({
      id: 'mara', name: 'Mara', appearance: 'Green field coat', reference: undefined,
    });
  });

  it('shows the authenticated reference image and runs portrait generation', () => {
    const onGenerateReference = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Ivo"
      onSelect={jest.fn()}
      onChangeProfile={jest.fn()}
      onGenerateReference={onGenerateReference}
      storyboardId="board-1"
      revision={7}
      openByDefault
    />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit profile' })[1]);
    expect(screen.getAllByRole('img', { name: 'Ivo reference' })[1].getAttribute('src')).toBe(
      '/api/storyboards/board-1/export?characterId=ivo&revision=7',
    );
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ivo updated' } });
    fireEvent.change(screen.getByLabelText('Appearance'), { target: { value: 'Long silver hair' } });
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate portrait for Ivo' }));
    expect(onGenerateReference).toHaveBeenCalledWith('ivo', {
      id: 'ivo', name: 'Ivo updated', appearance: 'Long silver hair', reference: undefined,
    });
  });

  it('announces busy and failed portrait generation', () => {
    const { rerender } = render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={jest.fn()}
      onGenerateReference={jest.fn()}
      busyKey="mara"
      openByDefault
    />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit profile' })[0]);
    expect(screen.getByRole('button', { name: 'Generating portrait for Mara' }).hasAttribute('disabled')).toBe(true);

    rerender(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={jest.fn()}
      onGenerateReference={jest.fn()}
      generationError="Portrait generation failed. Try again."
      openByDefault
    />);
    expect(screen.getByRole('alert').textContent).toContain('Portrait generation failed. Try again.');
  });

  it('passes a selected portrait file to the authenticated upload callback', () => {
    const onUploadReference = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={jest.fn()}
      onUploadReference={onUploadReference}
      openByDefault
    />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit profile' })[0]);
    const file = new File(['portrait'], 'mara.webp', { type: 'image/webp' });
    fireEvent.change(screen.getByLabelText('Upload portrait'), { target: { files: [file] } });

    expect(onUploadReference).toHaveBeenCalledWith('mara', file, expect.objectContaining({
      id: 'mara', name: 'Mara', appearance: 'A weathered red coat',
    }));
  });

  it('disables portrait upload while busy and announces upload errors', () => {
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={jest.fn()}
      onChangeProfile={jest.fn()}
      onUploadReference={jest.fn()}
      busyKey="reference-upload:mara"
      uploadError="Portrait upload failed. The previous portrait was preserved."
      openByDefault
    />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit profile' })[0]);
    expect(screen.getByLabelText('Upload portrait').hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('previous portrait was preserved');
  });
});
