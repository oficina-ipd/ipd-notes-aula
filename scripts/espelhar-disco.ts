// Copia, uma vez, os Markdown de contexto dos repositórios e dos cofres Obsidian.
// Não imprime o texto. A mesma impressão digital não vira duas notas.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { derivar } from "../src/core/derivar";
import { juntar, limparTag, separar } from "../src/core/frontmatter";
import { chaveDoTitulo, pastaSegura, tituloSeguro } from "../src/core/nomes";
import { carregarAmbiente } from "./ambiente";

carregarAmbiente();

const require = createRequire(import.meta.url);
const { varrer } = require("../desktop/varredura.js") as {
  varrer: (opcoes?: object) => Promise<{ colecoes: Colecao[] }>;
};

type Arquivo = { rel: string; tamanho: number; motivo: string };
type Colecao = { nome: string; raiz: string; tipo: string; arquivos: Arquivo[] };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const chaveBanco = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
if (!url || !chaveBanco) {
  console.error("Falta a chave do banco.");
  process.exit(1);
}

const separarPastas = (valor: string | undefined) =>
  (valor ?? "")
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean);
const RAZES_GIT = separarPastas(process.env.IPD_NOTES_RAIZES);
const COFRES = new Set(separarPastas(process.env.IPD_NOTES_COFRES));
if (!RAZES_GIT.length && !COFRES.size) {
  console.error("Defina IPD_NOTES_RAIZES e IPD_NOTES_COFRES no .env. Pastas separadas por " + path.delimiter + ".");
  process.exit(1);
}
const CONTEXTO = /(^|\/)(readme|agents|claude|contributing|product|prd|design|architecture|handbook|sop|brief|bible|roadmap)([._-][^/]*)?\.md$/i;
const DOCS = /\/(docs|doc|\.github|adr|decisions)\//i;
const PULAR = /(^|\/)(node_modules[^/]*|dist|\.next|coverage|vendor|third_party|locale|locales|i18n)(\/|$)/i;
const BOILER = /^(license|licence|changelog|code[-_]of[-_]conduct)([._-][^/]*)?\.md$/i;
const LIMITE = 400_000;

const db = createClient(url, chaveBanco, { auth: { persistSession: false, autoRefreshToken: false } });

function hashDe(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function serve(rel: string, tamanho: number, motivo: string): boolean {
  if (motivo === "vazio" || motivo === "grande" || tamanho > LIMITE || tamanho === 0) return false;
  if (PULAR.test(`/${rel}`) || BOILER.test(path.posix.basename(rel))) return false;
  return CONTEXTO.test(rel) || DOCS.test(`/${rel}`) || !rel.includes("/");
}

function escolhidos(colecoes: Colecao[]): Array<{ pasta: string; tituloBase: string; abs: string; origem: string }> {
  const grupos = new Map<string, { pasta: string; raiz: string; arquivos: Arquivo[]; nota: number }>();
  for (const c of colecoes) {
    if (c.tipo !== "repo" || !RAZES_GIT.some((p) => c.raiz.startsWith(p))) continue;
    const arquivos = c.arquivos.filter((a) => serve(a.rel, a.tamanho, a.motivo));
    if (!arquivos.length) continue;
    const readme = arquivos.find((a) => /^readme\.md$/i.test(path.posix.basename(a.rel)));
    const assinatura = readme
      ? `r:${hashDe(readFileSync(path.join(c.raiz, readme.rel))).slice(0, 16)}`
      : `t:${hashDe(Buffer.from(arquivos.map((a) => `${a.rel}\n${a.tamanho}`).sort().join("\n"))).slice(0, 16)}`;
    const atual = grupos.get(assinatura);
    if (!atual || arquivos.length > atual.nota) {
      grupos.set(assinatura, { pasta: `GitHub/${c.nome}`, raiz: c.raiz, arquivos, nota: arquivos.length });
    }
  }
  const saida: Array<{ pasta: string; tituloBase: string; abs: string; origem: string }> = [];
  for (const g of grupos.values()) {
    for (const a of g.arquivos) {
      const base = a.rel.replace(/\.md$/i, "").replace(/\//g, " · ");
      saida.push({ pasta: g.pasta, tituloBase: base, abs: path.join(g.raiz, a.rel), origem: path.join(g.raiz, a.rel) });
    }
  }
  for (const c of colecoes) {
    if (!COFRES.has(c.raiz)) continue;
    for (const a of c.arquivos) {
      if (a.motivo === "vazio" || a.motivo === "grande" || a.tamanho > LIMITE) continue;
      const base = a.rel.replace(/\.md$/i, "").replace(/\//g, " · ");
      saida.push({ pasta: `Obsidian/${c.nome}`, tituloBase: base, abs: path.join(c.raiz, a.rel), origem: path.join(c.raiz, a.rel) });
    }
  }
  return saida;
}

async function jaNoCaderno(): Promise<{ chaves: Set<string>; discos: Set<string> }> {
  const chaves = new Set<string>();
  const discos = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db.from("ipd_notes_notas").select("chave").is("na_lixeira_em", null).range(de, de + 999);
    if (error) throw new Error("Não consegui ler os títulos que já existem.");
    for (const linha of data ?? []) chaves.add(String(linha.chave));
    if (!data || data.length < 1000) break;
  }
  for (let de = 0; ; de += 200) {
    const { data, error } = await db.from("ipd_notes_notas").select("texto").ilike("texto", "%<!-- disco:%").range(de, de + 199);
    if (error) throw new Error("Não consegui ver o que já foi espelhado.");
    for (const linha of data ?? []) {
      const m = /<!-- disco:([0-9a-f]{64}) -->/.exec(String(linha.texto ?? ""));
      if (m) discos.add(m[1]);
    }
    if (!data || data.length < 200) break;
  }
  return { chaves, discos };
}

function montar(bytes: Buffer, origem: string, pasta: string, titulo: string, id: string): { rel: string; texto: string } {
  const bruto = bytes.toString("utf8");
  const sep = separar(bruto);
  const corpo = `${sep.corpo.trim()}\n\nOrigem: \`${origem}\`\n\n<!-- disco:${id} -->\n`;
  const tagPasta = limparTag(pasta.split("/").pop() || "");
  const texto = juntar(sep, corpo, { tags: ["github", tagPasta].filter(Boolean) });
  return { rel: `${pastaSegura(pasta)}/${tituloSeguro(titulo)}.md`, texto };
}

async function main() {
  const { colecoes } = await varrer({ aoProgresso: () => {} });
  const lista = escolhidos(colecoes as Colecao[]);
  console.error(JSON.stringify({ candidatas: lista.length }));
  const { data: donoLinha, error } = await db.from("ipd_notes_notas").select("dono").limit(1);
  if (error || !donoLinha?.[0]) throw new Error("Sem caderno.");
  const dono = donoLinha[0].dono as string;
  const { chaves, discos } = await jaNoCaderno();
  const vistos = new Set<string>();
  const prontas: Array<{ rel: string; texto: string; links: Array<{ chave: string; titulo: string }> }> = [];
  let repetidas = 0;
  let falhasLeitura = 0;
  let naNuvem = 0;
  let lidas = 0;

  for (const item of lista) {
    let bytes: Buffer;
    try {
      const st = statSync(item.abs);
      if (st.blocks === 0 && st.size > 0) {
        naNuvem++;
        continue;
      }
      bytes = readFileSync(item.abs);
    } catch {
      falhasLeitura++;
      continue;
    }
    lidas++;
    if (lidas % 200 === 0) console.error(JSON.stringify({ lidas, repetidas, naNuvem }));
    const id = hashDe(bytes);
    if (discos.has(id) || vistos.has(id)) {
      repetidas++;
      continue;
    }
    vistos.add(id);
    let titulo = "";
    try {
      titulo = tituloSeguro(item.tituloBase.slice(0, 110));
    } catch {
      titulo = tituloSeguro(`Nota ${id.slice(0, 8)}`);
    }
    let livre = titulo;
    let n = 2;
    while (chaves.has(chaveDoTitulo(livre))) {
      livre = tituloSeguro(`${titulo.slice(0, 100)} ${id.slice(0, 4)} ${n}`);
      n++;
    }
    chaves.add(chaveDoTitulo(livre));
    const nota = montar(bytes, item.origem, item.pasta, livre, id);
    const d = derivar(nota.rel, nota.texto);
    prontas.push({ rel: nota.rel, texto: nota.texto, links: d.links });
  }

  let criadas = 0;
  for (let de = 0; de < prontas.length; de += 40) {
    const parte = prontas.slice(de, de + 40);
    const linhas = parte.map((n) => {
      const d = derivar(n.rel, n.texto);
      return {
        dono,
        caminho: n.rel,
        titulo: d.titulo,
        chave: d.chave,
        pasta: d.pasta,
        texto: n.texto,
        tags: d.tags,
        tags_texto: d.tags.join(" "),
        fixada: d.fixada,
        diario: d.diario,
        resumo: d.resumo,
        hash: d.hash,
        tamanho: Buffer.byteLength(n.texto),
      };
    });
    const { error: ins } = await db.from("ipd_notes_notas").insert(linhas);
    if (ins) {
      for (const linha of linhas) {
        const { error: um } = await db.from("ipd_notes_notas").insert(linha);
        if (!um) criadas++;
      }
    } else criadas += linhas.length;
    console.error(JSON.stringify({ criadas, de: de + parte.length, total: prontas.length }));
  }
  console.error(JSON.stringify({ criadas, repetidas, falhasLeitura, naNuvem, candidatas: lista.length, unicas: prontas.length }));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "O espelho falhou.");
  process.exit(1);
});
