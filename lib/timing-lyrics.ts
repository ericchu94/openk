import { chineseSoon } from "./chinese";
import { getTrack } from "./library";
import { getAlignedLyrics, getMatchedLyrics, hasAlignedLyrics } from "./lyrics";
import type { Queue } from "./queue";

// On globalThis so every route shares one line.
const store = globalThis as typeof globalThis & {
  openkTimingLyrics?: boolean;
  openkTimedLyrics?: Set<string>;
};
/** Songs that are done, or failed. Those are tried again when they play. */
const done = (store.openkTimedLyrics ??= new Set());

/**
 * Times the words of every queued song before it plays, one at a time, soonest first. This
 * only needs the CPU, so it doesn't hold up separating the next song. Songs can play
 * before it's done, with their best match.
 *
 * Call this after every change to a queue, and when a song becomes ready.
 */
export async function timeLyrics(getQueues: () => Queue[]) {
  if (store.openkTimingLyrics) return;
  store.openkTimingLyrics = true;
  try {
    let id;
    while ((id = nextInLine(getQueues()))) {
      done.add(id);
      await time(id, getQueues).catch((error) => console.warn("No lyrics yet.", error));
    }
  } finally {
    store.openkTimingLyrics = false;
  }
}

function nextInLine(queues: Queue[]) {
  const waiting = queues
    .filter((queue) => queue.lyricTiming === "aligned")
    .flatMap((queue) =>
      queue.entries().flatMap(({ status, trackId }, songsBefore) => {
        const isWaiting = status === "ready" && trackId && !done.has(trackId);
        return isWaiting ? [{ queue, trackId, songsBefore }] : [];
      }),
    );
  // Rooms that nobody has open go last.
  return waiting.sort(
    (a, b) =>
      Number(b.queue.isOpen) - Number(a.queue.isOpen) || a.songsBefore - b.songsBefore,
  )[0]?.trackId;
}

async function time(id: string, getQueues: () => Queue[]) {
  const track = await getTrack(id);
  if (!track) return;
  // Only takes a moment, so it's known by the time the song plays.
  const lyrics = await getMatchedLyrics(track);
  if (lyrics) void chineseSoon(track, lyrics);
  if (await hasAlignedLyrics(id)) return;
  const show = (isTiming: boolean) =>
    getQueues().forEach((queue) => queue.showTimingLyrics(id, isTiming));
  show(true);
  try {
    await getAlignedLyrics(track);
  } finally {
    show(false);
  }
}
