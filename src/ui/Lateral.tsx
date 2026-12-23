"use client";

import { useMemo, useState } from "react";
import type { Lista, ResumoNota } from "./api";
import { Icone } from "./icones";
import { teclaAlt, teclaCmd, tituloExibido } from "./util";
import { api } from "./api";
import type { ProgressoCopia } from "./dispositivo";

export type Vista =
  | { tipo: "inicio" }
  | { tipo: "nota"; caminho: string }
  | { tipo: "lista"; filtro: "todas" | "diario" }
  | { tipo: "rede" }
  | { tipo: "reunioes"; reuniao?: string }
  | { tipo: "tag"; tag: string }
  | { tipo: "pasta"; pasta: string };

type Props = {
  modo?: "local" | "online";
  comReunioes?: boolean;
  lista: Lista | null;
  vista: Vista;
  conectado: boolean;
  copia?: ProgressoCopia | null;
  ir: (v: Vista) => void;
  abrirPaleta: () => void;
  /** Abre o painel "Perguntar às notas" (some quando a função está desligada no servidor). */
  perguntar?: () => void;
  novaNota: () => void;
  hoje: () => void;
  abrirBiblioteca: () => void;
  alternarTema: () => void;
};

const LIMITE_DE_TAGS = 10;

type NoPasta = { nome: string; caminho: string; filhas: NoPasta[]; notas: ResumoNota[] };

function arvore(lista: Lista): NoPasta {
  const raiz: NoPasta = { nome: "", caminho: "", filhas: [], notas: [] };
  const porCaminho = new Map<string, NoPasta>([["", raiz]]);
  const garantir = (caminho: string): NoPasta => {
    const existente = porCaminho.get(caminho);
    if (existente) return existente;
    const pai = garantir(caminho.includes("/") ? caminho.slice(0, caminho.lastIndexOf("/")) : "");
    const no: NoPasta = { nome: caminho.split("/").pop() ?? caminho, caminho, filhas: [], notas: [] };
    pai.filhas.push(no);
    porCaminho.set(caminho, no);
    return no;
  };
  for (const p of lista.pastas) if (p !== "diario" && !p.startsWith("diario/")) garantir(p);
  for (const n of lista.notas) {
    if (n.diario) continue;
    garantir(n.pasta).notas.push(n);
  }
  const ordenar = (no: NoPasta) => {
    no.filhas.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    no.notas.sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
    no.filhas.forEach(ordenar);
  };
  ordenar(raiz);
  // Pastas sem nenhuma nota dentro (só imagens, como "attachments/…" do Notion) não aparecem na árvore.
  const podar = (no: NoPasta): boolean => {
    no.filhas = no.filhas.filter(podar);
    return no.notas.length > 0 || no.filhas.length > 0;
  };
  podar(raiz);
  return raiz;
}

export function Lateral({ modo = "local", comReunioes = false, lista, vista, conectado, copia = null, ir, abrirPaleta, perguntar, novaNota, hoje, abrirBiblioteca, alternarTema }: Props) {
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set());
  const [fechadas, setFechadas] = useState<Set<string>>(() => new Set());
  const [todasAsTags, setTodasAsTags] = useState(false);
  const raiz = useMemo(() => (lista ? arvore(lista) : null), [lista]);
  const fixadas = useMemo(() => (lista ? lista.notas.filter((n) => n.fixada) : []), [lista]);
  const diarios = useMemo(() => (lista ? lista.notas.filter((n) => n.diario).length : 0), [lista]);
  const atual = vista.tipo === "nota" ? vista.caminho : null;
  // Tags mais usadas primeiro; as de uma nota só ficam atrás de "Mostrar todas".
  const tagsOrdenadas = useMemo(() => (lista ? [...lista.tags].sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag, "pt-BR")) : []), [lista]);

  const alternar = (p: string) => {
    const estavaAberta = abertasEfetivas.has(p);
    setAbertas((s) => {
      const novo = new Set(s);
      if (estavaAberta) novo.delete(p);
      else novo.add(p);
      return novo;
    });
    setFechadas((s) => {
      const novo = new Set(s);
      if (estavaAberta) novo.add(p);
      else novo.delete(p);
      return novo;
    });
  };

  // A pasta da nota aberta fica sempre visível; e, se o topo só tem um caminho, ele já vem aberto.
  const abertasEfetivas = useMemo(() => {
    const s = new Set(abertas);
    if (raiz && raiz.notas.length === 0 && raiz.filhas.length === 1) {
      let unica = raiz.filhas[0];
      while (unica.filhas.length === 1 && unica.notas.length === 0) unica = unica.filhas[0];
      if (!fechadas.has(unica.caminho)) s.add(unica.caminho);
    }
    if (atual?.includes("/")) {
      const partes = atual.split("/").slice(0, -1);
      for (let i = 1; i <= partes.length; i++) s.add(partes.slice(0, i).join("/"));
    }
    return s;
  }, [abertas, atual, raiz, fechadas]);

  const renderPasta = (no: NoPasta, nivel: number): React.ReactNode => (
    <>
      {no.filhas.map((filha) => {
        // Pastas que só contêm outra pasta viram uma linha só ("importadas / My Space - Craft").
        let f = filha;
        const nomes = [f.nome];
        while (f.filhas.length === 1 && f.notas.length === 0) {
          f = f.filhas[0];
          nomes.push(f.nome);
        }
        const aberta = abertasEfetivas.has(f.caminho);
        const ativa = vista.tipo === "pasta" && vista.pasta === f.caminho;
        return (
          <div key={f.caminho}>
            <div className={`item item--pasta item--recuo-${Math.min(nivel, 4)}${ativa ? " item--ativo" : ""}`}>
              <button className="item__seta" aria-label={aberta ? `Recolher ${f.nome}` : `Expandir ${f.nome}`} aria-expanded={aberta} onClick={() => alternar(f.caminho)}>
                <Icone.Divisa tamanho={12} className={`seta-pasta${aberta ? " seta-pasta--aberta" : ""}`} />
              </button>
              <button
                className="item__nome"
                title={f.caminho}
                onClick={() => {
                  if (!aberta) alternar(f.caminho);
                  ir({ tipo: "pasta", pasta: f.caminho });
                }}
              >
                <span className="item__icone">
                  <Icone.Pasta tamanho={15} />
                </span>
                <span className="item__texto">
                  {nomes.length > 1 && <span className="item__prefixo">… / </span>}
                  {f.nome}
                </span>
                <span className="item__conta">{contar(f)}</span>
              </button>
            </div>
            {aberta && <div className="item__filhos">{renderPasta(f, nivel + 1)}</div>}
          </div>
        );
      })}
      {no.notas.map((n) => (
        <button
          key={n.caminho}
          className={`item item--nota item--recuo-${Math.min(nivel, 4)}${n.caminho === atual ? " item--ativo" : ""}`}
          onClick={() => ir({ tipo: "nota", caminho: n.caminho })}
          onPointerEnter={() => api.preaquecer(n.caminho)}
          aria-current={n.caminho === atual ? "page" : undefined}
        >
          <span className="item__texto">{n.titulo}</span>
        </button>
      ))}
    </>
  );

  return (
    <nav className="lateral" aria-label="Navegação das notas">
      <div className="lateral__topo">
        <a className="marca" href="/" onClick={(e) => (e.preventDefault(), ir({ tipo: "inicio" }))}>
          ipd-notes<span className="marca__ponto" aria-hidden="true" />
        </a>
        <div>
          <button className="botao-icone" aria-label="Alternar tema claro ou escuro" title="Tema claro ou escuro" onClick={alternarTema}>
            <Icone.Tema />
          </button>
          <button className="botao-icone" aria-label="Nova nota" title="Nova nota" onClick={novaNota}>
            <Icone.Mais />
          </button>
        </div>
      </div>

      <button className="lateral__busca" onClick={abrirPaleta}>
        <Icone.Busca />
        <span>Buscar ou criar</span>
        <span className="tecla">{teclaCmd()}K</span>
      </button>
      {perguntar && (
        <button className="lateral__busca lateral__perguntar" onClick={perguntar}>
          <Icone.Pergunta />
          <span>Perguntar às notas</span>
          <span className="tecla">{teclaAlt()}J</span>
        </button>
      )}

      <div className="lateral__rolagem">
        <button className={`item${vista.tipo === "inicio" ? " item--ativo" : ""}`} onClick={() => ir({ tipo: "inicio" })}>
          <span className="item__icone">
            <Icone.Inicio tamanho={15} />
          </span>
          <span className="item__texto">Início</span>
        </button>
        <button className="item" onClick={hoje}>
          <span className="item__icone">
            <Icone.Hoje tamanho={15} />
          </span>
          <span className="item__texto">Hoje</span>
        </button>
        <button
          className={`item${vista.tipo === "lista" && vista.filtro === "diario" ? " item--ativo" : ""}`}
          onClick={() => ir({ tipo: "lista", filtro: "diario" })}
        >
          <span className="item__icone">
            <Icone.Biblioteca tamanho={15} />
          </span>
          <span className="item__texto">Diário</span>
          <span className="item__conta">{diarios || ""}</span>
        </button>
        <button
          className={`item${vista.tipo === "lista" && vista.filtro === "todas" ? " item--ativo" : ""}`}
          onClick={() => ir({ tipo: "lista", filtro: "todas" })}
        >
          <span className="item__icone">
            <Icone.Nota tamanho={15} />
          </span>
          <span className="item__texto">Todas as notas</span>
          <span className="item__conta">{lista?.notas.length || ""}</span>
        </button>
        {modo === "online" && comReunioes && (
          <button className={`item${vista.tipo === "reunioes" ? " item--ativo" : ""}`} onClick={() => ir({ tipo: "reunioes" })}>
            <span className="item__icone">
              <Icone.Microfone tamanho={15} />
            </span>
            <span className="item__texto">Reuniões</span>
          </button>
        )}
        <button className={`item${vista.tipo === "rede" ? " item--ativo" : ""}`} onClick={() => ir({ tipo: "rede" })}>
          <span className="item__icone">
            <Icone.Rede tamanho={15} />
          </span>
          <span className="item__texto">Rede</span>
        </button>

        {!lista && (
          <div className="grupo" aria-busy="true">
            {[70, 55, 80, 60].map((l, i) => (
              <div key={i} className="esqueleto" style={{ height: 14, width: `${l}%`, margin: "12px 8px" }} />
            ))}
          </div>
        )}

        {fixadas.length > 0 && (
          <div className="grupo">
            <div className="grupo__titulo">Fixadas</div>
            {fixadas.map((n) => (
              <button
                key={n.caminho}
                className={`item${n.caminho === atual ? " item--ativo" : ""}`}
                onClick={() => ir({ tipo: "nota", caminho: n.caminho })}
              >
                <span className="item__icone">
                  <Icone.Fixar tamanho={15} />
                </span>
                <span className="item__texto">{tituloExibido(n)}</span>
              </button>
            ))}
          </div>
        )}

        {raiz && (raiz.filhas.length > 0 || raiz.notas.length > 0) && (
          <div className="grupo">
            <div className="grupo__titulo">
              <span>Notas</span>
              <button aria-label="Nova nota" title="Nova nota" onClick={novaNota}>
                <Icone.Mais tamanho={14} />
              </button>
            </div>
            {renderPasta(raiz, 0)}
          </div>
        )}

        {tagsOrdenadas.length > 0 && (
          <div className="grupo">
            <div className="grupo__titulo">
              <span>Tags</span>
              <span className="item__conta">{tagsOrdenadas.length}</span>
            </div>
            <div className="nuvem-de-tags">
              {(todasAsTags ? tagsOrdenadas : tagsOrdenadas.slice(0, LIMITE_DE_TAGS)).map((t) => (
                <button
                  key={t.tag}
                  className="chip"
                  aria-pressed={vista.tipo === "tag" && vista.tag === t.tag ? true : undefined}
                  onClick={() => ir({ tipo: "tag", tag: t.tag })}
                  title={`${t.total} ${t.total === 1 ? "nota" : "notas"}`}
                >
                  #{t.tag}
                  {t.total > 1 && <span className="item__conta">{t.total}</span>}
                </button>
              ))}
            </div>
            {tagsOrdenadas.length > LIMITE_DE_TAGS && (
              <button className="item item--discreto" onClick={() => setTodasAsTags((v) => !v)}>
                <span className="item__texto">{todasAsTags ? "Mostrar menos" : `Mostrar todas (${tagsOrdenadas.length})`}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="lateral__rodape">
        <button className="botao-icone" aria-label="Biblioteca: exportar, importar e índice" title="Biblioteca: exportar, importar e índice" onClick={abrirBiblioteca}>
          <Icone.Biblioteca />
        </button>
        <span className={`conexao${conectado ? "" : " conexao--caiu"}`} role="status">
          <span className="conexao__ponto" aria-hidden="true" />
          {conectado ? (modo === "online" ? "online" : "local") : "reconectando…"}
        </span>
        {copia && copia.total > 0 && (
          <p className="copia-iphone">
            {copia.fase === "pronta" ? "biblioteca neste iPhone" : `${copia.guardadas} de ${copia.total} neste iPhone`}
          </p>
        )}
      </div>
    </nav>
  );
}

function contar(no: NoPasta): number {
  return no.notas.length + no.filhas.reduce((s, f) => s + contar(f), 0);
}
