"use client";

import { useState } from "react";
import { Cover } from "../cover";
import { formatTime } from "../format-time";
import { statusText } from "../status-text";
import { send, useQueue } from "../use-queue";

/** A song that is added to the queue when tapped. */
export function SongRow({
  title,
  artist,
  album,
  duration,
  image,
  from,
  inLibrary,
}: {
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  image: string | null;
  /** Null if the song can't be played, because its source has no audio. */
  from: { source: string; songId: string } | null;
  inLibrary: boolean;
}) {
  const { state } = useQueue();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isThis = (entry: { source: string; songId: string } | null) =>
    from !== null && entry?.source === from.source && entry.songId === from.songId;
  const queued = state?.upcoming.find(isThis);
  const note = adding
    ? "Adding…"
    : isThis(state?.current ?? null)
      ? "Playing"
      : queued
        ? `In queue · ${statusText(queued)}`
        : inLibrary
          ? "In library"
          : null;

  async function add() {
    if (!from) return;
    setAdding(true);
    setError(await send({ type: "add", ...from }));
    setAdding(false);
  }

  return (
    <li>
      <button
        onClick={add}
        disabled={adding || !from}
        className="flex w-full items-center gap-3 rounded-md p-2 text-left enabled:cursor-pointer enabled:hover:bg-foreground/5 enabled:active:bg-foreground/10 disabled:opacity-60"
      >
        <Cover src={image} name={title} className="size-12 rounded" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          <span className="block truncate text-sm text-foreground/70">
            {[artist, album].filter(Boolean).join(" · ")}
          </span>
          {note && <span className="block text-sm font-medium">{note}</span>}
        </span>
        <span className="shrink-0 text-sm tabular-nums text-foreground/70">
          {formatTime(duration)}
        </span>
        <span aria-hidden className="shrink-0 text-2xl leading-none text-foreground/50">
          +
        </span>
        <span className="sr-only">Add to queue</span>
      </button>
      {error && (
        <p role="alert" className="px-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </li>
  );
}
