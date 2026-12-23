import type { Armazem } from "../core/armazem";
import type { Nota, ResumoNota } from "../core/cofre";
import { NaoEncontrada } from "../core/erros";
import { dataDaNota, passagensDaNota } from "./passagens";
import { contaTermos, semAcento, termosDaPergunta } from "./termos";

/**
 * Perguntar às notas · passo 3: achar os trechos que respondem, só dentro do escopo escolhido.
 *
 * Sem IA. Usa a busca que o app já tem (mesma regra nos modos local e online), lê as notas
 * candidatas de novo e devolve no máximo 6 notas × 2 trechos (12 mil letras). Se ficou algo
 * de fora, avisa com `parcial`. Nunca alarga o escopo sozinho.
 */

export type Escopo = { tipo: "nota"; caminho: string } | { tipo: "pasta"; pasta: string } | { tipo: "todas" };
export type Modo = "pergunta" | "retomar";

export type Trecho = {
  caminho: string;
  titulo: string;
  pasta: string;
  hash: string;
  atualizada: number;
  diario: boolean;
  /** Data do fato (dd/mm/aaaa), quando a nota tem: diário ou reunião. */
  data: string | null;
  indice: number;
  texto: string;
  secao: string | null;
  horario: string | null;
};

export type Recuperacao = {
  trechos: Trecho[];
  /** Quantas notas foram lidas para montar a resposta. */
  notasLidas: number;
  /** true quando pode haver mais coisa relevante fora do que foi mostrado. */
  parcial: boolean;
};

export const LIMITES = {
  buscas: 3,
  porBusca: 50,
  notasLidas: 24,
  pastaInteira: 24,
  expansao: 4,
  notas: 6,
  trechosPorNota: 2,
  trechosNaNotaUnica: 8,
  /** "Onde paramos?" precisa de decisão e pendência da mesma reunião. */
  trechosPorNotaRetomando: 4,
  letras: 12_000,
};

export function dentroDoEscopo(linha: { caminho: string; pasta: string }, escopo: Escopo): boolean {
  if (escopo.tipo === "todas") return true;
  if (escopo.tipo === "nota") return linha.caminho === escopo.caminho;
  const p = escopo.pasta;
  if (!p) return true;
  return linha.pasta === p || linha.pasta.startsWith(`${p}/`);
}

const SECOES_DE_RETOMADA = /decis|tarefa|pend[eê]n|pr[oó]xim|encaminh|combinad|a fazer|to-?do/i;

type Candidata = { linha: ResumoNota; prioridade: number };

export async function recuperar(
  armazem: Armazem,
  entrada: { pergunta: string; anterior?: string; escopo: Escopo; modo?: Modo },
): Promise<Recuperacao> {
  const modo = entrada.modo ?? "pergunta";
  const todas = await armazem.listar(); // já sem a lixeira; no modo online, só as notas do dono
  const noEscopo = todas.filter((n) => dentroDoEscopo(n, entrada.escopo));
  const porCaminho = new Map(noEscopo.map((n) => [n.caminho, n]));
  if (entrada.escopo.tipo === "nota" && !porCaminho.size) throw new NaoEncontrada("Essa nota não existe mais ou está na lixeira.");

  const { principais, assunto } = termosDaPergunta(entrada.pergunta, entrada.anterior);
  const termosTodos = [...principais, ...assunto];
  const candidatas = new Map<string, Candidata>();
  let parcial = false;

  const somar = (caminho: string, pontos: number) => {
    const linha = porCaminho.get(caminho);
    if (!linha) return;
    const c = candidatas.get(caminho);
    if (c) c.prioridade += pontos;
    else candidatas.set(caminho, { linha, prioridade: pontos });
  };

  if (entrada.escopo.tipo === "nota") {
    somar(entrada.escopo.caminho, 1);
  } else if (noEscopo.length <= LIMITES.pastaInteira && entrada.escopo.tipo === "pasta") {
    for (const n of noEscopo) somar(n.caminho, 0);
  } else if (!termosTodos.length) {
    // "Onde paramos?" sem assunto: as notas mais recentes do escopo.
    for (const n of [...noEscopo].sort((a, b) => b.atualizada - a.atualizada).slice(0, 8)) somar(n.caminho, 1);
    if (noEscopo.length > 8) parcial = true;
  } else {
    // Até 3 buscas curtas: tudo junto; depois os termos principais um a um, se vier pouco.
    const consultas: string[][] = [];
    if (principais.length && assunto.length) consultas.push([...principais.slice(0, 3), ...assunto.slice(0, 2)]);
    consultas.push((principais.length ? principais : assunto).slice(0, 4));
    for (const t of (principais.length ? principais : assunto).slice(0, 2)) consultas.push([t]);
    const feitas = new Set<string>();
    for (const termos of consultas) {
      if (feitas.size >= LIMITES.buscas) break;
      const q = termos.join(" ");
      if (feitas.has(q)) continue;
      if (feitas.size > 0 && candidatas.size >= 6) break;
      feitas.add(q);
      const achados = await armazem.buscar(q, LIMITES.porBusca);
      if (achados.length >= LIMITES.porBusca) parcial = true;
      achados.forEach((r, i) => somar(r.caminho, termos.length * 2 + Math.max(0, 1 - i / LIMITES.porBusca)));
    }
    // Título que bate com o termo também conta (a busca pode ter ficado cheia antes de chegar nele).
    for (const n of noEscopo) {
      const noTitulo = contaTermos(n.titulo, termosTodos).size;
      if (noTitulo) somar(n.caminho, noTitulo * 2);
    }
  }

  let ordem = [...candidatas.values()];
  if (modo === "retomar") {
    const agora = Date.now();
    for (const c of ordem) c.prioridade += Math.max(0, 3 - (agora - c.linha.atualizada) / (7 * 86_400_000));
  }
  ordem.sort((a, b) => b.prioridade - a.prioridade || b.linha.atualizada - a.linha.atualizada);
  if (ordem.length > LIMITES.notasLidas) {
    parcial = true;
    ordem = ordem.slice(0, LIMITES.notasLidas);
  }

  const lidas = new Map<string, Nota>();
  const ler = async (caminho: string) => {
    if (lidas.has(caminho)) return;
    try {
      lidas.set(caminho, await armazem.ler(caminho));
    } catch (e) {
      if (!(e instanceof NaoEncontrada)) throw e; // foi para a lixeira no meio do caminho: ignora
    }
  };
  for (const c of ordem) await ler(c.linha.caminho);

  // Uma expansão por ligação ([[nota]] e menções), sempre dentro do escopo.
  if (entrada.escopo.tipo !== "nota" && termosTodos.length) {
    const vizinhas: string[] = [];
    for (const c of ordem.slice(0, 2)) {
      const n = lidas.get(c.linha.caminho);
      if (!n) continue;
      for (const l of n.links) if (l.caminho && porCaminho.has(l.caminho) && !lidas.has(l.caminho)) vizinhas.push(l.caminho);
      for (const b of n.backlinks) if (porCaminho.has(b.caminho) && !lidas.has(b.caminho)) vizinhas.push(b.caminho);
    }
    for (const v of [...new Set(vizinhas)].slice(0, LIMITES.expansao)) await ler(v);
  }

  // Pontua cada trecho pelos termos que aparecem nele.
  type Pontuado = { trecho: Trecho; pontos: number };
  const porNota: Array<{ pontos: number; atualizada: number; trechos: Pontuado[] }> = [];
  for (const nota of lidas.values()) {
    const linha = porCaminho.get(nota.caminho);
    if (!linha) continue;
    const data = dataDaNota(nota.titulo, nota.corpo);
    const tituloBate = contaTermos(nota.titulo, termosTodos);
    const pontuados: Pontuado[] = [];
    for (const p of passagensDaNota(nota.corpo)) {
      const noTexto = contaTermos(p.texto, principais).size * 3 + contaTermos(p.texto, assunto).size;
      const naSecao = p.secao ? contaTermos(p.secao, termosTodos).size : 0;
      let pontos = noTexto + (noTexto || naSecao ? naSecao + tituloBate.size * 0.5 : 0);
      if (modo === "retomar") {
        // Retomar: o que ficou decidido e, acima de tudo, o que ainda está aberto (☐).
        const aberta = p.texto.startsWith("☐");
        const deRetomada = aberta || (p.secao && SECOES_DE_RETOMADA.test(p.secao));
        if (deRetomada && (pontos > 0 || !termosTodos.length || tituloBate.size)) pontos += aberta ? 3 : 2;
      }
      if (entrada.escopo.tipo === "nota" && !termosTodos.length && pontos === 0 && pontuados.length < 3) pontos = 0.1; // nota curta sem assunto
      if (pontos <= 0) continue; // trecho só "bate" no cabeçalho ou no título: não é prova
      pontuados.push({
        pontos,
        trecho: {
          caminho: nota.caminho,
          titulo: nota.titulo,
          pasta: nota.pasta,
          hash: linha.hash,
          atualizada: linha.atualizada,
          diario: nota.diario,
          data,
          indice: p.indice,
          texto: p.texto,
          secao: p.secao,
          horario: p.horario,
        },
      });
    }
    if (!pontuados.length) continue;
    // A versão lida tem que ser a mesma da lista; se mudou no meio, usa a versão lida.
    if (nota.hash !== linha.hash) for (const t of pontuados) t.trecho.hash = nota.hash;
    pontuados.sort((a, b) => b.pontos - a.pontos || a.trecho.indice - b.trecho.indice);
    const melhor = pontuados[0].pontos + (pontuados[1]?.pontos ?? 0) * 0.5;
    porNota.push({ pontos: melhor, atualizada: linha.atualizada, trechos: pontuados });
  }
  porNota.sort((a, b) => b.pontos - a.pontos || b.atualizada - a.atualizada);

  const unica = entrada.escopo.tipo === "nota";
  const maxNotas = unica ? 1 : LIMITES.notas;
  const porNotaMax = unica ? LIMITES.trechosNaNotaUnica : modo === "retomar" ? LIMITES.trechosPorNotaRetomando : LIMITES.trechosPorNota;
  if (porNota.length > maxNotas) parcial = true;
  const trechos: Trecho[] = [];
  let letras = 0;
  for (const n of porNota.slice(0, maxNotas)) {
    if (n.trechos.length > porNotaMax && !unica) parcial = true;
    const escolhidos = n.trechos.slice(0, porNotaMax).sort((a, b) => a.trecho.indice - b.trecho.indice);
    for (const e of escolhidos) {
      if (letras + e.trecho.texto.length > LIMITES.letras) {
        parcial = true;
        continue;
      }
      letras += e.trecho.texto.length;
      trechos.push(e.trecho);
    }
  }
  return { trechos, notasLidas: lidas.size, parcial };
}

/**
 * Antes de mandar para a IA: lê de novo cada nota escolhida e confere que o trecho é o mesmo
 * (mesma versão, mesmo escopo). Devolve null se alguma nota mudou, sumiu ou saiu do escopo.
 */
export async function trechosConferidos(
  armazem: Armazem,
  escopo: Escopo,
  pedidos: Array<{ caminho: string; hash: string; indice: number }>,
): Promise<Trecho[] | null> {
  const lista = new Map((await armazem.listar()).filter((n) => dentroDoEscopo(n, escopo)).map((n) => [n.caminho, n]));
  const notas = new Map<string, Nota>();
  const saida: Trecho[] = [];
  const vistos = new Set<string>();
  for (const p of pedidos) {
    const chave = `${p.caminho}\n${p.indice}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const linha = lista.get(p.caminho);
    if (!linha || linha.hash !== p.hash) return null;
    let nota = notas.get(p.caminho);
    if (!nota) {
      try {
        nota = await armazem.ler(p.caminho);
      } catch (e) {
        if (e instanceof NaoEncontrada) return null;
        throw e;
      }
      if (nota.hash !== p.hash) return null;
      notas.set(p.caminho, nota);
    }
    const passagem = passagensDaNota(nota.corpo)[p.indice];
    if (!passagem) return null;
    saida.push({
      caminho: nota.caminho,
      titulo: nota.titulo,
      pasta: nota.pasta,
      hash: nota.hash,
      atualizada: linha.atualizada,
      diario: nota.diario,
      data: dataDaNota(nota.titulo, nota.corpo),
      indice: passagem.indice,
      texto: passagem.texto,
      secao: passagem.secao,
      horario: passagem.horario,
    });
  }
  return saida;
}

/** As notas usadas ainda estão na mesma versão? (depois da IA, antes de mostrar a resposta) */
export async function aindaIguais(armazem: Armazem, trechos: Array<{ caminho: string; hash: string }>): Promise<boolean> {
  const lista = new Map((await armazem.listar()).map((n) => [n.caminho, n.hash]));
  return trechos.every((t) => lista.get(t.caminho) === t.hash);
}

export { semAcento };
