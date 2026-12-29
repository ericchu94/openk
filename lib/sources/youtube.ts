import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { cachedImage, cachedJson, inDir } from "../files";
import type { Source, SourceTrack } from "./types";

const run = promisify(execFile);

const SEARCH = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";
/** Limits a search to songs, which leaves out music videos and their long intros. */
const SONGS_ONLY = "EgWKAQIIAWoMEA4QChADEAQQCRAF";
/** How old saved search results can be before checking for new ones. */
const SEARCH_CACHE_SECONDS = 24 * 60 * 60;

type Found = { track: SourceTrack; cover: string | null };

type Run = {
  text: string;
  navigationEndpoint?: {
    browseEndpoint?: {
      browseEndpointContextSupportedConfigs?: {
        browseEndpointContextMusicConfig?: { pageType?: string };
      };
    };
  };
};

/** The parts of a search result that we use. */
type Row = {
  musicResponsiveListItemRenderer?: {
    playlistItemData?: { videoId?: string };
    flexColumns?: {
      musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Run[] } };
    }[];
    thumbnail?: {
      musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url: string }[] } };
    };
  };
};

type SearchResponse = {
  contents?: {
    tabbedSearchResultsRenderer?: {
      tabs?: {
        tabRenderer?: {
          content?: {
            sectionListRenderer?: {
              contents?: { musicShelfRenderer?: { contents?: Row[] } }[];
            };
          };
        };
      }[];
    };
  };
};

/** The parts of yt-dlp's description of a video that we use. */
type Video = {
  id: string;
  title: string;
  track?: string;
  artists?: string[];
  uploader?: string;
  album?: string;
  duration?: number;
};

const isId = (id: string) => /^[\w-]{11}$/.test(id);
const pageUrl = (id: string) => `https://music.youtube.com/watch?v=${id}`;

/** "4:14" or "1:02:03" in seconds. */
const parseTime = (text: string) =>
  text.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/** Asks YouTube Music what its own site does, since yt-dlp's search only has titles. */
async function searchSongs(query: string): Promise<Found[]> {
  const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const client = {
    clientName: "WEB_REMIX",
    clientVersion: `1.${today}.01.00`,
    hl: "en",
  };
  const res = await fetch(SEARCH, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://music.youtube.com" },
    body: JSON.stringify({ context: { client }, query, params: SONGS_ONLY }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`YouTube Music returned ${res.status}`);
  const { contents }: SearchResponse = await res.json();
  const sections =
    contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content
      ?.sectionListRenderer?.contents;
  if (!sections) throw new Error("YouTube Music's search results have changed");
  return sections
    .flatMap((section) => section.musicShelfRenderer?.contents ?? [])
    .map(parseRow)
    .filter((found) => found !== null);
}

/** Rows have a title, then "Artist & Artist • Album • 4:14", with links to the pages. */
function parseRow({ musicResponsiveListItemRenderer: row }: Row): Found | null {
  const [titles = [], details = []] = (row?.flexColumns ?? []).map(
    (column) => column.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [],
  );
  const id = row?.playlistItemData?.videoId ?? "";
  const title = titles.map(({ text }) => text).join("");
  const time = details.at(-1)?.text ?? "";
  if (!isId(id) || !title || !/^\d+(:\d\d)+$/.test(time)) return null;

  const endOfArtists = details.findIndex(({ text }) => text.trim() === "•");
  const artists = details
    .slice(0, Math.max(0, endOfArtists))
    .map(({ text }) => text.trim())
    .filter((text) => !/^[,&]?$/.test(text));
  const album = details.find(
    ({ navigationEndpoint }) =>
      navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType === "MUSIC_PAGE_TYPE_ALBUM",
  );
  const thumbnails = row?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const cover = thumbnails?.at(-1)?.url ?? null;
  return {
    track: {
      id,
      title,
      artist: artists.join(", ") || "Unknown artist",
      artistId: null,
      album: album?.text ?? null,
      albumId: null,
      duration: parseTime(time),
      image: cover && id,
    },
    cover,
  };
}

/** Looks up one song, for when its search results aren't saved any more. */
async function lookUp(id: string): Promise<Found> {
  const { stdout } = await run(
    "yt-dlp",
    ["--ignore-config", "--no-playlist", "--dump-json", "--", pageUrl(id)],
    { maxBuffer: 2 ** 26, timeout: 60_000 },
  );
  const video: Video = JSON.parse(stdout);
  return {
    track: {
      id,
      title: video.track ?? video.title,
      artist: video.artists?.join(", ") || video.uploader || "Unknown artist",
      artistId: null,
      album: video.album ?? null,
      albumId: null,
      duration: video.duration ?? 0,
      image: id,
    },
    cover: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

const saved = (id: string, load: () => Promise<Found>) =>
  cachedJson("youtube", `song ${id}`, Infinity, load);

/** Covers come in any size, chosen at the end of the address. "rj" makes them JPEGs. */
const largeCover = (url: string) => url.replace(/=w\d+-h\d+.*$/, "=w800-h800-l90-rj");

/** Songs from YouTube Music. Needs yt-dlp. */
export const youtube: Source = {
  id: "youtube",
  name: "YouTube Music",
  onRequest: true,

  async search(query) {
    const found = await cachedJson(
      "youtube",
      `search ${query.toLowerCase()}`,
      SEARCH_CACHE_SECONDS,
      () => searchSongs(query),
    );
    // Saved one by one too, so queueing one doesn't have to look it up again.
    await Promise.all(found.map((song) => saved(song.track.id, async () => song)));
    return { tracks: found.map(({ track }) => track), albums: [], artists: [] };
  },

  track: async (id) => (isId(id) ? (await saved(id, () => lookUp(id))).track : null),

  // Its songs link to a search for the album or artist instead.
  album: async () => null,
  artist: async () => null,

  async image(id) {
    if (!isId(id)) return null;
    const { cover } = await saved(id, () => lookUp(id));
    if (!cover) return null;
    return cachedImage("youtube", cover, async () => {
      const res = await fetch(largeCover(cover), { signal: AbortSignal.timeout(15_000) });
      return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
    });
  },

  async download(id, dir) {
    if (!isId(id)) throw new Error("Song not found");
    const { stdout } = await run(
      "yt-dlp",
      [
        ...["--ignore-config", "--no-playlist", "--no-progress", "--quiet"],
        // Takes the audio out of its video container without converting it.
        ...["--format", "bestaudio", "--extract-audio"],
        ...["--output", inDir(dir, "original.%(ext)s")],
        ...["--print", "after_move:filepath", "--", pageUrl(id)],
      ],
      { timeout: 5 * 60_000 },
    );
    return path.basename(stdout.trim());
  },
};
