import { stat } from "node:fs/promises";
import { parse } from "yaml";
import { alignLyrics } from "./align-lyrics";
import { readJson, writeJson } from "./files";
import { trackFile, type Track } from "./library";
import { matchToVocals, shiftLyrics, type Match } from "./lyric-match";
import { stemFile } from "./stems";
import { keepLikelyVersion } from "./lyric-version";
import type { LyricTiming } from "./queue-types";
import { listen } from "./speech-model";
import { simplify, versionOf } from "./text";

const API = "https://lrclib.net/api";
/** How far a lyric entry's length may be from ours before it's likely another version. */
const MAX_LENGTH_DIFFERENCE = 3;

/** Times are in seconds. A line without word timing has a single word. */
export type LyricWord = { text: string; start: number; end: number };
export type LyricLine = {
  start: number;
  end: number;
  words: LyricWord[];
  /** The same words, grouped by how to read them. Only set when asked for. */
  parts?: { reading: string | null; words: LyricWord[] }[];
};
export type Lyrics = {
  language: string | null;
  lines: LyricLine[];
  /** Set while finding out how to read them. Ask again in a moment. */
  readingsLater?: boolean;
};

/** The parts of an LRCLIB entry that we use. */
type Entry = {
  trackName: string;
  hasWordSync?: boolean;
  duration: number;
  syncedLyrics: string | null;
  lyricsfile?: string | null;
};

/** Raise this when the way lyrics are chosen changes, to choose them again. */
const CHOICE_VERSION = 2;

type Saved = Lyrics & { choice?: number; match?: Match };

/**
 * Reads lyrics from `file` in the song's folder, or finds and saves them. If that fails,
 * uses the ones chosen by an older version of openk.
 */
async function savedLyrics(
  track: Track,
  file: string,
  find: () => Promise<(Lyrics & { match?: Match }) | null>,
): Promise<Lyrics | null> {
  const full = trackFile(track.id, file);
  const saved = await readJson<Saved>(full);
  if (saved?.choice === CHOICE_VERSION) return saved;
  try {
    const lyrics = await find();
    if (!lyrics) return saved;
    await writeJson(full, { ...lyrics, choice: CHOICE_VERSION });
    return lyrics;
  } catch (error) {
    if (!saved) throw error;
    console.warn(`Using the earlier lyrics for ${track.title}.`, error);
    return saved;
  }
}

/** A song's synced lyrics, from disk if we have them, otherwise from LRCLIB. */
export const getLyrics = (track: Track) =>
  savedLyrics(track, "lyrics.json", async () => (await findLyrics(track))[0] ?? null);

/**
 * Like getLyrics, but compares everything LRCLIB has for the song with the separated
 * vocals, and uses whichever is timed best. Saved separately, so either can be shown.
 */
export async function getMatchedLyrics(track: Track): Promise<Lyrics | null> {
  const vocals = stemFile(track.id, "vocals");
  if (!(await stat(vocals).catch(() => null))) return getLyrics(track);
  return savedLyrics(track, "lyrics-matched.json", async () => {
    const candidates = await findLyrics(track);
    if (candidates.length === 0) return null;
    const match = await matchToVocals(candidates, vocals);
    return { ...shiftLyrics(candidates[match.index], match.shift), match };
  }).catch(async (error) => {
    // LRCLIB is down or busy. Show what we have, and try matching again next time.
    const unmatched = await getLyrics(track);
    if (!unmatched) throw error;
    console.warn("Couldn't match lyrics to the vocals.", error);
    return unmatched;
  });
}

const ALIGNED = "lyrics-aligned.json";

/** Whether getAlignedLyrics can answer right away. */
export async function hasAlignedLyrics(id: string) {
  const saved = await readJson<Saved>(trackFile(id, ALIGNED));
  return saved?.choice === CHOICE_VERSION;
}

// On globalThis so every route shares one line.
const store = globalThis as typeof globalThis & {
  openkAligning?: { last: Promise<unknown>; songs: Map<string, Promise<Lyrics | null>> };
};

/**
 * Like getMatchedLyrics, but times each word by listening for it in the separated vocals.
 * This takes a while the first time, so songs wait for each other.
 */
export async function getAlignedLyrics(track: Track): Promise<Lyrics | null> {
  const vocals = stemFile(track.id, "vocals");
  if (!(await stat(vocals).catch(() => null))) return getLyrics(track);
  const line = (store.openkAligning ??= { last: Promise.resolve(), songs: new Map() });
  const underway = line.songs.get(track.id);
  if (underway) return underway;

  const align = async () => {
    const lyrics = await getMatchedLyrics(track);
    if (!lyrics) return null;
    // If nothing could be matched, this saves the lyrics as they are, to not try again.
    return (await alignLyrics(lyrics, await listen(vocals))) ?? lyrics;
  };
  const result = savedLyrics(track, ALIGNED, () => {
    const turn = line.last.then(align);
    line.last = turn.catch(() => {});
    return turn;
  })
    .catch((error) => {
      console.warn(`Couldn't time the words of ${track.title}.`, error);
      return getMatchedLyrics(track);
    })
    .finally(() => line.songs.delete(track.id));
  line.songs.set(track.id, result);
  return result;
}

export const lyricsTimedBy: Record<
  LyricTiming,
  (track: Track) => Promise<Lyrics | null>
> = { original: getLyrics, matched: getMatchedLyrics, aligned: getAlignedLyrics };

/** Everything LRCLIB has that could be this song, best match by name and length first. */
async function findLyrics({ title, artist, album, duration }: Track) {
  const entries: Entry[] = [];
  if (album) {
    const exact = await query<Entry>("get", {
      track_name: title,
      artist_name: artist,
      album_name: album,
      duration: String(Math.round(duration)),
    });
    if (exact?.syncedLyrics) entries.push(exact);
  }
  for (const name of artistNames(artist)) {
    const results = await query<Entry[]>("search", {
      track_name: title,
      artist_name: name,
    });
    const usable = rankEntries(results ?? [], title, duration);
    entries.push(...usable);
    if (usable.length > 0) break;
  }

  // Many entries are copies of each other.
  const unique = new Map<string, Lyrics>();
  const found = entries.map(parseEntry).filter((lyrics) => lyrics !== null);
  for (const lyrics of keepLikelyVersion(found)) {
    const key = JSON.stringify(lyrics.lines);
    if (!unique.has(key)) unique.set(key, lyrics);
  }
  return [...unique.values()];
}

/**
 * The artist as tagged, then each name within it. LRCLIB may list "G.E.M. 鄧紫棋" under
 * either name alone, and "A, B" or "A feat. B" under just the first artist.
 */
export function artistNames(artist: string) {
  const parts = artist
    .split(/[,;/&()]|\b(?:feat|ft)\b\.?/i)
    .flatMap((part) => part.match(NAME_IN_ONE_SCRIPT) ?? [])
    .map((name) => name.trim())
    .filter((name) => /[\p{L}\p{N}]/u.test(name));
  return [...new Set([artist, ...parts])].slice(0, 5);
}

const EAST_ASIAN =
  "\\p{Script=Han}\\p{Script=Hangul}\\p{Script=Hiragana}\\p{Script=Katakana}";
const NAME_IN_ONE_SCRIPT = new RegExp(
  `[${EAST_ASIAN}][${EAST_ASIAN}\\s]*|[^${EAST_ASIAN}]+`,
  "gu",
);

/** Only entries of about our length, preferring the same title, then word timing. */
function rankEntries(entries: Entry[], title: string, duration: number) {
  const difference = (entry: Entry) => Math.abs(entry.duration - duration);
  const otherTitle = (entry: Entry) =>
    Number(simplify(entry.trackName) !== simplify(title));
  return entries
    .filter((e) => e.syncedLyrics && difference(e) <= MAX_LENGTH_DIFFERENCE)
    // Matching compares timing, which can't tell a translated version from the original.
    .filter((e) => versionOf(e.trackName) === versionOf(title))
    .sort(
      (a, b) =>
        otherTitle(a) - otherTitle(b) ||
        Number(b.hasWordSync ?? false) - Number(a.hasWordSync ?? false) ||
        difference(a) - difference(b),
    );
}

async function query<T>(endpoint: string, params: Record<string, string>) {
  const res = await fetch(`${API}/${endpoint}?${new URLSearchParams(params)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB returned ${res.status}`);
  return (await res.json()) as T;
}

function parseEntry(entry: Entry): Lyrics | null {
  const lyrics =
    (entry.lyricsfile && parseLyricsfile(entry.lyricsfile)) ||
    (entry.syncedLyrics && parseLrc(entry.syncedLyrics, entry.duration));
  return lyrics && lyrics.lines.length > 0 ? lyrics : null;
}

/** LRCLIB sometimes has made-up codes such as "z1". */
const validLanguage = (code?: string) =>
  code && /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(code) ? code : null;

/** LRCLIB's YAML format, which can include a start time for each word. */
function parseLyricsfile(source: string): Lyrics | null {
  type RawLine = {
    text?: string;
    start_ms?: number;
    end_ms?: number;
    words?: { text: string; start_ms: number }[];
  };
  let file: { metadata?: { language?: string }; lines?: RawLine[] } | null;
  try {
    file = parse(source);
  } catch {
    return null; // fall back to the plain synced lyrics
  }

  const raw = (file?.lines ?? []).filter(
    (line): line is RawLine & { text: string; start_ms: number } =>
      Boolean(line.text?.trim()) && line.start_ms != null,
  );
  const lines = raw.map((line, i) => {
    const start = line.start_ms / 1000;
    const next = raw[i + 1]?.start_ms;
    const end = (line.end_ms ?? next ?? line.start_ms + 5000) / 1000;
    const words = line.words?.length
      ? line.words.map((word, j, all) => ({
          text: word.text,
          start: word.start_ms / 1000,
          end: j + 1 < all.length ? all[j + 1].start_ms / 1000 : end,
        }))
      : [{ text: line.text, start, end }];
    return { start, end, words };
  });
  return { language: validLanguage(file?.metadata?.language), lines };
}

/** The common "[mm:ss.xx] text" format, timed by line. Blank lines mark where singing stops. */
function parseLrc(source: string, duration: number): Lyrics {
  const all = [...source.matchAll(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/gm)].map(
    ([, minutes, seconds, text]) => ({
      start: Number(minutes) * 60 + Number(seconds),
      text: text.trim(),
    }),
  );
  const lines = all.flatMap(({ start, text }, i) => {
    if (!text) return [];
    const end = all[i + 1]?.start ?? Math.max(duration, start);
    return [{ start, end, words: [{ text, start, end }] }];
  });
  return { language: null, lines };
}
