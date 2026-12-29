"use client";

import { useEffect, useRef, useState } from "react";

const SEND_EVERY_MS = 80;
const SETTLE_MS = 600;

/**
 * A slider for a value that lives on the server. While it's being moved it shows the
 * user's own position, because updates coming back are slightly behind and would make
 * it jump.
 */
export function LiveSlider({
  value,
  onSend,
  sendWhileMoving,
  ...props
}: {
  value: number;
  onSend: (value: number) => void;
  /** If false, only sends once the slider has stopped moving. */
  sendWhileMoving: boolean;
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "type">) {
  const [draft, setDraft] = useState<number | null>(null);
  const sending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(value);

  useEffect(() => () => clearTimeout(settling.current), []);

  function change(next: number) {
    latest.current = next;
    setDraft(next);
    clearTimeout(settling.current);
    settling.current = setTimeout(() => setDraft(null), SETTLE_MS + 400);

    if (!sendWhileMoving) clearTimeout(sending.current);
    else if (sending.current) return; // the pending send will pick up the latest value
    sending.current = setTimeout(
      () => {
        sending.current = undefined;
        onSend(latest.current);
      },
      sendWhileMoving ? SEND_EVERY_MS : 250,
    );
  }

  return (
    <input
      {...props}
      type="range"
      value={draft ?? value}
      onChange={(e) => change(Number(e.target.value))}
    />
  );
}
