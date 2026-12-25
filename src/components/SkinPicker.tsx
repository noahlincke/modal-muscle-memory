import { useEffect, useState } from 'react';
import { birdSkins, type useBirds } from '../lib/useBirds';
import Crane from '../../ipad/Sources/Birds.xcassets/Crane.appiconset/Crane.png';
import Finch from '../../ipad/Sources/Birds.xcassets/Finch.appiconset/Finch.png';
import Swallow from '../../ipad/Sources/Birds.xcassets/Swallow.appiconset/Swallow.png';
import './SkinPicker.css';

const icons = { Crane, Finch, Swallow };
type Bird = keyof typeof icons;

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        mmmAppIcon?: { postMessage(request: 'current' | Bird): Promise<Bird | undefined> };
      };
    };
  }
}

function HomeScreenIcon({ name }: { name: Bird | null }) {
  const [current, setCurrent] = useState<Bird>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Bird>();

  useEffect(() => {
    let alive = true;
    window.webkit?.messageHandlers?.mmmAppIcon?.postMessage('current')
      .then(icon => { if (alive) setCurrent(icon); })
      .catch(() => { /* In-app themes still work without iOS icon support. */ });
    return () => { alive = false; };
  }, []);

  async function apply() {
    if (!name) return;
    setFailed(undefined);
    setBusy(true);
    try {
      setCurrent(await window.webkit?.messageHandlers?.mmmAppIcon?.postMessage(name));
    } catch {
      setFailed(name);
    } finally {
      setBusy(false);
    }
  }

  if (!current || !name) return null;
  if (current === name) return <span role="status">{name} is on your Home Screen</span>;
  return (
    <>
      <button type="button" className="skin-apply" onClick={apply} disabled={busy}>
        {busy ? 'Changing icon…' : `Use ${name} on Home Screen`}
      </button>
      {failed === name && <span role="alert">Couldn’t change the icon. Try again.</span>}
    </>
  );
}

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (!minutes) return `${rest} sec`;
  return rest ? `${minutes} min ${rest} sec` : `${minutes} min`;
}

export function SkinPicker({ birds }: { birds: ReturnType<typeof useBirds> }) {
  const { bird, choose, seconds } = birds;
  const [preview, setPreview] = useState<number | null>(null);
  const previewing = preview !== null && seconds < birdSkins[preview].unlockAt;
  const goal = previewing ? birdSkins[preview] : birdSkins.find(skin => seconds < skin.unlockAt);

  return (
    <div className="skin-picker" role="group" aria-label="Bird themes">
      <div className="skin-options">
        {birdSkins.map(({ name, unlockAt }, index) => {
          const locked = seconds < unlockAt;
          return (
            <button
              type="button"
              key={name}
              aria-label={locked ? `Preview ${name}, unlocks at ${unlockAt / 60} minutes of play` : name}
              aria-pressed={locked ? undefined : index === bird}
              aria-expanded={locked ? index === preview : undefined}
              onClick={() => {
                setPreview(locked && index !== preview ? index : null);
                if (!locked) choose(index);
              }}
            >
              <span>
                <img src={icons[name]} loading="lazy" alt="" />
                {locked && (
                  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="3" y="7" width="10" height="7" rx="2" />
                    <path d="M5 7V5a3 3 0 0 1 6 0v2" />
                  </svg>
                )}
              </span>
              {name}
            </button>
          );
        })}
      </div>
      {goal ? (
        <div className="skin-goal">
          {previewing && <img src={icons[goal.name]} alt={`${goal.name} icon preview`} />}
          <div>
            Play {duration(goal.unlockAt - seconds)} to unlock {goal.name}
            <progress value={seconds} max={goal.unlockAt} aria-label={`Play time toward ${goal.name}`}
              aria-valuetext={`${duration(seconds)} of ${duration(goal.unlockAt)}`} />
          </div>
        </div>
      ) : <span>All three birds unlocked</span>}
      <HomeScreenIcon name={previewing ? null : birdSkins[bird].name} />
    </div>
  );
}
