import { connection } from "next/server";
import { getRoom, noSuchRoom } from "@/lib/rooms";

/** A player keeps this open while it can play sound, so controllers know there is one. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ room: string }> },
) {
  await connection(); // Without this, building the app would load real rooms.
  const queue = await getRoom((await params).room);
  if (!queue) return noSuchRoom();
  let stop = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const disconnect = queue.connectPlayer();
      const encoder = new TextEncoder();
      const heartbeat = setInterval(
        () => controller.enqueue(encoder.encode(": still here\n\n")),
        5_000,
      );
      stop = () => {
        clearInterval(heartbeat);
        disconnect();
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
