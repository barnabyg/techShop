import { describe, expect, it } from 'vitest';
import { MUTE_STORAGE_KEY, createSfx, type SfxContext } from '../../src/audio/sfx.js';

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

/** Records tones instead of synthesising them. */
function fakeContext(): { context: SfxContext; tones: number[] } {
  const tones: number[] = [];
  const context: SfxContext = {
    tone: (spec) => {
      tones.push(spec.frequency);
    },
    resume: () => undefined,
  };
  return { context, tones };
}

describe('sound effects', () => {
  it('is silent until the first user gesture creates the audio context', () => {
    const { context, tones } = fakeContext();
    let created = 0;
    const sfx = createSfx({
      storage: new MemoryStorage(),
      createContext: () => {
        created += 1;
        return context;
      },
    });
    sfx.play('sale');
    expect(created).toBe(0);
    expect(tones).toHaveLength(0);
    sfx.unlock();
    sfx.unlock();
    expect(created).toBe(1);
    sfx.play('sale');
    expect(tones.length).toBeGreaterThan(0);
  });

  it('has a sound for every listed action', () => {
    const { context, tones } = fakeContext();
    const sfx = createSfx({ storage: null, createContext: () => context });
    sfx.unlock();
    for (const name of ['footstep', 'pickUp', 'putDown', 'restock', 'sale', 'walkOut'] as const) {
      const before = tones.length;
      sfx.play(name);
      expect(tones.length).toBeGreaterThan(before);
    }
  });

  it('is a no-op when Web Audio is unavailable (headless)', () => {
    const sfx = createSfx({ storage: null, createContext: () => null });
    sfx.unlock();
    expect(() => {
      sfx.play('sale');
    }).not.toThrow();
  });

  it('plays nothing while muted', () => {
    const { context, tones } = fakeContext();
    const sfx = createSfx({ storage: new MemoryStorage(), createContext: () => context });
    sfx.unlock();
    sfx.setMuted(true);
    sfx.play('restock');
    expect(tones).toHaveLength(0);
  });

  it('persists the mute toggle across reloads', () => {
    const storage = new MemoryStorage();
    const first = createSfx({ storage, createContext: () => null });
    expect(first.muted).toBe(false);
    expect(first.toggleMuted()).toBe(true);
    expect(storage.getItem(MUTE_STORAGE_KEY)).toBe('1');
    const reloaded = createSfx({ storage, createContext: () => null });
    expect(reloaded.muted).toBe(true);
    reloaded.toggleMuted();
    expect(createSfx({ storage, createContext: () => null }).muted).toBe(false);
  });
});
