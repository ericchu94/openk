import { connection } from "next/server";
import { getHistory } from "@/lib/history";

/** Songs that have been played, newest first. */
export async function GET() {
  await connection();
  return Response.json(await getHistory());
}
