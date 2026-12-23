/**
 * Cópia em partes: parte do último .zip guardado em .versoes/ e baixa só o que mudou, nota por nota.
 * Cada nota é conferida pelo hash. Só lê o caderno online.
 */
import fs from "node:fs";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { hashDe } from "../src/core/derivar";
import { juntar, separar } from "../src/core/frontmatter";
import type { Nota, ResumoNota } from "../src/core/cofre";

const RAIZ = "ipd-notes/";
const IMAGEM = /!\[[^\]]*\]\(<?([^)>\s]+)>?[^)]*\)|!\[\[([^\]|]+)/g;

export type Fonte = {
  listar(): Promise<ResumoNota[]>;
  ler(caminho: string): Promise<Nota>;
  imagem(caminho: string): Promise<Uint8Array | null>;
};

/** O .zip mais novo da cópia, ou null se ainda não há nenhum. */
export function ultimoZip(destino: string): Uint8Array | null {
  const dir = path.join(destino, ".versoes");
  if (!fs.existsSync(dir)) return null;
  const nome = fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.zip$/.test(n)).sort().pop();
  return nome ? new Uint8Array(fs.readFileSync(path.join(dir, nome))) : null;
}

/** Remonta o arquivo da nota (cabeçalho + corpo). `exata` diz se bateu com o hash do servidor. */
export function remontar(nota: Nota, hash: string, anterior: string | null): { texto: string; exata: boolean } {
  const velho = anterior === null ? null : separar(anterior);
  const mudancas = { tags: nota.tagsDoCabecalho, fixada: nota.fixada };
  const dia = /^\d{4}-\d{2}-\d{2}/.exec(nota.titulo)?.[0] ?? "";
  const opcoes = [
    nota.corpo,
    // cabeçalho igual ao de antes, byte a byte
    ...(velho ? [anterior!.slice(0, anterior!.length - velho.corpo.length) + nota.corpo, juntar(velho, nota.corpo), juntar(velho, nota.corpo, mudancas), juntar(velho, nota.corpo, { tags: mudancas.tags }), juntar(velho, nota.corpo, { fixada: mudancas.fixada })] : []),
    // nota de reunião gravada no app: o cabeçalho tem o id e o dia
    ...(nota.reuniao
      ? [dia, "", ...(dia ? [`"${dia}"`] : [])].flatMap((d) =>
          [{ tags: mudancas.tags }, mudancas, {}].map((m) => juntar({ bruto: `reuniao: ${nota.reuniao}${d ? `\ndata: ${d}` : ""}`, invalido: false }, nota.corpo, m)),
        )
      : []),
    juntar({ bruto: nota.reuniao ? `reuniao: ${nota.reuniao}` : null, invalido: false }, nota.corpo, mudancas),
    juntar({ bruto: null, invalido: false }, nota.corpo, { tags: mudancas.tags }),
    juntar({ bruto: null, invalido: false }, nota.corpo, mudancas),
  ];
  const certa = opcoes.find((t) => hashDe(t) === hash);
  return certa !== undefined ? { texto: certa, exata: true } : { texto: juntar({ bruto: nota.reuniao ? `reuniao: ${nota.reuniao}` : null, invalido: false }, nota.corpo, mudancas), exata: false };
}

export async function copiarEmPartes(fonte: Fonte, zipAnterior: Uint8Array, paralelo = 6) {
  const base = unzipSync(zipAnterior);
  const lista = await fonte.listar();
  if (!lista.length) throw new Error("O caderno veio vazio; a cópia anterior ficou como estava.");
  const entradas: Record<string, Uint8Array> = {};
  for (const [nome, dados] of Object.entries(base)) if (!nome.endsWith(".md") && !nome.endsWith("/")) entradas[nome] = dados;
  const mudaram: ResumoNota[] = [];
  for (const n of lista) {
    const velha = base[RAIZ + n.caminho];
    if (velha && hashDe(velha) === n.hash) entradas[RAIZ + n.caminho] = velha;
    else mudaram.push(n);
  }
  const aproximadas: string[] = [];
  const imagens = new Set<string>();
  const fila = [...mudaram];
  const trabalhar = async () => {
    for (let n = fila.pop(); n; n = fila.pop()) {
      const nota = await fonte.ler(n.caminho);
      const velha = base[RAIZ + n.caminho];
      const r = remontar(nota, nota.hash, velha ? new TextDecoder().decode(velha) : null);
      if (!r.exata) aproximadas.push(n.caminho);
      entradas[RAIZ + n.caminho] = new TextEncoder().encode(r.texto);
      for (const m of nota.corpo.matchAll(IMAGEM)) {
        let alvo = (m[1] ?? m[2] ?? "").trim();
        try {
          alvo = decodeURIComponent(alvo);
        } catch {
          // nome com % solto: usa como está
        }
        if (!alvo || /^[a-z]+:/i.test(alvo)) continue;
        const relativo = path.posix.normalize(path.posix.join(n.pasta, alvo));
        if (!relativo.startsWith("..")) imagens.add(relativo);
      }
    }
  };
  await Promise.all(Array.from({ length: paralelo }, trabalhar));
  let novasImagens = 0;
  const semImagem: string[] = [];
  for (const caminho of imagens) {
    if (entradas[RAIZ + caminho]) continue;
    const dados = await fonte.imagem(caminho);
    if (dados) {
      entradas[RAIZ + caminho] = dados;
      novasImagens++;
    } else semImagem.push(caminho);
  }
  return { zip: zipSync(entradas, { level: 6 }), notas: lista.length, baixadas: mudaram.length, aproximadas, novasImagens, semImagem };
}
