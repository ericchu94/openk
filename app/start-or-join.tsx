"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { cleanRoomCode, isRoomCode, ROOM_CODE_LENGTH } from "@/lib/room-code";
import { getLastRoom } from "./last-room";

const subscribe = () => () => {};

export function StartOrJoin({ message }: { message?: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(message);
  const lastRoom = useSyncExternalStore(subscribe, getLastRoom, () => null);

  async function start() {
    setStarting(true);
    try {
      const res = await fetch("/api/rooms", { method: "POST" });
      if (!res.ok) throw new Error(`Starting a room returned ${res.status}`);
      router.push(`/r/${(await res.json()).code}/player`);
    } catch {
      setError("Couldn't start a room. Try again.");
      setStarting(false);
    }
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    if (isRoomCode(code)) router.push(`/r/${code}`);
    else setError(`Room codes have ${ROOM_CODE_LENGTH} letters and numbers.`);
  }

  return (
    <main className="mx-auto w-full max-w-sm space-y-8 px-4 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">openk</h1>
      {error && <p role="alert">{error}</p>}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Join a room</h2>
        <p className="text-foreground/70">Enter the code from the big screen.</p>
        <form onSubmit={join} className="flex gap-2">
          <input
            value={code}
            onChange={(e) => setCode(cleanRoomCode(e.target.value))}
            aria-label="Room code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="h-11 min-w-0 flex-1 rounded-md border border-foreground/25 bg-transparent px-3 font-mono text-base tracking-widest"
          />
          <button className="h-11 cursor-pointer rounded-md bg-foreground px-6 text-sm font-medium text-background">
            Join
          </button>
        </form>
        {lastRoom && !message && (
          <Link
            href={`/r/${lastRoom}`}
            className="block w-fit py-2 underline underline-offset-4"
          >
            Go back to room <span className="font-mono">{lastRoom}</span>
          </Link>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Start a room</h2>
        <p className="text-foreground/70">
          Do this on the TV or computer that will play the music.
        </p>
        <button
          onClick={start}
          disabled={starting}
          className="h-11 w-full cursor-pointer rounded-md border border-foreground/25 text-sm font-medium disabled:opacity-50"
        >
          {starting ? "Starting…" : "Start a room"}
        </button>
      </section>
    </main>
  );
}
