import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export const MODEL = "UVR-MDX-NET-Inst_HQ_3.onnx";
export const MODEL_DIR = path.join(process.cwd(), "models");

export type Device = "gpu" | "cpu";
const GPU_RETRY_MS = 5000;
type OnProgress = (progress: number) => void;

/** Writes instrumental.flac and vocals.flac into `outDir`, and returns the device that was used. */
export async function separateStems(
  source: string,
  outDir: string,
  onProgress: OnProgress,
  signal: AbortSignal,
): Promise<Device> {
  const gpuDir = process.env.OPENK_GPU_DIR;
  if (gpuDir) {
    // The GPU can run out of memory for a moment, and the CPU is much slower, so try twice.
    for (const isLastTry of [false, true]) {
      try {
        await separateOnGpu(gpuDir, source, outDir, onProgress, signal);
        return "gpu";
      } catch (error) {
        signal.throwIfAborted();
        const plan = isLastTry ? "Using the CPU instead" : "Trying again";
        console.warn(`GPU separation failed. ${plan}.`, error);
        onProgress(0);
        if (!isLastTry) await setTimeout(GPU_RETRY_MS, undefined, { signal });
      }
    }
  }
  await runSeparator(
    "audio-separator",
    source,
    outDir,
    MODEL_DIR,
    [],
    onProgress,
    signal,
  );
  return "cpu";
}

/** Runs the Windows DirectML install from WSL, which needs Windows-style paths. */
async function separateOnGpu(
  gpuDir: string,
  source: string,
  outDir: string,
  onProgress: OnProgress,
  signal: AbortSignal,
) {
  const windowsPath = async (p: string) =>
    (await run("wslpath", ["-w", p])).stdout.trimEnd();
  await runSeparator(
    `${gpuDir}/venv/Scripts/audio-separator.exe`,
    await windowsPath(source),
    await windowsPath(outDir),
    `${await windowsPath(gpuDir)}\\models`,
    ["--use_directml"],
    onProgress,
    signal,
  );
}

// Matches audio-separator's progress bar, e.g. "25%|██▌       | 2/8 [00:03<00:11,  1.99s/it]".
// The "it" unit tells it apart from the model download bar, which counts bytes.
const PROGRESS = /\|\s*(\d+)\/(\d+) \[[^\]]*(?:it\/s|s\/it)/g;
/** How much of the total progress the first of the two bars counts for. */
const FIRST_BAR_SHARE = 0.8;

function runSeparator(
  command: string,
  source: string,
  outDir: string,
  modelDir: string,
  extraArgs: string[],
  onProgress: OnProgress,
  signal: AbortSignal,
) {
  const args = [
    source,
    "--model_filename",
    MODEL,
    "--model_file_dir",
    modelDir,
    "--output_dir",
    outDir,
    "--output_format",
    "FLAC",
    "--custom_output_names",
    JSON.stringify({ Instrumental: "instrumental", Vocals: "vocals" }),
    ...extraArgs,
  ];
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "ignore", "pipe"],
      signal,
    });
    let log = "";
    let lastBar = 0;
    let firstBarDone = false;
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      log = (log + chunk).slice(-4000);
      const last = [...log.matchAll(PROGRESS)].at(-1);
      if (!last) return;
      const bar = Number(last[1]) / Number(last[2]);
      // audio-separator fills one bar while the model runs, then a second, quicker one.
      if (bar < lastBar) firstBarDone = true;
      lastBar = bar;
      onProgress(
        firstBarDone
          ? FIRST_BAR_SHARE + bar * (1 - FIRST_BAR_SHARE)
          : bar * FIRST_BAR_SHARE,
      );
    });
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`audio-separator exited with code ${code}\n${log}`)),
    );
  });
}

export type Gains = { instrumental: number; vocals: number };

/**
 * audio-separator scales each stem separately to avoid clipping, which shifts the balance
 * between them. This finds the gains that restore the original balance: a least-squares fit
 * of the two stems to the original, scaled so the louder gain is 1 and nothing clips.
 */
export async function measureGains(
  source: string,
  instrumental: string,
  vocals: string,
): Promise<Gains> {
  const [o, a, b] = await Promise.all([source, instrumental, vocals].map(readSamples));
  let aa = 0,
    bb = 0,
    ab = 0,
    ao = 0,
    bo = 0;
  for (let i = 0; i < Math.min(o.length, a.length, b.length); i++) {
    aa += a[i] * a[i];
    bb += b[i] * b[i];
    ab += a[i] * b[i];
    ao += a[i] * o[i];
    bo += b[i] * o[i];
  }
  const det = aa * bb - ab * ab;
  const gainA = (ao * bb - bo * ab) / det;
  const gainB = (bo * aa - ao * ab) / det;
  // One stem can be silent, which leaves nothing to balance.
  if (!(gainA > 0 && gainB > 0 && Number.isFinite(gainA + gainB))) {
    return { instrumental: 1, vocals: 1 };
  }
  const max = Math.max(gainA, gainB);
  return { instrumental: gainA / max, vocals: gainB / max };
}

export const SAMPLE_RATE = 8000;

/**
 * Mono samples. The default low rate is plenty for comparing levels, and small enough for
 * long songs.
 */
export async function readSamples(file: string, sampleRate = SAMPLE_RATE) {
  const { stdout } = await run(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "f32le",
      "-",
    ],
    { encoding: "buffer", maxBuffer: 2 ** 30 },
  );
  return new Float32Array(
    stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)),
  );
}
