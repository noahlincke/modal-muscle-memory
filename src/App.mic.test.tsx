import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';

vi.mock('./lib/auth/supabaseClient', () => ({ getSupabaseClient: () => null }));
vi.mock('./components/NotationStrip', () => ({ NotationStrip: () => null }));
vi.mock('./lib/audio/audioUnlock', () => ({ setupAudioUnlock: () => {}, unlockAudio: () => {} }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

it('asks for the microphone again on every tap after a denial', async () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  const getUserMedia = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.stubGlobal('AudioContext', class {});
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Practice settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Input preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mic' }));
  expect(getUserMedia).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Enable microphone' }));
  expect(await screen.findByText(/Microphone permission is blocked/)).toBeInTheDocument();
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Enable microphone' }));
  await vi.waitFor(() => expect(getUserMedia).toHaveBeenCalledTimes(2));
});
