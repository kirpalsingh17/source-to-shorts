import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /** Native/binary packages must not be bundled by webpack. */
  serverExternalPackages: ["@prisma/client", "ffmpeg-static", "ffprobe-static", "pdf-parse", "mammoth"],
  experimental: {
    /** Uploads up to 20 MB pass through route handlers. */
    serverActions: { bodySizeLimit: "20mb" },
  },
  webpack(config, { dev }) {
    if (dev) {
      // SQLite writes (dev.db, -journal, -wal) and generated MP4s live inside
      // the project. Without this the dev watcher recompiles after every
      // database write and can serve a half-built bundle mid-request.
      config.watchOptions = {
        ...(config.watchOptions ?? {}),
        ignored: ["**/node_modules/**", "**/.next/**", "**/prisma/*.db*", "**/public/generated-videos/**", "**/storage/**", "**/tests/tmp/**"],
      };
    }
    return config;
  },
};

export default nextConfig;
