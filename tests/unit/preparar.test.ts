import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  comandosSql,
  definirNoEnv,
  enderecoPublicado,
  esconderSegredos,
  faltando,
  nomeDoProjeto,
  variaveisDoSite,
} from "../../scripts/preparar-logica";

describe("preparar o site de um membro", () => {
  it("diz o nome da chave que falta, nunca pede o que ele mesmo gera", () => {
    expect(faltando({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toEqual([
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SECRET_KEY",
      "IPD_NOTES_EMAILS",
      "SUPABASE_DB_URL",
    ]);
  });

  it("não manda a URL do banco para a Vercel", () => {
    const vars = variaveisDoSite({
      IPD_NOTES_MODO: "online",
      SUPABASE_SECRET_KEY: "segredo-longo",
      SUPABASE_DB_URL: "postgres://usuario:senha@host/postgres",
      VERCEL_TOKEN: "token-da-vercel",
    });
    expect(vars.map((v) => v.nome)).toEqual(["IPD_NOTES_MODO", "SUPABASE_SECRET_KEY"]);
    expect(vars.find((v) => v.nome === "SUPABASE_SECRET_KEY")?.sensivel).toBe(true);
  });

  it("grava uma chave nova sem apagar as outras", () => {
    const texto = definirNoEnv("JA=1\n", { CRON_SECRET: "abc" });
    expect(texto).toContain('JA=1');
    expect(texto).toContain('CRON_SECRET="abc"');
  });

  it("não corta uma função SQL no meio", () => {
    const arquivo = path.join(process.cwd(), "supabase/migrations/20261119000000_ipd_notes.sql");
    const comandos = comandosSql(fs.readFileSync(arquivo, "utf8"));
    const funcao = comandos.find((c) => c.includes("ipd_notes_sem_acento"));
    expect(funcao).toContain("$$");
    expect(funcao).toContain("unaccent");
  });

  it("prefere o endereço estável que a Vercel publica", () => {
    const saida = "Production https://ipd-notes-abc123.vercel.app\nAliased https://ipd-notes-membro.vercel.app";
    expect(enderecoPublicado(saida)).toBe("https://ipd-notes-membro.vercel.app");
  });

  it("lê o endereço no JSON que a Vercel devolve sem terminal", () => {
    const resposta = (productionUrl: string | null) =>
      JSON.stringify({ status: "ok", deployment: { url: "https://ipd-notes-abc123.vercel.app", productionUrl, target: "production" } }, null, 2);
    expect(enderecoPublicado(resposta("https://ipd-notes-membro.vercel.app"))).toBe("https://ipd-notes-membro.vercel.app");
    expect(enderecoPublicado(resposta(null))).toBeNull();
  });

  it("esconde segredo se a ferramenta devolver o valor", () => {
    expect(esconderSegredos("falhou segredo-bem-longo", ["segredo-bem-longo"])).toBe("falhou •••");
  });

  it("dá um nome de projeto que não é o site de outra pessoa", () => {
    expect(nomeDoProjeto("A1B2C3D4")).toBe("ipd-notes-a1b2c3d4");
    expect(nomeDoProjeto("!!!")).toBe("ipd-notes-membro");
  });
});
