import type { Sfx } from './sfx.js';

/**
 * Browser wiring for sound (#28): the mute button and M key, and unlocking
 * the audio context on the first gesture (browsers refuse before one).
 */
export function installAudioControls(sfx: Sfx, muteButton: HTMLButtonElement): void {
  function syncMuteButton(): void {
    muteButton.textContent = sfx.muted ? 'Sound: off (M)' : 'Sound: on (M)';
    muteButton.setAttribute('aria-pressed', String(sfx.muted));
  }
  function toggleMute(): void {
    sfx.unlock();
    sfx.toggleMuted();
    syncMuteButton();
  }
  syncMuteButton();
  muteButton.addEventListener('click', toggleMute);
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(type, () => {
      sfx.unlock();
    });
  }
  window.addEventListener('keydown', (event) => {
    // Mute works whether or not the mouse is captured, but not while typing.
    if (event.code !== 'KeyM' || event.repeat) return;
    if (event.target instanceof HTMLInputElement) return;
    toggleMute();
  });
}
