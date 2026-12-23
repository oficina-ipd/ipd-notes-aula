import type { MetadataRoute } from "next";

/** Manifesto do site instalável (Dock do Mac, tela inicial do celular). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ipd-notes",
    short_name: "Notas",
    description: "Suas notas em Markdown, ligadas entre si, com busca instantânea.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#090b0a",
    theme_color: "#090b0a",
    lang: "pt-BR",
    icons: [
      { src: "/icones/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icones/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icones/icone-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
