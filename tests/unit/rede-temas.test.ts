import { describe, expect, it } from "vitest";
import { lerMapa, lugares } from "@/ui/rede-temas";

const nota = (caminho: string, resumo = "") => {
  const titulo = caminho.split("/").pop()!.replace(/\.md$/, "");
  return { caminho, titulo, chave: titulo.toLowerCase(), pasta: caminho.split("/").slice(0, -1).join("/"), resumo };
};
const M = (n: string) => `Mapa/Mapa · ${n}.md`;
const liga = (origem: string, alvo: string) => ({ origem, alvoChave: alvo.toLowerCase() });

const notas = [
  nota("Mapa/Início.md"),
  nota(M("Empresa (macro)")),
  nota(M("Clientes (macro)")),
  nota(M("Produtos (macro)")),
  nota(M("Pessoal (macro)")),
  nota(M("Sócia"), "Macrotema: Mapa · Produtos (macro). Montado"),
  nota(M("Academia"), "Macrotema: Mapa · Clientes (macro)."),
  nota("Reuniões/R1.md"),
  nota("Reuniões/R2.md"),
  nota("GitHub/x/Doc.md"),
];
const ligacoes = [
  liga(M("Empresa (macro)"), "Mapa · Clientes (macro)"),
  liga(M("Empresa (macro)"), "Mapa · Produtos (macro)"),
  liga(M("Clientes (macro)"), "Mapa · Empresa (macro)"),
  liga(M("Sócia"), "Mapa · Clientes (macro)"),
  liga(M("Sócia"), "Mapa · Produtos (macro)"),
  liga(M("Sócia"), "R1"),
  liga(M("Sócia"), "R2"),
  liga(M("Sócia"), "Não existe"),
  liga(M("Academia"), "R2"),
];

describe("mapa da rede", () => {
  it("acha o centro, os macrotemas, os temas e as notas de cada um", () => {
    const m = lerMapa(notas, ligacoes)!;
    expect(m.centro).toBe(M("Empresa (macro)"));
    expect(m.macros.map((x) => x.nome)).toEqual(["Empresa", "Clientes", "Pessoal", "Produtos"]);
    expect(m.entradas).toEqual(new Set(["Mapa/Início.md"]));
    expect(m.temas.find((t) => t.nome === "Sócia")).toMatchObject({ macro: M("Produtos (macro)"), total: 2 });
    expect(m.temasDe.get("Reuniões/R2.md")).toEqual([M("Academia"), M("Sócia")]);
    expect(m.temasDe.has("GitHub/x/Doc.md")).toBe(false);
  });

  it("vale o macrotema escrito na nota, qualquer que seja a ordem das ligações", () => {
    for (const l of [ligacoes, [...ligacoes].reverse()]) {
      expect(lerMapa(notas, l)!.temas.find((t) => t.nome === "Sócia")!.macro).toBe(M("Produtos (macro)"));
    }
  });

  it("sem a pasta Mapa não há visão por tema", () => {
    expect(lerMapa(notas.filter((n) => n.pasta !== "Mapa"), ligacoes)).toBeNull();
  });

  it("põe o centro no meio e não sobrepõe ninguém", () => {
    const m = lerMapa(notas, ligacoes)!;
    const todos = new Set([...m.macros, ...m.temas].map((x) => x.caminho));
    const l = lugares(m, todos, new Map([[M("Sócia"), 40]]));
    expect(l.size).toBe(todos.size);
    expect(l.get(m.centro!)).toMatchObject({ x: 0, y: 0 });
    const v = [...l.values()];
    for (let i = 0; i < v.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(v[i].x - v[j].x, v[i].y - v[j].y)).toBeGreaterThan(v[i].raio + v[j].raio - 0.01);
  });
});
