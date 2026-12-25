import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBirds } from '../lib/useBirds';
import { SkinPicker } from './SkinPicker';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.webkit;
  localStorage.clear();
});

function playFor(practice: () => void, ms: number) {
  let now = Math.round(performance.now());
  const end = now + ms;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  act(() => {
    practice();
    while (now < end) {
      now = Math.min(end, now + 1000);
      practice();
    }
  });
}

it('unlocks each bird at exactly 20 minutes of additional playing and remembers the choice', () => {
  const { result, unmount } = renderHook(useBirds);
  const { choose, practice } = result.current;
  playFor(practice, 1_199_999);
  act(() => choose(1));
  expect(result.current).toMatchObject({ seconds: 1199, bird: 0 });
  unmount();

  const resumed = renderHook(useBirds);
  const birds = resumed.result;
  playFor(birds.current.practice, 1);
  act(() => birds.current.choose(1));
  expect(birds.current).toMatchObject({ seconds: 1200, bird: 1 });
  playFor(birds.current.practice, 1_199_999);
  act(() => birds.current.choose(2));
  expect(birds.current).toMatchObject({ seconds: 2399, bird: 1 });
  playFor(birds.current.practice, 1);
  act(() => birds.current.choose(2));
  expect(birds.current).toMatchObject({ seconds: 2400, bird: 2 });
  resumed.unmount();
  expect(renderHook(useBirds).result.current).toMatchObject({ seconds: 2400, bird: 2 });
});

it('counts simultaneous notes once and skips idle, hidden and interrupted intervals', () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const { result } = renderHook(useBirds);
  const { practice } = result.current;
  act(() => {
    practice();
    now += 1000;
    practice();
    practice();
    now += 60_000;
    practice();
    window.dispatchEvent(new Event('blur'));
    now += 2000;
    practice();
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    now += 1000;
    practice();
    now += 1000;
    practice();
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    now += 2000;
    practice();
    now += 1000;
    practice();
  });
  expect(result.current.seconds).toBe(2);
  expect(result.current.practice).toBe(practice);
});

it('keeps working in memory when local storage is unavailable', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('Blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Blocked'); });
  const { result } = renderHook(useBirds);
  playFor(result.current.practice, 1_200_000);
  act(() => result.current.choose(1));
  expect(result.current.bird).toBe(1);
});

function Collection() {
  return <SkinPicker birds={useBirds()} />;
}

it('previews locked birds on the web without applying them, even with a bad saved choice', () => {
  localStorage.setItem('modal-muscle-memory-birds', JSON.stringify({ bird: 2, ms: 90_000 }));
  render(<Collection />);
  expect(screen.getByRole('progressbar', { name: /Finch/ })).toHaveAttribute('value', '90');
  expect(screen.getByText('Play 18 min 30 sec to unlock Finch')).toBeInTheDocument();
  const preview = screen.getByRole('button', { name: /Preview Swallow/ });
  fireEvent.click(preview);
  expect(screen.getByRole('img', { name: 'Swallow icon preview' })).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: /Swallow/ })).toHaveAttribute('max', '2400');
  expect(screen.getByRole('button', { name: 'Crane' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText(/Home Screen/)).toBeNull();
  fireEvent.click(preview);
  expect(screen.queryByRole('img')).toBeNull();
});

it('uses unlocked themes on the web without any native bridge', () => {
  localStorage.setItem('modal-muscle-memory-birds', JSON.stringify({ bird: 0, ms: 1_200_000 }));
  render(<Collection />);
  const finch = screen.getByRole('button', { name: 'Finch' });
  fireEvent.click(finch);
  expect(finch).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Play 20 min to unlock Swallow')).toBeInTheDocument();
  expect(screen.queryByText(/Home Screen/)).toBeNull();
});

it('changes the iOS icon only by explicit request and can retry and restore the primary icon', async () => {
  localStorage.setItem('modal-muscle-memory-birds', JSON.stringify({ bird: 0, ms: 2_400_000 }));
  const postMessage = vi.fn()
    .mockResolvedValueOnce('Crane')
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce('Swallow')
    .mockResolvedValueOnce('Crane');
  window.webkit = { messageHandlers: { mmmAppIcon: { postMessage } } };
  render(<Collection />);
  await screen.findByText('Crane is on your Home Screen');
  fireEvent.click(screen.getByRole('button', { name: 'Swallow' }));
  expect(postMessage.mock.calls).toEqual([['current']]);
  const apply = screen.getByRole('button', { name: 'Use Swallow on Home Screen' });
  fireEvent.click(apply);
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Swallow' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(apply);
  await screen.findByText('Swallow is on your Home Screen');
  fireEvent.click(screen.getByRole('button', { name: 'Crane' }));
  fireEvent.click(screen.getByRole('button', { name: 'Use Crane on Home Screen' }));
  await screen.findByText('Crane is on your Home Screen');
  expect(postMessage.mock.calls).toEqual([['current'], ['Swallow'], ['Swallow'], ['Crane']]);
});
