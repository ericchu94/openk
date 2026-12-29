import { connection } from "next/server";
import { getLocalizer } from "@/lib/names";
import { getRoom, noSuchRoom } from "@/lib/rooms";

/** Songs that have been played in a room, newest first. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ room: string }> },
) {
  await connection(); // Without this, building the app would load real rooms.
  const queue = await getRoom((await params).room);
  if (!queue) return noSuchRoom();
  const [history, local] = await Promise.all([queue.history.list(), getLocalizer()]);
  return Response.json(history.map(local.song));
}
