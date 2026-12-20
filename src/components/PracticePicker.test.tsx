import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { PracticePicker } from './PracticePicker';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
});

afterEach(cleanup);

function openPicker() {
  const save = vi.fn();
  const close = vi.fn();
  render(
    <PracticePicker
      title="Keys"
      noun="key"
      items={['G', 'C', 'F'].map(id => ({ id, label: id }))}
      selected={['F', 'G']}
      current="G"
      onSave={save}
      onClose={close}
    />,
  );
  return { save, close };
}

it('keeps clearing temporary and cancels without changing practice', () => {
  const { save, close } = openPicker();
  fireEvent.click(screen.getByText('Deselect all'));
  expect(screen.getByText('Done')).toBeDisabled();
  fireEvent.click(screen.getByText('Cancel'));
  expect(close).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});

it('commits checkbox edits in display order and skips unchecked keys', () => {
  const { save } = openPicker();
  fireEvent.click(screen.getByText('Select all'));
  fireEvent.click(screen.getByRole('checkbox', { name: 'C' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next key' }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ selected: ['G', 'F'], jumpTo: 'F' }));
});

it('supports a one-tap jump that includes a previously unchecked item', () => {
  const { save } = openPicker();
  fireEvent.click(screen.getByText('Deselect all'));
  fireEvent.click(screen.getByRole('button', { name: 'Practice C now' }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ selected: ['C'], jumpTo: 'C' }));
});
