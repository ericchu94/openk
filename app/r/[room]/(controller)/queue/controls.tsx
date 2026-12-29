import type { Entry } from "@/lib/queue-types";
import { send } from "../../use-queue";

export const BUTTON =
  "h-11 cursor-pointer rounded-md border border-foreground/25 px-4 text-sm font-medium";

export function Retry({ entry }: { entry: Entry }) {
  return (
    <button className={BUTTON} onClick={() => send({ type: "retry", key: entry.key })}>
      Try again
    </button>
  );
}
