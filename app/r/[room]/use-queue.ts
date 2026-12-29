"use client";

import { useSyncExternalStore } from "react";
import type { Command, QueueState } from "@/lib/queue-types";

type Snapshot = { state: QueueState | null; connected: boolean };

let snapshot: Snapshot = { state: null, connected: false };
const initial = snapshot;
const listeners = new Set<() => void>();
let events: EventSource | null = null;

function update(changes: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...changes };
  listeners.forEach((listener) => listener());
}

function connect() {
  const opened = new EventSource("/api/queue");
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

/**
 * All components on a page share one connection.
 *
 * This is an object because the minifier inlines a plain `subscribe` function into the
 * hook. React then sees a new function on every render and reconnects endlessly.
 */
const store = {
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
  onServer: () => initial,
};

/** The live queue. `state` is null until connected. */
export const useQueue = () =>
  useSyncExternalStore(store.subscribe, store.current, store.onServer);

/** Returns an error message, or null if it worked. */
export async function send(command: Command): Promise<string | null> {
  try {
    const res = await fetch("/api/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
    return res.ok ? null : (await res.json()).error;
  } catch {
    return "Can't reach openk.";
  }
}
