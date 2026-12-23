// Modelos de resumo: Markdown com cabeçalho YAML (veja modelos-embutidos.ts).
// O prefixo do nome do arquivo escolhe o modelo quando ninguém escolheu: "vendas-acme.m4a" → vendas.
import { parse } from "yaml";
import { ErroDeUso } from "@/core/erros";
import { MODELOS_EMBUTIDOS } from "./modelos-embutidos";

export type TipoDeSecao = "lista" | "tarefas" | "texto";
export type Secao = { chave: string; titulo: string; tipo: TipoDeSecao; instrucao: string };
export type Modelo = {
  id: string;
  nome: string;
  descricao: string;
  prefixos: string[];
  secoes: Secao[];
  /** Texto depois do cabeçalho: vai para a IA como instrução geral. */
  instrucoes: string;
};

const TIPOS = new Set<string>(["lista", "tarefas", "texto"]);
export const MODELO_PADRAO = "padrao";

export function separarCabecalho(texto: string): { dados: Record<string, unknown>; corpo: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(texto);
  if (!m) return { dados: {}, corpo: texto };
  const dados: unknown = parse(m[1]);
  return { dados: dados && typeof dados === "object" && !Array.isArray(dados) ? (dados as Record<string, unknown>) : {}, corpo: m[2] };
}

export function lerModelo(id: string, texto: string): Modelo {
  const { dados, corpo } = separarCabecalho(texto);
  const brutas = Array.isArray(dados.secoes) ? (dados.secoes as Array<Record<string, unknown> | null>) : [];
  const secoes = brutas.map((s, i): Secao => {
    if (!s?.chave || !s?.titulo) throw new Error(`Modelo ${id}: a seção ${i + 1} precisa de chave e titulo`);
    const tipo = String(s.tipo || "lista");
    if (!TIPOS.has(tipo)) throw new Error(`Modelo ${id}: tipo "${tipo}" inválido (use lista, tarefas ou texto)`);
    return { chave: String(s.chave), titulo: String(s.titulo), tipo: tipo as TipoDeSecao, instrucao: String(s.instrucao || "") };
  });
  if (!secoes.length) throw new Error(`Modelo ${id}: nenhuma seção definida`);
  return {
    id,
    nome: typeof dados.nome === "string" && dados.nome ? dados.nome : id,
    descricao: typeof dados.descricao === "string" ? dados.descricao : "",
    prefixos: (Array.isArray(dados.prefixos) ? dados.prefixos : []).map((p) => String(p).toLowerCase()),
    secoes,
    instrucoes: corpo.trim(),
  };
}

let cache: Modelo[] | null = null;

/** Todos os modelos, com o padrão primeiro. */
export function listarModelos(fonte: Record<string, string> = MODELOS_EMBUTIDOS): Modelo[] {
  if (cache && fonte === MODELOS_EMBUTIDOS) return cache;
  const lista = Object.entries(fonte).map(([id, texto]) => lerModelo(id, texto));
  if (fonte === MODELOS_EMBUTIDOS) cache = lista;
  return lista;
}

/** Pelo prefixo do nome (antes do primeiro "-", "_" ou espaço); senão o padrão. */
export function escolherModelo(nomeArquivo: string, modelos = listarModelos()): Modelo {
  const prefixo = String(nomeArquivo).toLowerCase().replace(/\.[^.]+$/, "").split(/[-_ ]/)[0];
  const achado = modelos.find((t) => t.id === prefixo || t.prefixos.includes(prefixo));
  if (achado) return achado;
  const padrao = modelos.find((t) => t.id === MODELO_PADRAO);
  if (!padrao) throw new Error("Falta o modelo padrão");
  return padrao;
}

/** O modelo pedido; erro claro se não existir. */
export function modeloPorId(id: string | null | undefined, modelos = listarModelos()): Modelo {
  const t = modelos.find((x) => x.id === (id || MODELO_PADRAO));
  if (!t) throw new ErroDeUso(`O modelo “${id}” não existe. Modelos: ${modelos.map((x) => x.id).join(", ")}.`);
  return t;
}

/** Para reuniões antigas gravadas com um modelo que não existe mais: cai no padrão em vez de falhar. */
export function modeloOuPadrao(id: string | null | undefined, modelos = listarModelos()): Modelo {
  return modelos.find((x) => x.id === id) ?? modeloPorId(MODELO_PADRAO, modelos);
}
