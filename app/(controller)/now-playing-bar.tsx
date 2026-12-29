"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cover } from "../cover";
import { statusText } from "../status-text";
import { send, useQueue } from "../use-queue";

/** Stays at the bottom while searching, and leads to the queue. */
export function NowPlayingBar() {
  const { state } = useQueue();
  if (usePathname() === "/queue" || !state) return null;
  const { current, upcoming, playing } = state;

  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-foreground/15 bg-background pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
        <Link href="/queue" className="flex min-w-0 flex-1 items-center gap-3">
          {current && (
            <Cover src={current.image} name={current.title} className="size-11 rounded" />
          )}
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {current?.title ?? "Nothing playing"}
            </span>
            <span className="block truncate text-sm text-foreground/70">
              {current && current.status !== "ready"
                ? statusText(current)
                : `${upcoming.length} in queue`}
            </span>
          </span>
        </Link>
        {current && (
          <button
            onClick={() => send({ type: playing ? "pause" : "play" })}
            className="h-11 cursor-pointer rounded-md border border-foreground/25 px-4 text-sm font-medium"
          >
            {playing ? "Pause" : "Play"}
          </button>
        )}
        <Link
          href="/queue"
          className="grid h-11 place-items-center rounded-md bg-foreground px-4 text-sm font-medium text-background"
        >
          Queue
        </Link>
      </div>
    </div>
  );
}
