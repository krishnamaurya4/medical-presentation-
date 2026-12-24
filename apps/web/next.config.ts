import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Exports can be large; server actions that upload templates need room.
  experimental: { serverActions: { bodySizeLimit: "20mb" } },
};

export default nextConfig;
