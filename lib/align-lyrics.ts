import { setImmediate } from "node:timers/promises";
import type { LyricLine, Lyrics, LyricWord } from "./lyrics";
import { hasKana, toUnits, type Unit } from "./romanize";
import { FRAMES_PER_SECOND, LETTERS, type Heard } from "./speech-model";

/** States that aren't letters. */
const GAP = 0; // the model's own "no new letter"
const OTHER = -1; // anything between lines: silence, ad-libs, singing that isn't listed

/** How well OTHER fits any sound. Higher skips more, lower squeezes lyrics into it. */
const OTHER_SCORE = -2;
/** Seconds that a line can start from where the lyrics say, once their offset is known. */
const WINDOW = 1.2;
/** The longest a line can take, in seconds, so the last one can't fill a long ending. */
const MAX_LINE = 15;
/** Lines that agree this closely, in seconds, are off by the same amount. */
const AGREE = 0.6;
/** Lines out of 7 neighbours that must agree before we believe they are all off. */
const MIN_AGREEING = 4;
/** How many disagreeing lines it takes to believe the offset changes within a song. */
const CHANGE_COST = 3;
/** Average score below which we don't trust what we heard for a line. */
const MIN_SCORE = -5;
/** The longest pause, in seconds, that is still highlighted as part of the word before. */
const MAX_HOLD = 1;

type Timed = Unit & { start?: number; end?: number };
type Line = {
  original: LyricLine;
  units: Timed[];
  /** The average score of its letters. */
  score: number;
};
/** When a line can start, and when it must be over. */
type Window = { from: number; to: number; end: number };

/**
 * Times every word by where it's heard in the vocals. The lyrics' own timing is a guide:
 * without it, repeated lines are easily mixed up. But it can be for another version of the
 * song, so first this looks for sections where all lines are off by the same amount.
 *
 * Returns null if nothing could be matched, such as for scripts we can't sound out.
 */
export async function alignLyrics(lyrics: Lyrics, heard: Heard): Promise<Lyrics | null> {
  const free = await findLines(lyrics, heard);
  if (!free) return null;
  const offsets = findOffsets(
    free.map(({ original, units }) => {
      const start = units[0]?.start;
      return start === undefined ? null : start - original.start;
    }),
  );
  const expected = free.map(({ original }, i) => original.start + offsets[i]);
  const windows = free.map(({ units }, i) => ({
    from: expected[i] - WINDOW,
    // The first letters we can sound out may come later in the line.
    to: expected[i] + WINDOW + (units[0]?.sound ? 0 : WINDOW),
    end: Math.min(expected[i + 1] ?? Infinity, expected[i] + MAX_LINE) + WINDOW,
  }));
  const lines = await findLines(lyrics, heard, windows);
  if (!lines) return null;
  return {
    language: lyrics.language,
    lines: lines.map((line, i) => {
      const next = lines[i + 1];
      const nextStart = next
        ? (next.units[0]?.start ?? expected[i + 1])
        : heard.scores.length / LETTERS.length / FRAMES_PER_SECOND;
      return toLyricLine(line, offsets[i], nextStart);
    }),
  };
}

/**
 * Finds the most likely moment for every letter, in order, with the Viterbi algorithm.
 * `windows` limits when each line can start. Returns null if they don't all fit.
 */
async function findLines(
  { lines }: Lyrics,
  { scores }: Heard,
  windows?: Window[],
): Promise<Line[] | null> {
  const isJapanese = lines.some(({ words }) => words.some(({ text }) => hasKana(text)));
  const result = lines.map((original) => ({
    original,
    units: toUnits(
      original.words.map(({ text }) => text).join(""),
      isJapanese,
    ) as Timed[],
    score: -Infinity,
  }));

  // One state per letter, with a gap before each, and OTHER around every line.
  const states: number[] = [OTHER];
  const unitOf: (Timed | null)[] = [null];
  const lineOf: number[] = [-1];
  const starts = new Map<number, Window>();
  const add = (state: number, line: number, unit: Timed | null = null) => {
    states.push(state);
    unitOf.push(unit);
    lineOf.push(line);
  };
  result.forEach(({ units }, i) => {
    let isFirst = true;
    for (const unit of units) {
      for (const letter of unit.sound) {
        add(GAP, i);
        if (isFirst && windows) starts.set(states.length, windows[i]);
        isFirst = false;
        add(LETTERS.indexOf(letter), i, unit);
      }
    }
    if (isFirst) return; // nothing to listen for
    add(GAP, i);
    add(OTHER, -1);
  });
  if (states.length === 1) return null;

  const frames = Math.floor(scores.length / LETTERS.length);
  const count = states.length;
  const lastFrames = lineOf.map((line) =>
    windows && line >= 0 ? windows[line].end * FRAMES_PER_SECOND : Infinity,
  );
  let before = new Float64Array(count).fill(-Infinity);
  let now = new Float64Array(count);
  before[0] = 0;
  /** How many states back the best way into each state came from, for every frame. */
  const steps = new Uint8Array(frames * count);
  for (let frame = 0; frame < frames; frame++) {
    // Songs take a moment, so let the server do other things in between.
    if (frame % 500 === 0) await setImmediate();
    const row = frame * LETTERS.length;
    const gap = scores[row];
    const other = Math.max(OTHER_SCORE, gap);
    for (let s = 0; s < count; s++) {
      const state = states[s];
      let best = before[s];
      let step = 0;
      const window = starts.get(s);
      const time = frame / FRAMES_PER_SECOND;
      if (!window || (time >= window.from && time <= window.to)) {
        if (s >= 1 && before[s - 1] > best) {
          best = before[s - 1];
          step = 1;
        }
        // Gaps are optional, except between two of the same letter.
        const canSkip = s >= 2 && states[s - 1] === GAP && state !== states[s - 2];
        if (canSkip && before[s - 2] > best) {
          best = before[s - 2];
          step = 2;
        }
      }
      const score = state === OTHER ? other : state === GAP ? gap : scores[row + state];
      now[s] = frame > lastFrames[s] ? -Infinity : best + score;
      steps[frame * count + s] = step;
    }
    [before, now] = [now, before];
  }
  if (before[count - 1] === -Infinity) return null;

  // Follow the best path back from the end.
  const totals = result.map(() => ({ sum: 0, frames: 0 }));
  for (let frame = frames - 1, s = count - 1; frame >= 0; frame--) {
    const unit = unitOf[s];
    if (unit) {
      unit.start = frame / FRAMES_PER_SECOND;
      unit.end ??= (frame + 1) / FRAMES_PER_SECOND;
      const total = totals[lineOf[s]];
      total.sum += scores[frame * LETTERS.length + states[s]];
      total.frames++;
    }
    s -= steps[frame * count + s];
  }
  return result.map((line, i) => ({
    ...line,
    score: totals[i].frames ? totals[i].sum / totals[i].frames : -Infinity,
  }));
}

/**
 * How many seconds each line of the lyrics is off by, from how far away each was heard.
 * Only believes amounts that several lines in a row agree on.
 */
export function findOffsets(heard: (number | null)[]): number[] {
  const agrees = (a: number | null, b: number) => a !== null && Math.abs(a - b) <= AGREE;
  const candidates = [0];
  heard.forEach((offset, i) => {
    if (offset === null || candidates.some((known) => agrees(known, offset))) return;
    const near = heard.slice(Math.max(0, i - 3), i + 4).filter((o) => agrees(o, offset));
    if (near.length >= MIN_AGREEING) candidates.push(offset);
  });

  // The cheapest way through: a point for each line that disagrees, more for each change.
  let costs = candidates.map((_, c): number => (c === 0 ? 0 : CHANGE_COST));
  const cameFrom = heard.map((offset) => {
    const cheapest = costs.indexOf(Math.min(...costs));
    const from = costs.map((cost, c) =>
      costs[cheapest] + CHANGE_COST < cost ? cheapest : c,
    );
    costs = candidates.map(
      (candidate, c) =>
        Math.min(costs[c], costs[cheapest] + CHANGE_COST) +
        (offset === null || agrees(offset, candidate) ? 0 : 1),
    );
    return from;
  });
  let c = costs.indexOf(Math.min(...costs));
  const chosen: number[] = [];
  for (let i = heard.length - 1; i >= 0; i--) {
    chosen[i] = c;
    c = cameFrom[i][c];
  }

  const exact = candidates.map((candidate, index) => {
    if (index === 0) return 0;
    const agreeing = heard
      .filter((offset, i): offset is number => {
        return chosen[i] === index && agrees(offset, candidate);
      })
      .sort((a, b) => a - b);
    return agreeing[agreeing.length >> 1] ?? candidate;
  });
  return chosen.map((index) => exact[index]);
}

function toLyricLine(
  { original, units, score }: Line,
  offset: number,
  nextStart: number,
): LyricLine {
  const isHeard = score >= MIN_SCORE;
  if (!isHeard) {
    const move = <T extends { start: number; end: number }>(item: T): T => ({
      ...item,
      start: Math.max(0, item.start + offset),
      end: Math.max(0, item.end + offset),
    });
    return { ...move(original), words: original.words.map(move) };
  }

  const firstHeard = units.find((unit) => unit.start !== undefined)!.start!;
  const start =
    units[0].start ?? Math.min(firstHeard, Math.max(0, original.start + offset));
  const words: LyricWord[] = [];
  units.forEach((unit, i) => {
    // Units we couldn't sound out share the time between the ones around them.
    const unitStart = unit.start ?? words.at(-1)?.end ?? start;
    const after = units.findIndex((other, j) => j > i && other.start !== undefined);
    const nextHeard = after === -1 ? nextStart : units[after].start!;
    let end: number;
    if (unit.start !== undefined) {
      // Letters are heard as they begin, so a held note lasts longer than its letters.
      const isLast = i === units.length - 1;
      const hasRoom = nextHeard - unit.end! > MAX_HOLD;
      end = hasRoom ? unit.end! + (isLast ? MAX_HOLD / 2 : MAX_HOLD / 4) : nextHeard;
      if (units[i + 1] && units[i + 1].start === undefined) end = unit.end!;
    } else {
      const count = (after === -1 ? units.length : after) - i;
      end = unitStart + Math.min(nextHeard - unitStart, count * MAX_HOLD) / count;
    }
    words.push({ text: unit.text, start: unitStart, end: Math.max(unitStart, end) });
  });
  return { start, end: Math.max(start, words.at(-1)!.end), words };
}
