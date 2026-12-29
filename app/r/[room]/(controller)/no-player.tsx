"use client";

import { useQueue, useRoom } from "../use-queue";

/** Songs only play in a player window, so say so if there isn't one. */
export function NoPlayer() {
  const { state } = useQueue();
  const room = useRoom();
  if (!state || state.players > 0) return null;
  return (
    <div role="status" className="space-y-3 rounded-md border border-foreground/25 p-4">
      <p>
        <strong className="font-semibold">No player is open.</strong> Songs play in the
        player window. Open it on your TV or computer, then press Start.
      </p>
      <a
        href={`/r/${room}/player`}
        target="_blank"
        className="inline-grid h-11 place-items-center rounded-md bg-foreground px-4 text-sm font-medium text-background"
      >
        Open the player on this device
      </a>
    </div>
  );
}
