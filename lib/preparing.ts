import { musicChanged } from "./changes";
import { chineseSoon } from "./chinese";
import { addTrack, getTrack } from "./library";
import { getLyrics, getMatchedLyrics } from "./lyrics";
import type { Queue } from "./queue";
import type { Entry } from "./queue-types";
import { ensureStems } from "./stems";
import { timeLyrics } from "./timing-lyrics";

type Waiting = { queue: Queue; entry: Entry; songsBefore: number };

// On globalThis so every route shares one line.
const store = globalThis as typeof globalThis & {
  openkPreparing?: boolean;
  openkCurrentSong?: { entry: Entry; stop: AbortController };
};
/** When each room last had a song prepared, so they take turns. */
const lastTurn = new WeakMap<Queue, number>();

/**
 * Prepares every room's songs in the background, one at a time, since each takes the whole
 * GPU. The songs that play soonest go first, and rooms take turns, so a long queue in one
 * doesn't hold up the others.
 *
 * Call this after every change to a queue. It also stops work on a song that no room wants
 * any more.
 */
export async function prepareSongs(getQueues: () => Queue[]) {
  // Songs that were prepared earlier may still need this.
  void timeLyrics(getQueues);
  if (store.openkPreparing) {
    const { entry, stop } = store.openkCurrentSong ?? {};
    if (entry && !isWanted(entry, getQueues())) stop?.abort();
    return;
  }
  store.openkPreparing = true;
  try {
    // Looks again each time, because the order may have changed.
    let next;
    while ((next = nextInLine(getQueues()))) {
      lastTurn.set(next.queue, Date.now());
      await prepare(next, getQueues);
    }
  } finally {
    store.openkPreparing = false;
  }
}

function nextInLine(queues: Queue[]): Waiting | undefined {
  const waiting = queues.flatMap((queue) =>
    queue.entries().flatMap((entry, songsBefore) => {
      return entry.status === "waiting" ? [{ queue, entry, songsBefore }] : [];
    }),
  );
  // Rooms that nobody has open go last.
  return waiting.sort(
    (a, b) =>
      Number(b.queue.isOpen) - Number(a.queue.isOpen) ||
      a.songsBefore - b.songsBefore ||
      (lastTurn.get(a.queue) ?? 0) - (lastTurn.get(b.queue) ?? 0),
  )[0];
}

const isSameSong = (a: Entry, b: Entry) => a.source === b.source && a.songId === b.songId;

const isWanted = (entry: Entry, queues: Queue[]) =>
  queues.some((queue) => queue.entries().some((other) => isSameSong(other, entry)));

async function prepare({ queue, entry }: Waiting, getQueues: () => Queue[]) {
  const stop = new AbortController();
  store.openkCurrentSong = { entry, stop };
  try {
    queue.update(entry, { status: "downloading", progress: 0 });
    const trackId = await addTrack(entry.source, entry.songId);
    const track = await getTrack(trackId);
    if (!track) throw new Error("Song not found");

    musicChanged();
    queue.update(entry, { status: "separating" });
    const stems = await ensureStems(
      track,
      (progress) => queue.showProgress(entry, progress),
      stop.signal,
    );
    // Fetch these now so they're saved by the time the song plays. It can play without.
    const lyrics = queue.lyricTiming === "original" ? getLyrics : getMatchedLyrics;
    const found = await lyrics(track).catch((error) => {
      console.warn("No lyrics yet.", error);
      return null;
    });
    if (found && queue.romanization === "auto") await chineseSoon(track, found);

    const ready = { status: "ready", progress: 1, trackId, stems } as const;
    queue.update(entry, ready);
    // Other rooms may be waiting for the same song.
    for (const other of getQueues()) {
      for (const same of other.entries()) {
        if (isSameSong(same, entry) && same.status === "waiting")
          other.update(same, ready);
      }
    }
    // This goes on while the next song is separated.
    void timeLyrics(getQueues);
  } catch (error) {
    if (stop.signal.aborted) return resume(entry, queue);
    console.error(`Couldn't prepare ${entry.title}.`, error);
    queue.failed(entry);
  }
}

/** The song may have been queued again, by going back to it, while it was being stopped. */
function resume(entry: Entry, queue: Queue) {
  if (queue.entries().includes(entry)) queue.update(entry, { status: "waiting" });
}
