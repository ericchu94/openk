import { parse } from "yaml";
import { readJson, writeJson } from "./files";
import { trackFile, type Track } from "./library";
import { simplify } from "./text";

const API = "https://lrclib.net/api";
/** How far a lyric entry's length may be from ours before it's likely another version. */
const MAX_LENGTH_DIFFERENCE = 3;

/** Times are in seconds. A line without word timing has a single word. */
export type LyricWord = { text: string; start: number; end: number };
export type LyricLine = { start: number; end: number; words: LyricWord[] };
export type Lyrics = { language: string | null; lines: LyricLine[] };

/** The parts of an LRCLIB entry that we use. */
type Entry = {
  trackName: string;
  hasWordSync?: boolean;
  duration: number;
  syncedLyrics: string | null;
  lyricsfile?: string | null;
};

/** A song's synced lyrics, from disk if we have them, otherwise from LRCLIB. */
export async function getLyrics(track: Track): Promise<Lyrics | null> {
  const file = trackFile(track.id, "lyrics.json");
  const saved = await readJson<Lyrics>(file);
  if (saved) return saved;

  const entry = await findEntry(track);
  const lyrics = entry && parseEntry(entry);
  if (!lyrics) return null;
  await writeJson(file, lyrics);
  return lyrics;
}

async function findEntry({ title, artist, album, duration }: Track) {
  if (album) {
    const exact = await query<Entry>("get", {
      track_name: title,
      artist_name: artist,
      album_name: album,
      duration: String(Math.round(duration)),
    });
    if (exact?.syncedLyrics) return exact;
  }

  for (const name of artistNames(artist)) {
    const results = await query<Entry[]>("search", {
      track_name: title,
      artist_name: name,
    });
    const best = bestMatch(results ?? [], title, duration);
    if (best) return best;
  }
  return null;
}

/**
 * The artist as tagged, then each name within it. LRCLIB may list "G.E.M. 鄧紫棋" under
 * either name alone, and "A, B" or "A feat. B" under just the first artist.
 */
function artistNames(artist: string) {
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
function bestMatch(entries: Entry[], title: string, duration: number) {
  const difference = (entry: Entry) => Math.abs(entry.duration - duration);
  const otherTitle = (entry: Entry) =>
    Number(simplify(entry.trackName) !== simplify(title));
  return entries
    .filter((e) => e.syncedLyrics && difference(e) <= MAX_LENGTH_DIFFERENCE)
    .sort(
      (a, b) =>
        otherTitle(a) - otherTitle(b) ||
        Number(b.hasWordSync ?? false) - Number(a.hasWordSync ?? false) ||
        difference(a) - difference(b),
    )[0];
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
