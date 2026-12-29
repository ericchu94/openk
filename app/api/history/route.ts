import { getHistory } from "@/lib/history";
import { getLocalizer } from "@/lib/names";

/** Songs that have been played, newest first. */
export async function GET() {
  const [history, local] = await Promise.all([getHistory(), getLocalizer()]);
  return Response.json(history.map(local.song));
}
