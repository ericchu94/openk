import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { inDir } from "./files";
import { MODEL_DIR, readSamples } from "./separator";

/** Meta's MMS model, made for matching speech in 1,130 languages to its text. 317 MB. */
const MODEL_URL =
  "https://huggingface.co/onnx-community/mms-300m-1130-forced-aligner-ONNX/resolve/main/onnx/model_int8.onnx";
const MODEL_FILE = inDir(MODEL_DIR, "mms-300m-forced-aligner-int8.onnx");

const SAMPLE_RATE = 16_000;
const SAMPLES_PER_FRAME = 320;
export const FRAMES_PER_SECOND = SAMPLE_RATE / SAMPLES_PER_FRAME;
/** What each of the model's outputs stands for. The first four aren't letters. */
export const LETTERS = "____aienoutsrmkldghybpwcvjzf'qx";

/** Long audio is heard in pieces, which overlap so none starts or ends mid-word. */
const PIECE = 30 * SAMPLE_RATE;
const OVERLAP = 4 * SAMPLE_RATE;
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

/** Works out which letters are sung when. Runs on the CPU, about 8 times faster than playing. */
export async function listen(vocalsFile: string): Promise<Heard> {
  const samples = await readSamples(vocalsFile, SAMPLE_RATE);
  const model = await InferenceSession.create(await getModel(), {
    intraOpNumThreads: THREADS,
  });
  try {
    const pieces: Float32Array[] = [];
    const step = PIECE - 2 * OVERLAP;
    for (let from = 0; from < samples.length; from += step) {
      const start = Math.max(0, from - OVERLAP);
      const piece = normalize(samples.slice(start, from + step + OVERLAP));
      // The last few samples can be too short for the model.
      if (piece.length < 2 * SAMPLES_PER_FRAME) break;
      const input = new Tensor("float32", piece, [1, piece.length]);
      const output = (await model.run({ [model.inputNames[0]]: input }))[
        model.outputNames[0]
      ];
      const skip = ((from - start) / SAMPLES_PER_FRAME) * LETTERS.length;
      const keep = (step / SAMPLES_PER_FRAME) * LETTERS.length;
      pieces.push((output.data as Float32Array).slice(skip, skip + keep));
    }
    const scores = new Float32Array(pieces.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const piece of pieces) {
      scores.set(piece, at);
      at += piece.length;
    }
    return { scores: toLogProbabilities(scores) };
  } finally {
    await model.release();
  }
}

/** The model expects samples with an average of 0 and a standard deviation of 1. */
function normalize(samples: Float32Array) {
  let sum = 0;
  let squares = 0;
  for (const sample of samples) {
    sum += sample;
    squares += sample ** 2;
  }
  const mean = sum / samples.length;
  const deviation = Math.sqrt(squares / samples.length - mean ** 2 + 1e-7);
  return samples.map((sample) => (sample - mean) / deviation);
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
