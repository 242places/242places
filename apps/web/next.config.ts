import type { NextConfig } from "next";
const apiOrigin = process.env.API_INTERNAL_ORIGIN ?? "http://127.0.0.1:3001";
const config: NextConfig = {
  ...(process.env.NEXT_STANDALONE === "1" ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  // The external API rewrite clones the request before Fastify applies its upload limit.
  experimental: { proxyClientMaxBodySize: "33mb" },
  serverExternalPackages: ["242places"],
  async rewrites() {
    return [
      "/v1/:path*",
      "/docs/:path*",
      "/openapi.json",
      "/health/:path*",
    ].map((source) => ({ source, destination: apiOrigin + source }));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=300" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};
export default config;
