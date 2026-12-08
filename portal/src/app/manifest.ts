import type { MetadataRoute } from "next";

/** Makes the portal installable on a phone or a desktop, opening full screen from its own icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/?app=portal",
    name: "mohar Partner Portal",
    short_name: "mohar Portal",
    description: "Where a partner's staff run their MOHAR gold integration",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f5f4",
    theme_color: "#2a1a10",
    icons: [
      { src: "/icons/portal-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/portal-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/portal-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
