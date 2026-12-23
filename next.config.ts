import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

/**
 * Política de conteúdo (CSP): diz ao navegador de onde a página pode carregar script, estilo,
 * imagem, áudio e conexões. Se alguém conseguir pôr HTML numa nota, o navegador não chama outro site
 * nem roda script de fora, e o app não abre dentro de página alheia.
 *
 * - script e estilo: só do próprio site. Fica 'unsafe-inline' porque o Next e o tema inicial
 *   (app/layout.tsx) usam script inline e o React usa style="". Em `next dev` entra também
 *   'unsafe-eval', que o recarregamento automático exige.
 * - conexões e áudio: o próprio site e o Supabase do NEXT_PUBLIC_SUPABASE_URL (https e o wss do
 *   tempo real). Sem endereço configurado (modo local), vale qualquer *.supabase.co.
 * - imagens: do site, data:, blob: e qualquer https (nota importada pode apontar imagem de fora).
 *
 * IPD_NOTES_CSP=avisar troca para Content-Security-Policy-Report-Only: o navegador só avisa no
 * console, sem bloquear. Serve para destravar rápido se algo legítimo for bloqueado. Não há
 * endereço de relatório, porque o app não manda nada para fora.
 */
export function politicaDeConteudo(opcoes: { supabaseUrl?: string; desenvolvimento?: boolean } = {}): string {
  const supabase = origensDoSupabase(opcoes.supabaseUrl);
  const dev = opcoes.desenvolvimento === true;
  const diretivas: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'", "data:"]],
    ["media-src", ["'self'", "blob:", supabase.https]],
    ["connect-src", ["'self'", supabase.https, supabase.ws, ...(dev ? ["ws://127.0.0.1:*", "ws://localhost:*"] : [])]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
    ["frame-src", ["'none'"]],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
  ];
  return diretivas.map(([nome, valores]) => `${nome} ${[...new Set(valores)].join(" ")}`).join("; ");
}

/** Origem https e wss do Supabase. Endereço vazio ou estranho cai no curinga *.supabase.co. */
export function origensDoSupabase(endereco?: string): { https: string; ws: string } {
  try {
    const u = new URL((endereco ?? "").trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol === "https:" || (u.protocol === "http:" && local)) {
      return { https: u.origin, ws: `${u.protocol === "https:" ? "wss:" : "ws:"}//${u.host}` };
    }
  } catch {
    /* cai no curinga */
  }
  return { https: "https://*.supabase.co", ws: "wss://*.supabase.co" };
}

export function cabecalhoDaPolitica(modo = process.env.IPD_NOTES_CSP): string {
  return modo?.trim().toLowerCase() === "avisar" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}

const base: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["chokidar"],
  eslint: { ignoreDuringBuilds: true },
};

export default function config(fase: string): NextConfig {
  const csp = politicaDeConteudo({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    desenvolvimento: fase === PHASE_DEVELOPMENT_SERVER,
  });
  return {
    ...base,
    async headers() {
      return [
        {
          source: "/sw.js",
          headers: [{ key: "Cache-Control", value: "no-cache" }],
        },
        {
          source: "/:path*",
          headers: [
            { key: "X-Content-Type-Options", value: "nosniff" },
            { key: "Referrer-Policy", value: "no-referrer" },
            { key: "X-Frame-Options", value: "DENY" },
            { key: "Permissions-Policy", value: "camera=(), microphone=(self), display-capture=(self), geolocation=()" },
            { key: cabecalhoDaPolitica(), value: csp },
          ],
        },
      ];
    },
  };
}
