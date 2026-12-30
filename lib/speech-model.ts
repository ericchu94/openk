import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { constants, setPriority } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { inDir } from "./files";
import { MODEL_DIR, readSamples } from "./separator";

/** Meta's MMS model, made for matching speech in 1,130 languages to its text. 317 MB. */
const MODEL_URL =
  "https://huggingface.co/onnx-community/mms-300m-1130-forced-aligner-ONNX/resolve/main/onnx/model_int8.onnx";
const MODEL_FILE = inDir(MODEL_DIR, "mms-300m-forced-aligner-int8.onnx");

const SCRIPT = path.join(process.cwd(), "lib", "listen.mjs");

// These match listen.mjs.
const SAMPLE_RATE = 16_000;
const SAMPLES_PER_FRAME = 320;
export const FRAMES_PER_SECOND = SAMPLE_RATE / SAMPLES_PER_FRAME;
/** What each of the model's outputs stands for. The first four aren't letters. */
export const LETTERS = "____aienoutsrmkldghybpwcvjzf'qx";

/** Leaves some for the web server, and for separating the next song. */
const THREADS = 8;

/** The log probability of each of LETTERS in each frame, one frame after another. */
export type Heard = { scores: Float32Array };

/** Downloads the model the first time. */
async function getModel() {
  if (await stat(MODEL_FILE).catch(() => null)) return MODEL_FILE;
  console.log("Downloading the model for timing words (317 MB).");
  await mkdir(path.dirname(MODEL_FILE), { recursive: true });
  const partial = `${MODEL_FILE}.part`;
  try {
    const res = await fetch(MODEL_URL);
    if (!res.ok || !res.body) throw new Error(`Downloading returned ${res.status}`);
    const body = Readable.fromWeb(res.body as ReadableStream);
    await pipeline(body, createWriteStream(partial));
    const { size } = await stat(partial);
    const expected = Number(res.headers.get("content-length") ?? size);
    if (size !== expected) throw new Error(`Got ${size} of ${expected} bytes`);
    await rename(partial, MODEL_FILE);
  } finally {
    await rm(partial, { force: true });
  }
  return MODEL_FILE;
}

/**
 * Works out which letters are sung when. Runs on the CPU, about 8 times faster than playing,
 * in a process of its own so the server stays responsive.
 */
export async function listen(vocalsFile: string): Promise<Heard> {
  const model = await getModel();
  const samples = await readSamples(vocalsFile, SAMPLE_RATE);
  const output = await runModel(model, new Uint8Array(samples.buffer));
  return { scores: toLogProbabilities(new Float32Array(new Uint8Array(output).buffer)) };
}

function runModel(model: string, samples: Uint8Array) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, model, String(THREADS)]);
    // Playing songs and separating the next one matter more.
    if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL);
    const output: Buffer[] = [];
    let log = "";
    child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (log = (log + chunk).slice(-4000)));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(output))
        : reject(new Error(`The speech model exited with code ${code}\n${log}`)),
    );
    child.stdin.on("error", () => {}); // it stopped early, which "close" reports
    child.stdin.end(samples);
  });
}

function toLogProbabilities(scores: Float32Array) {
  for (let row = 0; row < scores.length; row += LETTERS.length) {
    const frame = scores.subarray(row, row + LETTERS.length);
    const max = Math.max(...frame);
    const total = max + Math.log(frame.reduce((sum, x) => sum + Math.exp(x - max), 0));
    frame.forEach((x, i) => (frame[i] = x - total));
  }
  return scores;
}
