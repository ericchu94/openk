import type { Metadata } from "next";
import { headers } from "next/headers";
import { networkInterfaces } from "node:os";
import { Suspense } from "react";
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
  return <Player controllerUrl={await controllerUrl()} />;
}

/** Where phones can open the controller. "localhost" would only work on this computer. */
async function controllerUrl() {
  const host = (await headers()).get("host") ?? "localhost";
  const [name, port] = host.split(":");
  if (name !== "localhost" && name !== "127.0.0.1") return host;
  const address = Object.values(networkInterfaces())
    .flat()
    .find((net) => net?.family === "IPv4" && !net.internal)?.address;
  return `${address ?? name}${port ? `:${port}` : ""}`;
}
