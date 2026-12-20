import { useEffect, useRef, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { KEY_SET_OPTIONS } from '../content/curriculum';
import { rootsForKeySetForScale, rootsForKeySetInLane } from '../content/keys';
import { stepInSet, type PracticeOptions, type PracticeSetEdit } from '../lib/practiceSets';
import type { KeySetId, ModeLane, ScaleId } from '../types/music';
import { CircleOfFifths } from './CircleOfFifths';

export interface PickerItem {
  id: string;
  label: string;
  subtitle?: string;
  masteryLabel?: string;
  detailLabel?: string;
  mastered?: boolean;
  unavailable?: string;
  skipped?: boolean;
}

interface PracticePickerProps {
  title: string;
  noun: string;
  items: PickerItem[];
  selected: string[];
  current?: string;
  keyOptions?: { keySet: KeySetId; lane: ModeLane; scaleId?: ScaleId };
  onSave: (edit: PracticeSetEdit) => void;
  onClose: () => void;
  options?: PracticeOptions;
}

const modes = [
  ['guided', 'Guided', 'guidedFlowMode'],
  ['improvisation', 'Improv', 'improvisationProgressionMode'],
  ['chord_flashcards', 'Flashcards', 'flashcardFlowMode'],
  ['scale', 'Scale', 'scaleFlowMode'],
] as const;

function ModeOptions({ options, change }: {
  options: PracticeOptions;
  change: (options: Partial<PracticeOptions>) => void;
}) {
  const [, , flowKey] = modes.find(([mode]) => mode === options.mode)!;
  const thirdFlow = options.mode === 'guided' ? 'musical_chaining'
    : options.mode === 'improvisation' ? 'chained' : 'mixed_recall';
  const flows = [
    ['random', 'Random'], ['targeting_improvement', 'Improvement'],
    [thirdFlow, thirdFlow === 'mixed_recall' ? 'Mixed recall' : 'Chained'],
  ] as const;
  return (
    <div className="practice-options">
      <div>
        <h3>Practice mode</h3>
        <div className="seg seg-fill" role="group" aria-label="Practice mode">
          {modes.map(([mode, label]) => (
            <button type="button" key={mode} className="seg-option" aria-pressed={options.mode === mode}
              onClick={() => change({ mode })}>{label}</button>
          ))}
        </div>
      </div>
      {options.mode === 'scale' ? (
        <p className="practice-options-help">Scales shuffle within your checked keys and scales. Use the arrows to follow your own order.</p>
      ) : (
        <>
          <div>
            <h3>Flow</h3>
            <div className="seg seg-fill" role="group" aria-label="Flow">
              {flows.map(([value, label]) => (
                <button type="button" key={value} className="seg-option" aria-pressed={options[flowKey] === value}
                  onClick={() => change({ [flowKey]: value })}>{label}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="settings-row" htmlFor="practice-motion">Motion <span>{options.chainMovement}%</span></label>
            <input className="settings-range" type="range" id="practice-motion" min={0} max={100}
              value={options.chainMovement} onChange={event => change({ chainMovement: event.target.valueAsNumber })} />
            <div className="settings-range-labels"><span>More repetition</span><span>More variety</span></div>
          </div>
          <p className="practice-options-help">Automatic practice stays within your checked items. The arrows follow your list order.</p>
        </>
      )}
    </div>
  );
}

function PracticeRow({ item, checked, current, onToggle, onJump }: {
  item: PickerItem;
  checked: boolean;
  current: boolean;
  onToggle: () => void;
  onJump: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });
  const name = [item.label, item.subtitle].filter(Boolean).join(' · ');
  return (
    <li
      ref={setNodeRef}
      className={`practice-row${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-current={current ? 'true' : undefined}
    >
      <label className="practice-check">
        <input type="checkbox" aria-label={name} checked={checked} onChange={onToggle} />
      </label>
      <button type="button" className="practice-jump" onClick={onJump} disabled={!!item.unavailable}
        aria-label={item.unavailable ?? `Practice ${name} now`}>
        <span className="practice-copy">
          <strong>{item.label}</strong>
          {item.skipped ? <span>Skipped today · Tap to resume</span>
            : (item.unavailable || item.subtitle) && <span>{item.unavailable ?? item.subtitle}</span>}
        </span>
        {item.masteryLabel && (
          <span className="practice-meta" data-mastered={item.mastered}>
            <strong>{item.masteryLabel}</strong>
            <span>{item.detailLabel}</span>
          </span>
        )}
      </button>
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="practice-grip"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${name}`}
        title="Drag to reorder, or press Space and use the arrow keys"
      >
        <svg width="16" height="22" viewBox="0 0 16 22" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="5" r="1.6" /><circle cx="11" cy="5" r="1.6" />
          <circle cx="5" cy="11" r="1.6" /><circle cx="11" cy="11" r="1.6" />
          <circle cx="5" cy="17" r="1.6" /><circle cx="11" cy="17" r="1.6" />
        </svg>
      </button>
    </li>
  );
}

export function PracticePicker({
  title, noun, items, selected, current, keyOptions, onSave, onClose, options,
}: PracticePickerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [order, setOrder] = useState(() => items.map(item => item.id));
  const [checked, setChecked] = useState(selected);
  const [keySet, setKeySet] = useState(keyOptions?.keySet);
  const [changes, setChanges] = useState<Partial<PracticeOptions>>({});
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const included = order.filter(id => checked.includes(id));
  const byId = new Map(items.map(item => [item.id, item]));
  const playable = included.filter(id => !byId.get(id)?.unavailable && !byId.get(id)?.skipped);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function select(ids: string[], preset?: KeySetId) {
    setChecked(ids);
    setKeySet(preset);
  }

  function finish(jumpTo?: string) {
    const adding = jumpTo && !included.includes(jumpTo);
    const reordered = order.some((id, index) => id !== items[index]?.id);
    if (jumpTo || Object.keys(changes).length || checked !== selected || reordered) {
      onSave({
        order,
        reordered,
        selected: adding ? [...included, jumpTo] : included,
        jumpTo,
        keySet: adding ? 'custom' : keySet,
        options: changes,
      });
    }
    onClose();
  }

  function choosePreset(preset: KeySetId) {
    if (!keyOptions || preset === 'custom') return;
    const roots = keyOptions.scaleId
      ? rootsForKeySetForScale(preset, keyOptions.scaleId)
      : rootsForKeySetInLane(preset, keyOptions.lane);
    select(roots, preset);
  }

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label={title}
      className={`practice-picker${options || keyOptions ? ' has-aside' : ''}`}
      onCancel={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <header className="practice-picker-head">
        <h2>{title}</h2>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={!included.length} onClick={() => finish()}>Done</button>
      </header>
      <div className="practice-picker-body">
        {options && <ModeOptions options={{ ...options, ...changes }} change={patch => setChanges({ ...changes, ...patch })} />}
        {keyOptions && (
          <div className="practice-options">
            <label className="practice-preset">
              Key set
              <select className="settings-select" value={keySet ?? 'custom'} onChange={event => choosePreset(event.target.value as KeySetId)}>
                <option value="custom" disabled>Custom</option>
                {KEY_SET_OPTIONS.map(option => (
                  <option key={option.id} value={option.id}>{option.id === 'c_only' ? 'No accidentals' : option.label}</option>
                ))}
              </select>
            </label>
            <CircleOfFifths
              currentTonic={current ?? null}
              currentChordRoot={null}
              currentChordPitchClasses={[]}
              visualizationMode="intervals"
              includedRoots={included}
              selectedTonic={current ?? null}
              onSelectRoot={root => finish(root === 'F#' ? 'Gb' : root)}
            />
          </div>
        )}
        <div className="practice-list">
          <div className="practice-actions">
            <button type="button" aria-label={`Previous ${noun}`} disabled={playable.length < 2}
              onClick={() => finish(stepInSet(playable, current, 'backward'))}>‹</button>
            <span aria-live="polite">{included.length} of {order.length}</span>
            <button type="button" aria-label={`Next ${noun}`} disabled={playable.length < 2}
              onClick={() => finish(stepInSet(playable, current, 'forward'))}>›</button>
            <button type="button" onClick={() => select(order, keyOptions ? 'all_keys' : undefined)}
              disabled={included.length === order.length}>Select all</button>
            <button type="button" onClick={() => select([])} disabled={!included.length}>Deselect all</button>
          </div>
          <p className="practice-hint">
            {included.length ? 'Check to include. Drag to reorder. Tap a name to play now.'
              : `Choose at least one ${noun} to practice.`}
          </p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id) {
              setOrder(arrayMove(order, order.indexOf(String(active.id)), order.indexOf(String(over.id))));
            }
          }}>
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              <ol className="practice-rows">
                {order.map(id => (
                  <PracticeRow
                    key={id}
                    item={byId.get(id)!}
                    current={current === id}
                    checked={checked.includes(id)}
                    onJump={() => finish(id)}
                    onToggle={() => select(checked.includes(id) ? checked.filter(value => value !== id) : [...checked, id])}
                  />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        </div>
      </div>
    </dialog>
  );
}
