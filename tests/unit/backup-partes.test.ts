import { describe, expect, it } from "vitest";
import { unzipSync, zipSync } from "fflate";
import { hashDe } from "@/core/derivar";
import { juntar, separar } from "@/core/frontmatter";
import { copiarEmPartes, remontar } from "../../scripts/backup-partes";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (d: Uint8Array) => new TextDecoder().decode(d);

describe("cópia em partes", () => {
  it("baixa só o que mudou, confere o hash, tira as apagadas e traz a imagem nova", async () => {
    const online: Record<string, string> = {
      "A.md": "igual\n",
      "P/B.md": "---\ncor: azul\ntags: [x]\n---\nnovo ![](../anexos/n.png)\n",
      "P/C.md": juntar({ bruto: null, invalido: false }, "nasceu\n", { tags: ["mapa"] }),
    };
    const lidas: string[] = [];
    const nota = (caminho: string) => {
      const s = separar(online[caminho]);
      return { caminho, titulo: caminho, pasta: caminho.split("/").slice(0, -1).join("/"), corpo: s.corpo, tagsDoCabecalho: s.tags, fixada: s.fixada, reuniao: null, hash: hashDe(online[caminho]) };
    };
    const base = zipSync({
      "ipd-notes/A.md": enc("igual\n"),
      "ipd-notes/P/B.md": enc("---\ncor: azul\ntags: [x]\n---\nvelho\n"),
      "ipd-notes/Apagada.md": enc("x"),
      "ipd-notes/anexos/v.png": enc("v"),
    });
    const r = await copiarEmPartes(
      {
        listar: async () => Object.keys(online).map(nota) as never,
        ler: async (c) => (lidas.push(c), nota(c) as never),
        imagem: async (c) => (c === "anexos/n.png" ? enc("n") : null),
      },
      base,
    );
    const saida = unzipSync(r.zip);
    expect(lidas.sort()).toEqual(["P/B.md", "P/C.md"]);
    expect({ notas: r.notas, baixadas: r.baixadas, aproximadas: r.aproximadas, novasImagens: r.novasImagens }).toEqual({ notas: 3, baixadas: 2, aproximadas: [], novasImagens: 1 });
    for (const [c, t] of Object.entries(online)) expect(dec(saida[`ipd-notes/${c}`])).toBe(t);
    expect(saida["ipd-notes/Apagada.md"]).toBeUndefined();
    expect(Object.keys(saida).sort()).toContain("ipd-notes/anexos/v.png");
    expect(dec(saida["ipd-notes/anexos/n.png"])).toBe("n");
  });

  it("lista vazia não troca a cópia", async () => {
    await expect(copiarEmPartes({ listar: async () => [], ler: async () => null as never, imagem: async () => null }, zipSync({ "ipd-notes/A.md": enc("a") }))).rejects.toThrow(/vazio/);
  });

  it("remonta a nota de reunião com o id e o dia", () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const texto = juntar({ bruto: `reuniao: ${id}\ndata: 2026-12-01`, invalido: false }, "corpo\n", { tags: ["reuniao"] });
    const x = separar(texto);
    expect(remontar({ titulo: "2026-12-01 Papo", corpo: x.corpo, tagsDoCabecalho: x.tags, fixada: false, reuniao: x.reuniao } as never, hashDe(texto), null)).toEqual({ texto, exata: true });
  });
});
