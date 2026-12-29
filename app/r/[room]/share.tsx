"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { QrCode } from "./qr-code";
import { useRoom } from "./use-queue";

const BUTTON =
  "h-11 flex-1 cursor-pointer rounded-md border border-foreground/25 px-4 text-sm font-medium";

/** A button that shows how to join the room from another device. */
export function Share({
  address,
  label,
  className = "h-11 rounded-md border border-foreground/25 px-3 text-sm font-medium",
  children,
}: {
  address: string;
  /** What screen readers call the button, if its contents don't say what it does. */
  label?: string;
  className?: string;
  /** What the button looks like, if not "Share" and the room's code. */
  children?: React.ReactNode;
}) {
  const room = useRoom();
  const pathname = usePathname();
  const url = `${address}/r/${room}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  // Next.js keeps pages around after leaving them, and an open dialog there would block
  // the next page.
  useLayoutEffect(() => {
    const opened = dialog.current;
    return () => opened?.close();
  }, [pathname]);

  async function share() {
    // Browsers only offer sharing and the clipboard on https, so this also has to work
    // on a home network without them.
    if (navigator.share) {
      await navigator.share({ title: `openk room ${room}`, url }).catch(() => {});
      return;
    }
    link.current?.select();
    const worked = navigator.clipboard
      ? await navigator.clipboard.writeText(url).then(
          () => true,
          () => false,
        )
      : document.execCommand("copy");
    setCopied(worked);
  }

  return (
    <>
      <button
        aria-label={label}
        onClick={() => {
          setCopied(false);
          dialog.current?.showModal();
        }}
        className={`cursor-pointer ${className}`}
      >
        {children ?? (
          <>
            Share <span className="font-mono">{room}</span>
          </>
        )}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="share-title"
        // The dialog's contents fill it, so a click on itself is outside them.
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-lg bg-background text-foreground backdrop:bg-black/60"
      >
        <div className="space-y-4 p-6">
          <h2 id="share-title" className="text-lg font-semibold">
            Join room <span className="font-mono">{room}</span>
          </h2>
          <QrCode url={url} className="w-full" />
          <input
            ref={link}
            readOnly
            value={url}
            aria-label="Link to this room"
            onFocus={(e) => e.target.select()}
            className="h-11 w-full rounded-md border border-foreground/25 bg-transparent px-3 text-base"
          />
          <div className="flex gap-2">
            <button onClick={share} className={BUTTON}>
              {copied ? "Copied" : "Share link"}
            </button>
            <button onClick={() => dialog.current?.close()} className={BUTTON}>
              Close
            </button>
          </div>
          <Link
            href="/"
            className="block text-center text-sm text-foreground/70 underline underline-offset-2"
          >
            Leave this room
          </Link>
        </div>
      </dialog>
    </>
  );
}
