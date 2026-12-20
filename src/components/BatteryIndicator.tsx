import { useContext, useState, type ReactNode } from 'react';
import { BatterySettings, batteryStorageKey, loadBatterySettings, useBatteryReading } from '../lib/battery';

export function BatteryProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(loadBatterySettings);
  const update = (next: typeof preferences) => {
    setPreferences(next);
    try {
      localStorage.setItem(batteryStorageKey, JSON.stringify(next));
    } catch {
      // Keep the change for this session if local storage is unavailable.
    }
  };
  return <BatterySettings.Provider value={{ preferences, update }}>{children}</BatterySettings.Provider>;
}

export function BatteryIndicator() {
  const settings = useContext(BatterySettings);
  const reading = useBatteryReading();
  if (!settings?.preferences.enabled || !reading) return null;
  const { percent, charging } = reading;
  if (percent < 0 || percent >= settings.preferences.threshold) return null;

  const label = `Battery ${percent}%${charging ? ', charging' : ''}`;
  return (
    <span className="battery-indicator" role="img" aria-label={label} title={label}
      data-state={charging ? 'charging' : percent <= 20 ? 'low' : 'normal'}>
      <svg width="25" height="14" viewBox="0 0 25 14" fill="currentColor" aria-hidden="true">
        <rect x="0.75" y="1" width="21" height="12" rx="3" stroke="currentColor" strokeWidth="1.5" fill="none" />
        <rect x="23" y="5" width="2" height="4" rx="1" />
        {charging
          ? <path d="M12.5 2 6.8 8h3.7l-.7 4L16 5.9h-4Z" />
          : <rect x="3" y="3.25" width={Math.max(1, 16.5 * percent / 100)} height="7.5" rx="0.8" />}
      </svg>
      {percent}%
    </span>
  );
}
