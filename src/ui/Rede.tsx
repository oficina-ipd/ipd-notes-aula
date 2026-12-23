"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lista } from "./api";
import { Icone } from "./icones";
import { lerMapa, lugares } from "./rede-temas";
import { semAcento, tituloExibido } from "./util";

type Papel = "centro" | "macro" | "tema";

type Ligacao = { origem: string; alvoChave: string; alvoTitulo: string };

type No = {
  id: string;
  titulo: string;
  caminho: string | null; // null = nota citada que ainda não existe
  pasta: string;
  grupo: string; // pasta de primeiro nível
  grau: number;
  diario: boolean;
  papel?: Papel; // só na visão por tema
  ancora?: string; // ponto fixo do nó na visão por tema
  total?: number; // quantas notas o tema tem
};

type Props = {
  /** Abre o "Ligar com IA". */
  ligarComIa?: () => void;
  lista: Lista;
  atual?: string | null;
  abrir: (caminho: string) => void;
  criar: (titulo: string) => void;
};

const GITHUB = /^GitHub(\/|$)/;
const SEM_TEMA = "Sem tema";

/** "2026-08-06 Impromptu Google Meet Meeting (2)" não diz nada: vira "Reunião de 06/08/2026 (2)". */
const nomeCurto = (titulo: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) Impromptu .*?(\s\(\d+\))?$/.exec(titulo);
  return m ? `Reunião de ${m[3]}/${m[2]}/${m[1]}${m[4] ?? ""}` : titulo;
};

/** Raio do ponto na tela. */
const raioDo = (no: No, zoom: number) => {
  const base =
    no.papel === "centro" ? 14 : no.papel === "macro" ? 10 : no.papel === "tema" ? 4.5 + Math.sqrt(no.total ?? 0) * 0.55 : 3 + Math.sqrt(no.grau) * 1.7;
  return base * Math.max(0.7, Math.min(1.6, zoom));
};

const CURVA = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Rede de notas: cada ponto é uma nota, cada fio é um [[link]].
 * A rede se arruma sozinha e para (movimento com começo e fim). Ao escolher uma nota,
 * sinais laranja percorrem as ligações dela, como na rede do Padrão Sinal.
 */
export function Rede({ lista, atual, abrir, criar, ligarComIa }: Props) {
  const [ligacoes, setLigacoes] = useState<Ligacao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  const [comDiario, setComDiario] = useState(false);
  const [comSoltas, setComSoltas] = useState(true);
  const [comFantasmas, setComFantasmas] = useState(false);
  const [porPasta, setPorPasta] = useState(true);
  const [ocultos, setOcultos] = useState<Set<string>>(() => new Set());
  const [porTema, setPorTema] = useState(true);
  const [comNotas, setComNotas] = useState(false); // por tema: mostra as notas de todos os temas
  const [comSemTema, setComSemTema] = useState(false);
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set()); // temas com as notas à mostra
  const [escolhidoId, setEscolhidoId] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  const tela = useRef<HTMLCanvasElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelado = false;
    setErro(null);
    fetch("/api/rede", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.erro ?? "Não consegui carregar as ligações.");
        if (!cancelado) setLigacoes(d.ligacoes ?? []);
      })
      .catch((e) => !cancelado && setErro(e instanceof Error ? e.message : "Não consegui carregar as ligações."));
    return () => {
      cancelado = true;
    };
  }, [tentativa, lista.notas.length]);

  // Monta nós e fios a partir das notas e das ligações.
  const grafo = useMemo(() => {
    if (!ligacoes) return null;
    const porChave = new Map<string, number>();
    const porCaminho = new Map<string, number>();
    const nos: No[] = [];
    const ordenadas = [...lista.notas].sort((a, b) => a.caminho.length - b.caminho.length || a.caminho.localeCompare(b.caminho));
    // Ilhas: as pastas onde a biblioteca de fato se divide. Pula o começo que todas têm em comum
    // ("importadas/…") e, enquanto uma ilha juntar mais de 35% das notas, divide pelas subpastas dela.
    const daBiblioteca = lista.notas.filter((n) => !n.diario);
    const segmentos = (pasta: string) => (pasta ? pasta.split("/") : []);
    let comum = 0;
    if (daBiblioteca.length && daBiblioteca.every((n) => n.pasta)) {
      const primeira = segmentos(daBiblioteca[0].pasta);
      while (daBiblioteca.every((n) => { const p = segmentos(n.pasta); return p.length > comum + 1 && p[comum] === primeira[comum]; })) comum++;
    }
    const nivel = new Map<string, number>(); // ilha → quantos níveis ela usa
    const chaveDe = (pasta: string) => {
      const p = segmentos(pasta).slice(comum);
      for (let k = 1; k <= p.length; k++) {
        const c = p.slice(0, k).join("/");
        if (!nivel.has(c) || k === p.length) return c;
      }
      return p.join("/");
    };
    for (let rodada = 0; rodada < 6; rodada++) {
      const contagem = new Map<string, number>();
      for (const n of daBiblioteca) contagem.set(chaveDe(n.pasta), (contagem.get(chaveDe(n.pasta)) ?? 0) + 1);
      const [maior, total] = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
      if (!maior || total <= daBiblioteca.length * 0.35) break;
      const subs = new Set(daBiblioteca.filter((n) => chaveDe(n.pasta) === maior).map((n) => segmentos(n.pasta).slice(comum)[maior.split("/").length]).filter(Boolean));
      if (subs.size < 2) break;
      nivel.set(maior, 1);
    }
    const grupoDe = (pasta: string) => chaveDe(pasta);
    for (const n of ordenadas) {
      const i = nos.length;
      nos.push({ id: n.caminho, titulo: tituloExibido(n), caminho: n.caminho, pasta: n.pasta, grupo: grupoDe(n.pasta), grau: 0, diario: n.diario });
      porCaminho.set(n.caminho, i);
      if (!porChave.has(n.chave)) porChave.set(n.chave, i);
    }
    const fios: Array<[number, number]> = [];
    const vistos = new Set<string>();
    for (const l of ligacoes) {
      const a = porCaminho.get(l.origem);
      if (a === undefined) continue;
      let b = porChave.get(l.alvoChave);
      if (b === undefined) {
        b = nos.length;
        nos.push({ id: `?${l.alvoChave}`, titulo: l.alvoTitulo, caminho: null, pasta: "", grupo: nos[a].grupo, grau: 0, diario: false });
        porChave.set(l.alvoChave, b);
      }
      if (a === b) continue;
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      fios.push([a, b]);
      nos[a].grau++;
      nos[b].grau++;
    }
    return { nos, fios };
  }, [ligacoes, lista.notas]);

  // O Mapa do caderno (pasta "Mapa"), quando existe, é a visão de abertura.
  const mapa = useMemo(() => (ligacoes ? lerMapa(lista.notas, ligacoes) : null), [ligacoes, lista.notas]);
  const modoTema = !!mapa && porTema;

  const grupos = useMemo(() => {
    if (!grafo) return [];
    if (mapa && modoTema) {
      return mapa.macros.map((m) => ({ grupo: m.caminho, nome: m.nome, total: mapa.temas.filter((t) => t.macro === m.caminho).length }));
    }
    const contagem = new Map<string, number>();
    for (const n of grafo.nos) if (n.caminho && !n.diario) contagem.set(n.grupo, (contagem.get(n.grupo) ?? 0) + 1);
    return [...contagem.entries()].sort((a, b) => b[1] - a[1]).map(([g, total]) => ({ grupo: g, nome: g ? (g.split("/").pop() ?? g) : "Sem pasta", total }));
  }, [grafo, mapa, modoTema]);

  // Aplica os filtros de visibilidade.
  const visao = useMemo(() => {
    if (!grafo) return null;
    const especial = new Map<string, { papel: Papel; titulo: string; macro: string | null; total: number }>();
    if (mapa && modoTema) {
      for (const m of mapa.macros) especial.set(m.caminho, { papel: m.caminho === mapa.centro ? "centro" : "macro", titulo: m.nome, macro: m.caminho, total: 0 });
      for (const t of mapa.temas) especial.set(t.caminho, { papel: "tema", titulo: t.nome, macro: t.macro, total: t.total });
    }
    /** Tema em que a nota aparece agora, ou null se ela está recolhida. */
    const temaVisivel = (caminho: string) => {
      const temas = (mapa?.temasDe.get(caminho) ?? []).filter((t) => !ocultos.has(especial.get(t)?.macro ?? ""));
      return temas.find((t) => abertos.has(t)) ?? (comNotas ? temas[0] : undefined) ?? null;
    };
    const vista = (n: No): No => {
      if (!modoTema || !n.caminho) return n;
      const e = especial.get(n.caminho);
      if (e) return { ...n, titulo: e.titulo, papel: e.papel, total: e.total, grupo: e.papel === "tema" ? n.caminho : (e.macro ?? n.caminho), ancora: n.caminho };
      const tema = temaVisivel(n.caminho);
      return { ...n, titulo: nomeCurto(n.titulo), grupo: tema ?? SEM_TEMA };
    };
    const visivel = grafo.nos.map((n) => {
      if (mapa && modoTema) {
        if (!n.caminho || mapa.entradas.has(n.caminho)) return false;
        const e = especial.get(n.caminho);
        if (e) return !ocultos.has(e.macro ?? "");
        if (mapa.temasDe.has(n.caminho)) return temaVisivel(n.caminho) !== null;
        return comSemTema && !n.diario && !GITHUB.test(n.pasta);
      }
      if (!n.caminho) return comFantasmas;
      if (n.diario) return comDiario;
      if (ocultos.has(n.grupo)) return false;
      return comSoltas || n.grau > 0;
    });
    const indice = new Map<number, number>();
    const nos: No[] = [];
    grafo.nos.forEach((n, i) => {
      if (!visivel[i]) return;
      indice.set(i, nos.length);
      nos.push({ ...vista(n), grau: 0 });
    });
    const fios: Array<[number, number]> = [];
    for (const [a, b] of grafo.fios) {
      const x = indice.get(a);
      const y = indice.get(b);
      if (x === undefined || y === undefined) continue;
      fios.push([x, y]);
      nos[x].grau++;
      nos[y].grau++;
    }
    const vizinhos: number[][] = nos.map(() => []);
    for (const [a, b] of fios) {
      vizinhos[a].push(b);
      vizinhos[b].push(a);
    }
    // Fantasmas sem ninguém visível apontando somem.
    return { nos, fios, vizinhos };
  }, [grafo, mapa, modoTema, comNotas, comSemTema, abertos, comDiario, comSoltas, comFantasmas, ocultos]);

  const escolhido = useMemo(() => {
    const i = escolhidoId && visao ? visao.nos.findIndex((n) => n.id === escolhidoId) : -1;
    return i < 0 ? null : i;
  }, [escolhidoId, visao]);

  // Estado da simulação e da câmera fica fora do React (não redesenha a tela a cada quadro).
  const sim = useRef({
    x: new Float32Array(0),
    y: new Float32Array(0),
    vx: new Float32Array(0),
    vy: new Float32Array(0),
    energia: 0,
    zoom: 1,
    cx: 0,
    cy: 0,
    sobre: -1,
    arrastando: -1,
    movendoCamera: false,
    sinalEm: 0,
    largura: 0,
    altura: 0,
    posicoes: new Map<string, [number, number]>(),
    enquadrada: false,
    ancoras: new Map<string, { x: number; y: number; raio: number }>(),
  });
  const escolherRef = useRef<(no: No | null) => void>(() => {});
  const enquadrarRef = useRef<() => void>(() => {});
  const refs = useRef({ visao, escolhido, filtro, porPasta, atual, modoTema });
  refs.current = { visao, escolhido, filtro, porPasta, atual, modoTema };
  const pedirQuadro = useRef<() => void>(() => {});

  const modoAnterior = useRef(modoTema);
  const focarEm = useRef<string | null>(null);

  // Recomeça a arrumação quando o conjunto de nós muda, mantendo a posição de quem já estava na tela.
  useEffect(() => {
    if (!visao) return;
    const s = sim.current;
    const n = visao.nos.length;
    if (modoAnterior.current !== modoTema) {
      modoAnterior.current = modoTema;
      s.posicoes.clear();
      s.enquadrada = false;
    }
    // Cada ilha ganha um disco com área proporcional ao número de notas; os discos são
    // colocados do maior para o menor, numa espiral, sem se sobrepor.
    const tamanhos = new Map<string, number>();
    for (const no of visao.nos) if (!modoTema || (!no.papel && no.grupo === SEM_TEMA)) tamanhos.set(no.grupo, (tamanhos.get(no.grupo) ?? 0) + 1);
    const ancoras = new Map<string, { x: number; y: number; raio: number }>();
    const postas: Array<{ x: number; y: number; raio: number }> = [];
    if (mapa && modoTema) {
      const naTela = new Map<string, number>();
      for (const no of visao.nos) if (!no.papel) naTela.set(no.grupo, (naTela.get(no.grupo) ?? 0) + 1);
      const fixos = lugares(mapa, new Set(visao.nos.filter((no) => no.papel).map((no) => no.id)), naTela);
      for (const [id, l] of fixos) {
        ancoras.set(id, l);
        ancoras.set(`=${id}`, { x: l.x, y: l.y, raio: 1 }); // macro e tema ficam no próprio ponto
        postas.push(l);
      }
    }
    for (const [g, qtd] of [...tamanhos.entries()].sort((a, b) => b[1] - a[1])) {
      const raio = 26 + Math.sqrt(qtd) * 19;
      let lugar = { x: 0, y: 0, raio };
      for (let t = 0; postas.length && t < 5000; t++) {
        const ang = t * 0.35;
        const dist = 8 + t * 3;
        const c = { x: Math.cos(ang) * dist, y: Math.sin(ang) * dist, raio };
        if (postas.every((o) => Math.hypot(o.x - c.x, o.y - c.y) > o.raio + c.raio + 70)) {
          lugar = c;
          break;
        }
      }
      postas.push(lugar);
      ancoras.set(g, lugar);
    }
    s.ancoras = ancoras;
    const x = new Float32Array(n);
    const y = new Float32Array(n);
    visao.nos.forEach((no, i) => {
      const antiga = s.posicoes.get(no.id);
      if (antiga && Number.isFinite(antiga[0]) && Number.isFinite(antiga[1])) {
        x[i] = antiga[0];
        y[i] = antiga[1];
        return;
      }
      const a = ancoras.get(no.ancora ? `=${no.ancora}` : no.grupo) ?? { x: 0, y: 0, raio: 100 };
      const ang = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * a.raio;
      x[i] = a.x + Math.cos(ang) * d;
      y[i] = a.y + Math.sin(ang) * d;
    });
    s.x = x;
    s.y = y;
    s.vx = new Float32Array(n);
    s.vy = new Float32Array(n);
    s.energia = 1;
    s.sobre = -1;
    if (!s.enquadrada) {
      let alcance = 200;
      for (const a of ancoras.values()) alcance = Math.max(alcance, Math.hypot(a.x, a.y) + a.raio);
      s.zoom = Math.max(0.08, Math.min(1, Math.min(s.largura || 900, s.altura || 600) / (alcance * 2.2)));
      s.cx = 0;
      s.cy = 0;
    }
    // Ao abrir um tema, a câmera vai até ele (com espaço para a ficha à direita).
    const alvo = focarEm.current ? ancoras.get(focarEm.current) : undefined;
    focarEm.current = null;
    if (alvo) {
      const livreX = Math.max(240, s.largura - (s.largura > 720 ? 300 : 0));
      s.zoom = Math.max(0.5, Math.min(1.4, Math.min(livreX, s.altura) / (alvo.raio * 2.6 + 80)));
      s.cx = alvo.x + (s.largura > 720 ? 150 / s.zoom : 0);
      s.cy = alvo.y;
      s.enquadrada = true;
    }
    pedirQuadro.current();
  }, [visao, mapa, modoTema]);

  useEffect(() => {
    sim.current.energia = Math.max(sim.current.energia, 0.5);
    pedirQuadro.current();
  }, [porPasta]);

  useEffect(() => {
    if (escolhido !== null) sim.current.sinalEm = performance.now();
    pedirQuadro.current();
  }, [escolhido, filtro, atual]);

  // Laço de desenho: roda só enquanto há energia, sinal passando ou interação.
  useEffect(() => {
    const canvas = tela.current;
    const div = caixa.current;
    if (!canvas || !div) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const s = sim.current;
    let quadro = 0;
    let rodando = false;
    const semMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const medir = () => {
      const r = div.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      s.largura = r.width;
      s.altura = r.height;
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pedir();
    };

    const passo = () => {
      const v = refs.current.visao;
      // A lista de nós troca na renderização e as posições só depois, no efeito: nesse
      // intervalo os tamanhos não batem e não se mexe em nada (senão nascem posições inválidas).
      if (!v || v.nos.length !== s.x.length) return;
      const n = v.nos.length;
      const { x, y, vx, vy } = s;
      const e = s.energia;
      // Repulsão só entre vizinhos próximos (grade): rápida mesmo com milhares de notas,
      // e forte o bastante para nenhuma nota ficar em cima da outra.
      const CEL = 46;
      const grade = new Map<number, number[]>();
      const celula = (cx: number, cy: number) => cx * 73856093 + cy * 19349663;
      for (let i = 0; i < n; i++) {
        const k = celula(Math.floor(x[i] / CEL), Math.floor(y[i] / CEL));
        const lista2 = grade.get(k);
        if (lista2) lista2.push(i);
        else grade.set(k, [i]);
      }
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(x[i] / CEL);
        const gy = Math.floor(y[i] / CEL);
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const outros = grade.get(celula(gx + ox, gy + oy));
            if (!outros) continue;
            for (const j of outros) {
              if (j <= i) continue;
              let dx = x[i] - x[j];
              let dy = y[i] - y[j];
              let d2 = dx * dx + dy * dy;
              if (d2 > CEL * CEL) continue;
              if (d2 < 0.01) {
                dx = Math.random() - 0.5;
                dy = Math.random() - 0.5;
                d2 = 0.25;
              }
              const d = Math.sqrt(d2);
              // Empurrão que cresce perto (e uma colisão dura abaixo de 14 unidades).
              const f = ((CEL - d) / CEL) * (d < 14 ? 1.2 : 0.35) * Math.max(e, 0.15);
              const fx = (dx / d) * f;
              const fy = (dy / d) * f;
              vx[i] += fx;
              vy[i] += fy;
              vx[j] -= fx;
              vy[j] -= fy;
            }
          }
        }
      }
      // Fios puxam.
      for (const [a, b] of v.fios) {
        const dx = x[b] - x[a];
        const dy = y[b] - y[a];
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const mesmaPasta = v.nos[a].grupo === v.nos[b].grupo;
        // Fio entre ilhas diferentes quase não puxa: ele aparece, mas não arrasta uma ilha para dentro da outra.
        const entreIlhas = refs.current.modoTema ? 0 : 0.0015;
        const f = ((d - (mesmaPasta ? 60 : 200)) / d) * (mesmaPasta ? 0.03 : entreIlhas) * e;
        vx[a] += dx * f;
        vy[a] += dy * f;
        vx[b] -= dx * f;
        vy[b] -= dy * f;
      }
      // Cada nota é puxada para o disco da sua ilha (só quando sai dele), e as ilhas não se misturam.
      if (refs.current.porPasta || refs.current.modoTema) {
        for (let i = 0; i < n; i++) {
          const no = v.nos[i];
          const a = s.ancoras.get(no.ancora ? `=${no.ancora}` : no.grupo);
          if (!a) continue;
          const dx = a.x - x[i];
          const dy = a.y - y[i];
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const fora = d - a.raio * 0.9;
          const f = (fora > 0 ? 0.02 + (fora / d) * 0.05 : 0.004) * Math.max(e, 0.2);
          vx[i] += dx * f;
          vy[i] += dy * f;
        }
      }
      for (let i = 0; i < n; i++) {
        if (!refs.current.porPasta && !refs.current.modoTema) {
          vx[i] -= x[i] * 0.004 * e;
          vy[i] -= y[i] * 0.004 * e;
        }
        if (i === s.arrastando) {
          vx[i] = 0;
          vy[i] = 0;
          continue;
        }
        vx[i] *= 0.82;
        vy[i] *= 0.82;
        const limite = 28;
        x[i] += Math.max(-limite, Math.min(limite, vx[i]));
        y[i] += Math.max(-limite, Math.min(limite, vy[i]));
      }
      for (let i = 0; i < n; i++) {
        if (Number.isFinite(x[i]) && Number.isFinite(y[i])) continue;
        const a = s.ancoras.get(v.nos[i].grupo);
        x[i] = (a?.x ?? 0) + (Math.random() - 0.5) * 20;
        y[i] = (a?.y ?? 0) + (Math.random() - 0.5) * 20;
        vx[i] = 0;
        vy[i] = 0;
      }
      s.energia *= 0.99;
      if (s.energia < 0.02) s.energia = 0;
    };

    const desenhar = (agora: number) => {
      const v = refs.current.visao;
      const estilo = getComputedStyle(document.documentElement);
      const cor = (nome: string) => estilo.getPropertyValue(nome).trim();
      ctx.clearRect(0, 0, s.largura, s.altura);
      if (!v || v.nos.length !== s.x.length) return false;
      const { x, y } = s;
      const n = v.nos.length;
      const px = (i: number) => (x[i] - s.cx) * s.zoom + s.largura / 2;
      const py = (i: number) => (y[i] - s.cy) * s.zoom + s.altura / 2;
      const foco = s.sobre >= 0 ? s.sobre : (refs.current.escolhido ?? -1);
      const vizinhos = foco >= 0 ? new Set(v.vizinhos[foco]) : null;
      const q = semAcento(refs.current.filtro.trim());
      const bate = (i: number) => !q || semAcento(v.nos[i].titulo).includes(q);
      const apagado = (i: number) => (vizinhos ? i !== foco && !vizinhos.has(i) : !bate(i));

      // Fios
      ctx.lineWidth = 1;
      for (const [a, b] of v.fios) {
        const ligado = foco >= 0 && (a === foco || b === foco);
        ctx.strokeStyle = ligado ? cor("--verde") : cor("--fio-forte");
        const cruzado = refs.current.modoTema && v.nos[a].papel === "tema" && v.nos[b].papel === "tema";
        ctx.globalAlpha = ligado ? 0.9 : cruzado ? 0.22 : vizinhos || q ? 0.25 : 0.7;
        ctx.beginPath();
        ctx.moveTo(px(a), py(a));
        ctx.lineTo(px(b), py(b));
        ctx.stroke();
      }

      // Sinais laranja percorrem as ligações da nota escolhida (uma vez).
      let sinalVivo = false;
      const escolhidoAgora = refs.current.escolhido;
      if (escolhidoAgora !== null && escolhidoAgora < n && !semMovimento) {
        const t = (agora - s.sinalEm) / 900;
        if (t < 1) {
          sinalVivo = true;
          ctx.fillStyle = cor("--laranja");
          ctx.globalAlpha = 1 - t * 0.4;
          for (const b of v.vizinhos[escolhidoAgora]) {
            const k = CURVA(t);
            const sx = px(escolhidoAgora) + (px(b) - px(escolhidoAgora)) * k;
            const sy = py(escolhidoAgora) + (py(b) - py(escolhidoAgora)) * k;
            ctx.beginPath();
            ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Pontos
      for (let i = 0; i < n; i++) {
        const no = v.nos[i];
        const r = raioDo(no, s.zoom);
        const X = px(i);
        const Y = py(i);
        if (X < -40 || Y < -40 || X > s.largura + 40 || Y > s.altura + 40) continue;
        ctx.globalAlpha = apagado(i) ? 0.22 : 1;
        ctx.beginPath();
        ctx.arc(X, Y, r, 0, Math.PI * 2);
        if (!no.caminho) {
          ctx.strokeStyle = cor("--texto-3");
          ctx.setLineDash([2, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = i === foco || (vizinhos?.has(i) ?? false) || (q && bate(i)) || no.papel === "centro" || no.papel === "macro" ? cor("--verde") : no.papel === "tema" || (!refs.current.modoTema && no.grau >= 4) ? cor("--verde-texto") : cor("--texto-3");
          ctx.fill();
        }
        // "Você está aqui": ponto laranja na nota aberta por último.
        if (no.caminho && no.caminho === refs.current.atual) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = cor("--laranja");
          ctx.fillRect(X + r + 2, Y - r - 4, 4, 4);
        }
      }

      // Nomes: os mais importantes primeiro (foco, ligados, busca, mais ligações); um nome só
      // é escrito se não encostar em outro já escrito. Ao aproximar, cabem mais.
      ctx.font = `500 12px ${cor("--sans") || "sans-serif"}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const caixas: Array<[number, number, number, number]> = [];
      const cabe = (x0: number, y0: number, x1: number, y1: number) => {
        for (const [a, b, c, d] of caixas) if (x0 < c && x1 > a && y0 < d && y1 > b) return false;
        return true;
      };
      const candidatos: number[] = [];
      for (let i = 0; i < n; i++) {
        const X = px(i);
        const Y = py(i);
        if (X < -80 || Y < -20 || X > s.largura + 80 || Y > s.altura + 20) continue;
        candidatos.push(i);
      }
      const peso = (i: number) => (i === foco ? 1e6 : vizinhos?.has(i) ? 1e5 : q && bate(i) ? 1e4 : 0) + (v.nos[i].papel === "centro" ? 9e3 : v.nos[i].papel === "macro" ? 8e3 : v.nos[i].papel ? 2e3 : 0) + v.nos[i].grau * 10 + (v.nos[i].caminho ? 1 : 0);
      candidatos.sort((a, b) => peso(b) - peso(a));
      const maximo = Math.round(Math.min(220, 18 + s.zoom * 60));
      let escritos = 0;
      // Nenhum nome cobre o ponto de um tema; só o nome do macrotema tem preferência.
      const pontos: typeof caixas = [];
      if (refs.current.modoTema) {
        for (const i of candidatos) {
          if (!v.nos[i].papel) continue;
          const r = raioDo(v.nos[i], s.zoom);
          pontos.push([px(i) - r, py(i) - r, px(i) + r, py(i) + r]);
        }
      }
      for (const i of candidatos) {
        if (escritos >= maximo) break;
        const no = v.nos[i];
        const emFoco = i === foco || (vizinhos?.has(i) ?? false) || (!!q && bate(i));
        if (!emFoco && (vizinhos || q)) continue;
        // Longe, só os nomes das notas com ligações; perto, todos.
        if (!emFoco && !no.papel && s.zoom < 0.9 && (no.grau < 2 || refs.current.modoTema)) continue;
        const X = px(i);
        const Y = py(i);
        const r = raioDo(no, s.zoom);
        const grande = no.papel === "centro" || no.papel === "macro";
        ctx.font = `${grande ? 700 : 500} ${no.papel === "centro" ? 15 : grande ? 13 : 12}px ${cor("--sans") || "sans-serif"}`;
        const texto = no.titulo.length > 34 ? `${no.titulo.slice(0, 32)}…` : no.titulo;
        const larg = ctx.measureText(texto).width;
        const x0 = X - larg / 2 - 3;
        const alto = grande ? 20 : 16;
        let y0 = Y + r + 3;
        const livre = (y: number) =>
          cabe(x0, y, x0 + larg + 6, y + alto) && (grande || pontos.every(([a, b, c, d]) => !(x0 < c && x0 + larg + 6 > a && y < d && y + alto > b)));
        if (!livre(y0)) {
          // Sem espaço embaixo, o nome do tema vai para cima do ponto.
          y0 = Y - r - 3 - alto;
          if (!no.papel || !livre(y0)) continue;
        }
        caixas.push([x0, y0, x0 + larg + 6, y0 + alto]);
        escritos++;
        ctx.globalAlpha = 0.92;
        ctx.fillStyle = cor("--pagina");
        ctx.fillRect(x0, y0, larg + 6, alto - 1);
        ctx.globalAlpha = emFoco || grande ? 1 : 0.8;
        ctx.fillStyle = emFoco || grande ? cor("--texto") : cor("--texto-2");
        ctx.fillText(texto, X, y0 + 1);
      }

      // Nome das ilhas, em cima de cada disco.
      if (refs.current.porPasta && !vizinhos && s.zoom < 2.5) {
        ctx.font = `500 11px ${cor("--mono") || "monospace"}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        // Posição real de cada ilha: centro horizontal e topo das notas dela.
        const limites = new Map<string, [number, number, number]>(); // soma de x, menor y, quantidade
        for (let i = 0; i < n; i++) {
          const no = v.nos[i];
          if (!no.caminho) continue;
          const l = limites.get(no.grupo) ?? [0, Infinity, 0];
          l[0] += x[i];
          l[1] = Math.min(l[1], y[i]);
          l[2]++;
          limites.set(no.grupo, l);
        }
        for (const [g, l] of limites) {
          if (!g || l[2] < 3 || (refs.current.modoTema && g !== SEM_TEMA)) continue;
          const X = (l[0] / l[2] - s.cx) * s.zoom + s.largura / 2;
          const Y = (l[1] - s.cy) * s.zoom + s.altura / 2 - 8;
          if (X < -200 || X > s.largura + 200 || Y < -20 || Y > s.altura + 40) continue;
          const nome = (g.split("/").pop() ?? g).toUpperCase();
          const texto = nome.length > 30 ? `${nome.slice(0, 28)}…` : nome;
          const larg = ctx.measureText(texto).width;
          if (!cabe(X - larg / 2 - 4, Y - 16, X + larg / 2 + 4, Y)) continue;
          caixas.push([X - larg / 2 - 4, Y - 16, X + larg / 2 + 4, Y]);
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = cor("--texto-3");
          ctx.fillText(texto, X, Y);
        }
      }
      ctx.globalAlpha = 1;
      return sinalVivo;
    };

    const laco = (agora: number) => {
      rodando = false;
      if (s.energia > 0) for (let k = 0; k < (semMovimento ? 120 : 3); k++) passo();
      const sinalVivo = desenhar(agora);
      const v = refs.current.visao;
      if (v && v.nos.length === s.x.length) {
        v.nos.forEach((no, i) => {
          if (Number.isFinite(s.x[i]) && Number.isFinite(s.y[i])) s.posicoes.set(no.id, [s.x[i], s.y[i]]);
        });
      }
      // Quando a rede assenta pela primeira vez, enquadra tudo na tela.
      if (s.energia === 0 && !s.enquadrada && v && v.nos.length) {
        s.enquadrada = true;
        enquadrarRef.current();
      }
      if (s.energia > 0 || sinalVivo || s.arrastando >= 0) pedir();
    };
    const pedir = () => {
      if (rodando) return;
      rodando = true;
      quadro = requestAnimationFrame(laco);
    };
    pedirQuadro.current = pedir;

    const noEm = (clientX: number, clientY: number): number => {
      const v = refs.current.visao;
      if (!v || v.nos.length !== s.x.length) return -1;
      const r = canvas.getBoundingClientRect();
      const mx = (clientX - r.left - s.largura / 2) / s.zoom + s.cx;
      const my = (clientY - r.top - s.altura / 2) / s.zoom + s.cy;
      let melhor = -1;
      let menor = Infinity;
      for (let i = 0; i < v.nos.length; i++) {
        const raio = raioDo(v.nos[i], s.zoom);
        const alcance = (raio + 8) / s.zoom;
        const d = (s.x[i] - mx) ** 2 + (s.y[i] - my) ** 2;
        if (d < alcance * alcance && d < menor) {
          menor = d;
          melhor = i;
        }
      }
      return melhor;
    };

    let ultimo = { x: 0, y: 0 };
    let moveu = false;
    const baixar = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      ultimo = { x: e.clientX, y: e.clientY };
      moveu = false;
      const i = noEm(e.clientX, e.clientY);
      if (i >= 0) s.arrastando = i;
      else s.movendoCamera = true;
    };
    const mover = (e: PointerEvent) => {
      const dx = e.clientX - ultimo.x;
      const dy = e.clientY - ultimo.y;
      if (s.arrastando >= 0) {
        if (Math.abs(dx) + Math.abs(dy) > 2) moveu = true;
        s.x[s.arrastando] += dx / s.zoom;
        s.y[s.arrastando] += dy / s.zoom;
        s.energia = Math.max(s.energia, 0.25);
        ultimo = { x: e.clientX, y: e.clientY };
        pedir();
      } else if (s.movendoCamera) {
        if (Math.abs(dx) + Math.abs(dy) > 2) moveu = true;
        s.cx -= dx / s.zoom;
        s.cy -= dy / s.zoom;
        ultimo = { x: e.clientX, y: e.clientY };
        pedir();
      } else {
        const i = noEm(e.clientX, e.clientY);
        if (i !== s.sobre) {
          s.sobre = i;
          canvas.style.cursor = i >= 0 ? "pointer" : "grab";
          pedir();
        }
      }
    };
    const soltar = (e: PointerEvent) => {
      const i = s.arrastando;
      s.arrastando = -1;
      s.movendoCamera = false;
      if (!moveu) {
        const alvo = i >= 0 ? i : noEm(e.clientX, e.clientY);
        escolherRef.current(alvo >= 0 ? (refs.current.visao?.nos[alvo] ?? null) : null);
      }
      pedir();
    };
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = (e.clientX - r.left - s.largura / 2) / s.zoom + s.cx;
      const my = (e.clientY - r.top - s.altura / 2) / s.zoom + s.cy;
      const novo = Math.max(0.05, Math.min(12, s.zoom * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0024)));
      s.cx = mx - (e.clientX - r.left - s.largura / 2) / novo;
      s.cy = my - (e.clientY - r.top - s.altura / 2) / novo;
      s.zoom = novo;
      pedir();
    };
    const sair = () => {
      if (s.sobre !== -1) {
        s.sobre = -1;
        pedir();
      }
    };

    const observador = new ResizeObserver(medir);
    observador.observe(div);
    canvas.addEventListener("pointerdown", baixar);
    canvas.addEventListener("pointermove", mover);
    canvas.addEventListener("pointerup", soltar);
    canvas.addEventListener("pointerleave", sair);
    canvas.addEventListener("wheel", roda, { passive: false });
    const tema = new MutationObserver(pedir);
    tema.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    medir();
    return () => {
      cancelAnimationFrame(quadro);
      observador.disconnect();
      tema.disconnect();
      canvas.removeEventListener("pointerdown", baixar);
      canvas.removeEventListener("pointermove", mover);
      canvas.removeEventListener("pointerup", soltar);
      canvas.removeEventListener("pointerleave", sair);
      canvas.removeEventListener("wheel", roda);
    };
  }, []);

  const zoom = useCallback((fator: number) => {
    const s = sim.current;
    s.zoom = Math.max(0.05, Math.min(12, s.zoom * fator));
    pedirQuadro.current();
  }, []);

  const enquadrar = useCallback(() => {
    const s = sim.current;
    const n = s.x.length;
    if (!n) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, s.x[i]);
      x1 = Math.max(x1, s.x[i]);
      y0 = Math.min(y0, s.y[i]);
      y1 = Math.max(y1, s.y[i]);
    }
    // Por tema, o macrotema central (no ponto 0,0) fica no meio da tela.
    if (refs.current.modoTema) {
      x1 = Math.max(Math.abs(x0), Math.abs(x1));
      y1 = Math.max(Math.abs(y0), Math.abs(y1));
      x0 = -x1;
      y0 = -y1;
    }
    s.cx = (x0 + x1) / 2;
    s.cy = (y0 + y1) / 2;
    s.zoom = Math.max(0.05, Math.min(1.6, Math.min(s.largura / (x1 - x0 + 160), s.altura / (y1 - y0 + 160))));
    pedirQuadro.current();
  }, []);

  enquadrarRef.current = enquadrar;

  /** Escolhe um nó; escolher um tema mostra as notas dele. */
  const escolher = (n: No | null) => {
    setEscolhidoId(n?.id ?? null);
    if (n?.papel !== "tema") return;
    focarEm.current = n.id;
    setAbertos(new Set([n.id])); // um tema aberto por vez
  };
  escolherRef.current = escolher;

  const irParaPrimeiro = () => {
    const q = semAcento(filtro.trim());
    if (!q || !visao) return;
    let i = visao.nos.findIndex((n) => modoTema && semAcento(n.titulo) === q);
    if (i < 0) i = visao.nos.findIndex((n) => semAcento(n.titulo).includes(q));
    if (i < 0 && mapa && modoTema) {
      // A nota existe, mas está recolhida dentro de um tema: abre o tema dela.
      const n = lista.notas.find((x) => mapa.temasDe.has(x.caminho) && semAcento(tituloExibido(x)).includes(q));
      const tema = n && mapa.temasDe.get(n.caminho)![0];
      const macro = mapa.temas.find((t) => t.caminho === tema)?.macro;
      if (!n || !tema) return;
      if (macro && ocultos.has(macro)) setOcultos((o) => new Set([...o].filter((g) => g !== macro)));
      focarEm.current = tema;
      setAbertos(new Set([tema]));
      setEscolhidoId(n.caminho);
      return;
    }
    if (i < 0) return;
    if (visao.nos[i].papel === "tema") return escolher(visao.nos[i]);
    const s = sim.current;
    s.cx = s.x[i];
    s.cy = s.y[i];
    s.zoom = Math.max(s.zoom, 1.2);
    setEscolhidoId(visao.nos[i].id);
  };

  const no = escolhido !== null && visao ? visao.nos[escolhido] : null;
  const ordemDo = (n: No) => (n.papel === "centro" ? 0 : n.papel === "macro" ? 1 : n.papel === "tema" ? 2 : 3);
  const ligadas = escolhido !== null && visao ? visao.vizinhos[escolhido].map((i) => visao.nos[i]).sort((a, b) => ordemDo(a) - ordemDo(b)) : [];
  const limiteDaFicha = modoTema ? 80 : 12;
  const rotuloDo = (n: No) => (n.papel === "tema" ? "Tema" : n.papel ? "Macrotema" : n.caminho ? n.pasta || "Sem pasta" : "Ainda não existe");
  const semLigacoes = !!visao && visao.fios.length === 0;

  return (
    <div className="rede">
      <div className="rede__barra">
        <div>
          <h1 className="rede__titulo">
            Como suas notas <span className="verde">se ligam</span>
            <span className="ponto">.</span>
          </h1>
        </div>
        <div className="rede__controles">
          {ligarComIa && !semLigacoes && (
            <button className="chip" onClick={ligarComIa} title="Sugerir ligações entre notas com IA">
              <Icone.Link tamanho={13} /> Ligar com IA
            </button>
          )}
          <input
            className="rede__busca"
            placeholder="Achar na rede…"
            aria-label="Achar nota na rede"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && irParaPrimeiro()}
          />
          {mapa && (
            <button className="chip" aria-pressed={porTema} onClick={() => setPorTema((v) => !v)} title="Organizar pelos macrotemas da pasta Mapa">
              Por tema
            </button>
          )}
          {modoTema ? (
            <>
              <button className="chip" aria-pressed={comNotas} onClick={() => {
                  setComNotas((v) => !v);
                  setAbertos(new Set());
                  setEscolhidoId(null);
                  sim.current.enquadrada = false;
                }} title="Mostrar as notas de todos os temas">
                Abrir todos
              </button>
              <button className="chip" aria-pressed={comSemTema} onClick={() => setComSemTema((v) => !v)} title="Mostrar notas que nenhum tema aponta (menos GitHub)">
                Sem tema
              </button>
            </>
          ) : (
            <>
              <button className="chip" aria-pressed={porPasta} onClick={() => setPorPasta((v) => !v)} title="Juntar as notas de cada pasta">
                Por pasta
              </button>
              <button className="chip" aria-pressed={comSoltas} onClick={() => setComSoltas((v) => !v)} title="Mostrar notas sem nenhuma ligação">
                Soltas
              </button>
              <button className="chip" aria-pressed={comDiario} onClick={() => setComDiario((v) => !v)}>
                Diário
              </button>
              <button className="chip" aria-pressed={comFantasmas} onClick={() => setComFantasmas((v) => !v)} title="Notas citadas que ainda não existem">
                Ainda não criadas
              </button>
            </>
          )}
        </div>
      </div>

      {grupos.length > 1 && (
        <div className="rede__pastas" aria-label={modoTema ? "Macrotemas visíveis" : "Pastas visíveis"}>
          {grupos.slice(0, 14).map((g) => (
            <button
              key={g.grupo || "(raiz)"}
              className="chip"
              aria-pressed={!ocultos.has(g.grupo)}
              onClick={() =>
                setOcultos((atualSet) => {
                  const novo = new Set(atualSet);
                  if (novo.has(g.grupo)) novo.delete(g.grupo);
                  else novo.add(g.grupo);
                  return novo;
                })
              }
            >
              <span title={modoTema ? g.nome : g.grupo}>{g.nome}</span> <span className="item__conta">{g.total}</span>
            </button>
          ))}
        </div>
      )}

      <div className="rede__palco" ref={caixa}>
        <canvas ref={tela} className="rede__tela" role="img" aria-label="Rede de notas: pontos são notas e fios são ligações entre elas" />

        {!ligacoes && !erro && (
          <div className="rede__estado" aria-busy="true">
            <div className="girando" aria-hidden="true" />
            <span>Montando a rede…</span>
          </div>
        )}
        {erro && (
          <div className="rede__estado" role="alert">
            <span>{erro}</span>
            <button className="botao botao--contorno" onClick={() => setTentativa((t) => t + 1)}>
              Tentar de novo
            </button>
          </div>
        )}
        {semLigacoes && ligacoes && (
          <div className="rede__dica rede__dica--acao">
            <span>
              Nenhuma nota aponta para outra ainda. Escreva <code>[[</code> dentro de uma nota, ou deixe a IA achar as que falam do mesmo cliente,
              projeto ou pessoa.
            </span>
            {ligarComIa && (
              <button className="botao" onClick={ligarComIa}>
                <Icone.Link /> Ligar com IA
              </button>
            )}
          </div>
        )}

        <div className="rede__zoom">
          <button className="botao-icone" aria-label="Aproximar" onClick={() => zoom(1.25)}>
            <Icone.Mais />
          </button>
          <button className="botao-icone" aria-label="Afastar" onClick={() => zoom(0.8)}>
            <Icone.Divisoria />
          </button>
          <button className="botao-icone" aria-label="Enquadrar tudo" title="Enquadrar tudo" onClick={enquadrar}>
            <Icone.Rede />
          </button>
        </div>

        {no && (
          <aside className="rede__ficha" aria-live="polite">
            <p className="rotulo">{rotuloDo(no)}</p>
            <h2 className="rede__nome">{no.titulo}</h2>
            <p className="rede__conta">
              {ligadas.length === 0 ? "Sem ligações" : `${ligadas.length} ${ligadas.length === 1 ? "ligação" : "ligações"}`}
            </p>
            {no.caminho ? (
              <button className="botao" onClick={() => abrir(no.caminho!)}>
                Abrir nota <Icone.Seta />
              </button>
            ) : (
              <button className="botao" onClick={() => criar(no.titulo)}>
                Criar esta nota <Icone.Mais />
              </button>
            )}
            {ligadas.length > 0 && (
              <div className="rede__ligadas">
                {ligadas.slice(0, limiteDaFicha).map((l) => (
                  <button key={l.id} className="item" onClick={() => (l.papel ? escolher(l) : l.caminho ? abrir(l.caminho) : criar(l.titulo))}>
                    <span className="item__icone">{l.papel ? <Icone.Rede tamanho={14} /> : l.caminho ? <Icone.Nota tamanho={14} /> : <Icone.Mais tamanho={14} />}</span>
                    <span className="item__texto">{l.papel && l.papel !== "tema" ? `${l.titulo} (macrotema)` : l.titulo}</span>
                  </button>
                ))}
                {ligadas.length > limiteDaFicha && <p className="rede__conta">e mais {ligadas.length - limiteDaFicha}</p>}
              </div>
            )}
          </aside>
        )}
      </div>
      <p className="rede__rodape">
        {visao ? `${visao.nos.filter((n) => n.caminho).length} notas · ${visao.fios.length} ligações` : ""} · arraste para mover · role para aproximar ·{" "}
        {modoTema ? "clique num tema para abrir as notas dele" : "clique numa nota para ver as ligações"}
      </p>
    </div>
  );
}
