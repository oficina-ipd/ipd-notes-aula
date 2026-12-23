"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, type Lista, type ResultadoDeBusca } from "./api";
import { Icone } from "./icones";
import { chave, filtrarPorTitulo, semAcento, tituloExibido } from "./util";
import { partesDoTrecho } from "@/core/busca";
import { MODELOS, PASTA_DE_MODELOS, corpoDoModeloPessoal, ehModelo, tituloPadrao } from "@/core/modelos";

export type ModoPaleta =
  | { tipo: "tudo"; texto?: string }
  | { tipo: "ligar" }
  | { tipo: "mover"; caminho: string; pastaAtual: string }
  | { tipo: "renomear"; caminho: string; titulo: string }
  | { tipo: "nova"; pasta: string };

export type Acao = {
  id: string;
  rotulo: string;
  icone: ReactNode;
  atalho?: string;
  fazer: () => void | Promise<unknown>;
};

type Opcao = {
  id: string;
  grupo: string;
  rotulo: string;
  detalhe?: ReactNode;
  icone: ReactNode;
  atalho?: string;
  fazer: () => void | Promise<unknown>;
};

type Props = {
  modo: ModoPaleta;
  lista: Lista;
  acoes: Acao[];
  aoFechar: () => void;
  abrir: (caminho: string) => void;
  criar: (titulo: string, pasta?: string, corpo?: string) => Promise<unknown>;
  ligar: (titulo: string) => void;
  mover: (caminho: string, pasta: string) => Promise<unknown>;
  renomear: (caminho: string, titulo: string) => Promise<unknown>;
};

const CABECAS: Record<ModoPaleta["tipo"], string> = {
  tudo: "",
  ligar: "Ligar a uma nota",
  mover: "Mover para a pasta",
  renomear: "Renomear nota",
  nova: "Nova nota",
};

export function Paleta({ modo, lista, acoes, aoFechar, abrir, criar, ligar, mover, renomear }: Props) {
  const [texto, setTexto] = useState(modo.tipo === "renomear" ? modo.titulo : modo.tipo === "tudo" ? (modo.texto ?? "") : "");
  const [ativa, setAtiva] = useState(0);
  const [noTexto, setNoTexto] = useState<ResultadoDeBusca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    campo.current?.focus();
    if (modo.tipo === "renomear") campo.current?.select();
  }, [modo.tipo]);

  // Busca no texto das notas (servidor local, índice SQLite).
  useEffect(() => {
    if (modo.tipo !== "tudo" || texto.trim().length < 2 || texto.startsWith("#")) {
      setNoTexto([]);
      setBuscando(false);
      return;
    }
    let cancelado = false;
    setBuscando(true);
    const t = setTimeout(() => {
      api
        .buscar(texto)
        .then((r) => !cancelado && setNoTexto(r))
        .catch(() => !cancelado && setNoTexto([]))
        .finally(() => !cancelado && setBuscando(false));
    }, 70);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [texto, modo.tipo]);

  const opcoes = useMemo<Opcao[]>(() => {
    const t = texto.trim();
    const saida: Opcao[] = [];
    const notas = lista.notas;
    const existeTitulo = notas.some((n) => n.chave === chave(t));

    if (modo.tipo === "tudo") {
      if (!t) {
        for (const a of acoes) saida.push({ ...a, grupo: "Ações" });
        for (const n of notas.slice(0, 6)) {
          saida.push({ id: `n:${n.caminho}`, grupo: "Recentes", rotulo: tituloExibido(n), detalhe: n.pasta || undefined, icone: icone(n.diario), fazer: () => abrir(n.caminho) });
        }
        return saida;
      }
      if (t.startsWith("#")) {
        const tag = semAcento(t.slice(1));
        for (const n of notas.filter((n) => n.tags.some((x) => semAcento(x).startsWith(tag))).slice(0, 30)) {
          saida.push({ id: `n:${n.caminho}`, grupo: "Com a tag", rotulo: tituloExibido(n), detalhe: n.tags.map((x) => `#${x}`).join(" "), icone: icone(n.diario), fazer: () => abrir(n.caminho) });
        }
        return saida;
      }
      const porTitulo = filtrarPorTitulo(notas.map((n) => ({ ...n, titulo: tituloExibido(n) === n.titulo ? n.titulo : `${n.titulo} ${tituloExibido(n)}` })), t, 6);
      const mostrados = new Set<string>();
      for (const n of porTitulo) {
        mostrados.add(n.caminho);
        saida.push({ id: `n:${n.caminho}`, grupo: "Notas", rotulo: tituloExibido(n), detalhe: n.pasta || n.resumo || undefined, icone: icone(n.diario), fazer: () => abrir(n.caminho) });
      }
      for (const r of noTexto) {
        if (mostrados.has(r.caminho)) continue;
        saida.push({
          id: `b:${r.caminho}`,
          grupo: "No texto",
          rotulo: r.diario ? tituloExibido({ titulo: r.titulo, diario: true }) : r.titulo,
          detalhe: <Trecho trecho={r.trecho} />,
          icone: icone(r.diario),
          fazer: () => abrir(r.caminho),
        });
      }
      const q = semAcento(t);
      for (const a of acoes.filter((a) => semAcento(a.rotulo).includes(q))) saida.push({ ...a, grupo: "Ações" });
      if (!existeTitulo) {
        saida.push({ id: "criar", grupo: "Criar", rotulo: `Criar nota “${t}”`, icone: <Icone.Mais />, atalho: "↵", fazer: () => criar(t) });
      }
      return saida;
    }

    if (modo.tipo === "ligar") {
      for (const n of filtrarPorTitulo(notas, t, 10)) {
        saida.push({ id: `n:${n.caminho}`, grupo: "Notas", rotulo: tituloExibido(n), detalhe: n.pasta || undefined, icone: icone(n.diario), fazer: () => ligar(n.titulo) });
      }
      if (t && !existeTitulo) {
        saida.push({ id: "novo-link", grupo: "Nota nova", rotulo: `Ligar a “${t}” (a nota é criada quando você clicar no link)`, icone: <Icone.Link />, fazer: () => ligar(t) });
      }
      return saida;
    }

    if (modo.tipo === "mover") {
      const pastas = ["", ...lista.pastas.filter((p) => p !== "diario" && !p.startsWith("diario/"))];
      const q = semAcento(t);
      for (const p of pastas.filter((p) => !q || semAcento(p || "raiz").includes(q))) {
        if (p === modo.pastaAtual) continue;
        saida.push({ id: `p:${p}`, grupo: "Pastas", rotulo: p || "Raiz da biblioteca", icone: <Icone.Pasta />, fazer: () => mover(modo.caminho, p) });
      }
      if (t && !pastas.some((p) => chave(p) === chave(t))) {
        saida.push({ id: "nova-pasta", grupo: "Nova pasta", rotulo: `Criar a pasta “${t}” e mover`, icone: <Icone.Mais />, fazer: () => mover(modo.caminho, t) });
      }
      return saida;
    }

    if (modo.tipo === "renomear") {
      if (t) saida.push({ id: "renomear", grupo: "", rotulo: `Renomear para “${t}”`, detalhe: "Os links nas outras notas são atualizados.", icone: <Icone.Renomear />, atalho: "↵", fazer: () => renomear(modo.caminho, t) });
      return saida;
    }

    // Nova nota: em branco, com um modelo de fábrica ou com um modelo da pasta Modelos.
    // Sem nome digitado, o modelo dá o nome: "Reunião 29-11-2026".
    if (t) {
      saida.push({
        id: "criar",
        grupo: "",
        rotulo: `Criar “${t}” em branco`,
        detalhe: modo.pasta ? `Na pasta ${modo.pasta}` : "Na raiz da biblioteca",
        icone: <Icone.Mais />,
        atalho: "↵",
        fazer: () => criar(t, modo.pasta),
      });
    }
    const agora = new Date();
    for (const m of MODELOS) {
      const nome = t || tituloPadrao(m.nome, agora);
      saida.push({
        id: `m:${m.id}`,
        grupo: "Com modelo",
        rotulo: m.nome,
        detalhe: m.descricao,
        icone: <Icone.Nota />,
        fazer: () => criar(nome, modo.pasta, m.corpo(agora)),
      });
    }
    const pessoais = lista.notas.filter((n) => !n.diario && ehModelo(n.pasta)).slice(0, 20);
    for (const n of pessoais) {
      const nome = t || tituloPadrao(n.titulo, agora);
      saida.push({
        id: `mp:${n.caminho}`,
        grupo: "Seus modelos",
        rotulo: n.titulo,
        detalhe: `Da pasta ${n.pasta}`,
        icone: <Icone.Nota />,
        fazer: async () => {
          const modelo = await api.ler(n.caminho);
          return criar(nome, ehModelo(modo.pasta) ? "" : modo.pasta, corpoDoModeloPessoal(modelo.corpo, nome, agora));
        },
      });
    }
    if (pessoais.length === 0) {
      saida.push({
        id: "novo-modelo",
        grupo: "Seus modelos",
        rotulo: t ? `Guardar “${t}” como modelo` : "Criar o seu modelo",
        detalhe: `As notas da pasta ${PASTA_DE_MODELOS} aparecem aqui`,
        icone: <Icone.Mais />,
        fazer: () => criar(t || "Meu modelo", PASTA_DE_MODELOS, "## Seção\n\nTexto-guia. Escreva {{data}} para a data do dia.\n"),
      });
    }
    return saida;
  }, [texto, modo, lista, acoes, noTexto, abrir, criar, ligar, mover, renomear]);

  useEffect(() => setAtiva(0), [texto]);
  useEffect(() => {
    listaRef.current?.querySelector(`[data-indice="${ativa}"]`)?.scrollIntoView({ block: "nearest" });
  }, [ativa]);

  async function executar(o: Opcao | undefined) {
    if (!o || ocupado) return;
    setErro(null);
    setOcupado(true);
    try {
      await o.fazer();
      aoFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu certo. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  function teclas(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAtiva((a) => Math.min(a + 1, opcoes.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAtiva((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      void executar(opcoes[ativa]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      aoFechar();
    }
  }

  const dica =
    modo.tipo === "tudo"
      ? "Buscar notas, digitar # para tags, ou criar uma nota nova…"
      : modo.tipo === "ligar"
        ? "Nome da nota para ligar…"
        : modo.tipo === "mover"
          ? "Nome da pasta…"
          : "Nome da nota…";

  let grupoAnterior = "";
  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}>
      <div className="paleta" role="dialog" aria-modal="true" aria-label={CABECAS[modo.tipo] || "Paleta de comandos"}>
        {CABECAS[modo.tipo] && <div className="paleta__cabeca">{CABECAS[modo.tipo]}</div>}
        <input
          ref={campo}
          className="paleta__campo"
          value={texto}
          placeholder={dica}
          onChange={(e) => {
            setTexto(e.target.value);
            setErro(null);
          }}
          onKeyDown={teclas}
          role="combobox"
          aria-expanded="true"
          aria-controls="paleta-opcoes"
          aria-activedescendant={opcoes[ativa] ? `opcao-${ativa}` : undefined}
          maxLength={200}
          spellCheck={false}
          autoComplete="off"
        />
        {erro && (
          <div className="faixa faixa--erro" role="alert">
            {erro}
          </div>
        )}
        <div className="paleta__lista" id="paleta-opcoes" role="listbox" ref={listaRef}>
          {opcoes.length === 0 && (
            <div className="paleta__vazio">
              {buscando
                ? "Buscando…"
                : modo.tipo === "renomear"
                  ? "Digite o nome."
                  : texto
                    ? "Nada encontrado."
                    : "Nenhuma nota ainda."}
            </div>
          )}
          {opcoes.map((o, i) => {
            const cabeca = o.grupo && o.grupo !== grupoAnterior ? o.grupo : null;
            grupoAnterior = o.grupo;
            return (
              <div key={o.id}>
                {cabeca && <div className="paleta__grupo">{cabeca}</div>}
                <button
                  id={`opcao-${i}`}
                  data-indice={i}
                  role="option"
                  aria-selected={i === ativa}
                  className={`opcao${i === ativa ? " opcao--ativa" : ""}`}
                  onMouseMove={() => setAtiva(i)}
                  onClick={() => void executar(o)}
                  disabled={ocupado}
                >
                  <span className="opcao__icone">{o.icone}</span>
                  <span className="opcao__corpo">
                    <span className="opcao__rotulo">{o.rotulo}</span>
                    {o.detalhe && <span className="opcao__detalhe">{o.detalhe}</span>}
                  </span>
                  {o.atalho && <span className="opcao__atalho">{o.atalho}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="paleta__rodape" aria-hidden="true">
          <span>↑↓ escolher</span>
          <span>↵ abrir</span>
          <span>esc fechar</span>
          {buscando && <span>buscando…</span>}
        </div>
      </div>
    </div>
  );
}

function icone(diario: boolean) {
  return diario ? <Icone.Hoje /> : <Icone.Nota />;
}

function Trecho({ trecho }: { trecho: string }) {
  return (
    <>
      {partesDoTrecho(trecho.replace(/\s+/g, " ")).map((p, i) => (p.destaque ? <mark key={i}>{p.texto}</mark> : <span key={i}>{p.texto}</span>))}
    </>
  );
}
