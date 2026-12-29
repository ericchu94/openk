import { findInLibrary, listTracks } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import { searchAll } from "@/lib/sources";
import type { SourceAlbum, SourceArtist, SourceTrack } from "@/lib/sources/types";

const MAX_ARTISTS = 3;
const MAX_ALBUMS = 3;
const MAX_SONGS = 8;

export type Suggestions = {
  source: { id: string; name: string; canDownload: boolean };
  failed: boolean;
  artists: SourceArtist[];
  albums: SourceAlbum[];
  songs: (SourceTrack & { inLibrary: boolean })[];
}[];

/** The best few matches from each source, for showing while typing. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (!query) return Response.json([] satisfies Suggestions);

  const [library, searches, local] = await Promise.all([
    listTracks(),
    searchAll(query),
    getLocalizer(),
  ]);
  const suggestions: Suggestions = searches.map(({ source, results }) => ({
    source,
    failed: results === null,
    artists: results?.artists.slice(0, MAX_ARTISTS).map(local.artist) ?? [],
    albums: results?.albums.slice(0, MAX_ALBUMS).map(local.album) ?? [],
    songs: (results?.tracks.slice(0, MAX_SONGS) ?? []).map((song) => ({
      ...local.song(song),
      inLibrary: findInLibrary(library, source.id, song) !== null,
    })),
  }));
  return Response.json(suggestions);
}
