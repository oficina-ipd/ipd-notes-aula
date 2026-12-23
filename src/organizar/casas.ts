// Casas do caderno. O repositório só traz o que vale para qualquer membro.
// Projetos da pessoa ficam em casas.local.json (não vai para o git) ou em IPD_NOTES_CASAS.
import fs from "node:fs";
import path from "node:path";
import { hojeSP, semAcento } from "@/reunioes/util";

export type Casa = { de: string; para: string };

/** Pastas inteiras que já têm dono claro. O resto do caminho é preservado. */
export const CASAS: Casa[] = [
  { de: "importadas/My Space - Craft/Pessoais", para: "Pessoal" },
  { de: "importadas/My Space - Craft/Amor", para: "Pessoal" },
];

/** Notas soltas (sem subpasta de verdade) cuja casa sai do título. */
const GAVETAS_SOLTAS = new Set([
  "importadas/My Space - Craft/Não Ordenado",
  "importadas/Notion (2)/Particular e Compartilhado",
  "importadas/Notion/Particular e Compartilhado",
  "importadas/Notion/Meu espaço",
  "importadas/Notion (2)/Geral",
]);

export type Projeto = { pasta: string; termos: string[] };

/** Ordem importa: o primeiro termo que aparecer no texto ganha. Termos longos primeiro. Vazio no template. */
export const PROJETOS: Projeto[] = [];

const PESSOAL = /financeiro pessoal|\bterapia\b|feliz aniversario/;

type Mapa = { casas: Casa[]; projetos: Projeto[] };
let mapaDeTeste: Mapa | null = null;
let mapaLido: Mapa | null = null;

/** Só os testes usam. Passar null volta ao mapa do repositório. */
export function usarMapa(mapa: { casas?: Casa[]; projetos?: Projeto[] } | null) {
  mapaDeTeste = mapa ? { casas: mapa.casas ?? [], projetos: mapa.projetos ?? [] } : null;
}

function mapaDaPessoa(): Mapa {
  if (mapaDeTeste) return mapaDeTeste;
  if (process.env.VITEST) return { casas: [], projetos: [] };
  if (mapaLido) return mapaLido;
  mapaLido = lerMapa();
  return mapaLido;
}

function lerMapa(): Mapa {
  const vazio = { casas: [], projetos: [] };
  const cru = process.env.IPD_NOTES_CASAS?.trim();
  if (cru) {
    try {
      return normalizar(JSON.parse(cru));
    } catch {
      return vazio;
    }
  }
  try {
    const arquivo = path.resolve(process.cwd(), "casas.local.json");
    if (!fs.existsSync(arquivo)) return vazio;
    return normalizar(JSON.parse(fs.readFileSync(arquivo, "utf8")));
  } catch {
    return vazio;
  }
}

function normalizar(valor: unknown): Mapa {
  const bruto = valor && typeof valor === "object" ? (valor as { casas?: unknown; projetos?: unknown }) : {};
  const casas = Array.isArray(bruto.casas) ? bruto.casas.filter(ehCasa) : [];
  const projetos = Array.isArray(bruto.projetos) ? bruto.projetos.filter(ehProjeto) : [];
  return { casas, projetos };
}

function ehCasa(v: unknown): v is Casa {
  if (!v || typeof v !== "object") return false;
  const c = v as Casa;
  return typeof c.de === "string" && typeof c.para === "string";
}

function ehProjeto(v: unknown): v is Projeto {
  if (!v || typeof v !== "object") return false;
  const p = v as Projeto;
  return typeof p.pasta === "string" && Array.isArray(p.termos) && p.termos.every((t) => typeof t === "string");
}

function casasEfetivas(): Casa[] {
  return [...CASAS, ...mapaDaPessoa().casas];
}

function projetosEfetivos(): Projeto[] {
  return [...PROJETOS, ...mapaDaPessoa().projetos];
}

/** Projetos da pessoa (mapa local ou IPD_NOTES_CASAS). Vazio no repositório. */
export function projetosConhecidos(): Projeto[] {
  return projetosEfetivos().map((p) => ({ pasta: p.pasta, termos: [...p.termos] }));
}

/** Pastas que a IA pode reutilizar. No template, só Pessoal, mais o que a pessoa definiu. */
export function casasConhecidas(): string[] {
  const pastas = new Set<string>();
  for (const c of casasEfetivas()) pastas.add(c.para);
  for (const p of projetosEfetivos()) pastas.add(p.pasta);
  return [...pastas];
}

function pastaDoCaminho(caminho: string): string {
  const i = caminho.lastIndexOf("/");
  return i < 0 ? "" : caminho.slice(0, i);
}

function tituloDoArquivo(caminho: string): string {
  const base = caminho.slice(caminho.lastIndexOf("/") + 1);
  return base.replace(/\.md$/i, "");
}

/** Pasta nova de uma nota importada, ou null se ela ainda não tem casa certa. */
export function destinoImportado(caminho: string): string | null {
  const hits = casasEfetivas()
    .filter((c) => caminho === c.de || caminho.startsWith(`${c.de}/`))
    .sort((a, b) => b.de.length - a.de.length);
  const casa = hits[0];
  if (casa) {
    const resto = caminho.slice(casa.de.length).replace(/^\//, "");
    const barra = resto.lastIndexOf("/");
    const meio = barra < 0 ? "" : resto.slice(0, barra);
    return meio ? `${casa.para}/${meio}` : casa.para;
  }
  const pasta = pastaDoCaminho(caminho);
  if (!GAVETAS_SOLTAS.has(pasta)) return null;
  return casaDoTitulo(tituloDoArquivo(caminho));
}

function casaDoTitulo(titulo: string): string | null {
  const t = semAcento(titulo);
  if (PESSOAL.test(t)) return "Pessoal";
  return projetoDaConversa(t);
}

/** Casa do assunto de uma reunião ou de um título. Null se nenhum projeto aparece. */
export function projetoDaConversa(texto: string): string | null {
  const t = semAcento(texto);
  for (const p of projetosEfetivos()) {
    if (p.termos.some((termo) => t.includes(semAcento(termo)))) return p.pasta;
  }
  return null;
}

/** "Reuniões/2026/11" — a nota fica no mês, e o índice do projeto aponta para ela. */
export function pastaDaReuniao(data: string): string {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : hojeSP();
  return `Reuniões/${dia.slice(0, 4)}/${dia.slice(5, 7)}`;
}

export function tituloDoIndice(pasta: string): string {
  return `Reuniões · ${pasta.split("/").pop() || pasta}`;
}
