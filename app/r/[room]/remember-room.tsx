"use client";

import { useEffect } from "react";
import { setLastRoom } from "@/app/last-room";

/** Lets the start page lead back to this room. */
export function RememberRoom({ code }: { code: string }) {
  useEffect(() => setLastRoom(code), [code]);
  return null;
}
