"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Job, Song } from "@/lib/songs";
import { formatTime } from "./format-time";
import { Mixer } from "./mixer";

const POLL_MS = 500;

export function SongCard({ song }: { song: Song }) {
  const router = useRouter();
  // A job may already be running if the page was reloaded partway through.
  const [running, setRunning] = useState(song.running);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = encodeURIComponent(song.name);

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const next = await request(`/api/separate?name=${file}`);
        if (stopped) return;
        setJob(next);
        if (next.status === "running") {
          timer = setTimeout(poll, POLL_MS);
          return;
        }
        if (next.status === "error") {
          setError("Separation failed. See the server log for details.");
        }
        router.refresh();
      } catch (e) {
        if (stopped) return;
        setError(message(e));
      }
      setRunning(false);
    }

    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [running, file, router]);

  async function start() {
    setError(null);
    try {
      const started = await request("/api/separate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: song.name }),
      });
      setJob(started);
      setRunning(true); // only now, so polling can't see the previous run
    } catch (e) {
      setError(message(e));
    }
  }

  return (
    <li className="space-y-4 rounded-lg border border-foreground/15 p-5">
      <h2 className="font-medium break-words">{song.name}</h2>
      <div className="space-y-1">
        <p className="text-sm text-foreground/70">Original</p>
        <audio
          controls
          preload="metadata"
          src={`/api/audio/original/${file}`}
          aria-label="Original"
          className="w-full"
        />
      </div>
      {song.result && (
        <Mixer key={song.result.version} name={song.name} result={song.result} />
      )}
      {running ? (
        <Progress job={job} />
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button
            onClick={start}
            className="cursor-pointer rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
          >
            {song.result ? "Separate again" : "Separate vocals"}
          </button>
          {song.result && (
            <p className="text-sm text-foreground/70">
              Took {formatTime(song.result.seconds)} on the{" "}
              {song.result.device.toUpperCase()}
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </li>
  );
}

function Progress({ job }: { job: Job | null }) {
  const progress = job?.progress ?? 0;
  const label =
    progress === 0
      ? "Loading model…"
      : progress < 1
        ? `Separating vocals… ${Math.round(progress * 100)}%`
        : "Saving…";

  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm tabular-nums">
        <span>{label}</span>
        <span className="text-foreground/70">{formatTime(job?.seconds ?? 0)}</span>
      </div>
      <div
        role="progressbar"
        aria-label="Separating vocals"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        className="h-2 overflow-hidden rounded-full bg-foreground/15"
      >
        <div
          className="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${progress * 100}%` }}
        />
      </div>
    </div>
  );
}

async function request(url: string, init?: RequestInit): Promise<Job> {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}

function message(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong";
}
