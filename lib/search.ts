import { hashId } from "./files";
import { filterLibrary } from "./filter-library";
import { findInLibrary, listTracks } from "./library";
import { getAllNames } from "./names";
import { getSource, getSources } from "./sources";
import type {
  SearchResults,
  Source,
  SourceAlbum,
  SourceArtist,
  SourceTrack,
} from "./sources/types";
import { simplify } from "./text";

export type SourceSearch = {
  source: { id: string; name: string; canDownload: boolean };
  /** Null if the source couldn't be reached. */
  results: SearchResults | null;
};

/**
 * Searches one source or, without `only`, all of them. Sources that are only searched on
 * request then just give the songs that were downloaded from them before.
 */
export async function searchAll(query: string, only?: string): Promise<SourceSearch[]> {
  if (only) {
    const sources = getSources().filter(({ id }) => id === only);
    return Promise.all(sources.map((source) => searchSource(source, query)));
  }
  const sources = getSources().filter((source) => !source.onRequest);
  const found = await Promise.all(sources.map((source) => searchSource(source, query)));
  const onRequest = getSources().filter((source) => source.onRequest);
  const downloaded = await Promise.all(
    onRequest.map((source) => searchDownloaded(source, query, found)),
  );
  return [...found, ...downloaded];
}

const describe = ({ id, name, download }: Source) => ({
  id,
  name,
  canDownload: Boolean(download),
});

/** One source failing doesn't affect the others. */
async function searchSource(source: Source, query: string): Promise<SourceSearch> {
  const results = await source.search(query).catch((error) => {
    console.error(`Searching ${source.name} failed.`, error);
    return null;
  });
  return { source: describe(source), results };
}

async function searchDownloaded(
  source: Source,
  query: string,
  others: SourceSearch[],
): Promise<SourceSearch> {
  const tracks = await downloadedFrom(source, others);
  const artists = await artistsOf(tracks, others);
  const results = await filterLibrary({ tracks, albums: [], artists }, query);
  return { source: describe(source), results };
}

/**
 * Everything you have, whichever source it's from: whole libraries, and from sources too
 * big to list, the songs that were downloaded.
 */
export async function browseAll(): Promise<SourceSearch[]> {
  const sources = getSources();
  const libraries = await Promise.all(
    sources.flatMap((source) =>
      source.library
        ? source.library().then(
            (results) => ({ source: describe(source), results }),
            (error) => {
              console.error(`Loading the ${source.name} library failed.`, error);
              return { source: describe(source), results: null };
            },
          )
        : [],
    ),
  );
  const downloaded = await Promise.all(
    sources
      .filter((source) => !source.library)
      .map(async (source) => {
        const tracks = await downloadedFrom(source, libraries);
        const artists = await artistsOf(tracks, libraries);
        return { source: describe(source), results: { tracks, albums: [], artists } };
      }),
  );
  return [...libraries, ...downloaded];
}

/** Leaves out songs that are in the other results too, so they aren't listed twice. */
async function downloadedFrom(
  source: Source,
  others: SourceSearch[],
): Promise<SourceTrack[]> {
  return (await listTracks()).flatMap((track) => {
    const id = track.sources[source.id];
    const isListed = () =>
      others.some((other) =>
        other.results?.tracks.some((song) =>
          findInLibrary([track], other.source.id, song),
        ),
      );
    if (!id || isListed()) return [];
    const { title, artist, album, duration, cover } = track;
    const image = cover && id;
    return [{ id, title, artist, album, duration, image, albumId: null, artistId: null }];
  });
}

const artistId = (name: string) => hashId(simplify(name));

/** The artists of downloaded songs, except ones that are in the other results. */
async function artistsOf(
  tracks: SourceTrack[],
  others: SourceSearch[],
): Promise<SourceArtist[]> {
  const names = await getAllNames();
  const known = (name: string) => names.artist(name).map(simplify);
  const listed = new Set(
    others.flatMap(({ results }) => results?.artists ?? []).flatMap((a) => known(a.name)),
  );
  const artists = new Map<string, SourceArtist>();
  for (const { artist, image } of tracks) {
    for (const name of names.artistsIn(artist)) {
      const id = artistId(name);
      if (artists.has(id) || known(name).some((one) => listed.has(one))) continue;
      artists.set(id, { id, name, image });
    }
  }
  return [...artists.values()];
}

export type ArtistPage = {
  artist: SourceArtist;
  albums: SourceAlbum[];
  /** Songs can come from other sources than the artist. */
  songs: { source: SourceSearch["source"]; tracks: SourceTrack[] }[];
};

/** An artist's albums and songs, including songs downloaded from other sources. */
export async function getArtist(sourceId: string, id: string): Promise<ArtistPage | null> {
  const source = getSource(sourceId);
  if (!source) return null;
  const found = await source.artist(id);
  const own = { source: describe(source), results: found && { ...found, artists: [] } };
  const names = await getAllNames();
  const wanted = new Set(found ? names.artist(found.artist.name).map(simplify) : []);
  const isTheirs = ({ artist }: SourceTrack) =>
    names
      .artistsIn(artist)
      .some((name) =>
        found
          ? names.artist(name).some((one) => wanted.has(simplify(one)))
          : artistId(name) === id,
      );

  const downloaded = await Promise.all(
    getSources()
      .filter((other) => (found ? other !== source && !other.library : other.id === sourceId))
      .map(async (other) => ({
        source: describe(other),
        tracks: (await downloadedFrom(other, [own])).filter(isTheirs),
      })),
  );
  if (found) {
    const { artist, albums, tracks } = found;
    return { artist, albums, songs: [{ source: own.source, tracks }, ...downloaded] };
  }
  const [first] = downloaded.flatMap(({ tracks }) => tracks);
  const name = first && names.artistsIn(first.artist).find((one) => artistId(one) === id);
  if (!name) return null;
  return { artist: { id, name, image: first.image }, albums: [], songs: downloaded };
}
