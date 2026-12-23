/**
 * Lê o Mapa do caderno: as notas da pasta "Mapa" que organizam as outras por macrotema.
 * - "Mapa · Nome (macro)" é um macrotema.
 * - "Mapa · Nome" é um tema, e o começo dele diz "Macrotema: Mapa · Nome (macro)".
 * - Uma nota pertence aos temas que apontam para ela.
 * Quem não tem essa pasta vê a Rede de sempre, por pasta.
 */
export type NotaDoMapa = { caminho: string; titulo: string; chave: string; pasta: string; resumo?: string };
export type LigacaoDoMapa = { origem: string; alvoChave: string };

export type Mapa = {
  /** caminho do macrotema que fica no meio: o que aponta para mais macrotemas */
  centro: string | null;
  macros: Array<{ caminho: string; nome: string }>;
  temas: Array<{ caminho: string; nome: string; macro: string | null; total: number }>;
  /** nota → temas que apontam para ela; o primeiro é onde ela aparece */
  temasDe: Map<string, string[]>;
  /** notas da pasta Mapa que são só entrada (nem macro nem tema) */
  entradas: Set<string>;
};

const PASTA = "Mapa";
const MACRO = /^Mapa · (.+) \(macro\)$/;
const TEMA = /^Mapa · (.+)$/;
const NO_RESUMO = /^Macrotema:\s*(?:\[\[)?Mapa · (.+?) \(macro\)/;

export function lerMapa(notas: NotaDoMapa[], ligacoes: LigacaoDoMapa[]): Mapa | null {
  const doMapa = notas.filter((n) => n.pasta === PASTA);
  const macros: Mapa["macros"] = [];
  const entradas = new Set<string>();
  const temas: Mapa["temas"] = [];
  const declarado = new Map<string, string>();
  for (const n of doMapa) {
    const macro = MACRO.exec(n.titulo);
    const tema = macro ? null : TEMA.exec(n.titulo);
    if (macro) macros.push({ caminho: n.caminho, nome: macro[1] });
    else if (tema) {
      temas.push({ caminho: n.caminho, nome: tema[1], macro: null, total: 0 });
      const d = NO_RESUMO.exec((n.resumo ?? "").replace(/^>\s*/, ""));
      if (d) declarado.set(n.caminho, d[1]);
    } else entradas.add(n.caminho);
  }
  if (!macros.length || !temas.length) return null;

  const porChave = new Map<string, string>();
  const ordenadas = [...notas].sort((a, b) => a.caminho.length - b.caminho.length || a.caminho.localeCompare(b.caminho));
  for (const n of ordenadas) if (!porChave.has(n.chave)) porChave.set(n.chave, n.caminho);

  const ehMacro = new Set(macros.map((m) => m.caminho));
  const ehTema = new Set(temas.map((t) => t.caminho));
  const macroPorNome = new Map(macros.map((m) => [m.nome, m.caminho]));
  const primeiroMacro = new Map<string, string>();
  const entreMacros = new Map<string, Set<string>>();
  const notasDoTema = new Map<string, Set<string>>();
  for (const l of ligacoes) {
    const alvo = porChave.get(l.alvoChave);
    if (!alvo || alvo === l.origem) continue;
    if (ehMacro.has(l.origem) && ehMacro.has(alvo)) entreMacros.set(l.origem, (entreMacros.get(l.origem) ?? new Set()).add(alvo));
    else if (ehTema.has(l.origem) && ehMacro.has(alvo)) {
      if (!primeiroMacro.has(l.origem)) primeiroMacro.set(l.origem, alvo);
    } else if (ehMacro.has(l.origem) && ehTema.has(alvo)) {
      if (!primeiroMacro.has(alvo)) primeiroMacro.set(alvo, l.origem);
    } else if (ehTema.has(l.origem) && !ehTema.has(alvo) && !entradas.has(alvo)) {
      notasDoTema.set(l.origem, (notasDoTema.get(l.origem) ?? new Set()).add(alvo));
    }
  }
  for (const t of temas) {
    t.macro = macroPorNome.get(declarado.get(t.caminho) ?? "") ?? primeiroMacro.get(t.caminho) ?? null;
    t.total = notasDoTema.get(t.caminho)?.size ?? 0;
  }
  // A nota aparece no tema menor (o mais específico) entre os que apontam para ela.
  const temasDe = new Map<string, string[]>();
  for (const t of [...temas].sort((a, b) => a.total - b.total || a.caminho.localeCompare(b.caminho))) {
    for (const n of notasDoTema.get(t.caminho) ?? []) temasDe.set(n, [...(temasDe.get(n) ?? []), t.caminho]);
  }
  const centro = [...entreMacros.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))[0];
  macros.sort((a, b) => (a.caminho === centro?.[0] ? -1 : b.caminho === centro?.[0] ? 1 : a.nome.localeCompare(b.nome)));
  return { centro: centro && centro[1].size > 1 ? centro[0] : null, macros, temas, temasDe, entradas };
}

export type Ancora = { x: number; y: number; raio: number };

/** Lugar fixo de cada macrotema e tema: o centro no meio, cada tema em volta do seu macrotema. */
export function lugares(mapa: Mapa, visiveis: Set<string>, notasNoTema: Map<string, number>): Map<string, Ancora> {
  const ESTICA = 1.55; // a tela é mais larga que alta, e os nomes também
  const livre = (postas: Ancora[], raio: number, folga: number): Ancora => {
    for (let t = 0; t < 8000; t++) {
      const ang = t * 0.37;
      const dist = t * 1.6;
      const c = { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, raio };
      if (postas.every((o) => Math.hypot(o.x - c.x, o.y - c.y) >= o.raio + raio + folga)) return c;
    }
    return { x: 0, y: 0, raio };
  };
  const blocos = mapa.macros
    .filter((m) => visiveis.has(m.caminho))
    .map((m) => {
      const postas: Array<Ancora & { id: string }> = [{ id: m.caminho, x: 0, y: 0, raio: m.caminho === mapa.centro ? 60 : 52 }];
      const temas = mapa.temas.filter((t) => t.macro === m.caminho && visiveis.has(t.caminho));
      const raioDe = (id: string) => 36 + Math.sqrt(notasNoTema.get(id) ?? 0) * 17;
      for (const t of temas.sort((a, b) => raioDe(a.caminho) - raioDe(b.caminho) || a.nome.localeCompare(b.nome))) {
        postas.push({ id: t.caminho, ...livre(postas, raioDe(t.caminho), 4) });
      }
      return { id: m.caminho, postas, raio: Math.max(...postas.map((p) => Math.hypot(p.x, p.y) + p.raio)) };
    })
    .sort((a, b) => (a.id === mapa.centro ? -1 : b.id === mapa.centro ? 1 : b.raio - a.raio));
  const saida = new Map<string, Ancora>();
  const grandes: Ancora[] = [];
  // O centro fica em 0,0 e os outros macrotemas em volta, cada um numa direção, o mais perto que couber.
  const volta = blocos.filter((b) => b.id !== mapa.centro).map((b) => b.id);
  for (const b of blocos) {
    let g: Ancora = { x: 0, y: 0, raio: b.raio };
    const k = volta.indexOf(b.id);
    if (k >= 0) {
      const meio = Math.ceil(volta.length / 2);
      const casa = k % 2 ? (k - 1) / 2 + meio : k / 2; // os maiores em lados opostos
      const ang = Math.PI / 6 + (casa * 2 * Math.PI) / volta.length;
      for (let d = 0; d < 20000; d += 6) {
        g = { x: Math.cos(ang) * d, y: Math.sin(ang) * d, raio: b.raio };
        if (grandes.every((o) => Math.hypot(o.x - g.x, o.y - g.y) >= o.raio + g.raio + 24)) break;
      }
    }
    grandes.push(g);
    for (const p of b.postas) saida.set(p.id, { x: (g.x + p.x) * ESTICA, y: g.y + p.y, raio: p.raio });
  }
  return saida;
}
