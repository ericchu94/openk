import { findInLibrary, type Track } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import type { SourceAlbum, SourceArtist, SourceTrack } from "@/lib/sources/types";
import { Cover } from "../cover";
import { SongRow } from "./song-row";
import { RoomLink } from "../room-link";

type SourceInfo = { id: string; canDownload: boolean };
type From<T> = T & { source: SourceInfo };

/** Notes which source the items are from, since a list can have several. */
export const from = <T,>({ id, canDownload }: SourceInfo, items: T[]): From<T>[] =>
  items.map((item) => ({ ...item, source: { id, canDownload } }));

const imageUrl = (source: SourceInfo, image: string | null) =>
  image && `/api/image/${source.id}/${image}`;

export async function Songs({
  songs,
  library,
  linkToAlbum = true,
}: {
  songs: From<SourceTrack>[];
  library: Track[];
  linkToAlbum?: boolean;
}) {
  const local = await getLocalizer();
  return (
    <ul className="-mx-2">
      {songs.map((song) => (
        <SongRow
          key={`${song.source.id} ${song.id}`}
          {...pickNames(local.song(song))}
          duration={song.duration}
          image={imageUrl(song.source, song.image)}
          inLibrary={findInLibrary(library, song.source.id, song) !== null}
          source={song.source.id}
          songId={song.id}
          canPlay={song.source.canDownload}
          linkToAlbum={linkToAlbum && song.albumId !== null}
        />
      ))}
    </ul>
  );
}

const pickNames = ({ title, artist, album }: SourceTrack) => ({ title, artist, album });

const GRID = "grid grid-cols-2 gap-4 sm:grid-cols-4";

export async function Albums({ albums }: { albums: From<SourceAlbum>[] }) {
  const local = await getLocalizer();
  return (
    <ul className={GRID}>
      {albums.map(local.album).map((album) => (
        <li key={`${album.source.id} ${album.id}`}>
          <RoomLink
            href={`/browse/${album.source.id}/album/${album.id}`}
            className="group block space-y-2"
          >
            <Cover
              src={imageUrl(album.source, album.image)}
              name={album.title}
              className="aspect-square w-full rounded-md text-3xl"
            />
            <span className="block text-sm">
              <span className="block truncate font-medium group-hover:underline">
                {album.title}
              </span>
              <span className="block truncate text-foreground/70">
                {[album.artist, album.year].filter(Boolean).join(" · ")}
              </span>
            </span>
          </RoomLink>
        </li>
      ))}
    </ul>
  );
}

export async function Artists({ artists }: { artists: From<SourceArtist>[] }) {
  const local = await getLocalizer();
  return (
    <ul className={GRID}>
      {artists.map(local.artist).map((artist) => (
        <li key={`${artist.source.id} ${artist.id}`}>
          <RoomLink
            href={`/browse/${artist.source.id}/artist/${artist.id}`}
            className="group block space-y-2 text-center"
          >
            <Cover
              src={imageUrl(artist.source, artist.image)}
              name={artist.name}
              className="aspect-square w-full rounded-full text-3xl"
            />
            <span className="block truncate text-sm font-medium group-hover:underline">
              {artist.name}
            </span>
          </RoomLink>
        </li>
      ))}
    </ul>
  );
}

export function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
