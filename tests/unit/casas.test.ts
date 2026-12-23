import { describe, expect, it } from "vitest";
import { destinoImportado, pastaDaReuniao, projetoDaConversa, tituloDoIndice, usarMapa } from "@/organizar/casas";

describe("casas do caderno", () => {
  it("manda o Craft pessoal para Pessoal e guarda a subpasta", () => {
    expect(destinoImportado("importadas/My Space - Craft/Pessoais/Alice — 30 anos. Alice com Alicerce.md")).toBe("Pessoal");
    expect(destinoImportado("importadas/My Space - Craft/Pessoais/🎬 ROTEIRO/Cena.md")).toBe("Pessoal/🎬 ROTEIRO");
  });

  it("reconhece o projeto da pessoa quando ela define o mapa", () => {
    usarMapa({
      casas: [{ de: "importadas/Notion/Padaria", para: "Projetos/Padaria" }],
      projetos: [{ pasta: "Projetos/Padaria", termos: ["pao frances"] }],
    });
    expect(destinoImportado("importadas/Notion/Padaria/Aulas/Roteiro.md")).toBe("Projetos/Padaria/Aulas");
    expect(destinoImportado("importadas/Notion (2)/Particular e Compartilhado/Pao frances - cardapio.md")).toBe("Projetos/Padaria");
    usarMapa(null);
  });

  it("não mexe numa nota que ainda não tem casa", () => {
    expect(destinoImportado("importadas/Notion (2)/Particular e Compartilhado/2024 Diferente/Menu_SegundoCerebro/Comece.md")).toBeNull();
  });

  it("acha o projeto na fala da reunião e guarda a nota no mês", () => {
    expect(projetoDaConversa("nada a ver com empresa nenhuma")).toBeNull();
    usarMapa({ projetos: [{ pasta: "Projetos/IA para Donos", termos: ["ia pra donos"] }] });
    expect(projetoDaConversa("Hoje falei do IA pra donos e do preço da comunidade")).toBe("Projetos/IA para Donos");
    usarMapa(null);
    expect(pastaDaReuniao("2026-11-19")).toBe("Reuniões/2026/11");
    expect(tituloDoIndice("Projetos/IA para Donos")).toBe("Reuniões · IA para Donos");
  });
});
