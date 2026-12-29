import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { getTrack, trackFile } from "@/lib/library";
import { stemFile } from "@/lib/stems";

const TYPES: Record<string, string> = {
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; kind: string }> },
) {
  const { id, kind } = await params;
  const track = await getTrack(id);
  const file =
    track &&
    (kind === "original"
      ? trackFile(id, track.audio)
      : kind === "instrumental" || kind === "vocals"
        ? stemFile(id, kind)
        : null);
  const info = file && (await stat(file).catch(() => null));
  if (!file || !info) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };

  // Browsers need byte ranges to seek within an <audio> element.
  let start = 0;
  let end = info.size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const partial = range !== null && (range[1] !== "" || range[2] !== "");
  if (partial) {
    if (range[1] === "") {
      start = Math.max(0, info.size - Number(range[2]));
    } else {
      start = Number(range[1]);
      if (range[2] !== "") end = Math.min(end, Number(range[2]));
    }
    if (start > end) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }
    headers["Content-Range"] = `bytes ${start}-${end}/${info.size}`;
  }
  headers["Content-Length"] = String(end - start + 1);

  const stream = Readable.toWeb(createReadStream(file, { start, end }));
  return new Response(stream as ReadableStream, {
    status: partial ? 206 : 200,
    headers,
  });
}
