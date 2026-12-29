import { readJson, writeJson } from "./files";
import type { PlayedSong } from "./queue-types";

const MAX_SONGS = 500;

/** Songs that have been played in a room, newest first. */
export class History {
  // One at a time, so two changes together can't overwrite each other.
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private file: string) {}

  list = (): Promise<PlayedSong[]> => this.saving.then(() => this.read());

  add = (song: PlayedSong) =>
    this.update((songs) =>
      [song, ...songs]
        .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
        .slice(0, MAX_SONGS),
    );

  remove = (key: string) =>
    this.update((songs) => songs.filter((song) => song.key !== key));

  private read = async () => (await readJson<PlayedSong[]>(this.file)) ?? [];

  private update(change: (songs: PlayedSong[]) => PlayedSong[]): Promise<void> {
    const result = this.saving.then(async () =>
      writeJson(this.file, change(await this.read())),
    );
    this.saving = result.catch(() => {});
    return result;
  }
}
