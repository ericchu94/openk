"use client";

import { useSend } from "../use-queue";

const ICONS = {
  play: "M8 5v14l11-7z",
  pause: "M6 5h4v14H6zM14 5h4v14h-4z",
  previous: "M18 18V6l-8.5 6zM6 6h2v12H6z",
  next: "M6 18l8.5-6L6 6zM16 6h2v12h-2z",
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className="size-7">
      <path d={ICONS[name]} />
    </svg>
  );
}

const ROUND = "grid shrink-0 cursor-pointer place-items-center rounded-full";

export function PlayPauseButton({
  playing,
  className,
}: {
  playing: boolean;
  className: string;
}) {
  const send = useSend();
  const action = playing ? "pause" : "play";
  return (
    <button
      onClick={() => send({ type: action })}
      aria-label={playing ? "Pause" : "Play"}
      className={`${ROUND} bg-foreground text-background ${className}`}
    >
      <Icon name={action} />
    </button>
  );
}

export function PlaybackButtons({ playing }: { playing: boolean }) {
  const send = useSend();
  return (
    <div className="flex items-center justify-center gap-6">
      <button
        onClick={() => send({ type: "previous" })}
        aria-label="Previous"
        className={`${ROUND} size-14 hover:bg-foreground/5`}
      >
        <Icon name="previous" />
      </button>
      <PlayPauseButton playing={playing} className="size-16" />
      <button
        onClick={() => send({ type: "skip" })}
        aria-label="Next"
        className={`${ROUND} size-14 hover:bg-foreground/5`}
      >
        <Icon name="next" />
      </button>
    </div>
  );
}
