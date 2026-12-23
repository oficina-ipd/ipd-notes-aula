import { describe, expect, it } from "vitest";
import { falasDaAssemblyAI } from "@/reunioes/transcricao";
import { ehUuid, hms, iguais, juntarFalas, nomeEData, segundosDe, semAcento, slug, tituloDoNome, trocarNome } from "@/reunioes/util";

describe("utilidades das reuniões", () => {
  it("slug, horários e nomes", () => {
    expect(slug("Reunião com Ação! 2026")).toBe("reuniao-com-acao-2026");
    expect(slug("???")).toBe("reuniao");
    expect(semAcento("Reunião AÇÃO")).toBe("reuniao acao");
    expect(hms(3723.9)).toBe("01:02:03");
    expect(hms(-5)).toBe("00:00:00");
    expect(segundosDe("01:02:03")).toBe(3723);
    expect(segundosDe("02:03")).toBe(123);
    expect(segundosDe("192")).toBe(192);
    expect(() => segundosDe("ab")).toThrow();
    expect(() => segundosDe("")).toThrow();
    expect(tituloDoNome("call-com-ana")).toBe("Call com ana");
    expect(tituloDoNome("")).toBe("Reunião");
  });

  it("tira a data do nome do arquivo", () => {
    expect(nomeEData("vendas-acme 2026-11-03.m4a")).toEqual({ data: "2026-11-03", nome: "vendas-acme" });
    expect(nomeEData("Call com Ana.webm", "2026-01-05")).toEqual({ data: "2026-01-05", nome: "call-com-ana" });
  });

  it("troca o nome de quem falou sem confundir Pessoa 1 com Pessoa 10", () => {
    expect(trocarNome("Pessoa 1 e Pessoa 10", "Pessoa 1", "Ana")).toBe("Ana e Pessoa 10");
    expect(trocarNome("**Pessoa 1:** oi, Pessoa 1.", "Pessoa 1", "Ana")).toBe("**Ana:** oi, Ana.");
    expect(trocarNome("Pessoa 1", "Pessoa 1", "  ")).toBe("Pessoa 1");
    expect(trocarNome("Pessoa 1", "Pessoa 1", "R$& Cia")).toBe("R$& Cia"); // $& não é tratado como padrão
  });

  it("compara segredos; vazio nunca vale", () => {
    expect(iguais("abc", "abc")).toBe(true);
    expect(iguais("abc", "abd")).toBe(false);
    expect(iguais("abc", "abcd")).toBe(false);
    expect(iguais("", "")).toBe(false);
    expect(iguais(null, undefined)).toBe(false);
  });

  it("reconhece id de reunião", () => {
    expect(ehUuid("3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e")).toBe(true);
    expect(ehUuid("2026-11-18-vendas-padaria")).toBe(false);
    expect(ehUuid(null)).toBe(false);
  });
});

describe("junção de falas", () => {
  it("numera as pessoas na ordem em que aparecem e junta falas seguidas da mesma", () => {
    const f = juntarFalas([
      { inicio: 0, fim: 4, falante: "B", texto: "  Oi   Carlos. " },
      { inicio: 4.2, fim: 8, falante: "B", texto: "Tudo bem?" },
      { inicio: 9, fim: 12, falante: "A", texto: "Tudo." },
      { inicio: 12.1, fim: 13, falante: "A", texto: "   " },
    ]);
    expect(f).toEqual([
      { inicio: 0, fim: 8, falante: "Pessoa 1", texto: "Oi Carlos. Tudo bem?" },
      { inicio: 9, fim: 12, falante: "Pessoa 2", texto: "Tudo." },
    ]);
  });

  it("não junta depois de pausa longa nem passa do tamanho máximo", () => {
    const pausa = juntarFalas([
      { inicio: 0, fim: 2, falante: "A", texto: "Primeira." },
      { inicio: 5, fim: 7, falante: "A", texto: "Segunda." },
    ]);
    expect(pausa).toHaveLength(2);
    const longa = juntarFalas(
      [
        { inicio: 0, fim: 2, falante: "A", texto: "a".repeat(30) },
        { inicio: 2.1, fim: 3, falante: "A", texto: "b".repeat(30) },
      ],
      { maxChars: 50 },
    );
    expect(longa).toHaveLength(2);
  });

  it("sem falante, só emenda frase que ficou cortada", () => {
    const f = juntarFalas([
      { inicio: 0, fim: 1, texto: "Então a gente" },
      { inicio: 1.2, fim: 2, texto: "fecha na sexta." },
      { inicio: 2.1, fim: 3, texto: "Combinado." },
    ]);
    expect(f.map((x) => x.texto)).toEqual(["Então a gente fecha na sexta.", "Combinado."]);
    expect(f[0].falante).toBeNull();
    expect(juntarFalas([])).toEqual([]);
  });
});

describe("falas da AssemblyAI", () => {
  it("converte milissegundos em segundos e numera os falantes", () => {
    const f = falasDaAssemblyAI({
      utterances: [
        { start: 0, end: 4000, speaker: "A", text: "Oi Carlos." },
        { start: 4200, end: 8000, speaker: "A", text: "Tudo bem?" },
        { start: 9000, end: 12000, speaker: "B", text: "Tudo." },
      ],
    });
    expect(f).toEqual([
      { inicio: 0, fim: 8, falante: "Pessoa 1", texto: "Oi Carlos. Tudo bem?" },
      { inicio: 9, fim: 12, falante: "Pessoa 2", texto: "Tudo." },
    ]);
  });

  it("sem separação de falantes, agrupa as palavras em frases", () => {
    const sem = falasDaAssemblyAI({
      words: [
        { start: 0, end: 500, text: "Olá" },
        { start: 600, end: 900, text: "mundo." },
        { start: 2000, end: 2500, text: "Fim." },
      ],
    });
    expect(sem.map((x) => x.texto)).toEqual(["Olá mundo.", "Fim."]);
  });

  it("só o texto corrido vira uma fala; resposta vazia vira lista vazia", () => {
    expect(falasDaAssemblyAI({ text: "Tudo junto.", audio_duration: 12 })).toEqual([{ inicio: 0, fim: 12, falante: null, texto: "Tudo junto." }]);
    expect(falasDaAssemblyAI({})).toEqual([]);
    expect(falasDaAssemblyAI({ utterances: [], words: null, text: "" })).toEqual([]);
  });
});
