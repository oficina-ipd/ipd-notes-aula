import crypto from "node:crypto";
import { separar } from "./frontmatter";
import { chaveDoTitulo, ehNotaDoDiario, pastaDoCaminho, tituloDoCaminho } from "./nomes";
import { extrairLinks, extrairTags, resumo } from "./referencias";
import { redigirCamposSeguros } from "./campo-seguro";

export function hashDe(texto: string | Uint8Array): string {
  return crypto.createHash("sha1").update(texto).digest("hex");
}

/** Tudo o que o app calcula a partir do caminho e do texto de uma nota. Igual no modo local e no online. */
export type Derivados = {
  titulo: string;
  chave: string;
  pasta: string;
  corpo: string;
  tags: string[];
  tagsDoCabecalho: string[];
  fixada: boolean;
  reuniao: string | null;
  diario: boolean;
  resumo: string;
  /** Corpo com os campos seguros trocados por "[campo seguro: rótulo]": é o que vai para a busca. */
  textoParaBusca: string;
  hash: string;
  cabecalhoInvalido: boolean;
  links: Array<{ chave: string; titulo: string }>;
};

export function derivar(caminho: string, texto: string): Derivados {
  const sep = separar(texto);
  const semSegredos = redigirCamposSeguros(sep.corpo);
  const titulo = tituloDoCaminho(caminho);
  const vistos = new Set<string>();
  const links: Array<{ chave: string; titulo: string }> = [];
  for (const l of extrairLinks(sep.corpo)) {
    const chave = chaveDoTitulo(l.alvo);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    links.push({ chave, titulo: l.alvo });
  }
  // Se a nota começa com um título igual ao nome dela, o resumo é a linha seguinte.
  let primeiraLinha = resumo(semSegredos);
  // (Compara só letras e números: o nome do arquivo perde ":" e "?" e pode ter ganhado " (2)".)
  const soLetras = (t: string) => t.normalize("NFC").toLocaleLowerCase("pt-BR").replace(/[^\p{L}\p{N}]+/gu, "");
  const tituloBase = soLetras(titulo.replace(/ \(\d+\)$/, ""));
  if (tituloBase && (soLetras(primeiraLinha) === tituloBase || soLetras(primeiraLinha) === soLetras(titulo))) {
    primeiraLinha = resumo(semSegredos.replace(/^\s*(#{1,6}\s)?.*(\r?\n|$)/, ""));
  }
  return {
    titulo,
    chave: chaveDoTitulo(titulo),
    pasta: pastaDoCaminho(caminho),
    corpo: sep.corpo,
    tags: [...new Set([...sep.tags, ...extrairTags(sep.corpo)])].sort(),
    tagsDoCabecalho: sep.tags,
    fixada: sep.fixada,
    reuniao: sep.reuniao,
    diario: ehNotaDoDiario(caminho),
    resumo: primeiraLinha,
    textoParaBusca: semSegredos,
    hash: hashDe(texto),
    cabecalhoInvalido: sep.invalido,
    links,
  };
}
