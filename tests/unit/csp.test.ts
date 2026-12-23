import { describe, expect, it } from "vitest";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import config, { cabecalhoDaPolitica, origensDoSupabase, politicaDeConteudo } from "../../next.config";

const diretivas = (csp: string) =>
  new Map(csp.split(";").map((d) => d.trim().split(/\s+/)).map(([nome, ...valores]) => [nome, valores]));

describe("política de conteúdo (CSP)", () => {
  it("em produção fecha o que não é do próprio site e libera só o Supabase configurado", () => {
    const d = diretivas(politicaDeConteudo({ supabaseUrl: "https://abc123.supabase.co" }));
    expect(d.get("default-src")).toEqual(["'self'"]);
    expect(d.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d.get("connect-src")).toEqual(["'self'", "https://abc123.supabase.co", "wss://abc123.supabase.co"]);
    expect(d.get("media-src")).toEqual(["'self'", "blob:", "https://abc123.supabase.co"]);
    expect(d.get("img-src")).toEqual(["'self'", "data:", "blob:", "https:"]);
    expect(d.get("frame-ancestors")).toEqual(["'none'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'self'"]);
    expect(d.get("form-action")).toEqual(["'self'"]);
  });

  it("em next dev aceita eval e o websocket do recarregamento", () => {
    const d = diretivas(politicaDeConteudo({ desenvolvimento: true }));
    expect(d.get("script-src")).toContain("'unsafe-eval'");
    expect(d.get("connect-src")).toEqual(expect.arrayContaining(["ws://127.0.0.1:*", "ws://localhost:*"]));
  });

  it("sem endereço válido do Supabase usa o curinga *.supabase.co e nunca libera http de fora", () => {
    for (const url of [undefined, "", "lixo", "http://abc.supabase.co", "javascript:alert(1)"]) {
      expect(origensDoSupabase(url)).toEqual({ https: "https://*.supabase.co", ws: "wss://*.supabase.co" });
    }
    expect(origensDoSupabase("http://127.0.0.1:54321")).toEqual({ https: "http://127.0.0.1:54321", ws: "ws://127.0.0.1:54321" });
    expect(origensDoSupabase(" https://x.supabase.co/rest/v1 ")).toEqual({ https: "https://x.supabase.co", ws: "wss://x.supabase.co" });
  });

  it("IPD_NOTES_CSP=avisar troca para só avisar, sem bloquear", () => {
    expect(cabecalhoDaPolitica(undefined)).toBe("Content-Security-Policy");
    expect(cabecalhoDaPolitica("")).toBe("Content-Security-Policy");
    expect(cabecalhoDaPolitica(" Avisar ")).toBe("Content-Security-Policy-Report-Only");
  });

  it("o next.config manda a CSP junto com os outros cabeçalhos em todas as rotas", async () => {
    for (const fase of [PHASE_PRODUCTION_BUILD, PHASE_DEVELOPMENT_SERVER]) {
      const regras = await config(fase).headers!();
      const todas = regras.find((r) => r.source === "/:path*")!;
      const nomes = todas.headers.map((h) => h.key);
      expect(nomes).toEqual(
        expect.arrayContaining(["X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy", "Content-Security-Policy"]),
      );
      const csp = todas.headers.find((h) => h.key === "Content-Security-Policy")!.value;
      expect(csp.includes("'unsafe-eval'")).toBe(fase === PHASE_DEVELOPMENT_SERVER);
      expect(regras.find((r) => r.source === "/sw.js")?.headers).toEqual([{ key: "Cache-Control", value: "no-cache" }]);
    }
  });
});
