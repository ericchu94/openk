import { getAllNames } from "./names";
import type { SearchResults } from "./sources/types";
import { simplify } from "./text";

/**
 * Whether every word of the query starts a word in the text, so "ive" finds IVE but not
 * "motive". Scripts like Korean and Japanese don't always use spaces, so those words can
 * match anywhere.
 */
function matches(query: string, ...text: string[]) {
  const all = text.join(" ");
  // Hyphens are ignored, but can also separate words, so "wu bai" finds "Wu-Bai".
  const haystack = ` ${simplify(all)} ${simplify(all.replace(/\p{Pd}/gu, " "))}`;
  return query
    .split(" ")
    .every((word) =>
      haystack.includes(/^[\p{Script=Latin}\p{N}]+$/u.test(word) ? ` ${word}` : word),
    );
}

/**
 * Filters a whole library by song, album and artist names in any language, best title
 * matches first.
 */
export async function filterLibrary(
  all: SearchResults,
  text: string,
): Promise<SearchResults> {
  const query = simplify(text);
  if (!query) return { tracks: [], albums: [], artists: [] };

  const names = await getAllNames();
  const rank = (titles: string[]) => {
    // An exact title typed along with the artist, such as "ive i am", counts too.
    const isExact = titles
      .map(simplify)
      .some((t) => t && ` ${query} `.includes(` ${t} `));
    if (isExact) return 0;
    return titles.some((title) => matches(query, title)) ? 1 : 2;
  };
  /** Keeps the matches and puts the best first. */
  function search<T>(
    items: T[],
    titles: (item: T) => string[],
    others: (item: T) => string[],
  ) {
    return items
      .map((item) => ({ item, titles: titles(item) }))
      .filter(({ item, titles }) => matches(query, ...titles, ...others(item)))
      .map(({ item, titles }) => ({ item, rank: rank(titles) }))
      .sort((a, b) => a.rank - b.rank)
      .map(({ item }) => item);
  }
  return {
    tracks: search(
      all.tracks,
      (track) => names.song(track.album, track.title),
      (track) => [
        ...names.artist(track.artist),
        ...(track.album ? names.album(track.album) : []),
      ],
    ),
    albums: search(
      all.albums,
      (album) => names.album(album.title),
      (album) => names.artist(album.artist),
    ),
    artists: all.artists.filter((artist) => matches(query, ...names.artist(artist.name))),
  };
}
