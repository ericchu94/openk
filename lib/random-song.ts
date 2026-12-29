import { listTracks } from "./library";
import type { PlayedSong } from "./queue-types";
import { getSources } from "./sources";
import { getStems } from "./stems";
import { simplify, versionOf } from "./text";

type Song = {
  source: string;
  songId: string;
  title: string;
  artist: string;
  duration: number;
};

/** How many of the last played songs to avoid repeating. */
const RECENT = 100;
/** Seconds. Leaves out skits and whole album sides. */
const MIN_DURATION = 60;
const MAX_DURATION = 10 * 60;

const nameOf = ({ title, artist }: Pick<Song, "title" | "artist">) =>
  `${simplify(title)}/${simplify(artist)}`;

/** Every song in the sources that have a library, such as Jellyfin. */
async function allSongs(): Promise<Song[]> {
  const songs = await Promise.all(
    getSources().map(async ({ id, library, download }) => {
      if (!library || !download) return [];
      const { tracks } = await library();
      return tracks.map((track) => ({ ...track, source: id, songId: track.id }));
    }),
  );
  return songs.flat();
}

/** Songs that were prepared before, which play even if their source can't be reached. */
async function preparedSongs(): Promise<Song[]> {
  const songs = await Promise.all(
    (await listTracks()).map(async (track) => {
      const [found] = Object.entries(track.sources);
      if (!found || !(await getStems(track.id))) return [];
      return [{ ...track, source: found[0], songId: found[1] }];
    }),
  );
  return songs.flat();
}

/** Picks a song to sing that isn't in `avoid` and, if possible, wasn't played recently. */
export async function pickRandomSong(
  avoid: Pick<Song, "title" | "artist">[],
  { history, onlyPrepared }: { history: PlayedSong[]; onlyPrepared: boolean },
): Promise<Song | null> {
  const all = onlyPrepared
    ? []
    : await allSongs().catch((error) => {
        console.warn("Picking from prepared songs instead.", error);
        return [];
      });
  const songs = all.length > 0 ? all : await preparedSongs();

  const avoided = new Set(avoid.map(nameOf));
  const recent = new Set(history.slice(0, RECENT).map(nameOf));
  const suitable = songs.filter(
    (song) =>
      !avoided.has(nameOf(song)) &&
      song.duration >= MIN_DURATION &&
      song.duration <= MAX_DURATION &&
      !/\b(inst|instrumental|karaoke)\b/.test(versionOf(song.title)),
  );
  const fresh = suitable.filter((song) => !recent.has(nameOf(song)));
  const pool = fresh.length > 0 ? fresh : suitable;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}
