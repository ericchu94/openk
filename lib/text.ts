import type { SearchResults } from "./sources/types";

/** Lower case letters and digits only, so "I’ve IVE" and "I've Ive" compare equal. */
export const simplify = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Whether every word of the query starts a word in the text, so "ive" finds IVE but not
 * "motive". Scripts like Korean and Japanese don't always use spaces, so those words can
 * match anywhere.
 */
function matches(query: string, ...text: (string | null)[]) {
  const haystack = ` ${simplify(text.filter(Boolean).join(" "))}`;
  return query
    .split(" ")
    .every((word) =>
      haystack.includes(/^[\p{Script=Latin}\p{N}]+$/u.test(word) ? ` ${word}` : word),
    );
}

/** Filters a whole library by song, album and artist names, best title matches first. */
export function filterLibrary(all: SearchResults, text: string): SearchResults {
  const query = simplify(text);
  if (!query) return { tracks: [], albums: [], artists: [] };

  const rank = (title: string) => {
    const name = simplify(title);
    // An exact title typed along with the artist, such as "ive i am", counts too.
    if (name && ` ${query} `.includes(` ${name} `)) return 0;
    return matches(query, title) ? 1 : 2;
  };
  return {
    tracks: all.tracks
      .filter((track) => matches(query, track.title, track.artist, track.album))
      .sort((a, b) => rank(a.title) - rank(b.title)),
    albums: all.albums
      .filter((album) => matches(query, album.title, album.artist))
      .sort((a, b) => rank(a.title) - rank(b.title)),
    artists: all.artists.filter((artist) => matches(query, artist.name)),
  };
}
