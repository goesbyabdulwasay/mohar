import type { MetadataRoute } from "next";
import { partner } from "@/lib/partner";

/**
 * Makes the app installable on a phone (Chrome: Install app / Add to Home screen). Installed, it
 * opens full screen from its own icon, like a native app. Each partner has its own name and icon.
 */
export default function manifest(): MetadataRoute.Manifest {
  const p = partner();
  const icon = `/icons/${p.kind}`;
  return {
    id: `/?app=${p.kind}`,
    name: p.name,
    short_name: p.name.replace("MOHAR", "mohar"),
    description: `${p.description}, through MOHAR`,
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7f3ee",
    theme_color: p.kind === "wallet" ? "#2a1a10" : "#f7f3ee",
    icons: [
      { src: `${icon}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${icon}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${icon}-maskable.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
