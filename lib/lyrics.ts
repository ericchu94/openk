import { execFile } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { parse } from "yaml";

const run = promisify(execFile);

const LYRICS = path.join(process.cwd(), "lyrics");
const API = "https://lrclib.net/api";
/** How far a lyric entry's length may be from ours before it's likely another version. */
const MAX_LENGTH_DIFFERENCE = 3;

/** Times are in seconds. A line without word timing has a single word. */
export type LyricWord = { text: string; start: number; end: number };
export type LyricLine = { start: number; end: number; words: LyricWord[] };
export type Lyrics = { language: string | null; lines: LyricLine[] };

type Tags = { title: string; artist: string; album?: string; duration: number };

/** The parts of an LRCLIB entry that we use. */
type Entry = {
  duration: number;
  syncedLyrics: string | null;
  lyricsfile?: string | null;
};

/** Synced lyrics for an audio file, from disk if we have them, otherwise from LRCLIB. */
export async function getLyrics(audioFile: string): Promise<Lyrics | null> {
  const cache = path.join(
    /*turbopackIgnore: true*/ LYRICS,
    `${path.basename(audioFile, path.extname(audioFile))}.json`,
  );
  const saved = await readSaved(cache, audioFile);
  if (saved) return saved;

  const tags = await readTags(audioFile);
  const entry = tags && (await findEntry(tags));
  const lyrics = entry && parseEntry(entry);
  if (!lyrics) return null;

  await mkdir(LYRICS, { recursive: true });
  await writeFile(cache, JSON.stringify(lyrics));
  return lyrics;
}

/** Ignores lyrics older than the audio, in case the song was replaced. */
async function readSaved(cache: string, audioFile: string): Promise<Lyrics | null> {
  try {
    if ((await stat(cache)).mtimeMs < (await stat(audioFile)).mtimeMs) return null;
    return JSON.parse(await readFile(cache, "utf8"));
  } catch {
    return null;
  }
}

async function readTags(audioFile: string): Promise<Tags | null> {
  const { stdout } = await run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration:format_tags=title,artist,album",
    "-of", "json",
    audioFile,
  ]);
  const { duration, tags = {} } = JSON.parse(stdout).format;
  // Tag names are upper case in some files.
  const { title, artist, album } = Object.fromEntries(
    Object.entries<string>(tags).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return title && artist ? { title, artist, album, duration: Number(duration) } : null;
}

async function findEntry({ title, artist, album, duration }: Tags) {
  if (album) {
    const exact = await query<Entry>("get", {
      track_name: title,
      artist_name: artist,
      album_name: album,
      duration: String(Math.round(duration)),
    });
    if (exact?.syncedLyrics) return exact;
  }

  const difference = (entry: Entry) => Math.abs(entry.duration - duration);
  const results = await query<Entry[]>("search", {
    track_name: title,
    artist_name: artist,
  });
  return (results ?? [])
    .filter((e) => e.syncedLyrics && difference(e) <= MAX_LENGTH_DIFFERENCE)
    .sort((a, b) => difference(a) - difference(b))[0];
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
  return { language: file?.metadata?.language ?? null, lines };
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
