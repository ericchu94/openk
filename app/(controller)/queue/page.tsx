"use client";

import Link from "next/link";
import type { Entry, QueueState } from "@/lib/queue-types";
import { STEMS } from "@/lib/stem-player";
import { formatTime } from "../../format-time";
import { statusText } from "../../status-text";
import { send, useQueue } from "../../use-queue";
import { LiveSlider } from "../live-slider";
import { AlbumCover, ArtistLink } from "../song-links";

const LABELS = { instrumental: "Music", vocals: "Vocals" };
const BUTTON =
  "h-11 cursor-pointer rounded-md border border-foreground/25 px-4 text-sm font-medium";

export default function QueuePage() {
  const { state, connected } = useQueue();
  if (!state) return <p>Connecting…</p>;
  const { current, upcoming } = state;

  return (
    <>
      {!connected && <p role="alert">Connection lost. Reconnecting…</p>}
      {current ? (
        <NowPlaying state={state} current={current} />
      ) : (
        <p className="text-foreground/70">Nothing playing. Search for a song to start.</p>
      )}
      <Mixer levels={state.levels} />
      <MatchLyrics on={state.matchLyrics} />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Up next</h2>
        {upcoming.length === 0 ? (
          <p className="text-foreground/70">The queue is empty.</p>
        ) : (
          <ol className="space-y-1">
            {upcoming.map((entry, i) => (
              <UpNext key={entry.key} entry={entry} isFirst={i === 0} />
            ))}
          </ol>
        )}
        <Link href="/" className={`${BUTTON} inline-grid place-items-center`}>
          Add songs
        </Link>
      </section>
    </>
  );
}

function NowPlaying({ state, current }: { state: QueueState; current: Entry }) {
  const { playing, position } = state;
  return (
    <section aria-label="Now playing" className="space-y-4">
      <div className="flex items-center gap-4">
        <AlbumCover song={current} className="size-20 rounded-md text-2xl" />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold">{current.title}</h1>
          <p className="truncate text-foreground/70">
            <ArtistLink song={current} />
          </p>
          {current.status !== "ready" && <p className="text-sm">{statusText(current)}</p>}
        </div>
      </div>
      <div className="flex items-center gap-3 text-sm tabular-nums text-foreground/70">
        <span>{formatTime(position)}</span>
        <LiveSlider
          key={current.key}
          aria-label="Position"
          aria-valuetext={formatTime(position)}
          min={0}
          max={Math.floor(current.duration)}
          value={position}
          disabled={current.status !== "ready"}
          sendWhileMoving={false}
          onSend={(seconds) => send({ type: "seek", position: seconds })}
          className="h-11 min-w-0 flex-1 accent-foreground"
        />
        <span>{formatTime(current.duration)}</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <button className={BUTTON} onClick={() => send({ type: "seek", position: 0 })}>
          Restart
        </button>
        <button
          className="h-11 cursor-pointer rounded-md bg-foreground px-4 text-sm font-medium text-background"
          onClick={() => send({ type: playing ? "pause" : "play" })}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button className={BUTTON} onClick={() => send({ type: "skip" })}>
          Skip
        </button>
      </div>
      {current.status === "error" && <Retry entry={current} />}
    </section>
  );
}

function Mixer({ levels }: { levels: QueueState["levels"] }) {
  return (
    <section
      aria-label="Mixer"
      className="flex justify-center gap-16 rounded-md bg-foreground/5 py-4"
    >
      {STEMS.map((stem) => (
        <div key={stem} className="flex w-20 flex-col items-center gap-2 text-sm">
          <span className="tabular-nums text-foreground/70">{Math.round(levels[stem])}%</span>
          <LiveSlider
            aria-label={`${LABELS[stem]} volume`}
            aria-orientation="vertical"
            min={0}
            max={100}
            value={levels[stem]}
            sendWhileMoving
            onSend={(value) => send({ type: "level", stem, value })}
            className="h-40 w-11 cursor-pointer touch-none accent-foreground [direction:rtl] [writing-mode:vertical-lr]"
          />
          <span className="font-medium">{LABELS[stem]}</span>
        </div>
      ))}
    </section>
  );
}

function MatchLyrics({ on }: { on: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block font-medium">Match lyrics to the vocals</span>
        <span className="block text-sm text-foreground/70">
          Uses the lyrics timed closest to the singing. Turn off if a song gets worse.
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => send({ type: "matchLyrics", on: e.target.checked })}
        className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-foreground/25 transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-background before:transition-transform checked:bg-foreground checked:before:translate-x-5"
      />
    </label>
  );
}

function UpNext({ entry, isFirst }: { entry: Entry; isFirst: boolean }) {
  const { key, title, status } = entry;
  return (
    <li className="flex items-center gap-3 py-1">
      <AlbumCover song={entry} className="size-12 rounded" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        <p className="truncate text-sm text-foreground/70">
          <ArtistLink song={entry} /> · {statusText(entry)}
        </p>
      </div>
      {status === "error" && <Retry entry={entry} />}
      {!isFirst && (
        <button
          onClick={() => send({ type: "playNext", key })}
          aria-label={`Play ${title} next`}
          className="size-11 shrink-0 cursor-pointer rounded-md text-xl hover:bg-foreground/5"
        >
          ↑
        </button>
      )}
      <button
        onClick={() => send({ type: "remove", key })}
        aria-label={`Remove ${title}`}
        className="size-11 shrink-0 cursor-pointer rounded-md text-xl hover:bg-foreground/5"
      >
        ×
      </button>
    </li>
  );
}

function Retry({ entry }: { entry: Entry }) {
  return (
    <button className={BUTTON} onClick={() => send({ type: "retry", key: entry.key })}>
      Try again
    </button>
  );
}
