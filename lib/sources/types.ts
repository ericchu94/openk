/** `image` is an ID to pass to the source's `image` method. All IDs must be safe in URLs. */
export type SourceTrack = {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  /** Null if there is no page for it. */
  albumId: string | null;
  artistId: string | null;
  /** Seconds. */
  duration: number;
  image: string | null;
};

export type SourceAlbum = {
  id: string;
  title: string;
  artist: string;
  /** The same artists one by one, for linking to them. Empty if they have no page. */
  artistLinks: { id: string; name: string }[];
  year: number | null;
  image: string | null;
};

export type SourceArtist = { id: string; name: string; image: string | null };

/** Search results, or everything a source has. */
export type SearchResults = {
  tracks: SourceTrack[];
  albums: SourceAlbum[];
  artists: SourceArtist[];
};

/** Somewhere to find music. To add one, implement this and list it in ./index.ts. */
export interface Source {
  id: string;
  name: string;
  /**
   * Set for huge catalogs, which are only searched when someone asks for it, so they don't
   * bury the music you have. Songs downloaded from them before are always searched.
   */
  onRequest?: true;
  search(query: string): Promise<SearchResults>;
  track(id: string): Promise<SourceTrack | null>;
  album(id: string): Promise<{ album: SourceAlbum; tracks: SourceTrack[] } | null>;
  artist(id: string): Promise<{
    artist: SourceArtist;
    albums: SourceAlbum[];
    tracks: SourceTrack[];
  } | null>;
  /**
   * All songs, albums and album artists, sorted by name, for browsing. Leave this out for catalogs too big
   * to list, such as Spotify or YouTube.
   */
  library?(): Promise<SearchResults>;
  /** A JPEG. */
  image(id: string): Promise<Buffer | null>;
  /**
   * Saves the audio in `dir` and returns its file name. Leave this out for sources that
   * only have information about music, such as Spotify.
   */
  download?(id: string, dir: string): Promise<string>;
}
