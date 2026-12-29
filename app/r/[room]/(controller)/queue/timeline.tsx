"use client";

import { useState } from "react";
import type { Entry, PlayedSong, QueueState } from "@/lib/queue-types";
import { statusText } from "../../status-text";
import { useSend } from "../../use-queue";
import { AlbumCover, ArtistLink } from "../song-links";
import { BUTTON, Retry } from "./controls";
import { useHistory } from "./use-history";

/** How many played songs to show before asking for more. */
const RECENT = 3;

/** One list from the past to the future: played songs, the current one, then the queue. */
export function Timeline({
  current,
  upcoming,
  historyVersion,
  libraryVersion,
}: Pick<QueueState, "current" | "upcoming" | "historyVersion" | "libraryVersion">) {
  const played = useHistory(`${historyVersion} ${libraryVersion}`);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? played : played.slice(-RECENT);

  return (
    <div className="space-y-6">
      {played.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold">Played</h2>
            {played.length > RECENT && (
              <button
                onClick={() => setShowAll(!showAll)}
                aria-expanded={showAll}
                className={BUTTON}
              >
                {showAll ? "Show fewer" : `Show all ${played.length}`}
              </button>
            )}
          </div>
          <ol>
            {shown.map((song) => (
              <Played key={song.key} song={song} />
            ))}
          </ol>
        </section>
      )}

      {current && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Now</h2>
          <div
            aria-current="true"
            className="-mx-2 flex items-center gap-3 rounded-md bg-foreground/10 p-2"
          >
            <AlbumCover song={current} className="size-12 rounded" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{current.title}</p>
              <p className="truncate text-sm text-foreground/70">
                <ArtistLink song={current} />
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Up next</h2>
        {upcoming.length === 0 ? (
          <p className="text-foreground/70">The queue is empty.</p>
        ) : (
          <ol>
            {upcoming.map((entry, i) => (
              <UpNext key={entry.key} entry={entry} isFirst={i === 0} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

const ICON_BUTTON =
  "size-11 shrink-0 cursor-pointer rounded-md text-xl hover:bg-foreground/5 disabled:opacity-50";

function Played({ song }: { song: PlayedSong }) {
  const send = useSend();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addAgain() {
    setAdding(true);
    setError(await send({ type: "add", source: song.source, songId: song.songId }));
    setAdding(false);
  }

  return (
    <li className="flex items-center gap-3 py-1.5">
      <AlbumCover song={song} className="size-12 rounded opacity-60" />
      <div className="min-w-0 flex-1 text-foreground/70">
        <p className="truncate font-medium">{song.title}</p>
        <p className="truncate text-sm">
          <ArtistLink song={song} /> · {playedText(song.playedAt)}
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
      <button
        onClick={addAgain}
        disabled={adding}
        aria-label={`Queue ${song.title} again`}
        className={ICON_BUTTON}
      >
        +
      </button>
    </li>
  );
}

/** Just the time for today, and the date too for earlier days. */
function playedText(playedAt: string) {
  const date = new Date(playedAt);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, {
    ...(isToday ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function UpNext({ entry, isFirst }: { entry: Entry; isFirst: boolean }) {
  const send = useSend();
  const { key, title, status } = entry;
  return (
    <li className="flex items-center gap-3 py-1.5">
      <AlbumCover song={entry} className="size-12 rounded" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        <p className="truncate text-sm text-foreground/70">
          <ArtistLink song={entry} /> · {entry.random && "Random pick · "}
          {statusText(entry)}
        </p>
      </div>
      {status === "error" && <Retry entry={entry} />}
      {!isFirst && (
        <button
          onClick={() => send({ type: "playNext", key })}
          aria-label={`Play ${title} next`}
          className={ICON_BUTTON}
        >
          ↑
        </button>
      )}
      <button
        onClick={() => send({ type: "remove", key })}
        aria-label={`Remove ${title}`}
        className={ICON_BUTTON}
      >
        ×
      </button>
    </li>
  );
}
