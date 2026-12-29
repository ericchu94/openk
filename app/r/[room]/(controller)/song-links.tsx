import { Cover } from "../cover";
import { RoomLink } from "../room-link";

type Song = {
  source: string;
  songId: string;
  title: string;
  artist: string;
  album: string | null;
  image: string | null;
};

const href = ({ source, songId }: Song, to: "album" | "artist") =>
  `/go/${source}/${songId}/${to}` as const;

/** The song's cover, which leads to its album. */
export function AlbumCover({ song, className }: { song: Song; className: string }) {
  const cover = <Cover src={song.image} name={song.title} className={className} />;
  if (song.album === null) return cover;
  return (
    <RoomLink
      href={href(song, "album")}
      prefetch={false}
      aria-label={`Album: ${song.album}`}
      className="relative z-10 shrink-0 hover:opacity-80"
    >
      {cover}
    </RoomLink>
  );
}

export function ArtistLink({ song }: { song: Song }) {
  return (
    <RoomLink
      href={href(song, "artist")}
      prefetch={false}
      className="relative z-10 hover:text-foreground hover:underline"
    >
      {song.artist}
    </RoomLink>
  );
}
