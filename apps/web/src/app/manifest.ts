import type { MetadataRoute } from "next";
import { BRAND, DESCRIPTION, TAGLINE, THEME_COLOR } from "@/lib/brand";

/** Added to a phone's home screen or installed from the browser: the name, the tagline and the logo. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND} · ${TAGLINE}`,
    short_name: BRAND,
    description: DESCRIPTION,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F4F7F5",
    theme_color: THEME_COLOR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
