import type { Metadata } from "next";
import { Suspense } from "react";
import { getAddress } from "@/lib/address";
import { Player } from "./player";

export const metadata: Metadata = { title: "openk player" };

export default function PlayerPage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  return <Player address={await getAddress()} />;
}
