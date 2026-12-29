import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { audioPath, type Kind } from "@/lib/songs";

const KINDS: string[] = ["original", "instrumental", "vocals"] satisfies Kind[];

export async function GET(
  request: Request,
  { params }: { params: Promise<{ kind: string; name: string }> },
) {
  const { kind, name } = await params;
  const file = KINDS.includes(kind) ? audioPath(kind as Kind, name) : null;
  const info = file && (await stat(file).catch(() => null));
  if (!file || !info) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": "audio/wav",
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
