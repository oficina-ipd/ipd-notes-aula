import type { Metadata, Viewport } from "next";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/anton/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ipd-notes",
  description: "Caderno de notas pessoal: notas em Markdown na sua pasta, ligadas entre si, com busca instantânea.",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Notas", statusBarStyle: "black-translucent" },
  icons: { apple: "/icones/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#090b0a",
};

// Aplica o tema salvo antes de pintar a tela (evita piscar).
const temaInicial = `try{var t=localStorage.getItem("ipd-notes-tema");if(t==="papel"||t==="escuro")document.documentElement.dataset.tema=t;}catch(e){}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" data-tema="escuro" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: temaInicial }} />
      </head>
      <body>
        {children}
        <noscript>
          <p style={{ padding: 24 }}>O ipd-notes precisa de JavaScript ligado no navegador. Suas notas continuam na pasta, como arquivos .md.</p>
        </noscript>
      </body>
    </html>
  );
}
