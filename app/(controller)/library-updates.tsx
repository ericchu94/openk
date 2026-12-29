"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useQueue } from "../use-queue";

/** Reloads the page's data when a song is added to the library, from any device. */
export function LibraryUpdates() {
  const router = useRouter();
  const version = useQueue().state?.libraryVersion;
  const shown = useRef(version);

  useEffect(() => {
    if (version === undefined || version === shown.current) return;
    const isFirst = shown.current === undefined;
    shown.current = version;
    // The page has only just loaded, so it is already up to date.
    if (!isFirst) router.refresh();
  }, [version, router]);

  return null;
}
