import { randomInt } from "node:crypto";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { onMusicChanged } from "./changes";
import { DATA, inDir } from "./files";
import { prepareSongs } from "./preparing";
import { Queue } from "./queue";
import { isRoomCode, ROOM_CODE_LENGTH, ROOM_CODE_LETTERS } from "./room-code";

const ROOMS = inDir(DATA, "rooms");
const UNUSED_MS = 7 * 24 * 60 * 60_000;

/** Rooms that are in use, by code. Each has its own queue, history and settings. */
type Rooms = Map<string, Promise<Queue | null>>;

// On globalThis so every route shares the same rooms, and they survive hot reloads.
const store = globalThis as typeof globalThis & {
  openkRooms?: Rooms;
  openkQueues?: Map<string, Queue>;
  openkRoomsReady?: Promise<void>;
};
const rooms: Rooms = (store.openkRooms ??= new Map());
/** The same rooms, once loaded. */
const queues: Map<string, Queue> = (store.openkQueues ??= new Map());

const prepare = () => void prepareSongs(() => [...queues.values()]);

const start = () =>
  (store.openkRoomsReady ??= (async () => {
    onMusicChanged(() => queues.forEach((queue) => queue.musicChanged()));
    await mkdir(ROOMS, { recursive: true });
    await keepOldQueue();
    await deleteUnused();
  })());

/** Null if there is no such room, or it was deleted. */
export async function getRoom(code: string): Promise<Queue | null> {
  if (!isRoomCode(code)) return null;
  await start();
  let room = rooms.get(code);
  if (!room) {
    room = load(code);
    rooms.set(code, room);
    // Don't remember failures: anyone can ask for any code.
    room.then(
      (queue) => queue ?? rooms.delete(code),
      () => rooms.delete(code),
    );
  }
  return room;
}

async function load(code: string) {
  const dir = inDir(ROOMS, code);
  if (!(await stat(dir).catch(() => null))) return null;
  const queue = await Queue.load(dir, prepare);
  queues.set(code, queue);
  queue.resume();
  return queue;
}

export const noSuchRoom = () =>
  Response.json({ error: "This room has ended." }, { status: 404 });

/** Returns the new room's code. */
export async function createRoom(): Promise<string> {
  await start();
  await deleteUnused();
  return makeRoom();
}

async function makeRoom(): Promise<string> {
  for (;;) {
    const code = Array.from(
      { length: ROOM_CODE_LENGTH },
      () => ROOM_CODE_LETTERS[randomInt(ROOM_CODE_LETTERS.length)],
    ).join("");
    // Fails if the code is taken.
    const isNew = await mkdir(inDir(ROOMS, code)).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "EEXIST") return false;
        throw error;
      },
    );
    if (isNew) return code;
  }
}

/** Before there were rooms, there was one queue. It becomes a room. */
async function keepOldQueue() {
  const names = ["queue.json", "history.json"];
  const exist = await Promise.all(
    names.map((name) => stat(inDir(DATA, name)).catch(() => null)),
  );
  const old = names.filter((_, i) => exist[i]);
  if (old.length === 0) return;
  const code = await makeRoom();
  for (const name of old) await rename(inDir(DATA, name), inDir(ROOMS, code, name));
  console.log(`Your queue from before is now room ${code}.`);
}

/** Deletes rooms that nobody has used for a while. Prepared songs stay. */
async function deleteUnused() {
  for (const code of (await readdir(ROOMS)).filter(isRoomCode)) {
    const dir = inDir(ROOMS, code);
    if (queues.get(code)?.isOpen) continue;
    const used = await Promise.all(
      [dir, inDir(dir, "queue.json")].map((file) => stat(file).catch(() => null)),
    );
    const lastUsed = Math.max(...used.map((found) => found?.mtimeMs ?? 0));
    if (Date.now() - lastUsed < UNUSED_MS) continue;
    rooms.delete(code);
    queues.delete(code);
    await rm(dir, { recursive: true, force: true });
  }
}
