"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Song } from "@/lib/songs";
import { STEMS, StemPlayer, type Stem } from "@/lib/stem-player";
import { formatTime } from "./format-time";
import { Karaoke } from "./karaoke";

const LABELS: Record<Stem, string> = {
  instrumental: "Instrumental",
  vocals: "Vocals",
};

export function Mixer({
  name,
  result,
}: {
  name: string;
  result: NonNullable<Song["result"]>;
}) {
  const context = useRef<AudioContext | null>(null);
  const player = useRef<StemPlayer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  // Fader positions, 0 to 100. Starts as a karaoke mix.
  const [levels, setLevels] = useState({ instrumental: 100, vocals: 0 });

  const url = (stem: Stem) =>
    `/api/audio/${stem}/${encodeURIComponent(name)}?v=${result.version}`;

  useEffect(
    () => () => {
      void context.current?.close();
      context.current = null;
      player.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      const current = player.current;
      if (!current) return;
      setPosition(current.heardPosition);
      if (current.position >= current.duration) {
        current.pause();
        setPlaying(false);
      } else {
        frame = requestAnimationFrame(tick);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function applyLevel(stem: Stem, level: number) {
    // Squared because hearing isn't linear: this makes the fader's travel feel even.
    player.current?.setGain(stem, (level / 100) ** 2 * result.gains[stem]);
  }

  // The tracks are large once decoded, so they load only when first played.
  async function load() {
    const ctx = new AudioContext();
    context.current = ctx;
    setLoading(true);
    setError(null);
    try {
      const loaded = await StemPlayer.load(ctx, {
        instrumental: url("instrumental"),
        vocals: url("vocals"),
      });
      if (context.current !== ctx) return; // the mixer was removed meanwhile
      player.current = loaded;
      setDuration(loaded.duration);
      STEMS.forEach((stem) => applyLevel(stem, levels[stem]));
    } catch (e) {
      if (context.current !== ctx) return;
      void ctx.close();
      setError(e instanceof Error ? e.message : "Couldn't load the tracks");
    }
    setLoading(false);
  }

  async function toggle() {
    if (!player.current) await load();
    const current = player.current;
    if (!current) return;
    if (current.playing) current.pause();
    else current.play();
    setPlaying(current.playing);
  }

  // Kept stable so lyric lines don't all re-render on every frame.
  const seek = useCallback((seconds: number) => {
    player.current?.seek(seconds);
    setPosition(seconds);
  }, []);

  return (
    <section aria-label="Mixer" className="space-y-5 rounded-md bg-foreground/5 p-4">
      <div className="flex items-center gap-4">
        <button
          onClick={toggle}
          disabled={loading}
          className="w-24 shrink-0 cursor-pointer rounded-md border border-foreground/25 px-3 py-1.5 text-sm font-medium disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? "Loading…" : playing ? "Pause" : "Play mix"}
        </button>
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={formatTime(position)}
          min={0}
          max={duration ?? 1}
          step={0.1}
          value={position}
          disabled={duration === null}
          onChange={(e) => seek(Number(e.target.value))}
          className="min-w-0 flex-1 accent-foreground"
        />
        <span className="shrink-0 text-sm tabular-nums text-foreground/70">
          {formatTime(position)}
          {duration !== null && ` / ${formatTime(duration)}`}
        </span>
      </div>

      <Karaoke
        name={name}
        position={position}
        onSeek={duration === null ? undefined : seek}
      />

      <div className="flex justify-center gap-12">
        {STEMS.map((stem) => (
          <div key={stem} className="flex w-28 flex-col items-center gap-2 text-sm">
            <span className="tabular-nums text-foreground/70">{levels[stem]}%</span>
            <input
              type="range"
              aria-label={`${LABELS[stem]} volume`}
              aria-orientation="vertical"
              aria-valuetext={`${levels[stem]}%`}
              min={0}
              max={100}
              value={levels[stem]}
              disabled={loading}
              onChange={(e) => {
                const level = Number(e.target.value);
                setLevels((previous) => ({ ...previous, [stem]: level }));
                applyLevel(stem, level);
              }}
              className="h-40 w-6 cursor-pointer accent-foreground [direction:rtl] [writing-mode:vertical-lr]"
            />
            <span className="font-medium">{LABELS[stem]}</span>
            <a
              href={url(stem)}
              download={`${name.slice(0, -4)} (${LABELS[stem]}).wav`}
              className="text-foreground/70 underline underline-offset-2 hover:text-foreground"
            >
              Download
            </a>
          </div>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}
