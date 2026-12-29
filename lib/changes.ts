// On globalThis because Next.js can load this module more than once.
const store = globalThis as typeof globalThis & { openkMusicChanged?: () => void };

/** Sets what to do when a source turns out to have different music than before. */
export function onMusicChanged(callback: () => void) {
  store.openkMusicChanged = callback;
}

export const musicChanged = () => store.openkMusicChanged?.();
