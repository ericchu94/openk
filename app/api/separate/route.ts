import { stat } from "node:fs/promises";
import { audioPath, getJob, startJob } from "@/lib/songs";

/** Starts a job. Poll GET for its progress. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const name = body?.name;
  const source = typeof name === "string" ? audioPath("original", name) : null;
  if (!source || !(await stat(source).catch(() => null))) {
    return Response.json({ error: "Song not found" }, { status: 404 });
  }
  startJob(name);
  return Response.json(getJob(name), { status: 202 });
}

export async function GET(request: Request) {
  const job = getJob(new URL(request.url).searchParams.get("name") ?? "");
  return job
    ? Response.json(job)
    : Response.json({ error: "No job for this song" }, { status: 404 });
}
