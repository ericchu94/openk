import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  measureGains,
  separateStems,
  type Device,
  type Gains,
} from "./separator";

const SONGS = path.join(process.cwd(), "songs");
const OUTPUT = path.join(process.cwd(), "output");

export type Kind = "original" | "instrumental" | "vocals";

/** Saved as info.json next to the stems. */
type Info = { seconds: number; device: Device; gains: Gains };

export type Song = {
  name: string;
  running: boolean;
  /** `version` changes with each run. */
  result: (Info & { version: number }) | null;
};

export type Job = {
  status: "running" | "done" | "error";
  /** 0 to 1. Stays 0 while the model loads. */
  progress: number;
  /** Seconds so far, or the total once finished. */
  seconds: number;
};

// The folders hold user data, so keep them out of the build's file tracing.
const inDir = (dir: string, name: string) =>
  path.join(/*turbopackIgnore: true*/ dir, name);

const isWav = (name: string) => /\.wav$/i.test(name);

/** Each song's results go in their own folder, e.g. output/My Song/vocals.wav. */
const resultDir = (name: string) => inDir(OUTPUT, name.slice(0, -4));

/** Path of a song's audio, or null if the name isn't a plain .wav filename. */
export function audioPath(kind: Kind, name: string): string | null {
  if (path.basename(name) !== name || !isWav(name) || name.length <= 4) return null;
  return kind === "original"
    ? inDir(SONGS, name)
    : inDir(resultDir(name), `${kind}.wav`);
}

/** A result counts only if it is newer than its source, in case the song was replaced. */
async function getResult(name: string): Promise<Song["result"]> {
  try {
    const infoFile = inDir(resultDir(name), "info.json");
    const source = await stat(inDir(SONGS, name));
    const { mtimeMs } = await stat(infoFile);
    if (mtimeMs < source.mtimeMs) return null;
    const info: Info = JSON.parse(await readFile(infoFile, "utf8"));
    return { ...info, version: mtimeMs };
  } catch {
    return null;
  }
}

export async function listSongs(): Promise<Song[]> {
  const files = await readdir(/*turbopackIgnore: true*/ SONGS).catch(
    () => [] as string[],
  );
  return Promise.all(
    files
      .filter((name) => audioPath("original", name))
      .sort()
      .map(async (name) => ({
        name,
        running: jobs.get(name)?.status === "running",
        result: await getResult(name),
      })),
  );
}

type StoredJob = Omit<Job, "seconds"> & { startedAt: number; endedAt?: number };

// On globalThis so the page and API routes share it, and it survives hot reloads.
const store = globalThis as typeof globalThis & {
  openkJobs?: Map<string, StoredJob>;
};
const jobs = (store.openkJobs ??= new Map());

const elapsed = (job: StoredJob) =>
  ((job.endedAt ?? performance.now()) - job.startedAt) / 1000;

export function getJob(name: string): Job | null {
  const job = jobs.get(name);
  if (!job) return null;
  return { status: job.status, progress: job.progress, seconds: elapsed(job) };
}

/** Starts separating a song in the background. Does nothing if it is already running. */
export function startJob(name: string) {
  if (jobs.get(name)?.status === "running") return;
  const job: StoredJob = {
    status: "running",
    progress: 0,
    startedAt: performance.now(),
  };
  jobs.set(name, job);

  separate(name, job).then(
    () => {
      job.status = "done";
    },
    (error) => {
      console.error(error);
      job.endedAt = performance.now();
      job.status = "error";
    },
  );
}

async function separate(name: string, job: StoredJob) {
  const source = inDir(SONGS, name);
  await mkdir(OUTPUT, { recursive: true });
  // Work in a temp folder, then rename, so a failed run never leaves partial results.
  const tmp = await mkdtemp(inDir(OUTPUT, ".tmp-"));
  try {
    const device = await separateStems(
      source,
      tmp,
      (progress) => {
        job.progress = Math.max(job.progress, progress);
      },
      () => {
        job.progress = 0;
      },
    );
    const gains = await measureGains(
      source,
      inDir(tmp, "instrumental.wav"),
      inDir(tmp, "vocals.wav"),
    );
    job.endedAt = performance.now();
    const info: Info = { seconds: elapsed(job), device, gains };
    await writeFile(inDir(tmp, "info.json"), JSON.stringify(info));

    await rm(resultDir(name), { recursive: true, force: true });
    await rename(tmp, resultDir(name));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
