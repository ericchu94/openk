import { findInLibrary, type Track } from "@/lib/library";
import { getLocalizer } from "@/lib/names";
import type { SourceAlbum, SourceArtist, SourceTrack } from "@/lib/sources/types";
import { Cover } from "../cover";
import { SongRow } from "./song-row";
import { RoomLink } from "../room-link";

type SourceInfo = { id: string; canDownload: boolean };

const imageUrl = (source: SourceInfo, image: string | null) =>
  image && `/api/image/${source.id}/${image}`;

export async function Songs({
  source,
  songs,
  library,
  linkToAlbum,
}: {
  source: SourceInfo;
  songs: SourceTrack[];
  library: Track[];
  linkToAlbum?: boolean;
}) {
  const local = await getLocalizer();
  return (
    <ul className="-mx-2">
      {songs.map((song) => (
        <SongRow
          key={song.id}
          {...pickNames(local.song(song))}
          duration={song.duration}
          image={imageUrl(source, song.image)}
          inLibrary={findInLibrary(library, source.id, song) !== null}
          source={source.id}
          songId={song.id}
          canPlay={source.canDownload}
          linkToAlbum={linkToAlbum}
        />
      ))}
    </ul>
  );
}

const pickNames = ({ title, artist, album }: SourceTrack) => ({ title, artist, album });

const GRID = "grid grid-cols-2 gap-4 sm:grid-cols-4";

export async function Albums({
  source,
  albums,
}: {
  source: SourceInfo;
  albums: SourceAlbum[];
}) {
  const local = await getLocalizer();
  return (
    <ul className={GRID}>
      {albums.map(local.album).map((album) => (
        <li key={album.id}>
          <RoomLink
            href={`/browse/${source.id}/album/${album.id}`}
            className="group block space-y-2"
          >
            <Cover
              src={imageUrl(source, album.image)}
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

export async function Artists({
  source,
  artists,
}: {
  source: SourceInfo;
  artists: SourceArtist[];
}) {
  const local = await getLocalizer();
  return (
    <ul className={GRID}>
      {artists.map(local.artist).map((artist) => (
        <li key={artist.id}>
          <RoomLink
            href={`/browse/${source.id}/artist/${artist.id}`}
            className="group block space-y-2 text-center"
          >
            <Cover
              src={imageUrl(source, artist.image)}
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
