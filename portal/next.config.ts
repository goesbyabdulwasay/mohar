import type { NextConfig } from "next";

/**
 * Extra hostnames this app may be opened on, comma-separated, for showing it on a phone through
 * an HTTPS tunnel (docs/phone.md): PHONE_HOSTS="*.trycloudflare.com". Unset, only localhost.
 */
const phoneHosts = (process.env.PHONE_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  allowedDevOrigins: phoneHosts,
  // No Next.js badge over the app while it is shown on a phone or projected at the viva.
  devIndicators: false,
  experimental: { serverActions: { allowedOrigins: phoneHosts } },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Content-Security-Policy is set per request in src/proxy.ts (it carries a nonce).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
