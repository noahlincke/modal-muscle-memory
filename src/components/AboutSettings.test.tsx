import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AboutSettings } from './AboutSettings';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('credits the CC BY piano with its author, license, source and changes', () => {
  render(<AboutSettings accounts={false} />);
  const credit = screen.getByText(/Salamander Grand Piano V3 by Alexander Holm/);
  expect(credit).toHaveTextContent('CC BY 3.0');
  expect(credit).toHaveTextContent('Trimmed, normalized');
  expect(credit).toHaveTextContent('creativecommons.org/licenses/by/3.0');
});

it('describes storage for the build being used', () => {
  const { rerender } = render(<AboutSettings accounts={false} />);
  expect(screen.getByText(/no accounts, ads or tracking/)).toBeInTheDocument();
  rerender(<AboutSettings accounts />);
  expect(screen.getByText(/also sync to your account/)).toBeInTheDocument();
  expect(screen.queryByText(/no accounts/)).toBeNull();
});

it('loads the bundled notices when opened and lets a failed load be retried', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ ok: true, text: () => Promise.resolve('MIT License text') });
  vi.stubGlobal('fetch', fetch);
  render(<AboutSettings accounts={false} />);
  const details = screen.getByText('Open source licenses').closest('details')!;
  details.open = true; // The browser fires toggle itself.
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  fireEvent(details, new Event('toggle'));
  expect(await screen.findByText('MIT License text')).toBeInTheDocument();
});
