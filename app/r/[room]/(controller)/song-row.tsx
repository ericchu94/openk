"use client";

import { useState } from "react";
import { Cover } from "../cover";
import { formatTime } from "../format-time";
import { statusText } from "../status-text";
import { useQueue, useSend } from "../use-queue";
import { AlbumCover, ArtistLink } from "./song-links";

/** A song that is added to the queue when tapped. */
export function SongRow({
  title,
  artist,
  album,
  duration,
  image,
  source,
  songId,
  canPlay,
  inLibrary,
  linkToAlbum,
}: {
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  image: string | null;
  source: string;
  songId: string;
  /** False if the source only has information about the song. */
  canPlay: boolean;
  inLibrary: boolean;
  /**
   * Turn off if the album has no page, or this is it. Tapping the cover then adds the song.
   */
  linkToAlbum: boolean;
}) {
  const { state } = useQueue();
  const send = useSend();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const song = { source, songId, title, artist, album, image };
  const isThis = (entry: { source: string; songId: string } | null) =>
    entry?.source === source && entry.songId === songId;
  const queued = state?.upcoming.find(isThis);
  const note = adding
    ? "Adding…"
    : isThis(state?.current ?? null)
      ? "Playing"
      : queued
        ? `In queue · ${statusText(queued)}`
        : inLibrary
          ? "Downloaded"
          : null;

  async function add() {
    setAdding(true);
    setError(await send({ type: "add", source, songId }));
    setAdding(false);
  }

  return (
    <li>
      <div
        className={`relative flex items-center gap-3 rounded-md p-2 ${
          canPlay ? "hover:bg-foreground/5 active:bg-foreground/10" : "opacity-60"
        }`}
      >
        {linkToAlbum ? (
          <AlbumCover song={song} className="size-12 rounded" />
        ) : (
          <Cover src={image} name={title} className="size-12 rounded" />
        )}
        <div className="min-w-0 flex-1">
          <button
            data-result
            onClick={add}
            disabled={adding || !canPlay}
            // Covers the whole row, apart from the links, which sit on top of it.
            className="block w-full truncate text-left font-medium before:absolute before:inset-0 before:rounded-md enabled:cursor-pointer"
          >
            {title}
            <span className="sr-only">, add to queue</span>
          </button>
          <p className="truncate text-sm text-foreground/70">
            <ArtistLink song={song} />
            {album && ` · ${album}`}
          </p>
          {note && <p className="text-sm font-medium">{note}</p>}
        </div>
        <span className="shrink-0 text-sm tabular-nums text-foreground/70">
          {formatTime(duration)}
        </span>
        <span aria-hidden className="shrink-0 text-2xl leading-none text-foreground/50">
          +
        </span>
      </div>
      {error && (
        <p role="alert" className="px-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </li>
  );
}
