import { filterLibrary } from "./filter-library";
import { findInLibrary, listTracks } from "./library";
import { getSources } from "./sources";
import type { SearchResults, Source, SourceTrack } from "./sources/types";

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
  const results = await filterLibrary({ tracks, albums: [], artists: [] }, query);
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
      .map(async (source) => ({
        source: describe(source),
        results: {
          tracks: await downloadedFrom(source, libraries),
          albums: [],
          artists: [],
        },
      })),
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
