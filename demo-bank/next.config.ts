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
  // The wallet partner runs from the same folder (pnpm dev:wallet), so it builds elsewhere.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  experimental: {
    serverActions: {
      // Server actions accept 1 MB by default; the sign-up form takes a CNIC photo of up to
      // 5 MB (lib/onboarding.ts), plus the other fields.
      bodySizeLimit: "6mb",
      allowedOrigins: phoneHosts,
    },
  },
};

export default nextConfig;
