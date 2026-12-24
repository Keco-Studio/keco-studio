/** @jest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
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
  it('renders the complete cast as a strip and opens the shared picker from its add control', () => {
    const onSelect = jest.fn();
    render(<ScriptCharacterPicker
      characters={characters}
      selectedName="Mara"
      onSelect={onSelect}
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
    expect(screen.getByRole('listbox', { name: 'Characters' })).not.toBeNull();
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
    narrator.focus();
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
    ivo.focus();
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
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate portrait for Ivo' }));
    expect(onGenerateReference).toHaveBeenCalledWith('ivo');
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

    expect(onUploadReference).toHaveBeenCalledWith('mara', file);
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
