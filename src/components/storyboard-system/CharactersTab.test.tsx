/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { CharactersTab } from './CharactersTab';

const content = {
  version: 1 as const,
  name: 'Door scene',
  directorNotes: '',
  source: null,
  dialogue: [],
  characters: [{ id: 'visitor', name: 'Visitor', appearance: 'Blue raincoat' }],
  shots: [],
};

describe('CharactersTab', () => {
  it('wires portrait file selection through the shared character picker', () => {
    const onUpload = jest.fn();
    render(<CharactersTab
      content={content}
      onChange={jest.fn()}
      onGenerate={jest.fn()}
      onGenerateMissing={jest.fn()}
      onUpload={onUpload}
      busyKey=""
      storyboardId="22222222-2222-4222-8222-222222222222"
      revision={2}
      generationError=""
      uploadError=""
      onContinue={jest.fn()}
    />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
    const file = new File(['portrait'], 'visitor.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Upload portrait'), { target: { files: [file] } });

    expect(onUpload).toHaveBeenCalledWith('visitor', file);
  });
});
