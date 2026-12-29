import { randomUUID } from "node:crypto";
import { onMusicChanged } from "./changes";
import { DATA, inDir, readJson, writeJson } from "./files";
import { addToHistory, getHistory, removeFromHistory } from "./history";
import { addTrack, findInLibrary, getTrack, listTracks } from "./library";
import { getLyrics, getMatchedLyrics } from "./lyrics";
import type { Command, Entry, QueueState } from "./queue-types";
import { getSource } from "./sources";
import { ensureStems, getStems } from "./stems";

const FILE = inDir(DATA, "queue.json");

/** Further into a song than this, "previous" restarts it instead of leaving it. */
const RESTART_AFTER_SECONDS = 3;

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
  private goingBack: Promise<void> = Promise.resolve();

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
      historyVersion: 0,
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
      case "remove": {
        const entry = state.upcoming.find((e) => e.key === command.key);
        state.upcoming = state.upcoming.filter((e) => e !== entry);
        if (entry?.playedAt) this.remember(entry, entry.playedAt);
        break;
      }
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
      case "previous":
        // One at a time, so two quick taps go back two songs.
        this.goingBack = this.goingBack.catch(() => {}).then(() => this.previous());
        await this.goingBack;
        break;
      case "ended":
        if (state.current?.key === command.key) this.next();
        break;
      case "seek":
        this.seek(command.position);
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
    const { current, position } = this.state;
    // Songs skipped before they made a sound don't count as played, but ones that came
    // from the history go back to it.
    const playedAt = position > 0 ? new Date().toISOString() : current?.playedAt;
    if (current && playedAt) this.remember(current, playedAt);
    this.state.current = this.state.upcoming.shift() ?? null;
    this.state.position = 0;
    if (!this.state.current) this.state.playing = false;
  }

  private seek(position: number) {
    this.state.position = position;
    this.state.seek = { id: this.state.seek.id + 1, position };
  }

  /** Restarts the song, or goes back to the one before if this one has only just begun. */
  private async previous() {
    const { state } = this;
    const [last] = state.position > RESTART_AFTER_SECONDS ? [] : await getHistory();
    if (!last) return this.seek(0);

    const entry = await createEntry(last.source, last.songId);
    await removeFromHistory(last.key);
    state.historyVersion++;
    if (state.current) state.upcoming.unshift(state.current);
    state.current = { ...entry, playedAt: last.playedAt };
    state.position = 0;
    state.playing = true;
  }

  private remember(entry: Entry, playedAt: string) {
    const { key, source, songId, title, artist, album, duration, image } = entry;
    addToHistory({ key, source, songId, title, artist, album, duration, image, playedAt })
      .then(() => {
        this.state.historyVersion++;
        this.changed();
      })
      .catch((error) => console.error("Couldn't save the history.", error));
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
      const trackId = await addTrack(entry.source, entry.songId);
      const track = await getTrack(trackId);
      if (!track) throw new Error("Song not found");

      this.state.libraryVersion++;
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
  const song = await getSource(source)?.track(songId);
  if (!song) throw new Error("Song not found");

  const { title, artist, album, duration } = song;
  const image = song.image && `/api/image/${source}/${song.image}`;
  const info = { title, artist, album, duration, image };
  const base = { key: randomUUID(), source, songId, ...info };

  // Songs prepared earlier can play right away, even while another is being prepared.
  const track = findInLibrary(await listTracks(), source, song);
  const stems = track && (await getStems(track.id));
  return stems
    ? { ...base, status: "ready", progress: 1, trackId: track.id, stems }
    : { ...base, status: "waiting", progress: 0, trackId: null, stems: null };
}

// On globalThis so every route shares one queue, and it survives hot reloads.
const store = globalThis as typeof globalThis & { openkQueue?: Promise<Queue> };

export const getQueue = () => (store.openkQueue ??= Queue.load());
