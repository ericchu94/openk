import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets phones on the home network use the dev server.
  allowedDevOrigins: ["10.*.*.*", "192.168.*.*"],
  // The badge would cover the room code on the player.
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
