"use client";

import type { Entry, LyricTiming, QueueState, Romanization } from "@/lib/queue-types";
import { STEMS } from "@/lib/stem-player";
import { formatTime } from "../../format-time";
import { statusText } from "../../status-text";
import { useQueue, useSend } from "../../use-queue";
import { LiveSlider } from "../live-slider";
import { AlbumCover, ArtistLink } from "../song-links";
import { PlaybackButtons } from "../playback-buttons";
import { Retry } from "./controls";
import { Timeline } from "./timeline";

const LABELS = { instrumental: "Music", vocals: "Vocals" };
type Options<T extends string> = Record<T, { label: string; detail: string }>;
const TIMINGS: Options<LyricTiming> = {
  aligned: {
    label: "Word by word",
    detail: "Listens for each word in the vocals. New songs take up to a minute.",
  },
  matched: {
    label: "Best match",
    detail: "Uses the lyrics timed closest to the singing.",
  },
  original: { label: "As found", detail: "Doesn't check the timing." },
};

const ROMANIZATIONS: Options<Romanization> = {
  off: { label: "Off", detail: "Shows lyrics only as they're written." },
  auto: {
    label: "Automatic",
    detail: "Shows how to read Korean, Japanese and Chinese lyrics.",
  },
  yue: { label: "Chinese as Cantonese", detail: "Reads all Chinese lyrics in jyutping." },
  cmn: { label: "Chinese as Mandarin", detail: "Reads all Chinese lyrics in pinyin." },
};

/** What is playing, the mixer, and the history and queue. */
export function QueueView() {
  const { state, connected } = useQueue();
  const send = useSend();
  if (!state) return <p>Connecting…</p>;
  const { current } = state;

  return (
    <>
      {!connected && <p role="alert">Connection lost. Reconnecting…</p>}
      {current ? (
        <NowPlaying state={state} current={current} />
      ) : (
        <p className="text-foreground/70">Nothing playing. Search above to add a song.</p>
      )}
      <Mixer levels={state.levels} />
      <div className="space-y-4">
        <Select
          label="Lyric timing"
          options={TIMINGS}
          value={state.lyricTiming}
          onChange={(value) => send({ type: "lyricTiming", value })}
        />
        <Select
          label="Romanization"
          options={ROMANIZATIONS}
          value={state.romanization}
          onChange={(value) => send({ type: "romanization", value })}
        />
        <Switch
          label="Keep playing"
          detail="Picks a random song when nothing is up next."
          on={state.autoplay}
          onChange={(on) => send({ type: "autoplay", on })}
        />
      </div>
      <Timeline {...state} />
    </>
  );
}

function NowPlaying({ state, current }: { state: QueueState; current: Entry }) {
  const send = useSend();
  const { playing, position, skipping, upcoming } = state;
  const next = upcoming[0];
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
      <PlaybackButtons playing={playing} />
      <p role="status" className="text-center text-sm text-foreground/70 empty:hidden">
        {skipping && next && `${next.title} plays once it's ready. ${statusText(next)}`}
      </p>
      {current.status === "error" && <Retry entry={current} />}
    </section>
  );
}

function Mixer({ levels }: { levels: QueueState["levels"] }) {
  const send = useSend();
  return (
    <section
      aria-label="Mixer"
      className="flex justify-center gap-16 rounded-md bg-foreground/5 py-4"
    >
      {STEMS.map((stem) => (
        <div key={stem} className="flex w-20 flex-col items-center gap-2 text-sm">
          <span className="tabular-nums text-foreground/70">
            {Math.round(levels[stem])}%
          </span>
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

function Select<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Options<T>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-foreground/70">{options[value].detail}</span>
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-11 max-w-[50%] shrink-0 cursor-pointer rounded-md border border-foreground/25 bg-background px-3 text-base"
      >
        {(Object.keys(options) as T[]).map((option) => (
          <option key={option} value={option}>
            {options[option].label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Switch({
  label,
  detail,
  on,
  onChange,
}: {
  label: string;
  detail: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-foreground/70">{detail}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        className="relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-foreground/25 transition-colors before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-background before:transition-transform checked:bg-foreground checked:before:translate-x-5"
      />
    </label>
  );
}
