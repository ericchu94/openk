"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Entry } from "@/lib/queue-types";
import { STEMS, StemPlayer } from "@/lib/stem-player";
import { playInSilentMode } from "@/lib/unmute-ios";
import { formatTime } from "../format-time";
import { statusText } from "../status-text";
import { useQueue, useRoom, useSend } from "../use-queue";
import { QrCode } from "../qr-code";
import { Karaoke } from "./karaoke";

const REPORT_EVERY_MS = 1000;

/** The big screen. It plays the sound; everything is controlled through the queue. */
export function Player({ address }: { address: string }) {
  const room = useRoom();
  const url = `${address}/r/${room}`;
  const { state, connected } = useQueue();
  const [context, setContext] = useState<AudioContext | null>(null);
  const [panel, setPanel] = useState<"unopened" | "open" | "closed">("unopened");

  useEffect(() => {
    if (!context) return;
    const presence = new EventSource(`/api/rooms/${room}/player`);
    return () => presence.close();
  }, [context, room]);

  if (!context) {
    // Browsers only allow sound after a click on the page.
    return (
      <Screen>
        <div className="m-auto space-y-6 text-center">
          <h1 className="text-6xl font-semibold tracking-tight">openk</h1>
          <button
            autoFocus
            onClick={() => {
              playInSilentMode();
              setContext(new AudioContext());
            }}
            className="cursor-pointer rounded-md bg-white px-8 py-4 text-xl font-medium text-black"
          >
            Start the player
          </button>
        </div>
      </Screen>
    );
  }

  const current = state?.current ?? null;
  const next = state?.upcoming[0];
  return (
    <div className="flex h-dvh bg-black">
      <Screen image={current?.image}>
        {!state || !current ? (
          <div className="m-auto space-y-4 px-6 text-center">
            <h1 className="text-6xl font-semibold tracking-tight">openk</h1>
            <p className="text-2xl text-white/80">
              {state ? "Scan to pick a song on your phone" : "Connecting…"}
            </p>
            <QrCode url={url} className="mx-auto size-64" />
          </div>
        ) : current.status === "ready" ? (
          <NowPlaying
            key={current.key}
            entry={current}
            context={context}
            playing={state.playing}
            startAt={state.position}
            seek={state.seek}
            levels={state.levels}
            matchLyrics={state.matchLyrics}
          />
        ) : (
          <Preparing entry={current} />
        )}
        <footer className="flex items-center justify-between gap-6 px-8 py-5 text-lg text-white/80">
          <p className="min-w-0 truncate">
            {next && (
              <>
                Up next: <span className="font-medium text-white">{next.title}</span> ·{" "}
                {next.artist}
              </>
            )}
          </p>
          <div className="flex shrink-0 items-center gap-6">
            {connected ? (
              <>
                <p className="text-right">
                  Room <span className="font-mono text-white">{room}</span>
                  <span className="block text-base">
                    {address.replace(/^https?:\/\//, "")}
                  </span>
                </p>
                {current && <QrCode url={url} className="size-20" />}
              </>
            ) : (
              <p>Reconnecting…</p>
            )}
            <button
              aria-expanded={panel === "open"}
              onClick={() => setPanel(panel === "open" ? "closed" : "open")}
              className="cursor-pointer rounded-md border border-white/40 px-4 py-2 text-base font-medium text-white hover:bg-white/10"
            >
              {panel === "open" ? "Hide songs" : "Songs and queue"}
            </button>
          </div>
        </footer>
      </Screen>
      {/* The phone controller in a frame, so it can move between pages without
        interrupting the music. Once opened it stays loaded, to keep its place. */}
      {panel !== "unopened" && (
        <iframe
          src={`/r/${room}`}
          title="Songs and queue"
          className={`w-105 max-w-[50vw] shrink-0 border-l border-white/20 bg-background ${panel === "open" ? "" : "hidden"}`}
        />
      )}
    </div>
  );
}

function Screen({
  image,
  children,
}: {
  image?: string | null;
  children: React.ReactNode;
}) {
  return (
    <main className="relative isolate flex h-dvh min-w-0 flex-1 flex-col overflow-hidden bg-black text-white [--foreground:#fff]">
      {image && (
        <Image
          src={image}
          alt=""
          fill
          unoptimized
          className="-z-10 scale-125 object-cover opacity-35 blur-3xl"
        />
      )}
      {children}
    </main>
  );
}

function Title({ entry }: { entry: Entry }) {
  return (
    <div className="min-w-0">
      <h1 className="truncate text-3xl font-semibold">{entry.title}</h1>
      <p className="truncate text-xl text-white/80">{entry.artist}</p>
    </div>
  );
}

function Preparing({ entry }: { entry: Entry }) {
  return (
    <div className="m-auto w-full max-w-xl space-y-6 px-6 text-center">
      <Title entry={entry} />
      <p className="text-xl tabular-nums">
        {entry.status === "error"
          ? "Couldn't prepare this song. Skip it or try again on your phone."
          : statusText(entry)}
      </p>
      {entry.status !== "error" && (
        <div className="h-2 overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-white transition-[width] duration-500 motion-reduce:transition-none"
            style={{ width: `${entry.progress * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

function NowPlaying({
  entry,
  context,
  playing,
  startAt,
  seek,
  levels,
  matchLyrics,
}: {
  entry: Entry;
  context: AudioContext;
  playing: boolean;
  /** Where to begin, so reopening the player carries on with the song. */
  startAt: number;
  seek: { id: number; position: number };
  levels: Record<(typeof STEMS)[number], number>;
  matchLyrics: boolean;
}) {
  const send = useSend();
  const { key, trackId, stems } = entry;
  const [player, setPlayer] = useState<StemPlayer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState(startAt);
  const lastSeek = useRef(seek.id);
  const [firstPosition] = useState(startAt);

  const version = stems?.version;
  useEffect(() => {
    let cancelled = false;
    let loaded: StemPlayer | null = null;
    const url = (stem: string) => `/api/tracks/${trackId}/audio/${stem}?v=${version}`;
    StemPlayer.load(context, {
      instrumental: url("instrumental"),
      vocals: url("vocals"),
    }).then(
      (result) => {
        if (cancelled) return result.dispose();
        loaded = result;
        result.seek(Math.min(firstPosition, result.duration));
        setPlayer(result);
      },
      (e) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : "Couldn't load the song");
      },
    );
    return () => {
      cancelled = true;
      loaded?.dispose();
    };
  }, [context, trackId, version, firstPosition]);

  const { instrumental = 1, vocals = 1 } = stems?.gains ?? {};
  useEffect(() => {
    // Squared because hearing isn't linear: this makes the fader's travel feel even.
    player?.setGain("instrumental", (levels.instrumental / 100) ** 2 * instrumental);
    player?.setGain("vocals", (levels.vocals / 100) ** 2 * vocals);
  }, [player, levels.instrumental, levels.vocals, instrumental, vocals]);

  useEffect(() => {
    if (!player || lastSeek.current === seek.id) return;
    lastSeek.current = seek.id;
    player.seek(Math.min(seek.position, player.duration));
    // While paused nothing else updates the screen, so do it on the next frame.
    const frame = requestAnimationFrame(() => setPosition(player.position));
    return () => cancelAnimationFrame(frame);
  }, [player, seek.id, seek.position]);

  useEffect(() => {
    if (!player || !playing) return;
    player.play();
    let lastReport = 0;
    let frame = requestAnimationFrame(function tick(now) {
      setPosition(player.heardPosition);
      if (player.position >= player.duration) {
        void send({ type: "ended", key });
        return;
      }
      if (now - lastReport > REPORT_EVERY_MS) {
        lastReport = now;
        void send({ type: "position", key, position: player.position });
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (player.playing) player.pause();
    };
  }, [player, playing, key, send]);

  const seekTo = useCallback(
    (seconds: number) => void send({ type: "seek", position: seconds }),
    [send],
  );

  return (
    <>
      <header className="flex items-end justify-between gap-6 px-8 pt-8">
        <Title entry={entry} />
        <p className="shrink-0 text-xl tabular-nums text-white/80">
          {!playing && "Paused · "}
          {formatTime(position)} / {formatTime(entry.duration)}
        </p>
      </header>
      {error ? (
        <p role="alert" className="m-auto text-xl">
          {error}
        </p>
      ) : (
        trackId && (
          <Karaoke
            id={trackId}
            matched={matchLyrics}
            position={position}
            onSeek={seekTo}
          />
        )
      )}
      <div className="mx-8 h-1 overflow-hidden rounded-full bg-white/20">
        <div
          className="h-full bg-white"
          style={{ width: `${Math.min(100, (position / entry.duration) * 100)}%` }}
        />
      </div>
    </>
  );
}
