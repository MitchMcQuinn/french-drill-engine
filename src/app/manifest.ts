import type { MetadataRoute } from "next";

const DESCRIPTION =
  "Adaptive French syntax and conjugation trainer for auxiliary selection, past participle agreement, clitic pronoun clustering, and clause transformations.";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "French Drill Engine",
    short_name: "French Drill",
    description: DESCRIPTION,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    lang: "en",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-192-maskable.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
