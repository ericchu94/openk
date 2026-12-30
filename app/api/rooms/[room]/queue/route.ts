import { connection } from "next/server";
import { getLocalizer } from "@/lib/names";
import {
  LYRIC_TIMINGS,
  ROMANIZATIONS,
  type Command,
  type QueueState,
} from "@/lib/queue-types";
import { getRoom, noSuchRoom } from "@/lib/rooms";

type Context = { params: Promise<{ room: string }> };

/** Streams a room's whole queue state now and after every change. */
export async function GET(request: Request, { params }: Context) {
  await connection(); // Without this, building the app would load real rooms.
  const { room } = await params;
  const [queue, local] = await Promise.all([getRoom(room), getLocalizer()]);
  if (!queue) return noSuchRoom();
  const encoder = new TextEncoder();
  let stop = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const unsubscribe = queue.subscribe((state: QueueState) =>
        send(
          `data: ${JSON.stringify({
            ...state,
            current: state.current && local.song(state.current),
            upcoming: state.upcoming.map(local.song),
          })}\n\n`,
        ),
      );
      // Keeps the connection from being closed when nothing is happening.
      const heartbeat = setInterval(() => send(": still here\n\n"), 20_000);
      stop = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.signal.addEventListener("abort", () => stop());
      // The page may have closed before this started.
      if (request.signal.aborted) stop();
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}

export async function POST(request: Request, { params }: Context) {
  const queue = await getRoom((await params).room);
  if (!queue) return noSuchRoom();
  const command = parseCommand(await request.json().catch(() => null));
  if (!command) return Response.json({ error: "Unknown command" }, { status: 400 });
  try {
    await queue.run(command);
    return Response.json({ ok: true });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "That didn't work. Try again." }, { status: 500 });
  }
}

function parseCommand(body: Record<string, unknown> | null): Command | null {
  const { type, source, songId, key, stem, position, value, on } = body ?? {};
  const isNumber = (n: unknown): n is number =>
    typeof n === "number" && Number.isFinite(n);
  switch (type) {
    case "add":
      return typeof source === "string" && typeof songId === "string"
        ? { type, source, songId }
        : null;
    case "remove":
    case "playNext":
    case "retry":
    case "ended":
      return typeof key === "string" ? { type, key } : null;
    case "play":
    case "pause":
    case "skip":
    case "previous":
      return { type };
    case "seek":
      return isNumber(position) ? { type, position: Math.max(0, position) } : null;
    case "position":
      return typeof key === "string" && isNumber(position)
        ? { type, key, position }
        : null;
    case "lyricTiming": {
      const timing = LYRIC_TIMINGS.find((one) => one === value);
      return timing ? { type, value: timing } : null;
    }
    case "romanization": {
      const romanization = ROMANIZATIONS.find((one) => one === value);
      return romanization ? { type, value: romanization } : null;
    }
    case "autoplay":
      return typeof on === "boolean" ? { type, on } : null;
    case "level":
      return (stem === "instrumental" || stem === "vocals") && isNumber(value)
        ? { type, stem, value: Math.min(100, Math.max(0, value)) }
        : null;
    default:
      return null;
  }
}
