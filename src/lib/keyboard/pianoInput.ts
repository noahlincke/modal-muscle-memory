interface PianoInput {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
  onPressedChange: (notes: Set<number>) => void;
}

function keyAt(stage: HTMLElement, event: PointerEvent): HTMLElement | null {
  // Capture keeps events coming to the stage. The point under the finger,
  // including the black keys' CSS clip paths, determines which key plays.
  const hit = document.elementFromPoint
    ? document.elementFromPoint(event.clientX, event.clientY)
    : event.target;
  if (!(hit instanceof Element) || !stage.contains(hit)) return null;
  const key = hit.closest<HTMLElement>('[data-midi]');
  if (key) return key;

  // The tiny corners between the rounded white tips belong to the nearest
  // white key, so sliding along the very bottom doesn't interrupt a note.
  const row = stage.querySelector<HTMLElement>('.piano-white-row');
  if (!row) return null;
  const rect = row.getBoundingClientRect();
  if (!rect.width || event.clientX < rect.left || event.clientX >= rect.right) return null;
  const fraction = (event.clientX - rect.left) / rect.width;
  return row.children.item(Math.floor(fraction * row.children.length)) as HTMLElement | null;
}

function velocityForPointer(event: PointerEvent, key: HTMLElement): number {
  if (event.pointerType === 'mouse') return 0.75;
  const rect = key.getBoundingClientRect();
  const raw = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5;
  const ratio = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.5;
  return 0.55 + ratio * 0.35;
}

/** Each pointer can slide off the stage and return. Only the first finger on
 * a pitch attacks it, and only the last finger leaving it ends the note. */
export function bindPianoInput(stage: HTMLElement, input: PianoInput): () => void {
  const pointers = new Map<number, number | null>();
  const counts = new Map<number, number>();
  const listeners = new AbortController();
  const { signal } = listeners;

  function release(pointerId: number) {
    const midi = pointers.get(pointerId);
    pointers.delete(pointerId);
    if (midi == null) return;

    const count = counts.get(midi)!;
    if (count > 1) {
      counts.set(midi, count - 1);
    } else {
      counts.delete(midi);
      input.onNoteOff(midi);
      input.onPressedChange(new Set(counts.keys()));
    }
  }

  function releaseAll() {
    for (const id of pointers.keys()) release(id);
  }

  function playAt(event: PointerEvent) {
    const key = keyAt(stage, event);
    const midi = key ? Number(key.dataset.midi) : null;
    if (pointers.get(event.pointerId) === midi) return;

    release(event.pointerId);
    pointers.set(event.pointerId, midi);
    if (midi === null || !key) return;
    const count = counts.get(midi) ?? 0;
    counts.set(midi, count + 1);
    if (count === 0) {
      input.onNoteOn(midi, velocityForPointer(event, key));
      input.onPressedChange(new Set(counts.keys()));
    }
  }

  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners below also cover missing or rejected capture.
    }
    playAt(event);
  }, { signal });

  window.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    if (event.pointerType === 'mouse' && !(event.buttons & 1)) {
      release(event.pointerId);
      return;
    }
    playAt(event);
  }, { capture: true, signal });
  const end = (event: PointerEvent) => release(event.pointerId);
  window.addEventListener('pointerup', end, { capture: true, signal });
  window.addEventListener('pointercancel', end, { capture: true, signal });
  stage.addEventListener('lostpointercapture', (event) => {
    // Transferring implicit touch capture from a key to the stage may
    // produce a bubbling lostpointercapture on that child.
    if (event.target === stage) end(event);
  }, { signal });

  // React delegates touch events passively. WebKit needs a cancellable
  // listener on the instrument itself to suppress selection, zoom and pan.
  const prevent = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };
  for (const name of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'selectstart', 'dragstart', 'contextmenu']) {
    stage.addEventListener(name, prevent, { passive: false, signal });
  }

  window.addEventListener('blur', releaseAll, { signal });
  window.addEventListener('pagehide', releaseAll, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  }, { signal });
  return () => {
    listeners.abort();
    releaseAll();
  };
}
