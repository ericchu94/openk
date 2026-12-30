"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Entry, LyricTiming, Romanization } from "@/lib/queue-types";
import { preloadStems, STEMS, StemPlayer } from "@/lib/stem-player";
import { playInSilentMode } from "@/lib/unmute-ios";
import { formatTime } from "../format-time";
import { statusText } from "../status-text";
import { followEvents, useQueue, useRoom, useSend } from "../use-queue";
import { QrCode } from "../qr-code";
import { Share } from "../share";
import { Karaoke } from "./karaoke";

const REPORT_EVERY_MS = 1000;
/** How soon the next song starts after one ends. */
const CHECK_EVERY_MS = 50;
/** Longer songs take too much memory to load two at once. In seconds. */
const MAX_PRELOAD = 8 * 60;

const stemUrls = (trackId: string | null, version?: number) => {
  const url = (stem: string) => `/api/tracks/${trackId}/audio/${stem}?v=${version}`;
  return { instrumental: url("instrumental"), vocals: url("vocals") };
};

/** The big screen. It plays the sound; everything is controlled through the queue. */
export function Player({ address }: { address: string }) {
  const room = useRoom();
  const url = `${address}/r/${room}`;
  const { state, connected } = useQueue();
  const [context, setContext] = useState<AudioContext | null>(null);
  const [panel, setPanel] = useState<"unopened" | "open" | "closed">("unopened");

  useEffect(() => {
    if (!context) return;
    return followEvents(`/api/rooms/${room}/player`);
  }, [context, room]);

  // Start without a click where the browser allows it.
  useEffect(() => {
    if (context) return;
    const attempt = new AudioContext();
    let used = false;
    const check = () => {
      if (used || attempt.state !== "running") return;
      used = true;
      playInSilentMode();
      setContext(attempt);
    };
    attempt.addEventListener("statechange", check);
    check();
    return () => {
      attempt.removeEventListener("statechange", check);
      if (!used) attempt.close();
    };
  }, [context]);

  if (!context) {
    // Most browsers only allow sound after a click on the page.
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
            <p className="text-xl text-balance text-white/80 @2xl:text-2xl">
              {state ? "Scan to pick a song on your phone" : "Connecting…"}
            </p>
            <QrCode url={url} className="mx-auto size-[min(16rem,35dvh)]" />
          </div>
        ) : current.status === "ready" ? (
          <NowPlaying
            key={current.key}
            entry={current}
            next={next}
            context={context}
            playing={state.playing}
            startAt={state.position}
            seek={state.seek}
            levels={state.levels}
            lyricTiming={state.lyricTiming}
            romanization={state.romanization}
          />
        ) : (
          <Preparing entry={current} />
        )}
        <footer className="flex flex-col gap-3 px-5 py-4 text-base text-white/80 @2xl:flex-row @2xl:items-center @2xl:gap-6 @2xl:px-8 @2xl:py-5 @2xl:text-lg">
          {next && (
            <p className="min-w-0 truncate">
              Up next: <span className="font-medium text-white">{next.title}</span> ·{" "}
              {state?.skipping ? statusText(next) : next.artist}
            </p>
          )}
          <div className="flex shrink-0 items-center justify-between gap-6 @2xl:ml-auto">
            {connected ? (
              <Share
                address={address}
                label={`Room ${room}, show QR code`}
                className="flex items-center gap-6 rounded-md text-left hover:text-white @2xl:text-right"
              >
                <span>
                  Room{" "}
                  <span className="font-mono text-white underline underline-offset-4">
                    {room}
                  </span>
                  <span className="block text-sm @2xl:text-base">
                    {address.replace(/^https?:\/\//, "")}
                  </span>
                </span>
                {/* Too small a screen for it on phones, but the button shows it. */}
                {current && <QrCode url={url} className="hidden size-20 @2xl:block" />}
              </Share>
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
        interrupting the music. Once opened it stays loaded, to keep its place. It's
        beside the lyrics on wide screens, and covers them on phones. */}
      {panel !== "unopened" && (
        <div
          className={`fixed inset-0 z-10 flex flex-col bg-black md:static md:w-105 md:max-w-[50vw] md:shrink-0 md:border-l md:border-white/20 ${panel === "open" ? "" : "hidden"}`}
        >
          <iframe
            src={`/r/${room}`}
            title="Songs and queue"
            className="min-h-0 w-full flex-1 bg-background"
          />
          <div className="p-3 md:hidden">
            <button
              onClick={() => setPanel("closed")}
              className="w-full cursor-pointer rounded-md border border-white/40 py-2.5 text-base font-medium text-white"
            >
              Back to lyrics
            </button>
          </div>
        </div>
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
    <main className="@container relative isolate flex h-dvh min-w-0 flex-1 flex-col overflow-hidden bg-black text-white">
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
    <h1 className="line-clamp-2 text-2xl font-semibold text-balance @2xl:text-3xl">
      {entry.title}
    </h1>
  );
}

function Preparing({ entry }: { entry: Entry }) {
  return (
    <div className="m-auto w-full max-w-xl space-y-6 px-6 text-center">
      <div>
        <Title entry={entry} />
        <p className="truncate text-lg text-white/80 @2xl:text-xl">{entry.artist}</p>
      </div>
      <p className="text-lg text-balance tabular-nums @2xl:text-xl">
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
  next,
  context,
  playing,
  startAt,
  seek,
  levels,
  lyricTiming,
  romanization,
}: {
  entry: Entry;
  next?: Entry;
  context: AudioContext;
  playing: boolean;
  /** Where to begin, so reopening the player carries on with the song. */
  startAt: number;
  seek: { id: number; position: number };
  levels: Record<(typeof STEMS)[number], number>;
  lyricTiming: LyricTiming;
  romanization: Romanization;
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
    StemPlayer.load(context, stemUrls(trackId, version)).then(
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

  // Load the next song once this one has, so it starts without a pause.
  const canPreload = next?.status === "ready" && next.duration <= MAX_PRELOAD;
  const nextId = canPreload ? next.trackId : null;
  const nextVersion = next?.stems?.version;
  useEffect(() => {
    if (player) preloadStems(context, nextId ? stemUrls(nextId, nextVersion) : null);
  }, [context, player, nextId, nextVersion]);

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
    // A timer, since browsers don't draw frames for a tab in the background.
    const timer = setInterval(() => {
      if (player.position >= player.duration) {
        clearInterval(timer);
        void send({ type: "ended", key });
      } else if (Date.now() - lastReport >= REPORT_EVERY_MS) {
        lastReport = Date.now();
        void send({ type: "position", key, position: player.position });
      }
    }, CHECK_EVERY_MS);
    let frame = requestAnimationFrame(function tick() {
      setPosition(player.heardPosition);
      frame = requestAnimationFrame(tick);
    });
    return () => {
      clearInterval(timer);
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
      <header className="px-5 pt-5 @2xl:px-8 @2xl:pt-8">
        <Title entry={entry} />
        <div className="flex justify-between gap-6 text-base text-white/80 @2xl:text-xl">
          <p className="min-w-0 truncate">{entry.artist}</p>
          <p className="shrink-0 tabular-nums">
            {!playing && "Paused · "}
            {formatTime(position)} / {formatTime(entry.duration)}
          </p>
        </div>
      </header>
      {error ? (
        <p role="alert" className="m-auto text-xl">
          {error}
        </p>
      ) : (
        trackId && (
          <Karaoke
            id={trackId}
            timing={lyricTiming}
            romanization={romanization}
            position={position}
            onSeek={seekTo}
          />
        )
      )}
      <div className="mx-5 h-1 shrink-0 @2xl:mx-8 overflow-hidden rounded-full bg-white/20">
        <div
          className="h-full bg-white"
          style={{ width: `${Math.min(100, (position / entry.duration) * 100)}%` }}
        />
      </div>
    </>
  );
}
