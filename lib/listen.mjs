// Runs the speech model in a process of its own, started by speech-model.ts. The model
// blocks whatever it runs in until it's done, which would freeze the web server.
//
// Usage: node listen.mjs <model file> <threads>
// Reads mono 16 kHz samples from stdin, and writes the model's scores to stdout: one row
// for every 20 ms. Both are 32-bit floats.
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { InferenceSession, Tensor } from "onnxruntime-node";

const SAMPLE_RATE = 16_000;
const SAMPLES_PER_FRAME = 320;
/** Long audio is heard in pieces, which overlap so none starts or ends mid-word. */
const PIECE = 30 * SAMPLE_RATE;
const OVERLAP = 4 * SAMPLE_RATE;

const [modelFile, threads] = process.argv.slice(2);
const input = await buffer(process.stdin);
const samples = new Float32Array(new Uint8Array(input).buffer);
const model = await InferenceSession.create(modelFile, {
  intraOpNumThreads: Number(threads),
});

const step = PIECE - 2 * OVERLAP;
for (let from = 0; from < samples.length; from += step) {
  const start = Math.max(0, from - OVERLAP);
  const piece = normalize(samples.slice(start, from + step + OVERLAP));
  // The last few samples can be too short for the model.
  if (piece.length < 2 * SAMPLES_PER_FRAME) break;
  const tensor = new Tensor("float32", piece, [1, piece.length]);
  const output = (await model.run({ [model.inputNames[0]]: tensor }))[
    model.outputNames[0]
  ];
  const letters = output.dims[2];
  const skip = ((from - start) / SAMPLES_PER_FRAME) * letters;
  const keep = (step / SAMPLES_PER_FRAME) * letters;
  const scores = output.data.slice(skip, skip + keep);
  if (!process.stdout.write(new Uint8Array(scores.buffer))) {
    await once(process.stdout, "drain");
  }
}

/** The model expects samples with an average of 0 and a standard deviation of 1. */
function normalize(samples) {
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
