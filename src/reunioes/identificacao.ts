import type { AmostraDeFalante, Fala, IdentidadeFalante } from "./tipos";

export function amostrasDeFalantes(falas: Fala[]): Map<string, AmostraDeFalante> {
  const melhores = new Map<string, AmostraDeFalante>();
  const qualidade = (x: AmostraDeFalante) => Math.min(5, x.fim - x.inicio);
  for (const { falante, inicio, fim, texto } of falas) {
    if (!falante || !Number.isFinite(inicio) || !Number.isFinite(fim) || inicio < 0 || fim <= inicio || !texto.trim()) continue;
    const anterior = melhores.get(falante);
    if (!anterior || qualidade({ inicio, fim, texto }) > qualidade(anterior)) {
      melhores.set(falante, { inicio, fim: Math.min(fim, inicio + 5), texto: texto.slice(0, 200) });
    }
  }
  return melhores;
}

/**
 * Mantém o texto legível, mas só o app pode inserir wikilinks, links, imagens ou HTML.
 * Vale para o que veio da IA, da transcrição ou de nomes digitados: colchetes e sinais
 * de maior/menor viram os sinais parecidos de largura cheia (［］＜＞). Assim nada vira
 * [[ligação]], [texto](link), ![imagem](…), [ref]: endereço ou <tag>, e o editor visual
 * abre e grava a nota sem mudar o texto.
 */
export function textoSemLinks(texto: string): string {
  return texto.replace(/\[/g, "［").replace(/\]/g, "］").replace(/</g, "＜").replace(/>/g, "＞");
}

export function nomesNaTranscricao(falas: Fala[], identidades: IdentidadeFalante[]): Fala[] {
  const nomes = new Map(identidades.map((i) => [i.falante, i.nome]));
  return falas.map((f) => ({ ...f, falante: f.falante && (nomes.get(f.falante) || f.falante) }));
}

export const LINHA_PAPEL = "**Papel habitual:** ";

export function papelDaPessoa(corpo: string): string {
  return corpo.split("\n").find((linha) => linha.startsWith(LINHA_PAPEL))?.slice(LINHA_PAPEL.length).trim().slice(0, 80) || "";
}
