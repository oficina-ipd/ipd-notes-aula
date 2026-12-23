import { describe, expect, it } from "vitest";
import { cabecalhosDaVersao, consultaDeVersao, lerRespostaDeVersao, pacoteConfere, podeSubstituirNaAtualizacao, versaoMaisNova } from "@/core/versao-publica";

describe("versão pública", () => {
  it("a URL leva só a versão; a chave da compra vai no cabeçalho", () => {
    const url = new URL(consultaDeVersao("https://www.iaparadonos.com/api/ferramentas/ipd-notes/versao", "0.4.0"));
    expect([...url.searchParams.keys()]).toEqual(["versao"]);
    expect(cabecalhosDaVersao()).toEqual({ accept: "application/json" });
    expect(cabecalhosDaVersao(" compra-1 ")).toEqual({ accept: "application/json", "x-ipd-notes-chave": "compra-1" });
  });

  it("só aplica o pacote se o SHA-256 bate", async () => {
    const bytes = new TextEncoder().encode("pacote");
    const certo = "6d0a8e5a2e6b0b4b0f6f2c5c9f0b1e0f3f7a9b6b3a2c1d0e9f8a7b6c5d4e3f2a";
    expect(await pacoteConfere(bytes, undefined)).toBe(false);
    expect(await pacoteConfere(bytes, "xyz")).toBe(false);
    expect(await pacoteConfere(bytes, certo)).toBe(false);
    const { createHash } = await import("node:crypto");
    expect(await pacoteConfere(bytes, createHash("sha256").update(bytes).digest("hex"))).toBe(true);
  });

  it("sem resposta ou versão igual é sem novidade", () => {
    expect(lerRespostaDeVersao(0, "", "0.4.0").novidade).toBe(false);
    expect(lerRespostaDeVersao(500, "erro", "0.4.0").novidade).toBe(false);
    expect(lerRespostaDeVersao(200, "não é json", "0.4.0").novidade).toBe(false);
    expect(lerRespostaDeVersao(200, JSON.stringify({ versao: "0.4.0" }), "0.4.0").novidade).toBe(false);
    expect(lerRespostaDeVersao(200, JSON.stringify({ versao: "0.3.0" }), "0.4.0").novidade).toBe(false);
  });

  it("versão maior traz o endereço de download só se for https", () => {
    expect(versaoMaisNova("0.5.0", "0.4.9")).toBe(true);
    const hash = "a".repeat(64);
    const aviso = lerRespostaDeVersao(200, JSON.stringify({ versao: "0.5.0", url: "https://exemplo.com/a.zip", sha256: hash }), "0.4.0");
    expect(aviso).toEqual({ novidade: true, versao: "0.5.0", url: "https://exemplo.com/a.zip", sha256: hash });
    const semHttps = lerRespostaDeVersao(200, JSON.stringify({ versao: "0.5.0", url: "http://exemplo.com/a.zip" }), "0.4.0");
    expect(semHttps).toEqual({ novidade: true, versao: "0.5.0", url: undefined, sha256: undefined });
    const hashRuim = lerRespostaDeVersao(200, JSON.stringify({ versao: "0.5.0", url: "https://exemplo.com/a.zip", sha256: "curto" }), "0.4.0");
    expect(hashRuim).toMatchObject({ novidade: true, sha256: undefined });
  });

  it("a atualização não substitui segredo nem a ligação do site", () => {
    expect(podeSubstituirNaAtualizacao("src/ui/App.tsx")).toBe(true);
    expect(podeSubstituirNaAtualizacao(".env")).toBe(false);
    expect(podeSubstituirNaAtualizacao(".env.local")).toBe(false);
    expect(podeSubstituirNaAtualizacao(".vercel/project.json")).toBe(false);
    expect(podeSubstituirNaAtualizacao("casas.local.json")).toBe(false);
    expect(podeSubstituirNaAtualizacao("node_modules/react/index.js")).toBe(false);
    expect(podeSubstituirNaAtualizacao("../fora.ts")).toBe(false);
  });
});
