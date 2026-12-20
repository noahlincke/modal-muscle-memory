import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App';
import { batteryStorageKey } from '../lib/battery';
import { BatteryIndicator, BatteryProvider } from './BatteryIndicator';

vi.mock('./NotationStrip', () => ({ NotationStrip: () => null }));
vi.mock('../lib/audio/audioUnlock', () => ({ setupAudioUnlock: () => {}, unlockAudio: () => {} }));

afterEach(() => {
  cleanup();
  delete window.mmmBattery;
  localStorage.clear();
});

function report(percent: number, charging = false) {
  act(() => {
    window.mmmBattery = { percent, charging };
    window.dispatchEvent(new Event('mmm-battery'));
  });
}

it('shows live readings strictly below 50% and hides unknown levels', () => {
  window.mmmBattery = null;
  render(<BatteryProvider><BatteryIndicator /></BatteryProvider>);
  expect(screen.queryByRole('img')).toBeNull();
  report(50);
  expect(screen.queryByRole('img')).toBeNull();
  report(49);
  expect(screen.getByRole('img', { name: 'Battery 49%' })).toHaveAttribute('data-state', 'normal');
  report(1);
  expect(screen.getByRole('img', { name: 'Battery 1%' })).toHaveAttribute('data-state', 'low');
  report(1, true);
  expect(screen.getByRole('img', { name: 'Battery 1%, charging' })).toHaveAttribute('data-state', 'charging');
  report(51, true);
  expect(screen.queryByRole('img')).toBeNull();
  report(-1);
  expect(screen.queryByRole('img')).toBeNull();
});

function openDisplay() {
  fireEvent.click(screen.getByRole('button', { name: 'Practice settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Display preferences' }));
}

it('saves the chosen threshold even when the indicator is disabled and the app reopens', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  localStorage.setItem(batteryStorageKey, 'bad JSON');
  report(32);
  const app = <BatteryProvider><App /></BatteryProvider>;
  const initial = render(app);
  expect(screen.getByLabelText('Battery 32%')).toBeInTheDocument();
  openDisplay();
  const slider = screen.getByRole('slider', { name: 'Battery threshold' });
  expect(slider).toHaveValue('50');
  fireEvent.change(slider, { target: { value: '25' } });
  expect(screen.queryByLabelText('Battery 32%')).toBeNull();
  fireEvent.click(screen.getByLabelText('Show low battery'));
  initial.unmount();
  report(10);
  render(app);
  expect(screen.queryByLabelText('Battery 10%')).toBeNull();
  openDisplay();
  fireEvent.click(screen.getByLabelText('Show low battery'));
  expect(screen.getByRole('slider', { name: 'Battery threshold' })).toHaveValue('25');
  fireEvent.click(screen.getByLabelText('Close settings'));
  expect(screen.getByLabelText('Battery 10%')).toBeInTheDocument();
});

it('omits battery controls in the browser', () => {
  localStorage.setItem('modal-muscle-memory-walkthrough-seen', 'done');
  render(<App />);
  openDisplay();
  expect(screen.queryByText('Show low battery')).toBeNull();
});
