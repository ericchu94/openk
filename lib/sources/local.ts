import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { cachedImage, cachedJson, hashId, inDir, SONGS } from "../files";
import { filterLibrary } from "../text";
import type { Source, SourceAlbum, SourceArtist, SourceTrack } from "./types";

const run = promisify(execFile);
const AUDIO = /\.(wav|flac|mp3|m4a|ogg|opus)$/i;

type LocalTrack = Omit<SourceTrack, "albumId" | "artistId"> & {
  file: string;
  albumArtist: string;
  year: number | null;
  order: number;
};

type Probe = {
  format: { duration?: string; tags?: Record<string, string> };
  streams: { codec_type: string; tags?: Record<string, string> }[];
};

/** Everything in the songs folder, including subfolders. */
async function scan(): Promise<LocalTrack[]> {
  const files = await readdir(/*turbopackIgnore: true*/ SONGS, {
    recursive: true,
  }).catch(() => [] as string[]);
  const tracks = await Promise.all(
    files
      .filter((file) => AUDIO.test(file))
      .map((file) =>
        readTrack(file).catch((error) => {
          console.warn(`Skipping ${file}, which can't be read.`, error);
          return null;
        }),
      ),
  );
  return tracks
    .filter((track) => track !== null)
    .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
}

async function readTrack(file: string): Promise<LocalTrack> {
  const full = inDir(SONGS, file);
  const { mtimeMs, size } = await stat(full);
  // The key changes with the file, so this never needs to expire.
  return cachedJson("local", `${file} ${mtimeMs} ${size}`, Infinity, async () => {
    const { stdout } = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration:format_tags:stream=codec_type:stream_tags",
      "-of",
      "json",
      full,
    ]);
    const { format, streams }: Probe = JSON.parse(stdout);
    // Ogg files keep their tags on the audio stream, and case varies between formats.
    const audio = streams.find((stream) => stream.codec_type === "audio");
    const tags = Object.fromEntries(
      Object.entries({ ...audio?.tags, ...format.tags }).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    );
    const id = hashId(file);
    const artist = tags.artist ?? "Unknown artist";
    const number = (value?: string) => parseInt(value ?? "", 10) || 0;
    return {
      id,
      file,
      title: tags.title ?? path.basename(file, path.extname(file)),
      artist,
      albumArtist: tags.album_artist ?? artist,
      album: tags.album ?? null,
      year: number(tags.date) || null,
      order: number(tags.disc) * 1000 + number(tags.track),
      duration: Number(format.duration ?? 0),
      image: streams.some((stream) => stream.codec_type === "video") ? id : null,
    };
  });
}

const artistId = (name: string) => hashId(`artist ${name}`);
const albumId = (track: LocalTrack) =>
  hashId(`album ${track.albumArtist} ${track.album}`);

function unique<T extends { id: string; image: string | null }>(items: T[]): T[] {
  const found = new Map<string, T>();
  for (const item of items) {
    // Prefer a version with a picture.
    if (!found.get(item.id)?.image) found.set(item.id, item);
  }
  return [...found.values()];
}

const albumsOf = (tracks: LocalTrack[]): SourceAlbum[] =>
  unique(
    tracks.flatMap((track) =>
      track.album === null
        ? []
        : {
            id: albumId(track),
            title: track.album,
            artist: track.albumArtist,
            artistLinks: [{ id: artistId(track.albumArtist), name: track.albumArtist }],
            year: track.year,
            image: track.image,
          },
    ),
  );

const artistsOf = (tracks: LocalTrack[]): SourceArtist[] =>
  unique(
    tracks.map(({ albumArtist, image }) => ({
      id: artistId(albumArtist),
      name: albumArtist,
      image,
    })),
  );

const publicTrack = (track: LocalTrack): SourceTrack => ({
  id: track.id,
  title: track.title,
  artist: track.artist,
  artistId: artistId(track.albumArtist),
  album: track.album,
  albumId: track.album === null ? null : albumId(track),
  duration: track.duration,
  image: track.image,
});

/** Every song in the folder. */
export const listLocal = async () => (await scan()).map(publicTrack);

const find = async (id: string) =>
  (await scan()).find((track) => track.id === id) ?? null;

export const local = {
  id: "local",
  name: "Songs folder",

  async search(query) {
    const tracks = await scan();
    return filterLibrary(
      {
        tracks: tracks.map(publicTrack),
        albums: albumsOf(tracks),
        artists: artistsOf(tracks),
      },
      query,
    );
  },

  async track(id) {
    const track = await find(id);
    return track && publicTrack(track);
  },

  async album(id) {
    const tracks = (await scan()).filter((t) => t.album !== null && albumId(t) === id);
    const [album] = albumsOf(tracks);
    if (!album) return null;
    tracks.sort((a, b) => a.order - b.order);
    return { album, tracks: tracks.map(publicTrack) };
  },

  async artist(id) {
    const tracks = (await scan()).filter((t) => artistId(t.albumArtist) === id);
    const [artist] = artistsOf(tracks);
    return artist
      ? { artist, albums: albumsOf(tracks), tracks: tracks.map(publicTrack) }
      : null;
  },

  async image(id) {
    const track = await find(id);
    if (!track?.image) return null;
    const full = inDir(SONGS, track.file);
    const { mtimeMs } = await stat(full);
    return cachedImage("local", `${track.file} ${mtimeMs}`, async () => {
      const { stdout } = await run(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          full,
          "-map",
          "0:v:0",
          "-frames:v",
          "1",
          "-vf",
          "scale='min(800,iw)':-2",
          "-c:v",
          "mjpeg",
          "-q:v",
          "3",
          "-f",
          "image2pipe",
          "-",
        ],
        { encoding: "buffer", maxBuffer: 2 ** 26 },
      );
      return stdout;
    });
  },

  async download(id, dir) {
    const track = await find(id);
    if (!track) throw new Error("Song not found");
    const name = `original${path.extname(track.file).toLowerCase()}`;
    // Shares disk space with the source file where the filesystem supports it.
    await copyFile(
      inDir(SONGS, track.file),
      inDir(dir, name),
      constants.COPYFILE_FICLONE,
    );
    return name;
  },
} satisfies Source;
