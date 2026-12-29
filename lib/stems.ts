import { mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { toSeparable } from "./convert";
import { inDir, readJson, writeJson } from "./files";
import { trackFile, type Track } from "./library";
import { measureGains, MODEL, separateStems, type Device, type Gains } from "./separator";

export type Stem = "instrumental" | "vocals";

/** Saved as info.json next to the stems. */
type Info = { seconds: number; device: Device; gains: Gains };

/** `version` changes with each run. */
export type StemsResult = Info & { version: number };

// Each model gets its own folder, so trying another one keeps earlier results.
const stemsDir = (id: string) => trackFile(id, "stems", MODEL.replace(/\.[^.]+$/, ""));

export const stemFile = (id: string, stem: Stem) => inDir(stemsDir(id), `${stem}.flac`);

export async function getStems(id: string): Promise<StemsResult | null> {
  const file = inDir(stemsDir(id), "info.json");
  const info = await readJson<Info>(file);
  return info && { ...info, version: (await stat(file)).mtimeMs };
}

/** Returns the song's stems, separating it first if that hasn't been done. */
export async function ensureStems(
  track: Track,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
): Promise<StemsResult> {
  const existing = await getStems(track.id);
  if (existing) return existing;

  const started = performance.now();
  const parent = trackFile(track.id, "stems");
  await mkdir(parent, { recursive: true });
  // Work in a temp folder, then rename, so a failed run never leaves partial results.
  const tmp = await mkdtemp(inDir(parent, ".tmp-"));
  try {
    const source = await toSeparable(trackFile(track.id, track.audio), tmp);
    const device = await separateStems(source, tmp, onProgress, signal);
    const gains = await measureGains(
      source,
      inDir(tmp, "instrumental.flac"),
      inDir(tmp, "vocals.flac"),
    );
    await rm(inDir(tmp, "source.flac"), { force: true });
    const seconds = (performance.now() - started) / 1000;
    const info: Info = { seconds, device, gains };
    await writeJson(inDir(tmp, "info.json"), info);
    await rm(stemsDir(track.id), { recursive: true, force: true });
    await rename(tmp, stemsDir(track.id));
    return { ...info, version: Date.now() };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
