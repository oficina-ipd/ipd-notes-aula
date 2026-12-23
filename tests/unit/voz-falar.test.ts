import { describe, expect, it } from "vitest";
import { escolherPasta, estadoDaTranscricao, solto, tituloDaFala } from "@/voz/falar";

describe("nota falada", () => {
  const pastas = ["Pessoal", "Projetos/IA para Donos", "Projetos/Padaria"];
  const projetos = [{ pasta: "Projetos/IA para Donos", termos: ["ia pra donos", "ia para donos"] }];

  it("trata pra e para como a mesma fala", () => {
    expect(solto("IA pra Donos")).toBe("ia para donos");
  });

  it("joga a fala na pasta do projeto citado", () => {
    expect(escolherPasta("Terminei a aula do projeto IA para Donos e o preço da comunidade", pastas, projetos)).toBe("Projetos/IA para Donos");
    expect(escolherPasta("hoje falei de ia pra donos", [], projetos)).toBe("Projetos/IA para Donos");
  });

  it("prefere o nome mais longo quando dois cabem", () => {
    expect(escolherPasta("ia para donos", ["Donos", "Projetos/IA para Donos"], [])).toBe("Projetos/IA para Donos");
  });

  it("não inventa pasta quando a fala não cita nenhuma", () => {
    expect(escolherPasta("preciso comprar café amanhã", pastas, projetos)).toBeNull();
    expect(escolherPasta("isso é um projeto", ["Projetos"], [])).toBeNull();
  });

  it("dá um nome curto e guarda a hora se a fala for curta demais", () => {
    expect(tituloDaFala("Fechar o preço da comunidade amanhã. O resto fica para depois.")).toBe("Fechar o preço da comunidade amanhã");
    expect(tituloDaFala("ok", new Date("2026-11-19T23:20:00-03:00"))).toMatch(/^Nota falada /);
  });

  it("só considera a transcrição pronta quando há texto", () => {
    expect(estadoDaTranscricao("processing", "", undefined).estado).toBe("ouvindo");
    expect(estadoDaTranscricao("completed", "  ", undefined).estado).toBe("erro");
    expect(estadoDaTranscricao("completed", "Olá.", undefined)).toEqual({ estado: "pronta", texto: "Olá." });
  });
});
