import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A self-contained server in .next/standalone, for the Docker image.
  output: "standalone",
  // anvilui imports CSS (the Material Symbols icon font) from its JS, so it must
  // be bundled rather than loaded by Node on the server.
  transpilePackages: ["anvilui"],
};

export default nextConfig;
