import type { ResumoNota } from "./api";

export const chave = (t: string) => t.normalize("NFC").trim().toLocaleLowerCase("pt-BR");

/** Para comparar sem acento: "Reunião" ~ "reuniao". */
export const semAcento = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

export const tituloDoCaminho = (c: string) => (c.split("/").pop() ?? c).replace(/\.md$/i, "");
export const pastaDoCaminho = (c: string) => (c.includes("/") ? c.slice(0, c.lastIndexOf("/")) : "");

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dataDoTitulo(titulo: string): Date | null {
  const m = DATA.exec(titulo);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

export function hojeLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "2026-11-18" → "Quarta, 18 de novembro" (com o ano se não for o atual). */
export function dataPorExtenso(titulo: string): string {
  const d = dataDoTitulo(titulo);
  if (!d) return titulo;
  const mesmoAno = d.getFullYear() === new Date().getFullYear();
  const texto = d.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(mesmoAno ? {} : { year: "numeric" }),
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1).replace("-feira", "");
}

export function tituloExibido(n: Pick<ResumoNota, "titulo" | "diario">): string {
  return n.diario ? dataPorExtenso(n.titulo) : n.titulo;
}

export function quando(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.round(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = new Date(ms);
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

/** Acha a nota de um título como o servidor faz: mesma pasta primeiro, depois o caminho mais curto. */
export function resolverTitulo(notas: ResumoNota[], titulo: string, pastaDeOrigem = ""): ResumoNota | null {
  const k = chave(titulo);
  const candidatas = notas.filter((n) => n.chave === k).sort((a, b) => a.caminho.length - b.caminho.length || a.caminho.localeCompare(b.caminho));
  return candidatas.find((n) => n.pasta === pastaDeOrigem) ?? candidatas[0] ?? null;
}

/** Filtra títulos para a paleta e o [[: começo de palavra pesa mais. */
export function filtrarPorTitulo<T extends { titulo: string }>(itens: T[], consulta: string, limite = 8): T[] {
  const q = semAcento(consulta.trim());
  if (!q) return itens.slice(0, limite);
  const pontuados: Array<{ item: T; nota: number }> = [];
  for (const item of itens) {
    const t = semAcento(item.titulo);
    const i = t.indexOf(q);
    if (i === -1) continue;
    const inicioDePalavra = i === 0 || /[\s\-_/(]/.test(t[i - 1]);
    pontuados.push({ item, nota: (i === 0 ? 0 : inicioDePalavra ? 1 : 2) * 1000 + t.length });
  }
  return pontuados.sort((a, b) => a.nota - b.nota).slice(0, limite).map((p) => p.item);
}

/** Caminho de imagem do Markdown → endereço do servidor local. */
export function enderecoDaImagem(src: string, pastaDaNota: string): string {
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  const partes = pastaDaNota ? pastaDaNota.split("/") : [];
  for (const p of src.split("#")[0].split("?")[0].split("/")) {
    let parte = p;
    try {
      parte = decodeURIComponent(p);
    } catch {
      /* mantém */
    }
    if (!parte || parte === ".") continue;
    if (parte === "..") partes.pop();
    else partes.push(parte);
  }
  return `/api/arquivo?caminho=${encodeURIComponent(partes.join("/"))}`;
}

export const ehMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const teclaCmd = () => (ehMac() ? "⌘" : "Ctrl");
export const teclaAlt = () => (ehMac() ? "⌥" : "Alt");

/** Diferença simples por linhas, para a tela de conflito. */
export function diferencaDeLinhas(a: string, b: string): Array<{ tipo: "igual" | "so-a" | "so-b"; texto: string }> {
  const la = a.split("\n");
  const lb = b.split("\n");
  if (la.length * lb.length > 4_000_000) {
    return [...la.map((t) => ({ tipo: "so-a" as const, texto: t })), ...lb.map((t) => ({ tipo: "so-b" as const, texto: t }))];
  }
  const m = la.length;
  const n = lb.length;
  const tabela: Uint32Array[] = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      tabela[i][j] = la[i] === lb[j] ? tabela[i + 1][j + 1] + 1 : Math.max(tabela[i + 1][j], tabela[i][j + 1]);
    }
  }
  const saida: Array<{ tipo: "igual" | "so-a" | "so-b"; texto: string }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (la[i] === lb[j]) {
      saida.push({ tipo: "igual", texto: la[i] });
      i++;
      j++;
    } else if (tabela[i + 1][j] >= tabela[i][j + 1]) saida.push({ tipo: "so-a", texto: la[i++] });
    else saida.push({ tipo: "so-b", texto: lb[j++] });
  }
  while (i < m) saida.push({ tipo: "so-a", texto: la[i++] });
  while (j < n) saida.push({ tipo: "so-b", texto: lb[j++] });
  return saida;
}
