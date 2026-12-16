import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Packages with dynamic requires / native sockets are resolved by Node at
  // runtime instead of being bundled into the server build.
  serverExternalPackages: ["bullmq", "ioredis", "@aws-sdk/client-s3", "@aws-sdk/s3-request-presigner"],
  // Server-rendered, data-driven pages: dynamic rendering is the default for
  // catalog/detail/reader routes. Static optimization is still applied to
  // routes that never touch the database or request APIs.
  images: {
    remotePatterns: [
      // Cloudflare R2 public bucket (production covers).
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      // Configured R2 custom domain / CDN.
      { protocol: "https", hostname: "cdn.novelverse.app" },
      // Local S3-compatible storage (MinIO dev).
      { protocol: "http", hostname: "localhost", port: "9000" },
      { protocol: "http", hostname: "127.0.0.1", port: "9000" },
      // Development-only placeholder cover art.
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
    formats: ["image/avif", "image/webp"],
  },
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
