// Funções puras do módulo de reuniões, sem dependência de servidor.
import type { Fala } from "./tipos";

const ACENTOS = /[̀-ͯ]/g;

/** "Reunião com Ação!" → "reuniao-com-acao" */
export function slug(texto: unknown): string {
  return (
    String(texto ?? "")
      .normalize("NFD")
      .replace(ACENTOS, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/, "") || "reuniao"
  );
}

/** Sem acento e em minúsculas: base do texto de busca. */
export function semAcento(texto: unknown): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(ACENTOS, "")
    .toLowerCase();
}

/** 192.4 → "00:03:12" */
export function hms(segundos: unknown): string {
  const s = Math.max(0, Math.floor(Number(segundos) || 0));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** "00:03:12", "03:12" ou "192" → 192 */
export function segundosDe(texto: unknown): number {
  const t = String(texto ?? "").trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const partes = t.split(":").map(Number);
  if (!t || partes.length > 3 || partes.some((n) => Number.isNaN(n) || n < 0)) throw new Error(`Horário inválido: ${String(texto)}`);
  return partes.reduce((acc, n) => acc * 60 + n, 0);
}

/** Data de hoje em São Paulo, AAAA-MM-DD. */
export function hojeSP(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

const DATA_NO_NOME = /(\d{4})-(\d{2})-(\d{2})/;

/** "vendas-acme 2026-11-18.m4a" → { data: "2026-11-18", nome: "vendas-acme" } */
export function nomeEData(arquivo: string, padrao = hojeSP()): { data: string; nome: string } {
  const base = String(arquivo).replace(/\.[^.]+$/, "");
  const m = DATA_NO_NOME.exec(base);
  return { data: m ? `${m[1]}-${m[2]}-${m[3]}` : padrao, nome: slug(m ? base.replace(m[0], " ") : base) };
}

/** "call-com-ana" → "Call com ana" (título provisório, até o resumo dar um melhor). */
export function tituloDoNome(nome: string): string {
  const t = String(nome).replace(/-/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "Reunião";
}

export type Segmento = { inicio: number; fim: number; falante?: string | null; texto: string };

/**
 * Numera quem falou ("Pessoa 1", "Pessoa 2"…) por ordem de aparição, limpa o
 * texto e junta falas seguidas da mesma pessoa.
 */
export function juntarFalas(segmentos: Segmento[], { maxChars = 600, maxPausa = 1.5, preservarNome = false } = {}): Fala[] {
  const nomes = new Map<string, string>();
  const saida: Fala[] = [];
  for (const s of segmentos) {
    const texto = String(s.texto || "").replace(/\s+/g, " ").trim();
    if (!texto) continue;
    let falante: string | null = null;
    const bruto = String(s.falante ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (bruto && preservarNome) {
      falante = bruto;
    } else if (bruto) {
      if (!nomes.has(bruto)) nomes.set(bruto, `Pessoa ${nomes.size + 1}`);
      falante = nomes.get(bruto) ?? null;
    }
    const inicio = Number(s.inicio) || 0;
    const fim = Number(s.fim) || 0;
    const ultimo = saida.at(-1);
    const perto = !!ultimo && inicio - ultimo.fim <= maxPausa && ultimo.texto.length + texto.length < maxChars;
    const mesmaPessoa = perto && !!falante && ultimo.falante === falante;
    const fraseCortada = perto && !falante && !ultimo.falante && !/[.!?…]["')\]]?$/.test(ultimo.texto);
    if (ultimo && (mesmaPessoa || fraseCortada)) {
      ultimo.texto += ` ${texto}`;
      ultimo.fim = fim;
    } else {
      saida.push({ inicio, fim, falante, texto });
    }
  }
  return saida;
}

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Troca "Pessoa 1" por "Ana" num texto, sem confundir com "Pessoa 10". */
export function trocarNome(texto: string, de: string, para: string): string {
  if (!de?.trim() || !String(para ?? "").trim()) return texto;
  const novo = String(para).trim();
  return String(texto).replace(new RegExp(`(?<![\\p{L}\\d])${escapar(de)}(?![\\p{L}\\d])`, "gu"), () => novo);
}

/** Compara textos em tempo constante (segredos de webhook e de tarefa agendada). Vazio nunca é igual. */
export function iguais(a: unknown, b: unknown): boolean {
  const x = new TextEncoder().encode(String(a ?? ""));
  const y = new TextEncoder().encode(String(b ?? ""));
  let dif = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) dif |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return dif === 0 && x.length > 0;
}

export const ehUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** "2026-11-19T17:07:00Z" → "14h07" no horário de São Paulo. */
export function horaSP(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const partes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const h = partes.find((p) => p.type === "hour")?.value;
  const m = partes.find((p) => p.type === "minute")?.value;
  return h && m ? `${h}h${m}` : "";
}

const NOME_DO_TRECHO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.wav$/;

/** Pasta dos arquivos de recorte de uma reunião, dentro da pasta da gravação. */
export const pastaDosTrechos = (dono: string, reuniaoId: string): string => `${dono}/${reuniaoId}/recortes`;

/**
 * O arquivo do trecho é mesmo deste recorte? Tem que estar em
 * <dono>/<reunião>/recortes/<uuid>.wav. Assim um recorte nunca assina outro arquivo,
 * muito menos a gravação inteira.
 */
export function trechoEhDoRecorte(caminho: unknown, dono: unknown, reuniaoId: unknown): caminho is string {
  if (typeof caminho !== "string" || !ehUuid(dono) || !ehUuid(reuniaoId)) return false;
  const pasta = `${pastaDosTrechos(dono, reuniaoId)}/`;
  return caminho.startsWith(pasta) && NOME_DO_TRECHO.test(caminho.slice(pasta.length));
}
