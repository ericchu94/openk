"use client";

import { useParams } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";
import type { Command, QueueState } from "@/lib/queue-types";

/** The code of the room this page is in. */
export const useRoom = () => useParams<{ room: string }>().room;

type Snapshot = { state: QueueState | null; connected: boolean };

const initial: Snapshot = { state: null, connected: false };
const onServer = () => initial;

/** Follows a room's queue while something on the page needs it. */
function followRoom(room: string) {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  let events: EventSource | null = null;

  function update(changes: Partial<Snapshot>) {
    snapshot = { ...snapshot, ...changes };
    listeners.forEach((listener) => listener());
  }

  function connect() {
    const opened = new EventSource(`/api/rooms/${room}/queue`);
    events = opened;
    opened.onmessage = (e) => update({ state: JSON.parse(e.data), connected: true });
    // The browser reconnects by itself, except after some errors.
    opened.onerror = () => {
      update({ connected: false });
      if (opened.readyState !== EventSource.CLOSED) return;
      setTimeout(() => {
        if (events === opened) connect();
      }, 2000);
    };
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!events) connect();
      return () => {
        listeners.delete(listener);
        // Wait a moment, since moving between pages removes and adds listeners.
        setTimeout(() => {
          if (listeners.size > 0) return;
          events?.close();
          events = null;
        }, 1000);
      };
    },
    current: () => snapshot,
  };
}

/** All components on a page share one connection to a room. */
const rooms = new Map<string, ReturnType<typeof followRoom>>();

/** The room's live queue. `state` is null until connected. */
export function useQueue() {
  const code = useRoom();
  let room = rooms.get(code);
  if (!room) rooms.set(code, (room = followRoom(code)));
  return useSyncExternalStore(room.subscribe, room.current, onServer);
}

/** Returns a function that changes the room's queue. */
export function useSend() {
  const room = useRoom();
  return useCallback((command: Command) => sendTo(room, command), [room]);
}

/** Returns an error message, or null if it worked. */
async function sendTo(room: string, command: Command): Promise<string | null> {
  try {
    const res = await fetch(`/api/rooms/${room}/queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    return res.ok ? null : (await res.json()).error;
  } catch {
    return "Can't reach openk.";
  }
}
