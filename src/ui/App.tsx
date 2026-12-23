"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ErroApi, type Lista, type Nota } from "./api";
import { ProvedorDeAvisos, useAvisos } from "./Avisos";
import { EditorDeNota, type ComandosDaNota } from "./EditorDeNota";
import { Icone } from "./icones";
import { Lateral, type Vista } from "./Lateral";
import { Paleta, type Acao, type ModoPaleta } from "./Paleta";
import { Atalhos, Biblioteca, BoasVindas, Inicio, ListaDeNotas } from "./Telas";
import { Organizador } from "./Organizador";
import { Ligar } from "./Ligar";
import { Perguntar, type AberturaDaPergunta } from "./Perguntar";
import { Rede } from "./Rede";
import { TelaDeReunioes } from "./reunioes/Reunioes";
import { ehUuid } from "@/reunioes/util";
import { dataPorExtenso, resolverTitulo, teclaAlt, teclaCmd, tituloDoCaminho } from "./util";
import type { EventoDoDisco } from "@/core/observador";
import { baixarBiblioteca, enviarPendencias, type ProgressoCopia } from "./copia-iphone";
import { donoDoAparelho, lerProgresso } from "./dispositivo";
import { avisarServiceWorker, prepararConta, vigiarOutrasAbas } from "./conta-do-aparelho";

export function App() {
  return (
    <ProvedorDeAvisos>
      <Conteudo />
    </ProvedorDeAvisos>
  );
}

function vistaDaUrl(): Vista {
  if (typeof window === "undefined") return { tipo: "inicio" };
  const p = new URLSearchParams(window.location.search);
  const nota = p.get("nota");
  if (nota) return { tipo: "nota", caminho: nota };
  const tag = p.get("tag");
  if (tag) return { tipo: "tag", tag };
  const pasta = p.get("pasta");
  if (pasta) return { tipo: "pasta", pasta };
  const ver = p.get("ver");
  if (ver === "todas" || ver === "diario") return { tipo: "lista", filtro: ver };
  if (ver === "rede") return { tipo: ver };
  const reuniao = p.get("reuniao");
  if (ver === "reunioes") return { tipo: ver, ...(ehUuid(reuniao) ? { reuniao: reuniao.toLowerCase() } : {}) };
  return { tipo: "inicio" };
}

function urlDaVista(v: Vista): string {
  switch (v.tipo) {
    case "nota":
      return `/?nota=${encodeURIComponent(v.caminho)}`;
    case "tag":
      return `/?tag=${encodeURIComponent(v.tag)}`;
    case "pasta":
      return `/?pasta=${encodeURIComponent(v.pasta)}`;
    case "lista":
      return `/?ver=${v.filtro}`;
    case "rede":
      return `/?ver=${v.tipo}`;
    case "reunioes":
      return `/?ver=reunioes${v.reuniao ? `&reuniao=${encodeURIComponent(v.reuniao)}` : ""}`;
    default:
      return "/";
  }
}

function Conteudo() {
  const { avisar } = useAvisos();
  const [lista, setLista] = useState<Lista | null>(null);
  const [erroLista, setErroLista] = useState<ErroApi | null>(null);
  const [saude, setSaude] = useState<{
    modo: "local" | "online";
    pasta: string;
    arquivoDoIndice: string;
    supabaseUrl?: string;
    chavePublica?: string;
    perguntar?: boolean;
    ia?: boolean;
    iaServico?: string;
  } | null>(null);
  const [online, setOnline] = useState(true);
  const [vista, setVista] = useState<Vista>({ tipo: "inicio" });
  const [paleta, setPaleta] = useState<ModoPaleta | null>(null);
  const [dialogo, setDialogo] = useState<"biblioteca" | "atalhos" | "organizar" | "ligar" | null>(null);
  const [conectado, setConectado] = useState(true);
  const [evento, setEvento] = useState<(EventoDoDisco & { n: number }) | null>(null);
  const [lateralVisivel, setLateralVisivel] = useState(true);
  const [gaveta, setGaveta] = useState(false);
  const comandos = useRef<ComandosDaNota | null>(null);
  const ultimaNota = useRef<string | null>(null);
  const [rodadaDaRede, setRodadaDaRede] = useState(0);
  const [copia, setCopia] = useState<ProgressoCopia | null>(null);
  const [noSafariDoIphone, setNoSafariDoIphone] = useState(false);
  const [versaoNova, setVersaoNova] = useState<string | null>(null);
  const [perguntar, setPerguntar] = useState<AberturaDaPergunta | null>(null);
  const [destaque, setDestaque] = useState<{ caminho: string; texto: string; n: number } | null>(null);
  const contador = useRef(0);

  const recarregar = useCallback(async () => {
    try {
      const l = await api.lista();
      setLista(l);
      setErroLista(null);
      setConectado(true);
    } catch (e) {
      if (e instanceof ErroApi) {
        if (e.semConexao) setConectado(false);
        setErroLista((atual) => atual ?? e);
      }
    }
  }, []);

  // Primeira carga, tema e navegação pelo histórico do navegador.
  useEffect(() => {
    setVista(vistaDaUrl());
    void recarregar();
    api
      .saude()
      .then((s) => {
        // A cópia do aparelho só abre depois de saber de quem é a sessão.
        void prepararConta({ modo: s.modo ?? "local", supabaseUrl: s.supabaseUrl, chavePublica: s.chavePublica });
        setSaude({
          modo: s.modo ?? "local",
          pasta: s.pasta,
          arquivoDoIndice: s.arquivoDoIndice,
          supabaseUrl: s.supabaseUrl,
          chavePublica: s.chavePublica,
          perguntar: s.perguntar === true,
          ia: s.ia === true,
          iaServico: typeof s.iaServico === "string" ? s.iaServico : undefined,
        });
      })
      .catch(() => void prepararConta(null));
    const pararDeVigiar = vigiarOutrasAbas();
    const voltar = () => setVista(vistaDaUrl());
    const mudouRede = () => setOnline(navigator.onLine);
    mudouRede();
    window.addEventListener("popstate", voltar);
    window.addEventListener("online", mudouRede);
    window.addEventListener("offline", mudouRede);
    return () => {
      pararDeVigiar();
      window.removeEventListener("popstate", voltar);
      window.removeEventListener("online", mudouRede);
      window.removeEventListener("offline", mudouRede);
    };
  }, [recarregar]);

  // Modo online: guarda o app e as notas abertas para funcionar sem internet.
  useEffect(() => {
    if (saude?.modo !== "online" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").then((r) => r.update()).catch(() => {
      /* navegador sem suporte ou em aba privada: segue sem cópia offline */
    });
    // Um service worker novo assumiu: diz de novo de quem é a sessão.
    const novoSw = () => {
      const dono = donoDoAparelho();
      if (dono) avisarServiceWorker(dono);
    };
    navigator.serviceWorker.addEventListener("controllerchange", novoSw);
    return () => navigator.serviceWorker.removeEventListener("controllerchange", novoSw);
  }, [saude?.modo]);

  // iPhone: a biblioteca mora no aparelho. Abre sem internet e o que foi escrito sobe depois.
  useEffect(() => {
    const iphone = /iPhone|iPad/.test(navigator.userAgent);
    const instalado =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setNoSafariDoIphone(iphone && !instalado);
  }, []);

  useEffect(() => {
    if (saude?.modo !== "online") return;
    let vivo = true;
    const avisar = (p: ProgressoCopia) => {
      if (vivo) setCopia(p);
    };
    void lerProgresso().then((p) => {
      if (vivo && p) setCopia(p);
    });
    const sincronizar = () => {
      void enviarPendencias().finally(() => {
        if (vivo) void baixarBiblioteca(avisar);
      });
    };
    sincronizar();
    window.addEventListener("online", sincronizar);
    return () => {
      vivo = false;
      window.removeEventListener("online", sincronizar);
    };
  }, [saude?.modo]);

  useEffect(() => {
    if (saude?.modo !== "online") return;
    let vivo = true;
    fetch("/api/versao", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { novidade?: boolean; versao?: string }) => {
        if (vivo && d.novidade && d.versao) setVersaoNova(d.versao);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [saude?.modo]);

  // Modo online: avisos em tempo real do Supabase (outra aba, o celular ou o agente mexeram numa nota).
  useEffect(() => {
    if (saude?.modo !== "online" || !saude.supabaseUrl || !saude.chavePublica) return;
    let desligar = () => {};
    let lista: ReturnType<typeof setTimeout> | null = null;
    const avisarLista = () => {
      if (lista) clearTimeout(lista);
      lista = setTimeout(() => void recarregar(), 150);
    };
    void (async () => {
      const { supabaseNoNavegador } = await import("./supabase-navegador");
      const sb = supabaseNoNavegador(saude.supabaseUrl!, saude.chavePublica!);
      const { data } = await sb.auth.getSession();
      const sessao = data.session;
      if (!sessao) return;
      sb.realtime.setAuth(sessao.access_token);
      type Linha = { caminho?: string; hash?: string; na_lixeira_em?: string | null };
      const canal = sb
        .channel(`ipd-notes-${sessao.user.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "ipd_notes_notas", filter: `dono=eq.${sessao.user.id}` }, (p) => {
          const novo = p.new as Linha;
          const velho = p.old as Linha;
          if (p.eventType === "DELETE" || novo?.na_lixeira_em) {
            if (velho?.caminho) setEvento({ tipo: "removida", caminho: velho.caminho, n: ++contador.current });
          } else {
            if (velho?.caminho && novo?.caminho && velho.caminho !== novo.caminho) {
              setEvento({ tipo: "removida", caminho: velho.caminho, n: ++contador.current });
            }
            if (novo?.caminho && novo.hash) setEvento({ tipo: "alterada", caminho: novo.caminho, hash: novo.hash, n: ++contador.current });
          }
          avisarLista();
        })
        .subscribe((status) => {
          setConectado(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") void recarregar();
        });
      const renovar = sb.auth.onAuthStateChange((_e, s) => {
        if (s?.access_token) sb.realtime.setAuth(s.access_token);
      });
      desligar = () => {
        void sb.removeChannel(canal);
        renovar.data.subscription.unsubscribe();
      };
    })();
    return () => {
      if (lista) clearTimeout(lista);
      desligar();
    };
  }, [saude, recarregar]);

  // Modo local: eventos do disco. Sem EventSource (ou se cair), consulta de tempos em tempos.
  useEffect(() => {
    if (saude?.modo !== "local") return;
    if (typeof EventSource === "undefined") {
      const t = setInterval(() => void recarregar(), 5000);
      return () => clearInterval(t);
    }
    let fonte: EventSource | null = null;
    let parado = false;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const conectar = () => {
      fonte = new EventSource("/api/eventos");
      fonte.onopen = () => {
        setConectado(true);
        void recarregar();
      };
      fonte.onmessage = (m) => {
        try {
          const e = JSON.parse(m.data) as EventoDoDisco;
          if (e.tipo === "lista") void recarregar();
          else setEvento({ ...e, n: ++contador.current });
        } catch {
          /* evento inválido */
        }
      };
      fonte.onerror = () => {
        setConectado(false);
        fonte?.close();
        if (!parado) espera = setTimeout(conectar, 2500);
      };
    };
    conectar();
    return () => {
      parado = true;
      if (espera) clearTimeout(espera);
      fonte?.close();
    };
  }, [recarregar, saude?.modo]);

  const ir = useCallback((v: Vista, substituir = false) => {
    const url = urlDaVista(v);
    if (url !== window.location.pathname + window.location.search) {
      if (substituir) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }
    setVista(v);
    setGaveta(false);
  }, []);

  const abrir = useCallback((caminho: string) => ir(caminho ? { tipo: "nota", caminho } : { tipo: "inicio" }), [ir]);
  // Reuniões só existem no modo online (áudio e transcrição ficam na nuvem).
  const telaDeReunioes: React.ReactNode = saude?.modo === "online" ? <TelaDeReunioes abrirNota={abrir} foco={vista.tipo === "reunioes" ? vista.reuniao : undefined} /> : null;

  const erroEmAviso = useCallback(
    (titulo: string) => (e: unknown) => {
      avisar({ tom: "erro", titulo, texto: e instanceof Error ? e.message : undefined });
    },
    [avisar],
  );

  const criar = useCallback(
    async (titulo: string, pasta?: string, corpo?: string) => {
      const nota = await api.criar({ titulo, pasta, corpo });
      await recarregar();
      ir({ tipo: "nota", caminho: nota.caminho });
      return nota;
    },
    [ir, recarregar],
  );

  const aoSalvarFala = useCallback(
    (caminho: string, pasta: string, reconhecida: boolean, cortada?: boolean) => {
      void recarregar();
      ir({ tipo: "nota", caminho });
      avisar(
        cortada
          ? {
              tom: "erro",
              titulo: "A tela bloqueou no meio",
              texto: "Guardei só o que deu até a tela apagar. O resto não entrou.",
            }
          : {
              tom: "ok",
              titulo: reconhecida ? `Nota em ${pasta}` : "Nota na Caixa de entrada",
              texto: reconhecida ? "O áudio não ficou salvo. Só o texto." : "Não reconheci o projeto nessa fala.",
            },
      );
    },
    [avisar, ir, recarregar],
  );

  const hoje = useCallback(() => {
    api
      .diario()
      .then((n) => {
        void recarregar();
        ir({ tipo: "nota", caminho: n.caminho });
      })
      .catch(erroEmAviso("Não deu para abrir a nota de hoje"));
  }, [ir, recarregar, erroEmAviso]);

  const abrirTitulo = useCallback(
    (titulo: string, pastaDeOrigem: string) => {
      const alvo = lista ? resolverTitulo(lista.notas, titulo, pastaDeOrigem) : null;
      if (alvo) return ir({ tipo: "nota", caminho: alvo.caminho });
      criar(titulo)
        .then(() => avisar({ tom: "ok", titulo: `Nota “${titulo}” criada` }))
        .catch(erroEmAviso(`Não deu para criar “${titulo}”`));
    },
    [lista, ir, criar, avisar, erroEmAviso],
  );

  const renomear = useCallback(
    async (caminho: string, titulo: string) => {
      const r = await api.renomear(caminho, titulo);
      ir({ tipo: "nota", caminho: r.nota.caminho }, true);
      void recarregar();
      avisar({
        tom: "ok",
        titulo: "Nota renomeada",
        texto: r.notasAtualizadas ? `Links atualizados em ${r.notasAtualizadas} ${r.notasAtualizadas === 1 ? "nota" : "notas"}.` : undefined,
      });
    },
    [ir, recarregar, avisar],
  );

  const mover = useCallback(
    async (caminho: string, pasta: string) => {
      const n = await api.mover(caminho, pasta);
      ir({ tipo: "nota", caminho: n.caminho }, true);
      void recarregar();
      avisar({ tom: "ok", titulo: "Nota movida", texto: `Agora em ${n.pasta || "raiz da biblioteca"}. Os links continuam funcionando.` });
    },
    [ir, recarregar, avisar],
  );

  const lixeira = useCallback(
    async (caminho: string) => {
      try {
        const r = await api.lixeira(caminho);
        ir({ tipo: "inicio" }, true);
        void recarregar();
        avisar({ tom: "ok", titulo: `“${tituloDoCaminho(caminho)}” foi para a lixeira`, texto: `O arquivo está em ${r.lixeira}.` });
      } catch (e) {
        erroEmAviso("Não deu para mover para a lixeira")(e);
      }
    },
    [ir, recarregar, avisar, erroEmAviso],
  );

  const alternarTema = useCallback(() => {
    const atual = document.documentElement.dataset.tema === "papel" ? "papel" : "escuro";
    const novo = atual === "papel" ? "escuro" : "papel";
    document.documentElement.dataset.tema = novo;
    try {
      localStorage.setItem("ipd-notes-tema", novo);
    } catch {
      /* navegador sem armazenamento: vale só nesta aba */
    }
  }, []);

  const pastaAtual = vista.tipo === "pasta" ? vista.pasta : comandos.current && vista.tipo === "nota" && !comandos.current.diario ? comandos.current.pasta : "";
  const novaNota = useCallback(() => setPaleta({ tipo: "nova", pasta: pastaAtual }), [pastaAtual]);

  const pedir = useCallback(
    (tipo: "ligar" | "mover" | "renomear") => {
      const c = comandos.current;
      if (!c || vista.tipo !== "nota") {
        avisar({ tom: "erro", titulo: "Abra uma nota primeiro" });
        return;
      }
      if (tipo === "ligar") setPaleta({ tipo: "ligar" });
      if (tipo === "mover") setPaleta({ tipo: "mover", caminho: c.caminho, pastaAtual: c.pasta });
      if (tipo === "renomear") {
        if (c.diario) avisar({ tom: "erro", titulo: "Notas do diário têm o nome da data" });
        else setPaleta({ tipo: "renomear", caminho: c.caminho, titulo: c.titulo });
      }
    },
    [vista.tipo, avisar],
  );

  // Perguntar às notas: pela nota começa em "Esta nota"; pelo resto, em "Minhas notas" (ou na pasta aberta).
  const comPerguntar = saude?.perguntar === true;
  const abrirPerguntar = useCallback(
    (origem: "nota" | "geral", retomar = false) => {
      const c = comandos.current;
      const naNota = vista.tipo === "nota" && c?.caminho === vista.caminho ? c : null;
      const pasta = vista.tipo === "pasta" ? vista.pasta : naNota && !naNota.diario && naNota.pasta ? naNota.pasta : undefined;
      const inicial: AberturaDaPergunta["inicial"] = origem === "nota" && naNota ? "nota" : vista.tipo === "pasta" ? "pasta" : "todas";
      setGaveta(false);
      setPerguntar({ inicial, caminho: naNota?.caminho, tituloDaNota: naNota?.titulo, pasta, retomar, n: ++contador.current });
    },
    [vista],
  );

  const alt = teclaAlt();
  const cmd = teclaCmd();
  const acoes = useMemo<Acao[]>(
    () => [
      { id: "a:nova", rotulo: "Nova nota", icone: <Icone.Mais />, atalho: `${alt}N`, fazer: () => setTimeout(novaNota, 0) },
      { id: "a:hoje", rotulo: "Nota de hoje", icone: <Icone.Hoje />, atalho: `${alt}D`, fazer: hoje },
      ...(vista.tipo === "nota"
        ? [
            { id: "a:ligar", rotulo: "Ligar a outra nota", icone: <Icone.Link />, atalho: `${alt}L`, fazer: () => setTimeout(() => pedir("ligar"), 0) },
            { id: "a:renomear", rotulo: "Renomear esta nota", icone: <Icone.Renomear />, atalho: `${alt}R`, fazer: () => setTimeout(() => pedir("renomear"), 0) },
            { id: "a:mover", rotulo: "Mover esta nota", icone: <Icone.Mover />, atalho: `${alt}M`, fazer: () => setTimeout(() => pedir("mover"), 0) },
            { id: "a:fixar", rotulo: "Fixar ou desafixar", icone: <Icone.Fixar />, atalho: `${alt}P`, fazer: () => comandos.current?.alternarFixada() },
            { id: "a:modo", rotulo: "Modo texto (Markdown) ou visual", icone: <Icone.Markdown />, atalho: `${alt}E`, fazer: () => comandos.current?.alternarModo() },
          ]
        : []),
      ...(comPerguntar
        ? [
            { id: "a:perguntar", rotulo: "Perguntar às notas", icone: <Icone.Pergunta />, atalho: `${alt}J`, fazer: () => setTimeout(() => abrirPerguntar("nota"), 0) },
            { id: "a:retomar", rotulo: "Onde paramos? (retomar um assunto)", icone: <Icone.Pergunta />, fazer: () => setTimeout(() => abrirPerguntar("nota", true), 0) },
          ]
        : []),
      { id: "a:todas", rotulo: "Ver todas as notas", icone: <Icone.Nota />, fazer: () => ir({ tipo: "lista", filtro: "todas" }) },
      { id: "a:exportar", rotulo: "Exportar tudo (.zip)", icone: <Icone.Exportar />, fazer: () => void (window.location.href = "/api/exportar") },
      { id: "a:rede", rotulo: "Ver a rede de notas", icone: <Icone.Rede />, fazer: () => ir({ tipo: "rede" }) },
      { id: "a:ligar", rotulo: "Ligar notas com IA (achar o que fala da mesma coisa)", icone: <Icone.Link />, fazer: () => setDialogo("ligar") },
      { id: "a:organizar", rotulo: "Organizar com IA (sugerir pastas e tags)", icone: <Icone.Organizar />, fazer: () => setDialogo("organizar") },
      { id: "a:biblioteca", rotulo: "Importar pasta, refazer índice, onde ficam as notas", icone: <Icone.Biblioteca />, fazer: () => setDialogo("biblioteca") },
      { id: "a:tema", rotulo: "Alternar tema claro ou escuro", icone: <Icone.Tema />, fazer: alternarTema },
      { id: "a:atalhos", rotulo: "Atalhos de teclado", icone: <Icone.Teclado />, atalho: `${alt}/`, fazer: () => setDialogo("atalhos") },
    ],
    [alt, novaNota, hoje, vista.tipo, pedir, ir, alternarTema, comPerguntar, abrirPerguntar],
  );

  // Atalhos globais (teclado primeiro).
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialogo(null);
        setPaleta((p) => (p ? null : { tipo: "tudo" }));
        return;
      }
      if (mod && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void comandos.current?.salvarAgora().then(() => avisar({ tom: "ok", titulo: "Salvo" }));
        return;
      }
      if (paleta || dialogo) return;
      if (e.altKey && !mod) {
        const acoesPorTecla: Record<string, () => void> = {
          KeyN: novaNota,
          KeyD: hoje,
          KeyL: () => pedir("ligar"),
          KeyR: () => pedir("renomear"),
          KeyM: () => pedir("mover"),
          KeyP: () => void comandos.current?.alternarFixada(),
          KeyE: () => comandos.current?.alternarModo(),
          KeyB: () => setLateralVisivel((v) => !v),
          ...(comPerguntar ? { KeyJ: () => abrirPerguntar("nota") } : {}),
          Slash: () => setDialogo("atalhos"),
        };
        const fazer = acoesPorTecla[e.code];
        if (fazer) {
          e.preventDefault();
          fazer();
        }
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [paleta, dialogo, novaNota, hoje, pedir, avisar, comPerguntar, abrirPerguntar]);

  const aoCarregarNota = useCallback((n: Nota) => {
    ultimaNota.current = n.caminho;
    document.title = `${n.diario ? dataPorExtenso(n.titulo) : n.titulo} · ipd-notes`;
  }, []);

  useEffect(() => {
    if (vista.tipo !== "nota") document.title = "ipd-notes";
  }, [vista]);

  const barraTopo = (acoesDaNota: React.ReactNode, caminho?: string) => (
    <header className="barra-topo">
      <button
        className="botao-icone"
        aria-label={`Barra lateral (${alt}B)`}
        title={`Barra lateral (${alt}B)`}
        onClick={() => {
          if (window.matchMedia("(max-width: 760px)").matches) setGaveta(true);
          else setLateralVisivel((v) => !v);
        }}
      >
        <Icone.Menu />
      </button>
      {caminho && (
        <span className="barra-topo__caminho" title={caminho}>
          {caminho.replace(/\.md$/, "").split("/").join(" / ")}
        </span>
      )}
      <span className="barra-topo__espaco" />
      {acoesDaNota}
      {comPerguntar && (
        <button
          className="botao-icone"
          aria-label={`Perguntar às notas (${alt}J)`}
          title={`Perguntar às notas (${alt}J)`}
          aria-pressed={perguntar !== null}
          onClick={() => (perguntar ? setPerguntar(null) : abrirPerguntar("nota"))}
        >
          <Icone.Pergunta />
        </button>
      )}
      <button className="botao-icone" aria-label={`Buscar (${cmd}K)`} title={`Buscar (${cmd}K)`} onClick={() => setPaleta({ tipo: "tudo" })}>
        <Icone.Busca />
      </button>
    </header>
  );

  let principal: React.ReactNode;
  if (!lista && erroLista) {
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem">
          <div className="estado" role="alert">
            <h1 className="estado__titulo">Não consegui abrir suas notas</h1>
            <p className="estado__texto">{erroLista.message}</p>
            <p className="estado__texto">
              Se você fechou o terminal, abra de novo e rode <code>npm run local</code> na pasta do ipd-notes.
            </p>
            <div className="estado__acoes">
              <button
                className="botao"
                onClick={() => {
                  setErroLista(null);
                  void recarregar();
                }}
              >
                Tentar de novo
              </button>
            </div>
          </div>
        </div>
      </>
    );
  } else if (!lista) {
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem" aria-busy="true">
          <div className="estado">
            <div className="girando" aria-hidden="true" />
            <p className="estado__texto">Abrindo suas notas…</p>
          </div>
        </div>
      </>
    );
  } else if (vista.tipo === "nota") {
    principal = (
      <EditorDeNota
        key={vista.caminho}
        ref={comandos}
        caminho={vista.caminho}
        lista={lista}
        evento={evento}
        abrirTitulo={abrirTitulo}
        abrirCaminho={abrir}
        renomear={renomear}
        aoCarregar={aoCarregarNota}
        barraTopo={(a) => barraTopo(a, vista.caminho)}
        pedirMover={() => pedir("mover")}
        pedirLigar={() => pedir("ligar")}
        lixeira={lixeira}
        comMicrofone={saude?.modo === "online"}
        destacar={destaque && destaque.caminho === vista.caminho ? destaque : null}
      />
    );
  } else if (lista.notas.length === 0 && vista.tipo === "inicio") {
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem">
          <BoasVindas
            pasta={saude?.pasta ?? ""}
            online={saude?.modo === "online"}
            novaNota={novaNota}
            hoje={hoje}
            importar={() => setDialogo("biblioteca")}
            aoSalvarFala={aoSalvarFala}
          />
        </div>
      </>
    );
  } else if (vista.tipo === "inicio") {
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem">
          <Inicio
            lista={lista}
            abrir={abrir}
            hoje={hoje}
            novaNota={novaNota}
            verTodas={() => ir({ tipo: "lista", filtro: "todas" })}
            criarComTitulo={(t) => void criar(t).catch(erroEmAviso(`Não deu para criar “${t}”`))}
            online={saude?.modo === "online"}
            aoSalvarFala={aoSalvarFala}
            atalhos={[
              ...(saude?.modo === "online" && telaDeReunioes !== null
                ? [{ rotulo: "Reuniões", apoio: "Mande o anotador ou grave; vira nota", icone: <Icone.Microfone />, fazer: () => ir({ tipo: "reunioes" }) }]
                : []),
              ...(comPerguntar
                ? [{ rotulo: "Perguntar às notas", apoio: "Resposta com a fonte de cada frase", icone: <Icone.Pergunta />, fazer: () => abrirPerguntar("geral") }]
                : []),
              { rotulo: "Rede", apoio: "Veja como as notas se ligam", icone: <Icone.Rede />, fazer: () => ir({ tipo: "rede" }) },
              { rotulo: "Ligar com IA", apoio: "Acha notas do mesmo cliente ou projeto", icone: <Icone.Link />, fazer: () => setDialogo("ligar") },
              { rotulo: "Importar", apoio: "Notion, Craft, Obsidian ou pasta", icone: <Icone.Importar />, fazer: () => setDialogo("biblioteca") },
              { rotulo: "Organizar com IA", apoio: "Sugere pastas e tags; você aprova", icone: <Icone.Organizar />, fazer: () => setDialogo("organizar") },
            ]}
          />
        </div>
      </>
    );
  } else if (vista.tipo === "rede") {
    principal = (
      <>
        {barraTopo(null)}
        <Rede
          key={`rede-${rodadaDaRede}`}
          lista={lista}
          atual={ultimaNota.current}
          abrir={abrir}
          criar={(t) => void criar(t).catch(erroEmAviso(`Não deu para criar “${t}”`))}
          ligarComIa={() => setDialogo("ligar")}
        />
      </>
    );
  } else if (vista.tipo === "reunioes") {
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem">{telaDeReunioes}</div>
      </>
    );
  } else {
    const filtro =
      vista.tipo === "tag"
        ? { titulo: `#${vista.tag}`, rotulo: "Tag", notas: lista.notas.filter((n) => n.tags.includes(vista.tag)) }
        : vista.tipo === "pasta"
          ? { titulo: vista.pasta.split("/").pop() ?? vista.pasta, rotulo: "Pasta", notas: lista.notas.filter((n) => n.pasta === vista.pasta || n.pasta.startsWith(`${vista.pasta}/`)) }
          : vista.tipo === "lista" && vista.filtro === "diario"
            ? { titulo: "Diário", rotulo: "Uma nota por dia", notas: lista.notas.filter((n) => n.diario).sort((a, b) => b.titulo.localeCompare(a.titulo)) }
            : { titulo: "Todas as notas", rotulo: "Biblioteca", notas: lista.notas };
    const quantas = `${filtro.notas.length} ${filtro.notas.length === 1 ? "nota" : "notas"}`;
    // Pasta: caminho clicável e subpastas. Tag: outras tags que aparecem nas mesmas notas.
    const pastaDaVista = vista.tipo === "pasta" ? vista.pasta : null;
    const partes = pastaDaVista ? pastaDaVista.split("/") : [];
    const migalhas = partes.slice(0, -1).map((nome, i) => ({ rotulo: nome, fazer: () => ir({ tipo: "pasta", pasta: partes.slice(0, i + 1).join("/") }) }));
    const subpastas = pastaDaVista
      ? lista.pastas
          .filter((p) => p.startsWith(`${pastaDaVista}/`) && !p.slice(pastaDaVista.length + 1).includes("/"))
          .map((p) => ({ rotulo: p.split("/").pop() ?? p, icone: <Icone.Pasta tamanho={13} />, conta: lista.notas.filter((n) => n.pasta === p || n.pasta.startsWith(`${p}/`)).length, fazer: () => ir({ tipo: "pasta", pasta: p }) }))
      : [];
    const tagsVizinhas = new Map<string, number>();
    if (vista.tipo === "tag") for (const n of filtro.notas) for (const t of n.tags) if (t !== vista.tag) tagsVizinhas.set(t, (tagsVizinhas.get(t) ?? 0) + 1);
    const relacionadas = [...tagsVizinhas.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"))
      .slice(0, 12)
      .map(([t]) => ({ rotulo: `#${t}`, fazer: () => ir({ tipo: "tag", tag: t }) }));
    principal = (
      <>
        {barraTopo(null)}
        <div className="rolagem">
          <ListaDeNotas
            key={JSON.stringify(vista)}
            titulo={filtro.titulo}
            rotulo={`${filtro.rotulo} · ${quantas}`}
            notas={filtro.notas}
            abrir={abrir}
            abrirTag={(t) => ir({ tipo: "tag", tag: t })}
            migalhas={migalhas}
            atalhos={pastaDaVista ? subpastas : relacionadas}
            rotuloDosAtalhos={pastaDaVista ? undefined : relacionadas.length ? "Aparece junto com" : undefined}
            semPasta={pastaDaVista ?? undefined}
            acao={pastaDaVista ? { rotulo: "Nova nota aqui", icone: <Icone.Mais />, fazer: () => setPaleta({ tipo: "nova", pasta: pastaDaVista }) } : undefined}
            vazio={
              <div className="estado__acoes">
                <p className="mencoes__vazio">Nada por aqui ainda.</p>
                {vista.tipo === "lista" && vista.filtro === "diario" ? (
                  <button className="botao" onClick={hoje}>
                    Começar a nota de hoje
                  </button>
                ) : (
                  <button className="botao" onClick={novaNota}>
                    Nova nota
                  </button>
                )}
              </div>
            }
          />
        </div>
      </>
    );
  }

  return (
    <div className={`app${lateralVisivel ? "" : " app--sem-lateral"}${gaveta ? " app--gaveta" : ""}${perguntar ? " app--perguntando" : ""}`}>
      <Lateral
        modo={saude?.modo}
        comReunioes={telaDeReunioes !== null}
        lista={lista}
        vista={vista}
        conectado={conectado}
        copia={copia}
        ir={ir}
        abrirPaleta={() => setPaleta({ tipo: "tudo" })}
        perguntar={comPerguntar ? () => abrirPerguntar("geral") : undefined}
        novaNota={novaNota}
        hoje={hoje}
        abrirBiblioteca={() => setDialogo("biblioteca")}
        alternarTema={alternarTema}
      />
      {gaveta && <div className="gaveta-veu" onClick={() => setGaveta(false)} aria-hidden="true" />}
      {vista.tipo !== "nota" && (
        <button type="button" className="fab-nova" onClick={novaNota} aria-label="Nova nota">
          <Icone.Mais tamanho={22} />
          <span>Nova nota</span>
        </button>
      )}
      <main className="principal">
        {saude?.modo === "online" && online && noSafariDoIphone && (
          <div className="faixa" role="status">
            Para o caderno abrir sem internet, no Safari toque em compartilhar e em Adicionar à Tela de Início. O ícone Notas é o app.
          </div>
        )}
        {versaoNova && (
          <div className="faixa faixa--aviso" role="status">
            Versão {versaoNova} disponível. Peça ao seu agente: atualize o IPD Notes.
          </div>
        )}
        {saude?.modo === "online" && !online && (
          <div className="faixa faixa--aviso" role="status">
            Sem internet. A biblioteca deste iPhone continua aqui. O que você escrever fica no aparelho e sobe sozinho quando a rede voltar.
          </div>
        )}
        <div className="vista" key={vista.tipo === "nota" ? "nota" : JSON.stringify(vista)}>
          {principal}
        </div>
      </main>

      {perguntar && (
        <Perguntar
          abertura={perguntar}
          evento={evento}
          iaNoServidor={saude?.ia === true}
          iaServico={saude?.iaServico}
          aoFechar={() => setPerguntar(null)}
          abrirFonte={(t) => {
            ir({ tipo: "nota", caminho: t.caminho });
            setDestaque({ caminho: t.caminho, texto: t.texto, n: ++contador.current });
          }}
        />
      )}
      {paleta && lista && (
        <Paleta
          modo={paleta}
          lista={lista}
          acoes={acoes}
          aoFechar={() => setPaleta(null)}
          abrir={abrir}
          criar={criar}
          ligar={(t) => comandos.current?.inserirLink(t)}
          mover={mover}
          renomear={renomear}
        />
      )}
      {dialogo === "biblioteca" && (
        <Biblioteca
          modo={saude?.modo ?? "local"}
          pasta={saude?.pasta ?? ""}
          arquivoDoIndice={saude?.arquivoDoIndice ?? ""}
          aoOrganizar={() => setDialogo("organizar")}
          aoFechar={() => setDialogo(null)}
          aoImportar={(p) => {
            void recarregar();
            setDialogo(null);
            ir({ tipo: "pasta", pasta: p });
          }}
        />
      )}
      {dialogo === "atalhos" && <Atalhos aoFechar={() => setDialogo(null)} />}
      {dialogo === "ligar" && (
        <Ligar
          aoFechar={() => {
            setDialogo(null);
            setRodadaDaRede((n) => n + 1);
          }}
          aoAplicar={() => void recarregar()}
        />
      )}
      {dialogo === "organizar" && lista && (
        <Organizador
          total={lista.notas.filter((n) => !n.diario).length}
          totalSoltas={lista.notas.filter((n) => !n.diario && (n.pasta === "" || n.pasta === "importadas" || n.pasta.startsWith("importadas/"))).length}
          aoFechar={() => setDialogo(null)}
          aoAplicar={() => void recarregar()}
        />
      )}
    </div>
  );
}
