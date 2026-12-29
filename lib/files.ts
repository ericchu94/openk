import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { musicChanged } from "./changes";

// The folders hold user data, so keep them out of the build's file tracing.
export const inDir = (dir: string, ...names: string[]) =>
  path.join(/*turbopackIgnore: true*/ dir, ...names);

/** Music the user drops in by hand. */
export const SONGS = path.join(process.cwd(), "songs");
export const DATA = process.env.OPENK_DATA_DIR || path.join(process.cwd(), "data");
/** One folder per song in the library. */
export const TRACKS = inDir(DATA, "tracks");
/** Copies of what sources returned. Safe to delete at any time. */
const CACHE = inDir(DATA, "cache");

/** A short, stable ID that is safe in file names and URLs. */
export const hashId = (value: string) =>
  createHash("sha256").update(value).digest("hex").slice(0, 16);

export const isHashId = (value: string) => /^[0-9a-f]{16}$/.test(value);

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Writes to a temp file first, so readers never see half a file. */
export async function writeFileSafely(file: string, data: string | Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

export const writeJson = (file: string, data: unknown) =>
  writeFileSafely(file, JSON.stringify(data, null, 2));

/** When each saved response was last checked, so typing doesn't start dozens of checks. */
const lastChecks = new Map<string, number>();

/**
 * Returns the saved copy of a source's response straight away. If it is older than
 * `maxAgeSeconds`, this also checks the source in the background, and open pages reload
 * if something changed. Only waits for the source if nothing is saved yet.
 */
export async function cachedJson<T>(
  source: string,
  key: string,
  maxAgeSeconds: number,
  load: () => Promise<T>,
): Promise<T> {
  const file = inDir(CACHE, source, "responses", `${hashId(key)}.json`);
  const saved = await readJson<{ key: string; value: T }>(file);
  if (!saved) {
    const value = await load();
    await writeJson(file, { key, value });
    return value;
  }

  const checkedAt = Math.max((await stat(file)).mtimeMs, lastChecks.get(file) ?? 0);
  if (Date.now() - checkedAt > maxAgeSeconds * 1000) {
    const refresh = async () => {
      const value = await load();
      await writeJson(file, { key, value });
      if (JSON.stringify(value) !== JSON.stringify(saved.value)) musicChanged();
    };
    lastChecks.set(file, Date.now());
    refresh().catch((error) =>
      console.warn(`Still using the old copy of ${source} ${key}.`, error),
    );
  }
  return saved.value;
}

/** Images are kept until the cache is deleted. */
export async function cachedImage(
  source: string,
  key: string,
  load: () => Promise<Buffer | null>,
): Promise<Buffer | null> {
  const file = inDir(CACHE, source, "images", `${hashId(key)}.jpg`);
  const saved = await readFile(file).catch(() => null);
  if (saved) return saved;
  const image = await load();
  if (image) await writeFileSafely(file, image);
  return image;
}
