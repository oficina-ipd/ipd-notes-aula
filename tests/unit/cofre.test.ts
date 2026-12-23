import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { unzipSync } from "fflate";
import { Cofre } from "@/core/cofre";
import { Conflito, JaExiste } from "@/core/erros";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

let base: string;
let raiz: string;
let cofre: Cofre;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-teste-"));
  raiz = path.join(base, "notas");
  cofre = new Cofre(raiz, path.join(base, "cache", "indice.sqlite"));
});

afterEach(() => {
  cofre.fechar();
  fs.rmSync(base, { recursive: true, force: true });
});

const ler = (rel: string) => fs.readFileSync(path.join(raiz, rel), "utf8");

describe("cofre de notas", () => {
  it("cria um arquivo .md por nota, com backlinks e busca sem acento", () => {
    cofre.criar({ titulo: "Fornecedor Café", corpo: "Contato: Ana. Entrega às terças.\n" });
    cofre.criar({ titulo: "Reunião", pasta: "Projetos", corpo: "Falei com [[Fornecedor Café]] sobre preço. #compras\n" });

    expect(ler("Projetos/Reunião.md")).toBe("Falei com [[Fornecedor Café]] sobre preço. #compras\n");
    const nota = cofre.ler("Fornecedor Café.md");
    expect(nota.backlinks).toEqual([
      { caminho: "Projetos/Reunião.md", titulo: "Reunião", trecho: "Falei com [[Fornecedor Café]] sobre preço. #compras" },
    ]);
    expect(cofre.buscar("reuniao")[0].caminho).toBe("Projetos/Reunião.md");
    expect(cofre.buscar("cafe preco").map((r) => r.caminho)).toContain("Projetos/Reunião.md");
    expect(cofre.tags()).toEqual([{ tag: "compras", total: 1 }]);
  });

  it("não deixa duas notas com o mesmo nome", () => {
    cofre.criar({ titulo: "Ideias" });
    expect(() => cofre.criar({ titulo: "ideias", pasta: "Outra" })).toThrow(JaExiste);
  });

  it("renomeia e atualiza os links nas outras notas", () => {
    cofre.criar({ titulo: "Loja Centro" });
    cofre.criar({ titulo: "Plano", corpo: "Abrir [[Loja Centro]] e [[loja centro|filial]].\n" });
    const r = cofre.renomear("Loja Centro.md", "Loja Matriz");
    expect(r.nota.caminho).toBe("Loja Matriz.md");
    expect(r.notasAtualizadas).toBe(1);
    expect(ler("Plano.md")).toBe("Abrir [[Loja Matriz]] e [[Loja Matriz|filial]].\n");
    expect(fs.existsSync(path.join(raiz, "Loja Centro.md"))).toBe(false);
    expect(cofre.ler("Loja Matriz.md").backlinks).toHaveLength(1);
  });

  it("move de pasta sem quebrar links nem imagens", () => {
    cofre.criar({ titulo: "Vitrine" });
    const { relativo } = cofre.salvarAnexo("foto loja.png", PNG, "Vitrine.md");
    expect(relativo).toBe("anexos/foto%20loja.png");
    const nota = cofre.ler("Vitrine.md");
    cofre.salvar({ caminho: "Vitrine.md", corpo: `![foto](${relativo})\n`, baseHash: nota.hash });
    cofre.criar({ titulo: "Índice", corpo: "[[Vitrine]]" });
    const movida = cofre.mover("Vitrine.md", "Projetos/Loja");
    expect(movida.caminho).toBe("Projetos/Loja/Vitrine.md");
    expect(ler("Projetos/Loja/Vitrine.md")).toBe("![foto](../../anexos/foto%20loja.png)\n");
    expect(movida.backlinks.map((b) => b.titulo)).toEqual(["Índice"]);
  });

  it("detecta mudança feita por fora e não sobrescreve", () => {
    const nota = cofre.criar({ titulo: "Compras", corpo: "café\n" });
    fs.writeFileSync(path.join(raiz, "Compras.md"), "café\nleite (editado no celular)\n");
    let erro: unknown;
    try {
      cofre.salvar({ caminho: "Compras.md", corpo: "café\npão\n", baseHash: nota.hash });
    } catch (e) {
      erro = e;
    }
    expect(erro).toBeInstanceOf(Conflito);
    expect((erro as Conflito).disco.corpo).toContain("leite");
    expect(ler("Compras.md")).toContain("leite");
    // A pessoa escolhe ficar com a versão dela:
    cofre.salvar({ caminho: "Compras.md", corpo: "café\npão\n", baseHash: (erro as Conflito).disco.hash });
    expect(ler("Compras.md")).toBe("café\npão\n");
  });

  it("guarda fixada e tags no cabeçalho do próprio arquivo", () => {
    const nota = cofre.criar({ titulo: "Metas", corpo: "Vender mais #vendas\n" });
    const salva = cofre.salvar({ caminho: "Metas.md", baseHash: nota.hash, fixada: true, tags: ["vendas", "2027a"] });
    expect(ler("Metas.md")).toBe("---\ntags: [ 2027a ]\nfixada: true\n---\nVender mais #vendas\n");
    expect(salva.fixada).toBe(true);
    expect(salva.tags).toEqual(["2027a", "vendas"]);
  });

  it("cria a nota do dia uma vez só", () => {
    const a = cofre.diario("2026-11-18");
    const b = cofre.diario("2026-11-18");
    expect(a.caminho).toBe("diario/2026-11-18.md");
    expect(b.diario).toBe(true);
    expect(cofre.listar().filter((n) => n.diario)).toHaveLength(1);
  });

  it("acrescenta texto no fim da nota", () => {
    cofre.criar({ titulo: "Captura", corpo: "primeira\n" });
    cofre.acrescentar("Captura.md", "- segunda");
    expect(ler("Captura.md")).toBe("primeira\n\n- segunda\n");
  });

  it("reconstrói o índice do zero a partir dos arquivos", () => {
    cofre.criar({ titulo: "A", corpo: "[[B]] #x" });
    cofre.criar({ titulo: "B" });
    fs.writeFileSync(path.join(raiz, "C feita por fora.md"), "Fala de [[B]]");
    cofre.indice.limpar();
    expect(cofre.listar()).toHaveLength(0);
    const r = cofre.reconstruirIndice();
    expect(r.total).toBe(3);
    expect(cofre.ler("B.md").backlinks.map((b) => b.titulo).sort()).toEqual(["A", "C feita por fora"]);
  });

  it("apaga o índice corrompido e recria sozinho", () => {
    cofre.criar({ titulo: "Sobrevive" });
    cofre.fechar();
    const arquivo = path.join(base, "cache", "indice.sqlite");
    for (const s of ["-wal", "-shm"]) fs.rmSync(arquivo + s, { force: true });
    fs.writeFileSync(arquivo, "isto não é um banco");
    cofre = new Cofre(raiz, arquivo);
    cofre.sincronizar();
    expect(cofre.listar().map((n) => n.titulo)).toEqual(["Sobrevive"]);
  });

  it("joga na lixeira sem apagar o arquivo", () => {
    cofre.criar({ titulo: "Velha" });
    const { lixeira } = cofre.jogarNaLixeira("Velha.md");
    expect(fs.existsSync(path.join(raiz, lixeira))).toBe(true);
    expect(cofre.listar()).toHaveLength(0);
  });

  it("recusa anexo que não é imagem de verdade", () => {
    cofre.criar({ titulo: "N" });
    expect(() => cofre.salvarAnexo("falsa.png", new TextEncoder().encode("<script>"), "N.md")).toThrow("imagem");
  });

  it("reaproveita a mesma imagem enviada duas vezes", () => {
    cofre.criar({ titulo: "N" });
    const a = cofre.salvarAnexo("x.png", PNG, "N.md");
    const b = cofre.salvarAnexo("x.png", PNG, "N.md");
    const c = cofre.salvarAnexo("x.png", new Uint8Array([...PNG, 1]), "N.md");
    expect(a.arquivo).toBe(b.arquivo);
    expect(c.arquivo).toBe("anexos/x (2).png");
  });

  it("exporta zip e pasta com Markdown comum, sem a pasta interna", () => {
    cofre.criar({ titulo: "Uma", corpo: "texto" });
    cofre.criar({ titulo: "Outra", pasta: "P" });
    cofre.jogarNaLixeira("Outra.md".replace("Outra", "P/Outra"));
    const zip = unzipSync(cofre.exportarZip());
    expect(Object.keys(zip).sort()).toEqual(["ipd-notes/Uma.md"]);
    const destino = path.join(base, "export");
    const r = cofre.exportarPasta(destino);
    expect(r.arquivos).toBe(1);
    expect(fs.readFileSync(path.join(destino, "Uma.md"), "utf8")).toBe("texto");
    expect(() => cofre.exportarPasta(destino)).toThrow("não está vazia");
    expect(() => cofre.exportarPasta(path.join(raiz, "dentro"))).toThrow("dentro da pasta");
  });

  it("importa pasta de Markdown sem sobrescrever e mantendo imagens relativas", () => {
    cofre.criar({ titulo: "Ideias" });
    const enc = (s: string) => new TextEncoder().encode(s);
    const r = cofre.importar([
      { caminho: "Craft/Ideias.md", dados: enc("importada") },
      { caminho: "Craft/Sub/Nova.md", dados: enc("![](img/a.png) [[Ideias]]") },
      { caminho: "Craft/Sub/img/a.png", dados: PNG },
      { caminho: "Craft/programa.exe", dados: enc("x") },
      { caminho: "Craft/.oculto.md", dados: enc("x") },
    ]);
    expect(r).toEqual({ pasta: "importadas/Craft", notas: 2, imagens: 1, ignorados: 2, renomeadas: 1 });
    expect(ler("importadas/Craft/Ideias (2).md")).toBe("importada");
    expect(fs.existsSync(path.join(raiz, "importadas/Craft/Sub/img/a.png"))).toBe(true);
    expect(ler("Ideias.md")).toBe("");
    const segunda = cofre.importar([{ caminho: "Craft/X.md", dados: enc("x") }]);
    expect(segunda.pasta).toBe("importadas/Craft (2)");
  });
});
