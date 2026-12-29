import { getQueue } from "@/lib/queue";

/** A player keeps this open while it can play sound, so controllers know there is one. */
export async function GET(request: Request) {
  const queue = await getQueue();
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
