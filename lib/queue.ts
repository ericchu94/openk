import { randomUUID } from "node:crypto";
import { utimes } from "node:fs/promises";
import { inDir, readJson, writeJson } from "./files";
import { History } from "./history";
import { findInLibrary, listTracks } from "./library";
import type { Command, Entry, QueueState } from "./queue-types";
import { pickRandomSong } from "./random-song";
import { getSource } from "./sources";
import { getStems } from "./stems";

/** Further into a song than this, "previous" restarts it instead of leaving it. */
const RESTART_AFTER_SECONDS = 3;

type Listener = (state: QueueState) => void;

/** A room's queue and settings, shared by its player and every controller. */
export class Queue {
  private listeners = new Set<Listener>();
  private picking = false;
  private reload: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<unknown> = Promise.resolve();
  private goingBack: Promise<void> = Promise.resolve();

  private constructor(
    private state: QueueState,
    private file: string,
    readonly history: History,
    /** Prepares waiting songs in the background. */
    private prepare: () => void,
  ) {}

  /** Reads a room from its folder, which can be empty. Call `resume` to get it going. */
  static async load(dir: string, prepare: () => void) {
    const file = inDir(dir, "queue.json");
    const saved = await readJson<QueueState>(file);
    const state: QueueState = {
      current: null,
      upcoming: [],
      playing: false,
      skipping: false,
      position: 0,
      seek: { id: 0, position: 0 },
      levels: { instrumental: 100, vocals: 0 },
      lyricTiming: "aligned",
      romanization: "auto",
      autoplay: true,
      libraryVersion: 0,
      historyVersion: 0,
      ...saved,
      players: 0,
    };
    const history = new History(inDir(dir, "history.json"));
    const queue = new Queue(state, file, history, prepare);
    // Anything that was underway when the server stopped has to start again.
    for (const entry of queue.entries()) {
      entry.timingLyrics = false;
      if (entry.status !== "ready" && entry.status !== "error") entry.status = "waiting";
    }
    return queue;
  }

  /** Carries on with what was underway when the server stopped. */
  resume() {
    this.prepare();
    if (this.state.current) void this.pickNext();
  }

  /** Whether any player or controller has the room open. */
  get isOpen() {
    return this.listeners.size > 0;
  }

  get lyricTiming() {
    return this.state.lyricTiming;
  }

  get romanization() {
    return this.state.romanization;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.state);
    // Counts as using the room, even if nothing changes.
    const now = new Date();
    utimes(this.file, now, now).catch(() => {}); // there is no file yet in a new room
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Tells open pages to reload, once for a burst of changes. */
  musicChanged() {
    clearTimeout(this.reload);
    this.reload = setTimeout(() => {
      this.state.libraryVersion++;
      this.notify();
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
    const { current: before, playing } = state;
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
          entry.random = false;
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
        if (this.shouldWait()) state.skipping = true;
        else this.next();
        break;
      case "previous":
        state.skipping = false;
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
      case "lyricTiming":
        state.lyricTiming = command.value;
        break;
      case "romanization":
        state.romanization = command.value;
        break;
      case "autoplay":
        state.autoplay = command.on;
        if (!command.on) state.upcoming = state.upcoming.filter((e) => !e.random);
        break;
      case "position":
        if (state.current?.key !== command.key) return;
        state.position = command.position;
        this.notify(); // too frequent to save every time
        return;
    }
    this.finishSkip();
    this.changed();
    this.prepare();
    // Turning it on with nothing playing starts a song.
    const turnedOn = command.type === "autoplay" && command.on;
    if (state.current || before || turnedOn) void this.pickNext(playing || turnedOn);
  }

  /**
   * Queues a random song if nothing is up next, early enough to prepare it while the
   * current one plays. If that one has already ended, the random song takes its place.
   */
  private async pickNext(playing = this.state.playing, onlyPrepared = false) {
    const { state } = this;
    const isNeeded = () => state.autoplay && state.upcoming.length === 0;
    if (this.picking || !isNeeded()) return;
    this.picking = true;
    try {
      const avoid = state.current ? [state.current] : [];
      const song = await pickRandomSong(avoid, {
        history: await this.history.list(),
        onlyPrepared,
      });
      const entry = song && (await createEntry(song.source, song.songId));
      // Something may have been queued in the meantime.
      if (!entry || !isNeeded()) return;
      state.upcoming.push({ ...entry, random: true });
      if (!state.current) {
        this.next();
        state.playing = playing;
      }
      this.finishSkip();
      this.changed();
      this.prepare();
    } catch (error) {
      console.error("Couldn't pick a random song.", error);
    } finally {
      this.picking = false;
    }
    // The song may have started right away, which leaves nothing after it again.
    if (state.current?.random && isNeeded()) void this.pickNext();
  }

  /** The current song, then the ones up next. */
  entries() {
    return [this.state.current, ...this.state.upcoming].filter((e) => e !== null);
  }

  private async add(source: string, songId: string) {
    const entry = await createEntry(source, songId);
    // Goes ahead of a random song, which is only there in case nothing else is.
    const random = this.state.upcoming.findIndex((e) => e.random);
    this.state.upcoming.splice(random < 0 ? Infinity : random, 0, entry);
    if (!this.state.current) {
      this.next();
      this.state.playing = true;
    }
  }

  /** Whether skipping now would swap a song that is playing for silence. */
  private shouldWait() {
    const { current, upcoming, playing } = this.state;
    const isHeard = playing && current?.status === "ready";
    return isHeard && upcoming.length > 0 && !isSettled(upcoming[0]);
  }

  /** Skips if that was waiting for the next song, and there is nothing to wait for now. */
  private finishSkip() {
    const { state } = this;
    if (!state.skipping || this.shouldWait()) return false;
    state.skipping = false;
    // If the next song failed or was removed, the current one just goes on.
    if (state.upcoming[0]?.status !== "ready") return false;
    this.next();
    return true;
  }

  private next() {
    this.state.skipping = false;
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
    const [last] =
      state.position > RESTART_AFTER_SECONDS ? [] : await this.history.list();
    if (!last) return this.seek(0);

    const entry = await createEntry(last.source, last.songId);
    await this.history.remove(last.key);
    state.historyVersion++;
    if (state.current) {
      // Not a copy, since it may still be getting prepared.
      state.current.random = false;
      state.upcoming.unshift(state.current);
    }
    state.current = { ...entry, playedAt: last.playedAt };
    state.position = 0;
    state.playing = true;
  }

  private remember(entry: Entry, playedAt: string) {
    const { key, source, songId, title, artist, album, duration, image } = entry;
    this.history
      .add({ key, source, songId, title, artist, album, duration, image, playedAt })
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
      .then(() => writeJson(this.file, snapshot))
      .catch((error) => console.error("Couldn't save the queue.", error));
  }

  private notify() {
    this.listeners.forEach((listener) => listener(this.state));
  }

  update(entry: Entry, changes: Partial<Entry>) {
    Object.assign(entry, changes);
    const skipped = this.finishSkip();
    this.changed();
    if (skipped) void this.pickNext();
  }

  showProgress(entry: Entry, progress: number) {
    if (progress === entry.progress) return;
    entry.progress = progress;
    this.notify(); // too frequent to save every time
  }

  showTimingLyrics(trackId: string, isTiming: boolean) {
    const entries = this.entries().filter((entry) => entry.trackId === trackId);
    if (entries.length === 0) return;
    for (const entry of entries) entry.timingLyrics = isTiming;
    this.notify();
  }

  /** Call when a song can't be prepared. */
  failed(entry: Entry) {
    const { skipping } = this.state;
    this.update(entry, { status: "error" });
    if (!entry.random) return;
    // Nobody asked for this one, so replace it with a song that is sure to work.
    const { playing } = this.state;
    if (this.state.current === entry) this.next();
    else {
      this.state.upcoming = this.state.upcoming.filter((e) => e !== entry);
      this.state.skipping = skipping;
    }
    this.changed();
    void this.pickNext(playing, true);
  }
}

/** Whether a song is done being prepared, or can't be. */
const isSettled = ({ status }: Entry) => status === "ready" || status === "error";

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
