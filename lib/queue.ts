import { randomUUID } from "node:crypto";
import { onMusicChanged } from "./changes";
import { DATA, inDir, readJson, writeJson } from "./files";
import { addTrack, getTrack } from "./library";
import { getLyrics, getMatchedLyrics } from "./lyrics";
import { LIBRARY, type Command, type Entry, type QueueState } from "./queue-types";
import { getSource } from "./sources";
import { ensureStems } from "./stems";

const FILE = inDir(DATA, "queue.json");

type Listener = (state: QueueState) => void;

/**
 * The one queue that the player and every controller share. It prepares songs in the
 * background, one at a time and in playing order, so they are ready when their turn comes.
 */
class Queue {
  private listeners = new Set<Listener>();
  private preparing = false;
  private reload: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();

  private constructor(private state: QueueState) {}

  static async load() {
    const saved = await readJson<QueueState>(FILE);
    const queue = new Queue({
      current: null,
      upcoming: [],
      playing: false,
      position: 0,
      seek: { id: 0, position: 0 },
      levels: { instrumental: 100, vocals: 0 },
      matchLyrics: true,
      libraryVersion: 0,
      ...saved,
      players: 0,
    });
    // Anything that was underway when the server stopped has to start again.
    for (const entry of queue.entries()) {
      if (entry.status !== "ready" && entry.status !== "error") entry.status = "waiting";
    }
    onMusicChanged(() => queue.musicChanged());
    void queue.prepare();
    return queue;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Tells open pages to reload, once for a burst of changes. */
  musicChanged() {
    clearTimeout(this.reload);
    this.reload = setTimeout(() => {
      this.state.libraryVersion++;
      this.changed();
    }, 200);
  }

  connectPlayer() {
    this.state.players++;
    this.notify();
    let connected = true;
    return () => {
      if (!connected) return;
      connected = false;
      this.state.players--;
      this.notify();
    };
  }

  async run(command: Command) {
    const { state } = this;
    switch (command.type) {
      case "add":
        await this.add(command.source, command.songId);
        break;
      case "remove":
        state.upcoming = state.upcoming.filter((e) => e.key !== command.key);
        break;
      case "playNext": {
        const entry = state.upcoming.find((e) => e.key === command.key);
        if (entry) {
          state.upcoming = [entry, ...state.upcoming.filter((e) => e !== entry)];
        }
        break;
      }
      case "retry": {
        const entry = this.entries().find((e) => e.key === command.key);
        if (entry?.status === "error") entry.status = "waiting";
        break;
      }
      case "play":
      case "pause":
        state.playing = command.type === "play";
        break;
      case "skip":
        this.next();
        break;
      case "ended":
        if (state.current?.key === command.key) this.next();
        break;
      case "seek":
        state.position = command.position;
        state.seek = { id: state.seek.id + 1, position: command.position };
        break;
      case "level":
        state.levels[command.stem] = command.value;
        break;
      case "matchLyrics":
        state.matchLyrics = command.on;
        break;
      case "position":
        if (state.current?.key !== command.key) return;
        state.position = command.position;
        this.notify(); // too frequent to save every time
        return;
    }
    this.changed();
    void this.prepare();
  }

  private entries() {
    return [this.state.current, ...this.state.upcoming].filter((e) => e !== null);
  }

  private async add(source: string, songId: string) {
    const entry = await createEntry(source, songId);
    this.state.upcoming.push(entry);
    if (!this.state.current) {
      this.next();
      this.state.playing = true;
    }
  }

  private next() {
    this.state.current = this.state.upcoming.shift() ?? null;
    this.state.position = 0;
    if (!this.state.current) this.state.playing = false;
  }

  private changed() {
    this.notify();
    const snapshot = structuredClone(this.state);
    this.saving = this.saving
      .then(() => writeJson(FILE, snapshot))
      .catch((error) => console.error("Couldn't save the queue.", error));
  }

  private notify() {
    this.listeners.forEach((listener) => listener(this.state));
  }

  private async prepare() {
    if (this.preparing) return;
    this.preparing = true;
    try {
      // Looks again each time, because the order may have changed.
      let entry;
      while ((entry = this.entries().find((e) => e.status === "waiting"))) {
        await this.prepareEntry(entry);
      }
    } finally {
      this.preparing = false;
    }
  }

  private async prepareEntry(entry: Entry) {
    const update = (changes: Partial<Entry>) => {
      Object.assign(entry, changes);
      this.changed();
    };
    try {
      update({ status: "downloading", progress: 0 });
      const trackId =
        entry.source === LIBRARY
          ? entry.songId
          : await addTrack(entry.source, entry.songId);
      const track = await getTrack(trackId);
      if (!track) throw new Error("Song not found");

      if (entry.source !== LIBRARY) this.state.libraryVersion++;
      update({ status: "separating" });
      const stems = await ensureStems(track, (progress) => {
        if (progress === entry.progress) return;
        entry.progress = progress;
        this.notify();
      });
      // Fetch these now so they're saved by the time the song plays. It can play without.
      const lyrics = this.state.matchLyrics ? getMatchedLyrics : getLyrics;
      await lyrics(track).catch((error) => console.warn("No lyrics yet.", error));
      update({ status: "ready", progress: 1, trackId, stems });
    } catch (error) {
      console.error(`Couldn't prepare ${entry.title}.`, error);
      update({ status: "error" });
    }
  }
}

async function createEntry(source: string, songId: string): Promise<Entry> {
  const base = {
    key: randomUUID(),
    source,
    songId,
    status: "waiting" as const,
    progress: 0,
    trackId: null,
    stems: null,
  };
  const song =
    source === LIBRARY ? await getTrack(songId) : await getSource(source)?.track(songId);
  if (!song) throw new Error("Song not found");

  const { title, artist, album, duration } = song;
  const image =
    "cover" in song
      ? song.cover && `/api/tracks/${songId}/cover`
      : song.image && `/api/image/${source}/${song.image}`;
  return { ...base, title, artist, album, duration, image };
}

// On globalThis so every route shares one queue, and it survives hot reloads.
const store = globalThis as typeof globalThis & { openkQueue?: Promise<Queue> };

export const getQueue = () => (store.openkQueue ??= Queue.load());
