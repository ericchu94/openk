import { encode } from "uqr";

/** Always dark on white, which every camera can read. */
export function QrCode({ url, className }: { url: string; className: string }) {
  const { data, size } = encode(url, { border: 2 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`QR code for ${url}`}
      shapeRendering="crispEdges"
      className={`rounded-md bg-white ${className}`}
    >
      <path d={path} fill="black" />
    </svg>
  );
}
