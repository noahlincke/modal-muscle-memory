import { useState } from 'react';
import { displayMusicText, midiToPitchClass, normalizePitchClass } from '../lib/theory/noteUtils';
import {
  CIRCLE_INTERVAL_COLORS_IN_FIFTHS_ORDER as colors,
  CIRCLE_INTERVAL_LABELS_IN_FIFTHS_ORDER as degrees,
  intervalSpellingsInFifthsOrder,
  rootsInFifthsOrderForTonic,
} from '../lib/theory/intervalRing';

interface CircleOfFifthsProps {
  currentTonic: string | null;
  currentChordRoot: string | null;
  currentChordPitchClasses: string[];
  visualizationMode: 'intervals' | 'chord_arrows';
  includedRoots?: string[];
  selectedTonic?: string | null;
  onSelectRoot?: (root: string) => void;
  onHearInterval?: (root: string) => void;
  symbol?: string;
  activeNotes?: Set<number>;
}

const intervals = ['Unison', 'Perfect fifth', 'Major second', 'Major sixth', 'Major third', 'Major seventh',
  'Tritone', 'Minor second', 'Minor sixth', 'Minor third', 'Minor seventh', 'Perfect fourth'];

function point(index: number, radius: number) {
  const angle = index * Math.PI / 6;
  return { x: 120 + radius * Math.sin(angle), y: 120 - radius * Math.cos(angle) };
}

function sector(index: number, inner: number, outer: number) {
  const xy = (i: number, r: number) => {
    const { x, y } = point(i, r);
    return x + ' ' + y;
  };
  const start = index - 0.49;
  const end = index + 0.49;
  return `M ${xy(start, outer)} A ${outer} ${outer} 0 0 1 ${xy(end, outer)}
    L ${xy(end, inner)} A ${inner} ${inner} 0 0 0 ${xy(start, inner)} Z`;
}

export function CircleOfFifths({
  currentTonic, currentChordRoot, currentChordPitchClasses, visualizationMode,
  includedRoots, selectedTonic, onSelectRoot, onHearInterval, symbol, activeNotes,
}: CircleOfFifthsProps) {
  const roots = rootsInFifthsOrderForTonic(currentTonic);
  const names = onSelectRoot ? roots : intervalSpellingsInFifthsOrder(currentTonic ?? 'C');
  const chord = new Set(currentChordPitchClasses.map(normalizePitchClass));
  const included = includedRoots && new Set(includedRoots.map(normalizePitchClass));
  const sounding = new Set(Array.from(activeNotes ?? [], midiToPitchClass).map(normalizePitchClass));
  const [heard, setHeard] = useState<{ index: number; chord?: string; key: string | null }>();
  const heardIndex = heard?.chord === symbol && heard?.key === currentTonic ? heard.index : undefined;
  const center = heardIndex !== undefined ? names[heardIndex] : symbol ?? currentTonic ?? 'C';
  const sub = heardIndex !== undefined ? intervals[heardIndex] : onSelectRoot ? 'Key center' : 'In ' + (currentTonic ?? 'C');
  const select = onSelectRoot ?? onHearInterval;
  const choose = (index: number) => {
    if (onHearInterval) setHeard({ index, chord: symbol, key: currentTonic });
    select?.(roots[index]);
  };
  return (
    <section className="circle-panel" aria-label="Circle of fifths">
      <svg viewBox="0 0 240 240" aria-hidden={!!select}>
        <circle cx="120" cy="120" r="115" className="wheel-rim" />
        {roots.map((root, i) => {
          const pc = normalizePitchClass(root);
          const isIncluded = !included || included.has(pc);
          const selected = selectedTonic && normalizePitchClass(selectedTonic) === pc;
          const primary = !!selected || (!!currentChordRoot && normalizePitchClass(currentChordRoot) === pc);
          const lit = onSelectRoot ? isIncluded : chord.has(pc);
          const active = sounding.has(pc) || i === heardIndex;
          return (
            <g key={root} className="wheel-piece" data-lit={lit} data-primary={primary} data-active={active}
              style={{ '--tone': colors[i] } as React.CSSProperties}
              onClick={select ? () => choose(i) : undefined}>
              <path d={sector(i, 57, 112)} className="wheel-tile" />
              <path d={sector(i, 106, 112)} className="wheel-hue" />
              <text {...point(i, 90)} dy="0.34em" className="wheel-note">{displayMusicText(names[i])}</text>
              <text {...point(i, 68)} dy="0.35em" className="wheel-degree">{displayMusicText(degrees[i])}</text>
              {visualizationMode === 'chord_arrows' && lit && (
                <path d="M116 74 L120 65 L124 74 Z" transform={`rotate(${30 * i} 120 120)`} fill="var(--ink)" />
              )}
              {active && <circle cx={point(i, 54).x} cy={point(i, 54).y} r="4" className="wheel-playing" />}
            </g>
          );
        })}
        <circle cx="120" cy="120" r="46" className="wheel-center" />
        <text x="120" y="120" className="wheel-symbol" style={{ fontSize: center.length > 5 ? 17 : 23 }}>
          {displayMusicText(center)}
        </text>
        <text x="120" y="137" className="wheel-caption">{displayMusicText(sub)}</text>
      </svg>
      {/* Full wedge bounds overlap. Give each note a separate button in its
          center for keyboard and assistive input, keeping the edges tappable. */}
      {select && roots.map((root, i) => {
        const { x, y } = point(i, 87);
        const add = included && !included.has(normalizePitchClass(root));
        const label = onSelectRoot ? (add ? 'Add and select' : 'Select') + ' key ' + root
          : 'Hear ' + displayMusicText(names[i]) + ' · ' + intervals[i];
        return <button type="button" key={root} className="wheel-target" aria-label={label}
          style={{ left: x / 2.4 + '%', top: y / 2.4 + '%' }}
          onClick={() => choose(i)} />;
      })}
    </section>
  );
}
