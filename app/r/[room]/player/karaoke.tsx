"use client";

import { Fragment, memo, useEffect, useRef, useState } from "react";
import type { LyricLine, Lyrics, LyricWord } from "@/lib/lyrics";
import type { LyricTiming, Romanization } from "@/lib/queue-types";

export function Karaoke({
  id,
  timing,
  romanization,
  position,
  onSeek,
}: {
  id: string;
  timing: LyricTiming;
  romanization: Romanization;
  position: number;
  onSeek: (seconds: number) => void;
}) {
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [message, setMessage] = useState("Finding lyrics…");
  const panel = useRef<HTMLDivElement>(null);
  const activeLine = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let isDone = false;
    let retry: ReturnType<typeof setTimeout>;
    const load = async (wanted: LyricTiming) => {
      const res = await fetch(
        `/api/tracks/${id}/lyrics?${new URLSearchParams({ timing: wanted, romanization })}`,
        { signal: controller.signal },
      );
      const body = await res.json();
      // The best match can arrive after the lyrics it stands in for.
      if (controller.signal.aborted || (isDone && wanted !== timing)) return;
      if (!res.ok) throw new Error(body.error);
      isDone = wanted === timing;
      setLyrics(body);
      if (isDone && body?.readingsLater) {
        retry = setTimeout(() => load(wanted).catch(failed), 3000);
      }
      if (!body) setMessage("No synced lyrics found for this song.");
    };
    const failed = (error: Error) => {
      if (!controller.signal.aborted && !isDone) setMessage(error.message);
    };
    load(timing).catch(failed);
    // Timing each word can take a while, so show these until that's done.
    if (timing === "aligned") load("matched").catch(failed);
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [id, timing, romanization]);

  const active = lyrics
    ? lyrics.lines.findLastIndex((line) => line.start <= position)
    : -1;

  // Scrolls only the panel. scrollIntoView would move the whole page.
  useEffect(() => {
    const box = panel.current;
    if (!box) return;
    const line = activeLine.current;
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({
      top: line ? line.offsetTop - (box.clientHeight - line.offsetHeight) / 2 : 0,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [active, lyrics]);

  if (!lyrics)
    return (
      <p className="m-auto px-5 text-center text-xl text-balance @2xl:text-2xl text-white/70">
        {message}
      </p>
    );

  return (
    <div
      ref={panel}
      role="region"
      aria-label="Lyrics"
      lang={lyrics.language ?? undefined}
      className="relative min-h-0 flex-1 overflow-y-auto px-3 text-center text-[clamp(1.75rem,4.5vw,4.5rem)] leading-tight font-semibold @2xl:px-8 portrait:text-[clamp(1.75rem,6cqw,4.5rem)] [mask-image:linear-gradient(transparent,black_25%,black_75%,transparent)] [scrollbar-width:none]"
    >
      {/* Padding on the panel itself would stop it from shrinking to fit the screen. */}
      <div className="py-[40vh]">
        {lyrics.lines.map((line, i) => (
          <Line
            key={i}
            ref={i === active ? activeLine : undefined}
            line={line}
            // Only the active line changes from frame to frame.
            position={i === active ? position : null}
            onSeek={onSeek}
          />
        ))}
      </div>
    </div>
  );
}

const Line = memo(function Line({
  line,
  position,
  onSeek,
  ref,
}: {
  line: LyricLine;
  position: number | null;
  onSeek: (seconds: number) => void;
  ref?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      // Seeking is on the controller too, so skip 40 extra tab stops.
      tabIndex={-1}
      aria-current={position !== null || undefined}
      onClick={() => onSeek(line.start)}
      className="block w-full cursor-pointer px-2 py-[0.4em] text-balance wrap-anywhere break-keep text-white/35 transition-colors hover:text-white/60"
    >
      {line.parts
        ? line.parts.map(({ reading, words }, i, all) =>
            reading ? (
              <Fragment key={i}>
                <ruby className="[ruby-align:center]">
                  <Words words={words} position={position} />
                  <rt className="px-[0.2em] text-[0.4em] font-medium">
                    <Words
                      words={[
                        { text: reading, start: words[0].start, end: words.at(-1)!.end },
                      ]}
                      position={position}
                    />
                  </rt>
                </ruby>
                {/* Chinese and Japanese have no spaces to break long lines at. */}
                {all[i + 1]?.reading && <wbr />}
              </Fragment>
            ) : (
              <Words key={i} words={words} position={position} />
            ),
          )
        : <Words words={line.words} position={position} />}
    </button>
  );
});

function Words({ words, position }: { words: LyricWord[]; position: number | null }) {
  return position === null
    ? words.map(({ text }) => text).join("")
    : words.map((word, i) => (
        <span key={i} style={sungStyle(word, position)}>
          {word.text}
        </span>
      ));
}

/** Fills a word with colour from left to right as it is sung. */
function sungStyle({ start, end }: LyricWord, position: number): React.CSSProperties {
  const sung = Math.min(1, Math.max(0, (position - start) / Math.max(end - start, 0.01)));
  const edge = `${sung * 100}%`;
  return {
    backgroundImage: `linear-gradient(to right, white ${edge}, transparent ${edge})`,
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
  };
}
