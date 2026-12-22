import { afterEach, describe, expect, it, vi } from 'vitest';
import { installAudioControls } from '../../src/audio/controls.js';
import { createSfx } from '../../src/audio/sfx.js';
import { FakeInputElement, installFakeDom, pressKey } from '../support/fakeDom.js';

/** The parts of the mute button the controls write to. */
class FakeButton extends EventTarget {
  textContent = '';
  readonly attributes = new Map<string, string>();
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

function setup(): { win: EventTarget; button: FakeButton; muted: () => boolean } {
  const { window: win } = installFakeDom();
  const sfx = createSfx({ storage: null, createContext: () => null });
  const button = new FakeButton();
  installAudioControls(sfx, button as unknown as HTMLButtonElement);
  return { win, button, muted: () => sfx.muted };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mute controls (#28)', () => {
  it('M toggles mute and the button label, whether or not the mouse is captured', () => {
    const { win, button, muted } = setup();
    expect(button.textContent).toBe('Sound: on (M)');
    pressKey(win, 'KeyM');
    expect(muted()).toBe(true);
    expect(button.textContent).toBe('Sound: off (M)');
    expect(button.attributes.get('aria-pressed')).toBe('true');
    pressKey(win, 'KeyM');
    expect(muted()).toBe(false);
    expect(button.textContent).toBe('Sound: on (M)');
  });

  it('ignores a held M (key repeat) and M typed into a text field', () => {
    const { win, muted } = setup();
    pressKey(win, 'KeyM', { repeat: true });
    pressKey(win, 'KeyM', { target: new FakeInputElement() });
    expect(muted()).toBe(false);
  });

  it('the button toggles mute too', () => {
    const { button, muted } = setup();
    button.dispatchEvent(new Event('click'));
    expect(muted()).toBe(true);
    expect(button.textContent).toBe('Sound: off (M)');
  });
});
