// A nota da reunião dentro do armazém de notas (o mesmo das outras notas).
// Aqui fica a regra de ouro: o app só troca o texto de uma nota que ele mesmo
// gerou e que ninguém editou (o hash ainda é o que foi guardado). Nota editada
// nunca é sobrescrita: o novo resumo vai para outra nota, " (novo resumo)".
// Não fala com a tabela de reuniões, por isso dá para testar com o armazém local.
import type { Armazem } from "@/core/armazem";
import type { Nota } from "@/core/cofre";
import { Conflito, ErroDeUso, JaExiste, NaoEncontrada } from "@/core/erros";
import { chaveDoTitulo, nomeLivre } from "@/core/nomes";
import type { Modelo } from "./modelos";
import { pastaDaReuniao } from "@/organizar/casas";
import { SUFIXO_NOVO_RESUMO, corpoDaNota, nomeDaNota, textoDaNota, type DadosDaNota } from "./nota";
import type { Reuniao } from "./tipos";
import { trocarNome } from "./util";

export type Notas = Pick<Armazem, "ler" | "listar" | "criar" | "salvar" | "renomear">;
export type ReuniaoComNota = DadosDaNota & Pick<Reuniao, "nota_caminho" | "nota_hash">;
/** Onde a nota ficou. `hash` null = não sei como o app a gerou (trato como editada). */
export type Ligacao = { caminho: string; hash: string | null; criada: boolean };
/** Acha o caminho da nota pelo id da reunião, para quando ela foi movida ou renomeada. */
export type Localizar = () => Promise<string | null>;

async function lerSeExistir(notas: Notas, caminho: string): Promise<Nota | null> {
  try {
    return await notas.ler(caminho);
  } catch (e) {
    if (e instanceof NaoEncontrada || e instanceof ErroDeUso) return null;
    throw e;
  }
}

/** A nota desta reunião: no caminho guardado ou, se saiu de lá, onde `localizar` achar. */
export async function acharNota(notas: Notas, r: ReuniaoComNota, localizar?: Localizar): Promise<Nota | null> {
  const id = r.id.toLowerCase();
  if (r.nota_caminho) {
    const n = await lerSeExistir(notas, r.nota_caminho);
    if (n?.reuniao === id) return n;
  }
  const outro = await localizar?.();
  if (outro && outro !== r.nota_caminho) {
    const n = await lerSeExistir(notas, outro);
    if (n?.reuniao === id) return n;
  }
  return null;
}

/** Títulos de nota são únicos na biblioteca inteira: acrescenta " (2)", " (3)"… se já existir. */
async function tituloLivre(notas: Notas, desejado: string, ignorarCaminho?: string): Promise<string> {
  const ocupadas = new Set((await notas.listar()).filter((n) => n.caminho !== ignorarCaminho).map((n) => chaveDoTitulo(n.titulo)));
  // o ".md" evita que um ponto no título ("Dr. Carlos") seja lido como extensão
  return nomeLivre(`${desejado}.md`, (nome) => ocupadas.has(chaveDoTitulo(nome.slice(0, -3)))).slice(0, -3);
}

async function criarNota(notas: Notas, r: ReuniaoComNota, modelo: Modelo, sufixo: string): Promise<Ligacao> {
  const desejado = nomeDaNota(r.data, r.titulo, sufixo);
  for (let tentativa = 0; ; tentativa++) {
    const titulo = await tituloLivre(notas, desejado);
    try {
      const n = await notas.criar({ titulo, pasta: pastaDaReuniao(r.data), corpo: textoDaNota(r, modelo) });
      return { caminho: n.caminho, hash: n.hash, criada: true };
    } catch (e) {
      // outra nota pegou o mesmo nome neste instante: tenta o próximo livre
      if (!(e instanceof JaExiste) || tentativa >= 2) throw e;
    }
  }
}

/**
 * Grava o resumo atual na nota da reunião.
 * - ainda não tem nota (ou ela foi apagada): cria "AAAA-MM-DD Título";
 * - tem e ninguém editou: troca o texto;
 * - tem e foi editada: não toca nela e cria outra, com " (novo resumo)".
 */
export async function escreverNota(notas: Notas, r: ReuniaoComNota, modelo: Modelo, localizar?: Localizar): Promise<Ligacao> {
  const atual = r.nota_caminho ? await acharNota(notas, r, localizar) : null;
  if (!atual) return criarNota(notas, r, modelo, "");
  if (r.nota_hash && atual.hash === r.nota_hash) {
    try {
      const n = await notas.salvar({ caminho: atual.caminho, corpo: corpoDaNota(r, modelo), baseHash: atual.hash });
      return { caminho: n.caminho, hash: n.hash, criada: false };
    } catch (e) {
      if (!(e instanceof Conflito)) throw e; // editada neste instante: vale a regra da nota editada
    }
  }
  return criarNota(notas, r, modelo, SUFIXO_NOVO_RESUMO);
}

/** Só garante que a reunião tem nota: se já existe (editada ou não), deixa como está. */
export async function garantirNota(notas: Notas, r: ReuniaoComNota, modelo: Modelo, localizar?: Localizar): Promise<Ligacao> {
  const atual = await acharNota(notas, r, localizar);
  if (!atual) return criarNota(notas, r, modelo, "");
  return { caminho: atual.caminho, hash: r.nota_hash, criada: false };
}

/**
 * Depois de dar nome a quem falou ("Pessoa 1" → "Ana"), `r` já com os nomes novos.
 * Nota intacta: é gerada de novo. Nota editada: só os nomes são trocados no texto
 * dela, e o que a pessoa escreveu fica. Devolve null se a reunião não tem nota.
 */
export async function renomearFalantesNaNota(
  notas: Notas,
  r: ReuniaoComNota,
  pares: Array<[string, string]>,
  modelo: Modelo,
  localizar?: Localizar,
): Promise<Ligacao | null> {
  const atual = r.nota_caminho ? await acharNota(notas, r, localizar) : null;
  if (!atual) return null;
  const intacta = Boolean(r.nota_hash) && atual.hash === r.nota_hash;
  let corpo = atual.corpo;
  if (intacta) corpo = corpoDaNota(r, modelo);
  else for (const [de, para] of pares) corpo = trocarNome(corpo, de, para);
  try {
    const n = corpo === atual.corpo ? atual : await notas.salvar({ caminho: atual.caminho, corpo, baseHash: atual.hash });
    return { caminho: n.caminho, hash: intacta ? n.hash : r.nota_hash, criada: false };
  } catch (e) {
    if (e instanceof Conflito) return null; // a pessoa está escrevendo agora: não mexe
    throw e;
  }
}

/** Depois de mudar o título da reunião: renomeia a nota (os links [[...]] acompanham). O texto não muda. */
export async function renomearNota(notas: Notas, r: ReuniaoComNota, localizar?: Localizar): Promise<Ligacao | null> {
  const atual = r.nota_caminho ? await acharNota(notas, r, localizar) : null;
  if (!atual) return null;
  const desejado = nomeDaNota(r.data, r.titulo, atual.titulo.endsWith(SUFIXO_NOVO_RESUMO) ? SUFIXO_NOVO_RESUMO : "");
  let caminho = atual.caminho;
  if (atual.titulo !== desejado) {
    const titulo = await tituloLivre(notas, desejado, atual.caminho);
    if (titulo !== atual.titulo) caminho = (await notas.renomear(atual.caminho, titulo)).nota.caminho;
  }
  return { caminho, hash: r.nota_hash, criada: false };
}
