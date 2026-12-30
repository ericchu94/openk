"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { statusText } from "../status-text";
import { useQueue, useRoom } from "../use-queue";
import { PlayPauseButton } from "./playback-buttons";
import { AlbumCover } from "./song-links";
import { RoomLink } from "../room-link";

/** Stays at the bottom while searching, and leads to the queue. */
export function NowPlayingBar() {
  const { state } = useQueue();
  const pathname = usePathname();
  const room = useRoom();
  const query = useSearchParams().get("q")?.trim();
  const isQueuePage = pathname === `/r/${room}` && !query;
  if (isQueuePage || !state) return null;
  const { current, upcoming, playing, skipping } = state;

  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-foreground/15 bg-background pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
        {current && <AlbumCover song={current} className="size-11 rounded" />}
        <RoomLink href="/" className="min-w-0 flex-1">
          <span className="block">
            <span className="block truncate font-medium">
              {current?.title ?? "Nothing playing"}
            </span>
            <span className="block truncate text-sm text-foreground/70">
              {current && current.status !== "ready"
                ? statusText(current)
                : skipping && upcoming[0]
                  ? `Next: ${upcoming[0].title} · ${statusText(upcoming[0])}`
                  : `${upcoming.length} in queue`}
            </span>
          </span>
        </RoomLink>
        {current && <PlayPauseButton playing={playing} className="size-11" />}
        <RoomLink
          href="/"
          className="grid h-11 place-items-center rounded-md bg-foreground px-4 text-sm font-medium text-background"
        >
          Queue
        </RoomLink>
      </div>
    </div>
  );
}
