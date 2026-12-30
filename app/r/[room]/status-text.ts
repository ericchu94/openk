import type { Entry } from "@/lib/queue-types";

export function statusText({ status, progress, timingLyrics }: Entry) {
  switch (status) {
    case "waiting":
      return "Waiting";
    case "downloading":
      return "Downloading…";
    case "separating":
      return progress > 0 ? `Preparing… ${Math.round(progress * 100)}%` : "Preparing…";
    case "ready":
      return timingLyrics ? "Ready, timing lyrics…" : "Ready";
    case "error":
      return "Failed";
  }
}
