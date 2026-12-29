import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { cachedImage, cachedJson, inDir } from "../files";
import { learnNames } from "../names";
import { filterLibrary } from "../filter-library";
import type { Source, SourceAlbum, SourceArtist, SourceTrack } from "./types";

/** How old a saved response can be before checking Jellyfin for changes. */
const CACHE_SECONDS = 5;

/** The parts of a Jellyfin item that we use. */
type Item = {
  Id: string;
  Name: string;
  Type: string;
  Artists?: string[];
  ArtistItems?: { Id: string }[];
  AlbumArtist?: string;
  AlbumArtists?: { Id: string; Name: string }[];
  Album?: string;
  AlbumId?: string;
  AlbumPrimaryImageTag?: string;
  ImageTags?: { Primary?: string };
  ProductionYear?: number;
  RunTimeTicks?: number;
  Container?: string;
  ProviderIds?: { MusicBrainzAlbum?: string };
};

const isId = (id: string) => /^[0-9a-f]{32}$/i.test(id);
const ownImage = (item: Item) => (item.ImageTags?.Primary ? item.Id : null);

const toTrack = (item: Item): SourceTrack => ({
  id: item.Id,
  title: item.Name,
  artist: item.Artists?.join(", ") || item.AlbumArtist || "Unknown artist",
  artistId: item.ArtistItems?.[0]?.Id ?? item.AlbumArtists?.[0]?.Id ?? null,
  album: item.Album ?? null,
  albumId: item.AlbumId ?? null,
  duration: (item.RunTimeTicks ?? 0) / 1e7,
  image: (item.AlbumPrimaryImageTag && item.AlbumId) || ownImage(item),
});

const toAlbum = (item: Item): SourceAlbum => ({
  id: item.Id,
  title: item.Name,
  artist: item.AlbumArtist || "Unknown artist",
  artistLinks: (item.AlbumArtists ?? []).map(({ Id, Name }) => ({ id: Id, name: Name })),
  year: item.ProductionYear ?? null,
  image: ownImage(item),
});

/** Artists without a picture get the cover of their newest album, or one they appear on. */
const toArtist = (item: Item, albums: Item[], tracks: Item[]): SourceArtist => {
  const covers = () => [
    ...albums
      .filter((album) => album.AlbumArtists?.some(({ Id }) => Id === item.Id))
      .sort((a, b) => (b.ProductionYear ?? 0) - (a.ProductionYear ?? 0))
      .map(ownImage),
    ...tracks
      .filter((track) => track.ArtistItems?.some(({ Id }) => Id === item.Id))
      .map((track) => toTrack(track).image),
  ];
  return {
    id: item.Id,
    name: item.Name,
    image: ownImage(item) ?? covers().find((image) => image !== null) ?? null,
  };
};

/** Returns null if Jellyfin isn't set up. */
export function createJellyfin(url?: string, apiKey?: string): Source | null {
  if (!url || !apiKey) return null;
  const base = url.replace(/\/+$/, "");

  async function request(path: string, timeoutMs: number) {
    const res = await fetch(`${base}${path}`, {
      headers: { Authorization: `MediaBrowser Token="${apiKey}"` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Jellyfin returned ${res.status} for ${path}`);
    }
    return res.ok ? res : null;
  }

  function items(path: string, params: Record<string, string>): Promise<Item[]> {
    const query = `${path}?${new URLSearchParams(params)}`;
    return cachedJson("jellyfin", `${base}${query}`, CACHE_SECONDS, async () => {
      const res = await request(query, 15_000);
      return res ? (await res.json()).Items : [];
    });
  }

  const find = (type: string, params: Record<string, string>) =>
    items("/Items", { recursive: "true", includeItemTypes: type, ...params });

  async function item(id: string, type: string) {
    if (!isId(id)) return null;
    const [found] = await items("/Items", { ids: id });
    return found?.Type === type ? found : null;
  }

  const sortBy = "SortName";

  async function everything(allArtists: Promise<Item[]>) {
    const [tracks, albums, artists] = await Promise.all([
      find("Audio", { sortBy }),
      find("MusicAlbum", { sortBy, fields: "ProviderIds" }),
      allArtists,
    ]);
    const releases = albums.flatMap(({ Name, ProviderIds }) =>
      ProviderIds?.MusicBrainzAlbum
        ? { release: ProviderIds.MusicBrainzAlbum, title: Name }
        : [],
    );
    learnNames(releases).catch((error) => console.warn("Couldn't save names.", error));
    return {
      tracks: tracks.map(toTrack),
      albums: albums.map(toAlbum),
      artists: artists.map((artist) => toArtist(artist, albums, tracks)),
    };
  }

  return {
    id: "jellyfin",
    name: "Jellyfin",

    // Only artists with their own albums. Guests and collaborations would clutter the list,
    // but can still be found by searching.
    library: () => everything(items("/Artists/AlbumArtists", { sortBy })),

    // Jellyfin's own search only looks at titles, so "artist song" finds nothing. Personal
    // libraries are small enough to load a list of everything and search that instead.
    search: async (query) =>
      filterLibrary(await everything(find("MusicArtist", { sortBy })), query),

    async track(id) {
      const found = await item(id, "Audio");
      return found && toTrack(found);
    },

    async album(id) {
      const found = await item(id, "MusicAlbum");
      if (!found) return null;
      const tracks = await find("Audio", {
        parentId: id,
        sortBy: "ParentIndexNumber,IndexNumber,SortName",
      });
      return { album: toAlbum(found), tracks: tracks.map(toTrack) };
    },

    async artist(id) {
      const found = await item(id, "MusicArtist");
      if (!found) return null;
      const [albums, tracks] = await Promise.all([
        find("MusicAlbum", {
          albumArtistIds: id,
          sortBy: "ProductionYear,SortName",
          sortOrder: "Descending",
        }),
        find("Audio", { artistIds: id, sortBy: "SortName", limit: "200" }),
      ]);
      return {
        artist: toArtist(found, albums, tracks),
        albums: albums.map(toAlbum),
        tracks: tracks.map(toTrack),
      };
    },

    async image(id) {
      if (!isId(id)) return null;
      return cachedImage("jellyfin", `${base} ${id}`, async () => {
        const res = await request(
          `/Items/${id}/Images/Primary?maxWidth=800&quality=90&format=Jpg`,
          15_000,
        );
        return res && Buffer.from(await res.arrayBuffer());
      });
    },

    async download(id, dir) {
      const found = await item(id, "Audio");
      const res = found && (await request(`/Items/${id}/Download`, 10 * 60_000));
      if (!res?.body) throw new Error("Song not found in Jellyfin");
      // Containers can be a list of equivalents, such as "mov,mp4,m4a".
      const types = (found?.Container ?? "").toLowerCase().split(",");
      const type = types.includes("m4a") ? "m4a" : types[0].replace(/[^a-z0-9]/g, "");
      const name = `original.${type || "audio"}`;
      await pipeline(
        Readable.fromWeb(res.body as ReadableStream),
        createWriteStream(inDir(dir, name)),
      );
      return name;
    },
  };
}
