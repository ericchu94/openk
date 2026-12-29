import type { Lyrics } from "./lyrics";
import { readSamples, SAMPLE_RATE } from "./separator";

const FRAMES_PER_SECOND = 50;
/** Loudness is compared with this many frames earlier to find where singing starts. */
const RISE_FRAMES = 5;
/** Quieter than this is leftover noise from separation, not singing. */
const SILENCE_DB = -40;
/** How far from a line's start time to look for singing. */
const TOLERANCE_FRAMES = 3;
const MAX_SHIFT = 1.5;
/**
 * Smaller shifts are ignored. Voices take a moment to reach full volume, so even well-timed
 * lyrics measure as 0.1 to 0.2 seconds early.
 */
const MIN_SHIFT = 0.25;
const SHIFT_STEP = 0.02;
/** With fewer lines than this, a good score could be luck. */
const MIN_LINES = 8;

// How many times better something has to score before it replaces what we have.
const BETTER_SHIFT = 1.5;
const BETTER_LYRICS = 1.15;
const BETTER_WITHOUT_WORDS = 1.5;
/** Word timing is worth having even if the lines fit very slightly worse. */
const ABOUT_AS_GOOD = 0.95;

type Scored = { hasWords: boolean; score: number; shift: number };

export type Match = {
  /** Which of the candidates fits best. 0 is the one chosen without listening. */
  index: number;
  /** Seconds to move every line by. */
  shift: number;
};

/**
 * Picks the lyrics whose lines start when the singing does. The first candidate is kept
 * unless another is clearly better. This is plain arithmetic, so the same input always
 * gives the same answer.
 */
export async function matchToVocals(
  candidates: Lyrics[],
  vocalsFile: string,
): Promise<Match> {
  const rises = findRises(await readSamples(vocalsFile));
  const [first, ...others] = candidates.map((lyrics, index) => ({
    index,
    hasWords: hasWordTiming(lyrics),
    ...bestShift(lyrics, rises),
  }));

  let best = first;
  for (const other of others) {
    if (other.score > best.score * scoreNeeded(best, other, best === first)) best = other;
  }
  return { index: best.index, shift: best.shift };
}

function scoreNeeded(best: Scored, other: Scored, bestIsFirst: boolean) {
  if (best.hasWords && !other.hasWords) return BETTER_WITHOUT_WORDS;
  if (!best.hasWords && other.hasWords) return ABOUT_AS_GOOD;
  // The first choice only gets the benefit of the doubt if its timing is already right.
  return bestIsFirst && best.shift === 0 ? BETTER_LYRICS : 1;
}

const hasWordTiming = ({ lines }: Lyrics) => lines.some((line) => line.words.length > 1);

export function shiftLyrics({ language, lines }: Lyrics, shift: number): Lyrics {
  const move = <T extends { start: number; end: number }>(item: T): T => ({
    ...item,
    start: Math.max(0, item.start + shift),
    end: Math.max(0, item.end + shift),
  });
  return {
    language,
    lines: lines.map((line) => ({ ...move(line), words: line.words.map(move) })),
  };
}

/** How sharply the vocals get louder at each moment, in dB. */
function findRises(samples: Float32Array) {
  const size = SAMPLE_RATE / FRAMES_PER_SECOND;
  const loudness = Array.from(
    { length: Math.floor(samples.length / size) },
    (_, frame) => {
      let sum = 0;
      for (let i = frame * size; i < (frame + 1) * size; i++) sum += samples[i] ** 2;
      return 10 * Math.log10(sum / size + 1e-12);
    },
  );
  return loudness.map((level, frame) =>
    level > SILENCE_DB && frame >= RISE_FRAMES
      ? // Rising out of pure silence shouldn't count for more than out of quiet noise.
        Math.max(0, level - Math.max(loudness[frame - RISE_FRAMES], SILENCE_DB - 20))
      : 0,
  );
}

/** The average rise near each line's start: higher means lines start with the singing. */
function score({ lines }: Lyrics, shift: number, rises: number[]) {
  let total = 0;
  for (const line of lines) {
    const frame = Math.round((line.start + shift) * FRAMES_PER_SECOND);
    let highest = 0;
    for (let i = frame - TOLERANCE_FRAMES; i <= frame + TOLERANCE_FRAMES; i++) {
      highest = Math.max(highest, rises[i] ?? 0);
    }
    total += highest;
  }
  return total / lines.length;
}

function bestShift(lyrics: Lyrics, rises: number[]) {
  if (lyrics.lines.length < MIN_LINES) return { shift: 0, score: 0 };
  const unshifted = score(lyrics, 0, rises);
  let best = { shift: 0, score: unshifted };
  const steps = Math.round(MAX_SHIFT / SHIFT_STEP);
  for (let step = -steps; step <= steps; step++) {
    const shift = Number((step * SHIFT_STEP).toFixed(2));
    const shifted = score(lyrics, shift, rises);
    if (shifted > best.score) best = { shift, score: shifted };
  }
  // Only judge the best shift after trying them all. Skipping small ones earlier would let
  // a worse, larger shift win for lyrics that are already fine.
  const worthIt =
    Math.abs(best.shift) >= MIN_SHIFT && best.score > unshifted * BETTER_SHIFT;
  return worthIt ? best : { shift: 0, score: unshifted };
}
