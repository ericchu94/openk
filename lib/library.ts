import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { hashId, inDir, isHashId, readJson, TRACKS, writeJson } from "./files";
import { getSource } from "./sources";
import type { SourceTrack } from "./sources/types";
import { simplify } from "./text";

/** A song in the library, saved as track.json in its folder. */
export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  /** File names in the track's folder. */
  audio: string;
  cover: string | null;
  addedAt: string;
  /** This song's ID in each source that has it, by source ID. */
  sources: Record<string, string>;
};

export const trackFile = (id: string, ...names: string[]) =>
  inDir(TRACKS, id, ...names);

export async function getTrack(id: string): Promise<Track | null> {
  return isHashId(id) ? readJson<Track>(trackFile(id, "track.json")) : null;
}

/** Newest first. */
export async function listTracks(): Promise<Track[]> {
  const ids = await readdir(/*turbopackIgnore: true*/ TRACKS).catch(
    () => [] as string[],
  );
  const tracks = (await Promise.all(ids.map(getTrack))).filter((t) => t !== null);
  return tracks.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

/** The library's copy of a source's song: the same entry, or the same song from elsewhere. */
export function findInLibrary(library: Track[], source: string, song: SourceTrack) {
  return (
    library.find((track) => track.sources[source] === song.id) ??
    library.find(
      (track) =>
        simplify(track.title) === simplify(song.title) &&
        simplify(track.artist) === simplify(song.artist) &&
        Math.abs(track.duration - song.duration) <= 2,
    ) ??
    null
  );
}

// One at a time, so adding the same song twice can't create two copies.
let queue: Promise<unknown> = Promise.resolve();

/** Copies a song into the library, unless it's already there. Returns its library ID. */
export function addTrack(sourceId: string, songId: string): Promise<string> {
  const result = queue.then(() => add(sourceId, songId));
  queue = result.catch(() => {});
  return result;
}

async function add(sourceId: string, songId: string): Promise<string> {
  const source = getSource(sourceId);
  const song = await source?.track(songId);
  if (!source?.download || !song) throw new Error("Song not found");

  const existing = findInLibrary(await listTracks(), sourceId, song);
  if (existing) {
    if (existing.sources[sourceId] !== songId) {
      existing.sources[sourceId] = songId;
      await writeJson(trackFile(existing.id, "track.json"), existing);
    }
    return existing.id;
  }

  const id = hashId(`${sourceId} ${songId}`);
  await mkdir(TRACKS, { recursive: true });
  // Work in a temp folder, then rename, so a failed download never leaves half a song.
  const tmp = await mkdtemp(inDir(TRACKS, ".tmp-"));
  try {
    const audio = await source.download(songId, tmp);
    const cover = song.image
      ? await source.image(song.image).catch((error) => {
          console.warn("Adding the song without its cover.", error);
          return null;
        })
      : null;
    if (cover) await writeFile(inDir(tmp, "cover.jpg"), cover);
    const track: Track = {
      id,
      title: song.title,
      artist: song.artist,
      album: song.album,
      duration: song.duration,
      audio,
      cover: cover ? "cover.jpg" : null,
      addedAt: new Date().toISOString(),
      sources: { [sourceId]: songId },
    };
    await writeJson(inDir(tmp, "track.json"), track);
    await rename(tmp, trackFile(id));
    return id;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
