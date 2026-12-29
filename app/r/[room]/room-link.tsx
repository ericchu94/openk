"use client";

import Link from "next/link";
import { useRoom } from "./use-queue";

/** A link to another page in the same room, such as "/browse/jellyfin" or "/?q=ive". */
export function RoomLink({
  href,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "href"> & { href: `/${string}` }) {
  const room = useRoom();
  return <Link href={`/r/${room}${href.replace(/^\/(?=\?|$)/, "")}`} {...props} />;
}
