import type { Stem } from "./stems";

export const STEMS: Stem[] = ["instrumental", "vocals"];

type Urls = Record<Stem, string>;
type Buffers = Record<Stem, AudioBuffer>;

/** The song that plays next. Only one, since a decoded song takes hundreds of MB. */
let preloaded: { urls: Urls; buffers: Promise<Buffers>; stop: AbortController } | null =
  null;

const isSame = (a: Urls, b: Urls) => STEMS.every((stem) => a[stem] === b[stem]);

/** Gets a song ready to start instantly, instead of any other. Null frees the memory. */
export function preloadStems(context: AudioContext, urls: Urls | null) {
  if (preloaded && urls && isSame(preloaded.urls, urls)) return;
  preloaded?.stop.abort();
  preloaded = null;
  if (!urls) return;
  const stop = new AbortController();
  const buffers = fetchStems(context, urls, stop.signal);
  const mine = (preloaded = { urls, buffers, stop });
  // It's loaded again when it plays, which shows the error if it still fails.
  buffers.catch(() => {
    if (preloaded === mine) preloaded = null;
  });
}

function takePreloaded(urls: Urls) {
  if (!preloaded || !isSame(preloaded.urls, urls)) return null;
  const { buffers } = preloaded;
  preloaded = null;
  return buffers;
}

async function fetchStems(
  context: AudioContext,
  urls: Urls,
  signal?: AbortSignal,
): Promise<Buffers> {
  const [instrumental, vocals] = await Promise.all(
    STEMS.map(async (stem) => {
      const res = await fetch(urls[stem], { signal });
      if (!res.ok) throw new Error(`Couldn't load the ${stem} track`);
      return context.decodeAudioData(await res.arrayBuffer());
    }),
  );
  return { instrumental, vocals };
}

/**
 * Plays both stems on one Web Audio clock. Two <audio> elements would drift apart,
 * which is easy to hear when they are parts of the same recording.
 */
export class StemPlayer {
  private sources: AudioBufferSourceNode[] = [];
  private offset = 0;
  private startedAt = 0;
  playing = false;

  private constructor(
    private context: AudioContext,
    private buffers: Buffers,
    private gains: Record<Stem, GainNode>,
  ) {}

  /** `context` must be created in a click handler, or the browser may block sound. */
  static async load(context: AudioContext, urls: Urls) {
    const buffers =
      (await takePreloaded(urls)?.catch(() => null)) ?? (await fetchStems(context, urls));
    const gain = () => {
      const node = context.createGain();
      node.connect(context.destination);
      return node;
    };
    return new StemPlayer(context, buffers, { instrumental: gain(), vocals: gain() });
  }

  get duration() {
    return this.buffers.instrumental.duration;
  }

  get position() {
    const played = this.playing ? this.context.currentTime - this.startedAt : 0;
    return Math.min(this.duration, Math.max(0, this.offset + played));
  }

  /** What the listener hears right now, which lags behind on e.g. Bluetooth headphones. */
  get heardPosition() {
    const delay = this.playing ? (this.context.outputLatency ?? 0) : 0;
    return Math.max(0, this.position - delay);
  }

  play() {
    if (this.playing) return;
    if (this.offset >= this.duration) this.offset = 0;
    void this.context.resume();
    // Start slightly ahead so both stems begin on the same sample.
    this.startedAt = this.context.currentTime + 0.02;
    this.sources = STEMS.map((stem) => {
      const source = this.context.createBufferSource();
      source.buffer = this.buffers[stem];
      source.connect(this.gains[stem]);
      source.start(this.startedAt, this.offset);
      return source;
    });
    this.playing = true;
  }

  pause() {
    this.offset = this.position;
    this.playing = false;
    this.sources.forEach((source) => source.stop());
    this.sources = [];
  }

  seek(seconds: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.offset = seconds;
    if (wasPlaying) this.play();
  }

  /** Stops for good, leaving the context usable for the next song. */
  dispose() {
    if (this.playing) this.pause();
    STEMS.forEach((stem) => this.gains[stem].disconnect());
  }

  setGain(stem: Stem, value: number) {
    // A short ramp avoids clicks while dragging a fader.
    this.gains[stem].gain.setTargetAtTime(value, this.context.currentTime, 0.015);
  }
}
