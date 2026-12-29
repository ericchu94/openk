import { DATA, inDir, readJson, writeJson } from "./files";
import type { PlayedSong } from "./queue-types";

const FILE = inDir(DATA, "history.json");
const MAX_SONGS = 500;

/** Songs that have been played, newest first. */
export const getHistory = (): Promise<PlayedSong[]> => saving.then(read);

const read = async () => (await readJson<PlayedSong[]>(FILE)) ?? [];

// One at a time, so two changes together can't overwrite each other.
let saving: Promise<unknown> = Promise.resolve();

function update(change: (songs: PlayedSong[]) => PlayedSong[]): Promise<void> {
  const result = saving.then(async () => writeJson(FILE, change(await read())));
  saving = result.catch(() => {});
  return result;
}

export const addToHistory = (song: PlayedSong) =>
  update((songs) =>
    [song, ...songs]
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .slice(0, MAX_SONGS),
  );

export const removeFromHistory = (key: string) =>
  update((songs) => songs.filter((song) => song.key !== key));
