/** @jest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AddColumnModal } from '@/components/libraries/components/AddColumnModal';

jest.mock('next/navigation', () => ({ useParams: () => ({}) }));
jest.mock('@/lib/SupabaseContext', () => ({ useSupabase: () => ({}) }));
jest.mock('antd', () => {
  const React = jest.requireActual('react');
  const Input = React.forwardRef(function MockInput(props: object, ref: unknown) {
    return React.createElement('input', { ...props, ref });
  });
  Input.TextArea = function MockTextArea({ showCount: _showCount, autoSize: _autoSize, ...props }: { showCount?: unknown; autoSize?: unknown }) {
    return React.createElement('textarea', props);
  };
  return {
    Input,
    Select: () => null,
  };
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('closes on the first outside mousedown without waiting for a timer', () => {
  const onClose = jest.fn();
  render(<AddColumnModal open onClose={onClose} onSubmit={jest.fn()} />);

  fireEvent.mouseDown(screen.getByRole('dialog', { name: 'Add Column' }));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.mouseDown(document.body);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('keeps dirty input and requests confirmation on the first outside mousedown', () => {
  const onClose = jest.fn();
  render(<AddColumnModal open onClose={onClose} onSubmit={jest.fn()} />);
  fireEvent.change(screen.getByLabelText(/Header name/), { target: { value: 'New field' } });

  fireEvent.mouseDown(document.body);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByText('Are you sure you want to discard the changes?')).not.toBeNull();
});
