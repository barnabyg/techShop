/**
 * Synthesised sound effects (#28): short Web Audio tones, no audio assets.
 * The AudioContext is created lazily on the first user gesture (browsers
 * refuse to start audio before one) and every call is a no-op when Web
 * Audio is unavailable, so headless runs stay silent.
 */

export type SoundName = 'footstep' | 'pickUp' | 'putDown' | 'restock' | 'sale' | 'walkOut';

export const MUTE_STORAGE_KEY = 'techshop.muted';

export interface ToneSpec {
  readonly frequency: number;
  /** Frequency at the end of the tone, for a sweep. */
  readonly endFrequency?: number;
  readonly duration: number;
  readonly delay?: number;
  readonly volume: number;
  readonly wave: OscillatorType | 'noise';
}

/** The small surface sfx needs from audio: tests substitute a recorder. */
export interface SfxContext {
  tone(spec: ToneSpec): void;
  resume(): void;
}

export interface MuteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SfxOptions {
  readonly storage: MuteStorage | null;
  readonly createContext: () => SfxContext | null;
}

export interface Sfx {
  play(name: SoundName): void;
  /** Call from a user-gesture handler; creates the audio context once. */
  unlock(): void;
  setMuted(muted: boolean): void;
  toggleMuted(): boolean;
  readonly muted: boolean;
}

const SOUNDS: Record<SoundName, readonly ToneSpec[]> = {
  footstep: [{ frequency: 120, endFrequency: 60, duration: 0.06, volume: 0.08, wave: 'noise' }],
  pickUp: [{ frequency: 220, endFrequency: 330, duration: 0.09, volume: 0.15, wave: 'triangle' }],
  putDown: [{ frequency: 180, endFrequency: 90, duration: 0.1, volume: 0.18, wave: 'triangle' }],
  restock: [
    { frequency: 520, duration: 0.07, volume: 0.12, wave: 'square' },
    { frequency: 660, duration: 0.07, delay: 0.08, volume: 0.12, wave: 'square' },
  ],
  sale: [
    { frequency: 880, duration: 0.12, volume: 0.15, wave: 'sine' },
    { frequency: 1320, duration: 0.25, delay: 0.1, volume: 0.15, wave: 'sine' },
  ],
  walkOut: [
    { frequency: 330, endFrequency: 220, duration: 0.18, volume: 0.12, wave: 'sawtooth' },
    {
      frequency: 220,
      endFrequency: 150,
      duration: 0.25,
      delay: 0.17,
      volume: 0.1,
      wave: 'sawtooth',
    },
  ],
};

export function createSfx(options: SfxOptions): Sfx {
  let context: SfxContext | null = null;
  let unlocked = false;
  let muted = readMuted(options.storage);

  function setMuted(value: boolean): void {
    muted = value;
    try {
      options.storage?.setItem(MUTE_STORAGE_KEY, value ? '1' : '0');
    } catch {
      // Persisting the preference is best-effort.
    }
  }

  return {
    play(name: SoundName): void {
      if (muted || !context) return;
      for (const spec of SOUNDS[name]) context.tone(spec);
    },
    unlock(): void {
      if (unlocked) {
        context?.resume();
        return;
      }
      unlocked = true;
      context = options.createContext();
    },
    setMuted,
    toggleMuted(): boolean {
      setMuted(!muted);
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}

function readMuted(storage: MuteStorage | null): boolean {
  try {
    return storage?.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Real Web Audio backend; null when the browser has no AudioContext. */
export function createWebAudioContext(): SfxContext | null {
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (Ctor === undefined) return null;
  let audio: AudioContext;
  try {
    audio = new Ctor();
  } catch {
    return null;
  }
  let noise: AudioBuffer | null = null;
  function noiseBuffer(): AudioBuffer {
    if (noise) return noise;
    const length = Math.floor(audio.sampleRate * 0.2);
    noise = audio.createBuffer(1, length, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return noise;
  }
  return {
    tone(spec: ToneSpec): void {
      const start = audio.currentTime + (spec.delay ?? 0);
      const end = start + spec.duration;
      const gain = audio.createGain();
      gain.gain.setValueAtTime(spec.volume, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      gain.connect(audio.destination);
      if (spec.wave === 'noise') {
        // Low-passed noise burst reads as a footstep or thud.
        const source = audio.createBufferSource();
        source.buffer = noiseBuffer();
        const filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(spec.frequency * 6, start);
        source.connect(filter);
        filter.connect(gain);
        source.start(start);
        source.stop(end);
        return;
      }
      const osc = audio.createOscillator();
      osc.type = spec.wave;
      osc.frequency.setValueAtTime(spec.frequency, start);
      if (spec.endFrequency !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(spec.endFrequency, end);
      }
      osc.connect(gain);
      osc.start(start);
      osc.stop(end);
    },
    resume(): void {
      if (audio.state === 'suspended') void audio.resume();
    },
  };
}
