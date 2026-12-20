import { parseMidiMessage, type ParsedMidiMessage } from './midiParser';

export interface MidiInputSummary {
  id: string;
  name: string;
  manufacturer: string;
  state: MIDIPortDeviceState;
  transport?: 'network' | 'local';
}

export interface MidiConnectionState {
  supported: boolean;
  ready: boolean;
  inputs: MidiInputSummary[];
  activeInputId: string | null;
  error: string | null;
}

interface MidiAccessControllerOptions {
  onMessage: (message: ParsedMidiMessage) => void;
  onPanic?: () => void;
  onStateChange?: (state: MidiConnectionState) => void;
}

export interface NativeMidi {
  inputs: MidiInputSummary[];
  refresh?: () => void;
  receive?: (id: string, bytes: number[]) => void;
}

declare global {
  interface Window {
    mmmMidi?: NativeMidi;
  }
}

function nativeMidi() {
  return typeof window !== 'undefined' ? window.mmmMidi : undefined;
}

function getMidiUnsupportedMessage(): string {
  if (typeof navigator === 'undefined') {
    return 'Web MIDI API unavailable in this browser.';
  }

  const userAgent = navigator.userAgent;
  const isAppleWebKitBrowser = /Safari\//.test(userAgent)
    && !/Chrome\//.test(userAgent)
    && !/Chromium\//.test(userAgent)
    && !/Edg\//.test(userAgent)
    && !/Firefox\//.test(userAgent);

  if (isAppleWebKitBrowser) {
    return 'Safari and other WebKit browsers on Apple devices do not support Web MIDI.';
  }

  return 'Web MIDI API unavailable in this browser.';
}

export function createMidiFallbackState(): MidiConnectionState {
  const supported = !!nativeMidi() || (typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);

  return {
    supported,
    ready: false,
    inputs: [],
    activeInputId: null,
    error: supported ? null : getMidiUnsupportedMessage(),
  };
}

function summarizeInputs(access: MIDIAccess): MidiInputSummary[] {
  return Array.from(access.inputs.values()).map((input) => ({
    id: input.id,
    name: input.name ?? 'Unknown input',
    manufacturer: input.manufacturer ?? 'Unknown manufacturer',
    state: input.state,
  }));
}

export class MidiAccessController {
  private access: MIDIAccess | null = null;

  private generation = 0;

  private detachNative?: () => void;

  private readonly onPanic?: () => void;

  private activeInput: MIDIInput | null = null;

  private state: MidiConnectionState = createMidiFallbackState();

  private readonly onMessage: MidiAccessControllerOptions['onMessage'];

  private readonly onStateChange?: MidiAccessControllerOptions['onStateChange'];

  constructor(options: MidiAccessControllerOptions) {
    this.onPanic = options.onPanic;
    this.onMessage = options.onMessage;
    this.onStateChange = options.onStateChange;
  }

  async initialize(preferredInputId: string | null = null): Promise<MidiConnectionState> {
    const generation = ++this.generation;
    const bridge = nativeMidi();
    if (bridge) {
      bridge.refresh = () => {
        const inputs = bridge.inputs.filter(input => input.state === 'connected');
        const activeInputId = this.selectInput(inputs, preferredInputId)?.id ?? null;
        if (this.state.activeInputId && activeInputId !== this.state.activeInputId) this.onPanic?.();
        this.state = { supported: true, ready: !!activeInputId, inputs, activeInputId, error: null };
        this.emitState();
      };
      bridge.receive = (id, bytes) => {
        if (id !== this.state.activeInputId || bytes.length !== 3) return;
        if ((bytes[0] & 0xf0) === 0xb0 && [120, 123].includes(bytes[1])) {
          this.onPanic?.();
          return;
        }
        this.onMessage(parseMidiMessage(Uint8Array.from(bytes), performance.now()));
      };
      this.detachNative = () => {
        delete bridge.refresh;
        delete bridge.receive;
        this.onPanic?.();
      };
      bridge.refresh();
      return this.state;
    }
    if (!this.state.supported) {
      this.state = {
        ...this.state,
        ready: false,
        error: getMidiUnsupportedMessage(),
      };
      this.emitState();
      return this.state;
    }

    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      // The browser can resolve an old permission prompt after an account switch.
      if (generation !== this.generation) return this.state;
      this.access = access;
      access.onstatechange = () => {
        this.refreshInputs(preferredInputId);
      };

      this.refreshInputs(preferredInputId);

      return this.state;
    } catch (error) {
      if (generation !== this.generation) return this.state;
      this.state = {
        ...this.state,
        ready: false,
        error: error instanceof Error ? error.message : 'Failed to initialize MIDI.',
      };
      this.emitState();
      return this.state;
    }
  }

  disconnect(): void {
    this.generation++;
    this.detachNative?.();
    this.detachNative = undefined;
    if (this.activeInput) {
      this.activeInput.onmidimessage = null;
      this.activeInput = null;
    }

    if (this.access) {
      this.access.onstatechange = null;
      this.access = null;
    }
  }

  getState(): MidiConnectionState {
    return this.state;
  }

  private refreshInputs(preferredInputId: string | null): void {
    if (!this.access) {
      return;
    }

    const inputs = summarizeInputs(this.access);

    const nextInput = this.selectInput(inputs, preferredInputId);

    if (this.activeInput && this.activeInput.id !== nextInput?.id) {
      this.activeInput.onmidimessage = null;
      this.activeInput = null;
    }

    if (nextInput) {
      const midiInput = this.access.inputs.get(nextInput.id) ?? null;
      if (midiInput) {
        midiInput.onmidimessage = (event: MIDIMessageEvent) => {
          if (this.activeInput !== midiInput) return;
          const data = event.data ?? new Uint8Array();
          this.onMessage(parseMidiMessage(data, event.timeStamp));
        };
        this.activeInput = midiInput;
      }
    }

    this.state = {
      ...this.state,
      ready: inputs.length > 0,
      inputs,
      activeInputId: nextInput?.id ?? null,
      error: null,
    };

    this.emitState();
  }

  private selectInput(
    inputs: MidiInputSummary[],
    preferredInputId: string | null,
  ): MidiInputSummary | null {
    if (inputs.length === 0) {
      return null;
    }

    if (preferredInputId) {
      const preferred = inputs.find((input) => input.id === preferredInputId);
      if (preferred) {
        return preferred;
      }
    }

    const local = inputs.filter(input => input.transport === 'local');
    const candidates = local.length ? local : inputs;
    if (this.state.activeInputId) {
      const current = candidates.find((input) => input.id === this.state.activeInputId);
      if (current) {
        return current;
      }
    }

    return candidates[0];
  }

  private emitState(): void {
    this.onStateChange?.(this.state);
  }
}
