import type { Stem, StemsResult } from "./stems";

/**
 * How lyrics are timed: as they were found, by picking the ones that fit the vocals best,
 * or by also listening for each word.
 */
export const LYRIC_TIMINGS = ["original", "matched", "aligned"] as const;
export type LyricTiming = (typeof LYRIC_TIMINGS)[number];

/** Cantonese or Mandarin. */
export type Chinese = "yue" | "cmn";
/**
 * Whether to show how to read lyrics in other scripts. "auto" finds out which Chinese a
 * song is in, the last two decide it.
 */
export const ROMANIZATIONS = ["off", "auto", "yue", "cmn"] as const;
export type Romanization = (typeof ROMANIZATIONS)[number];

export type Entry = {
  /** Identifies this place in the queue: the same song can be queued twice. */
  key: string;
  source: string;
  songId: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  image: string | null;
  status: "waiting" | "downloading" | "separating" | "ready" | "error";
  /** Separation progress, 0 to 1. */
  progress: number;
  /** Whether its words are being timed. It can already play. */
  timingLyrics?: boolean;
  /** Set once the song is ready. */
  trackId: string | null;
  stems: StemsResult | null;
  /** When it was last played, if "previous" brought it back from the history. */
  playedAt?: string;
  /** Picked by openk because nothing else was up next. */
  random?: boolean;
};

/** A song in the history. `playedAt` is when it finished or was skipped. */
export type PlayedSong = Pick<
  Entry,
  "key" | "source" | "songId" | "title" | "artist" | "album" | "duration" | "image"
> & { playedAt: string };

export type QueueState = {
  /** How many player windows are open and able to play sound. */
  players: number;
  current: Entry | null;
  upcoming: Entry[];
  playing: boolean;
  /** "Next" was pressed, and the current song goes on until the next one is ready. */
  skipping: boolean;
  /** Seconds into the current song, as last reported by the player. */
  position: number;
  /** `id` changes with every seek, so the player can tell when there is a new one. */
  seek: { id: number; position: number };
  /** Fader positions, 0 to 100. */
  levels: Record<Stem, number>;
  lyricTiming: LyricTiming;
  romanization: Romanization;
  /** Whether to pick a random song when nothing is up next. */
  autoplay: boolean;
  /** Goes up when the library or a source has new music, so pages know to reload. */
  libraryVersion: number;
  /** Goes up when a song is added to the history, which is loaded separately. */
  historyVersion: number;
};

export type Command =
  | { type: "add"; source: string; songId: string }
  | { type: "remove" | "playNext" | "retry"; key: string }
  | { type: "play" | "pause" | "skip" | "previous" }
  | { type: "seek"; position: number }
  | { type: "level"; stem: Stem; value: number }
  | { type: "lyricTiming"; value: LyricTiming }
  | { type: "romanization"; value: Romanization }
  | { type: "autoplay"; on: boolean }
  /** Sent by the player. The key stops a late message from affecting the next song. */
  | { type: "position"; key: string; position: number }
  | { type: "ended"; key: string };
