import { createRoom } from "@/lib/rooms";

/** Starts a room and returns its code. */
export async function POST() {
  return Response.json({ code: await createRoom() });
}
