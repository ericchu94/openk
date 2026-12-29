import { headers } from "next/headers";
import { networkInterfaces } from "node:os";

/** Where other devices can open openk. "localhost" would only work on this computer. */
export async function getAddress() {
  const requestHeaders = await headers();
  const protocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0] ?? "http";
  const host = requestHeaders.get("host") ?? "localhost";
  const [name, port] = host.split(":");
  if (name !== "localhost" && name !== "127.0.0.1") return `${protocol}://${host}`;
  const address = Object.values(networkInterfaces())
    .flat()
    .find((net) => net?.family === "IPv4" && !net.internal)?.address;
  return `${protocol}://${address ?? name}${port ? `:${port}` : ""}`;
}
