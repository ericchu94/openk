import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inDir } from "./files";

const run = promisify(execFile);

/** Formats audio-separator can open. It can't read M4A, for example. */
const READABLE = /\.(flac|wav|mp3|ogg|opus)$/i;

/** LUFS. Mixed-down surround is far quieter than normal songs, so it's raised to this. */
const TARGET_LOUDNESS = -10;

/**
 * Returns a version of the song that audio-separator can open: the song itself if possible,
 * or a stereo FLAC copy written to `dir`.
 */
export async function toSeparable(source: string, dir: string): Promise<string> {
  const isSurround = (await countChannels(source)) > 2;
  if (READABLE.test(source) && !isSurround) return source;

  const filters = ["aformat=sample_fmts=fltp:channel_layouts=stereo"];
  if (isSurround) {
    const gain = TARGET_LOUDNESS - (await measureLoudness(source, filters[0]));
    if (Number.isFinite(gain)) {
      filters.push(
        `volume=${gain.toFixed(2)}dB`,
        "alimiter=limit=0.97:level=0:latency=1",
      );
    }
  }
  const copy = inDir(dir, "source.flac");
  await run("ffmpeg", [
    ...["-v", "error", "-i", source, "-map", "0:a:0"],
    ...["-af", filters.join(","), "-sample_fmt", "s16", copy],
  ]);
  return copy;
}

async function countChannels(file: string) {
  const { stdout } = await run("ffprobe", [
    ...["-v", "error", "-select_streams", "a:0"],
    ...["-show_entries", "stream=channels", "-of", "csv=p=0", file],
  ]);
  return parseInt(stdout, 10);
}

/** In LUFS, after applying `filter`. */
async function measureLoudness(file: string, filter: string) {
  const { stderr } = await run(
    "ffmpeg",
    [
      ...["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0"],
      ...["-af", `${filter},ebur128=framelog=quiet`, "-f", "null", "-"],
    ],
    { maxBuffer: 2 ** 26 },
  );
  return Number(stderr.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)?.[1]);
}
