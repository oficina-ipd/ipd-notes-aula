import { describe, expect, it } from "vitest";
import { daConta, decidirDepoisDoEnvio, enfileirar, type ItemDaFila } from "@/offline/fila";
import { buscarNaCopia } from "@/offline/busca";

describe("fila offline", () => {
  it("guarda uma escrita por nota e mantém o hash do servidor", () => {
    const primeira = enfileirar([], { caminho: "a.md", baseHash: "h1", corpo: "um", dono: "a" });
    const segunda = enfileirar(primeira, { caminho: "a.md", baseHash: "h-ignorado", corpo: "dois", dono: "a" });
    expect(segunda).toEqual([{ caminho: "a.md", dono: "a", baseHash: "h1", corpo: "dois", geracao: 2 }]);
  });

  it("grava a resposta do servidor quando ninguém escreveu no meio do envio", () => {
    const fila = enfileirar([], { caminho: "a.md", baseHash: "h1", corpo: "um", dono: "a" });
    const plano = decidirDepoisDoEnvio({
      fila,
      hashLocal: "h1",
      enviado: { caminho: "a.md", geracao: 1, corpo: "um", baseHash: "h1" },
      hashServidor: "h2",
    });
    expect(plano.acao).toBe("gravar-servidor");
    expect(plano.fila).toEqual([]);
  });

  it("não pisa num texto mais novo que chegou enquanto o envio viajava", () => {
    let fila = enfileirar([], { caminho: "a.md", baseHash: "h1", corpo: "um", dono: "a" });
    fila = enfileirar(fila, { caminho: "a.md", baseHash: "h1", corpo: "dois", dono: "a" });
    const plano = decidirDepoisDoEnvio({
      fila,
      hashLocal: "h1",
      enviado: { caminho: "a.md", geracao: 1, corpo: "um", baseHash: "h1" },
      hashServidor: "h2",
    });
    expect(plano.acao).toBe("manter-corpo");
    expect(plano.fila).toEqual([{ caminho: "a.md", dono: "a", baseHash: "h2", corpo: "dois", geracao: 2 }]);
  });

  it("ignora uma resposta velha se a nota já foi salva por outro caminho", () => {
    const fila = enfileirar([], { caminho: "a.md", baseHash: "h1", corpo: "um", dono: "a" });
    const plano = decidirDepoisDoEnvio({
      fila,
      hashLocal: "h9",
      enviado: { caminho: "a.md", geracao: 1, corpo: "um", baseHash: "h1" },
      hashServidor: "h2",
    });
    expect(plano.acao).toBe("ignorar");
    expect(plano.fila).toEqual([]);
  });
});

describe("dono da fila", () => {
  it("cada item guarda a conta que escreveu", () => {
    const fila = enfileirar([], { caminho: "a.md", baseHash: "h1", corpo: "um", dono: "conta-a" });
    expect(fila[0].dono).toBe("conta-a");
  });

  it("só devolve as pendências da conta da sessão", () => {
    const fila: ItemDaFila[] = [
      { caminho: "a.md", dono: "conta-a", baseHash: "h1", corpo: "de A", geracao: 1 },
      { caminho: "b.md", dono: "conta-b", baseHash: "h1", corpo: "de B", geracao: 1 },
      // Item do banco antigo, de antes da separação: ninguém sabe de quem é.
      { caminho: "c.md", baseHash: "h1", corpo: "sem dono", geracao: 1 } as unknown as ItemDaFila,
    ];
    expect(daConta(fila, "conta-a").map((f) => f.caminho)).toEqual(["a.md"]);
    expect(daConta(fila, "conta-b").map((f) => f.caminho)).toEqual(["b.md"]);
    expect(daConta(fila, null)).toEqual([]);
    expect(daConta(fila, "")).toEqual([]);
  });

  it("uma escrita de outra conta não herda versão nem geração", () => {
    let fila = enfileirar([], { caminho: "a.md", baseHash: "h-de-a", corpo: "de A", dono: "conta-a" });
    fila = enfileirar(fila, { caminho: "a.md", baseHash: "h-de-a", corpo: "de A de novo", dono: "conta-a" });
    const depois = enfileirar(fila, { caminho: "a.md", baseHash: "h-de-b", corpo: "de B", dono: "conta-b" });
    expect(depois).toEqual([{ caminho: "a.md", dono: "conta-b", baseHash: "h-de-b", corpo: "de B", geracao: 1 }]);
  });
});

describe("busca na cópia do aparelho", () => {
  const notas = [
    { caminho: "Reuniões/a.md", titulo: "Proposta", pasta: "Reuniões", corpo: "Falta aprovar o valor.", diario: false },
    { caminho: "Pessoal/b.md", titulo: "Mercado", pasta: "Pessoal", corpo: "Leite e pão.", diario: false },
  ];

  it("acha sem acento e devolve um pedaço do texto", () => {
    const r = buscarNaCopia(notas, "aprovar");
    expect(r).toHaveLength(1);
    expect(r[0].caminho).toBe("Reuniões/a.md");
    expect(r[0].trecho).toContain("aprovar");
  });

  it("não devolve nada para uma busca vazia", () => {
    expect(buscarNaCopia(notas, "   ")).toEqual([]);
  });
});
