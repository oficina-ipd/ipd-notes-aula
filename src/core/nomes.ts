import path from "node:path";
import { ErroDeUso } from "./erros";

/** Pasta interna do app dentro da pasta de notas (lixeira). Nunca aparece como nota. */
export const PASTA_INTERNA = ".ipd-notes";
export const PASTA_DIARIO = "diario";
export const PASTA_ANEXOS = "anexos";

const TAMANHO_MAXIMO = 120;
// Caracteres que o Windows, o macOS ou os links [[...]] não aceitam em nome de nota.
const PROIBIDOS = /[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g;
const RESERVADOS_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

export const EXTENSOES_DE_IMAGEM = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"] as const;

export function normalizar(texto: string): string {
  return texto.normalize("NFC");
}

/** Chave usada para comparar títulos: sem diferença de maiúsculas e de forma Unicode. */
export function chaveDoTitulo(titulo: string): string {
  return normalizar(titulo).trim().toLocaleLowerCase("pt-BR");
}

function limparSegmento(bruto: string): string {
  return normalizar(bruto)
    .replace(PROIBIDOS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "");
}

/** Valida e limpa um título digitado. Lança ErroDeUso com mensagem para a pessoa. */
export function tituloSeguro(bruto: unknown): string {
  if (typeof bruto !== "string") throw new ErroDeUso("O título precisa ser um texto.");
  const limpo = limparSegmento(bruto);
  if (!limpo) throw new ErroDeUso("Dê um nome para a nota.");
  if (limpo.length > TAMANHO_MAXIMO) {
    throw new ErroDeUso(`O nome pode ter até ${TAMANHO_MAXIMO} caracteres.`);
  }
  if (RESERVADOS_WINDOWS.test(limpo)) return `${limpo} (nota)`;
  return limpo;
}

/** Valida um caminho de pasta relativo ("Projetos/Loja"). Vazio = raiz. */
export function pastaSegura(bruto: unknown): string {
  if (bruto === undefined || bruto === null) return "";
  if (typeof bruto !== "string") throw new ErroDeUso("A pasta precisa ser um texto.");
  const partes = normalizar(bruto)
    .split(/[\\/]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const limpas: string[] = [];
  for (const parte of partes) {
    if (parte === "." || parte === "..") throw new ErroDeUso("Pasta inválida.");
    const limpa = limparSegmento(parte);
    if (!limpa) continue;
    if (limpa.length > TAMANHO_MAXIMO) throw new ErroDeUso("Nome de pasta longo demais.");
    limpas.push(RESERVADOS_WINDOWS.test(limpa) ? `${limpa} (pasta)` : limpa);
  }
  if (limpas.length > 8) throw new ErroDeUso("Pastas aninhadas demais (máximo 8 níveis).");
  return limpas.join("/");
}

export function caminhoDaNota(pasta: string, titulo: string): string {
  return pasta ? `${pasta}/${titulo}.md` : `${titulo}.md`;
}

export function tituloDoCaminho(caminho: string): string {
  return path.posix.basename(caminho).replace(/\.md$/i, "");
}

export function pastaDoCaminho(caminho: string): string {
  const dir = path.posix.dirname(caminho);
  return dir === "." ? "" : dir;
}

/** Converte separadores do sistema para "/" e normaliza Unicode. */
export function paraPosix(relativo: string): string {
  return normalizar(relativo.split(path.sep).join("/"));
}

/**
 * Resolve um caminho relativo dentro da pasta de notas, impedindo fuga com "..",
 * caminhos absolutos e acesso à pasta interna do app.
 */
export function resolverDentro(raiz: string, relativo: unknown, permitirInterna = false): string {
  if (typeof relativo !== "string" || !relativo.trim()) throw new ErroDeUso("Caminho vazio.");
  const rel = normalizar(relativo).replace(/\\/g, "/");
  if (rel.startsWith("/") || /^[a-zA-Z]:/.test(rel) || rel.includes("\0")) {
    throw new ErroDeUso("Caminho inválido.");
  }
  const partes = rel.split("/");
  if (partes.some((p) => p === "..")) throw new ErroDeUso("Caminho inválido.");
  if (!permitirInterna && partes[0] === PASTA_INTERNA) throw new ErroDeUso("Caminho inválido.");
  const absoluto = path.resolve(raiz, ...partes);
  const raizResolvida = path.resolve(raiz);
  if (absoluto !== raizResolvida && !absoluto.startsWith(raizResolvida + path.sep)) {
    throw new ErroDeUso("Caminho fora da pasta de notas.");
  }
  return absoluto;
}

export function ehNota(caminho: string): boolean {
  return /\.md$/i.test(caminho);
}

export function ehImagem(caminho: string): boolean {
  const ext = path.extname(caminho).toLowerCase();
  return (EXTENSOES_DE_IMAGEM as readonly string[]).includes(ext);
}

/** Nome seguro para um anexo enviado ("Foto da loja!!.JPG" → "Foto da loja.jpg"). */
export function nomeDeAnexo(nomeEnviado: string): string {
  const original = nomeEnviado.split(/[\\/]/).pop() ?? "";
  const ext = path.extname(original).toLowerCase();
  if (!(EXTENSOES_DE_IMAGEM as readonly string[]).includes(ext)) {
    throw new ErroDeUso("Por enquanto só dá para anexar imagens (png, jpg, gif, webp, avif).");
  }
  const base = limparSegmento(path.basename(original, path.extname(original))) || "imagem";
  return `${base.slice(0, 80)}${ext === ".jpeg" ? ".jpg" : ext}`;
}

/** Acrescenta " (2)", " (3)"… até achar um nome livre. */
export function nomeLivre(desejado: string, ocupado: (nome: string) => boolean): string {
  if (!ocupado(desejado)) return desejado;
  const ext = path.posix.extname(desejado);
  const base = desejado.slice(0, desejado.length - ext.length);
  for (let n = 2; n < 10_000; n++) {
    const candidato = `${base} (${n})${ext}`;
    if (!ocupado(candidato)) return candidato;
  }
  throw new ErroDeUso("Não achei um nome livre para o arquivo.");
}

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

export function ehDataValida(texto: string): boolean {
  const m = DATA.exec(texto);
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

export function dataLocal(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function ehNotaDoDiario(caminho: string): boolean {
  return caminho.startsWith(`${PASTA_DIARIO}/`) && ehDataValida(tituloDoCaminho(caminho));
}
