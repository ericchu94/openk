type WithAudioSession = Navigator & { audioSession?: { type: string } };

/** iPads say they are Macs, but Macs have no touch screen. */
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

/**
 * Lets sound play on iPhones and iPads with the silent switch on, as music apps do. iOS
 * silences Web Audio otherwise. Call this in a click handler.
 */
export function playInSilentMode() {
  const { audioSession } = navigator as WithAudioSession;
  if (audioSession) {
    audioSession.type = "playback";
    return;
  }
  if (!isIos()) return;
  // Without that setting, playing any <audio> element has the same effect.
  const audio = new Audio(silence());
  audio.loop = true;
  audio.play().catch((error) => console.warn("The silent switch may mute this.", error));
}

/** Half a second of silence, as a WAV file. */
function silence() {
  const rate = 8000;
  const samples = rate / 2;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, value: string) =>
    [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // uncompressed
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); // bytes a second
  view.setUint16(32, 1, true); // bytes a sample
  view.setUint16(34, 8, true); // bits a sample
  text(36, "data");
  view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) view.setUint8(44 + i, 128); // the middle, so silent
  return URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" }));
}
