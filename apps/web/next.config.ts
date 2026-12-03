import type { NextConfig } from "next";

const apiBase = process.env.MUSICSCAPE_API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  // Proxy API calls so the browser stays same-origin (needed for HTTPS on phones too).
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiBase}/api/:path*` }];
  },
};

export default nextConfig;
