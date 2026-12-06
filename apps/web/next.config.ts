import type { NextConfig } from "next";

const apiBase = process.env.MUSICSCAPE_API_URL ?? "http://localhost:8000";
// `MUSICSCAPE_STATIC=1` builds plain files for GitHub Pages (see .github/workflows/pages.yml):
// no Next server, so no /api proxy; the phone page talks to the API address it is given instead.
const staticExport = process.env.MUSICSCAPE_STATIC === "1";
const basePath = staticExport ? (process.env.MUSICSCAPE_BASE_PATH ?? "") : "";

const nextConfig: NextConfig = staticExport
  ? {
      output: "export",
      basePath,
      // map/index.html, so any static server (and Pages) serves /map/ without extra rules.
      // Note: on Windows, Next writes nested prefetch files as `map/__next.map/__PAGE__.txt`
      // instead of `map/__next.map.__PAGE__.txt`; the Pages build runs on Linux and is correct.
      trailingSlash: true,
      env: { NEXT_PUBLIC_BASE_PATH: basePath },
    }
  : {
      // Proxy API calls so the browser stays same-origin (needed for HTTPS on phones too).
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${apiBase}/api/:path*` }];
      },
    };

export default nextConfig;
