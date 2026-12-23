"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { api, ErroApi, type Lista, type Nota, type VersaoDoDisco } from "./api";
import { useAvisos } from "./Avisos";
import { TelaDeConflito } from "./Conflito";
import { Icone } from "./icones";
import { Microfone } from "./Microfone";
import { Sumario } from "./Sumario";
import { Visual, type ApiVisual } from "./Visual";
import { PlayerDaReuniao } from "./reunioes/PlayerDaReuniao";
import { dataPorExtenso, quando, teclaAlt, teclaCmd } from "./util";
import { blocoParecido } from "./destaque";
import { idaEVoltaSegura, markdownParaDocumento, documentoParaMarkdown } from "@/editor/markdown";
import type { EventoDoDisco } from "@/core/observador";

export type ComandosDaNota = {
  caminho: string;
  titulo: string;
  pasta: string;
  diario: boolean;
  fixada: boolean;
  alternarFixada: () => Promise<void>;
  alternarModo: () => void;
  inserirLink: (titulo: string) => void;
  salvarAgora: () => Promise<void>;
};

type Props = {
  caminho: string;
  lista: Lista;
  evento: (EventoDoDisco & { n: number }) | null;
  abrirTitulo: (titulo: string, pastaDeOrigem: string) => void;
  abrirCaminho: (caminho: string) => void;
  renomear: (caminho: string, titulo: string) => Promise<void>;
  aoCarregar: (nota: Nota) => void;
  barraTopo: (acoes: React.ReactNode) => React.ReactNode;
  pedirMover: () => void;
  pedirLigar: () => void;
  lixeira: (caminho: string) => Promise<void>;
  comMicrofone?: boolean;
  /** Trecho citado pelo "Perguntar às notas": rola até ele e destaca por um instante. */
  destacar?: { texto: string; n: number } | null;
};

type Status = "salvo" | "pendente" | "salvando" | "erro";

const ESPERA_PARA_SALVAR = 650;

export const EditorDeNota = forwardRef<ComandosDaNota, Props>(function EditorDeNota(props, refExterna) {
  const { caminho, lista, evento, abrirTitulo, abrirCaminho, renomear, aoCarregar, barraTopo, pedirMover, pedirLigar, lixeira } = props;
  const { avisar } = useAvisos();

  const [nota, setNota] = useState<Nota | null>(null);
  const [erroCarga, setErroCarga] = useState<ErroApi | null>(null);
  const [versao, setVersao] = useState(0);
  const [status, setStatus] = useState<Status>("salvo");
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);
  const [conflito, setConflito] = useState<{ minha: string; disco: VersaoDoDisco } | null>(null);
  const [removida, setRemovida] = useState(false);
  const [modoTexto, setModoTexto] = useState(false);
  const [motivoTexto, setMotivoTexto] = useState<"escolha" | "seguranca" | null>(null);
  const [fonte, setFonte] = useState("");
  const [titulo, setTitulo] = useState("");
  const [temTexto, setTemTexto] = useState(false);
  const [erroTitulo, setErroTitulo] = useState<string | null>(null);
  const [novaTag, setNovaTag] = useState<string | null>(null);

  const visual = useRef<ApiVisual | null>(null);
  const documento = useRef<HTMLElement | null>(null);
  const baseHash = useRef("");
  const ultimoSalvo = useRef("");
  const inicialSerializado = useRef("");
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const salvando = useRef(false);
  const deNovo = useRef(false);
  const tentativas = useRef(0);
  const caminhoRef = useRef(caminho);
  caminhoRef.current = caminho;
  const modoRef = useRef(modoTexto);
  modoRef.current = modoTexto;
  const fonteRef = useRef(fonte);
  fonteRef.current = fonte;
  const conflitoRef = useRef(conflito);
  conflitoRef.current = conflito;
  const motivoRefTexto = useRef(motivoTexto);
  motivoRefTexto.current = motivoTexto;

  // "Ver na nota" (Perguntar às notas): rola até o trecho e pisca. Não muda nada na nota.
  const destacar = props.destacar;
  const notaCarregada = Boolean(nota);
  useEffect(() => {
    if (!destacar || !notaCarregada || modoTexto) return;
    let apagar: ReturnType<typeof setTimeout> | undefined;
    let marca: HTMLDivElement | null = null;
    const esperar = setTimeout(() => {
      const doc = documento.current;
      const el = doc ? blocoParecido(doc, destacar.texto) : null;
      if (!doc || !el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      // Uma faixa por cima do bloco, fora do editor: o editor redesenha os próprios nós e
      // apagaria uma classe posta neles. Assim a nota não muda em nada.
      const a = doc.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      marca = document.createElement("div");
      marca.className = "destaque-pergunta";
      marca.setAttribute("aria-hidden", "true");
      Object.assign(marca.style, { top: `${b.top - a.top}px`, left: `${b.left - a.left}px`, width: `${b.width}px`, height: `${b.height}px` });
      doc.appendChild(marca);
      apagar = setTimeout(() => marca?.remove(), 2600);
    }, 150);
    return () => {
      clearTimeout(esperar);
      if (apagar) clearTimeout(apagar);
      marca?.remove();
    };
  }, [destacar, notaCarregada, modoTexto]);

  /** Texto atual na tela, em Markdown. */
  const markdownAtual = useCallback((): string => {
    if (modoRef.current) return fonteRef.current;
    const md = visual.current?.markdown();
    if (md === undefined) return ultimoSalvo.current;
    // Abrir e não mexer não regrava o arquivo só por causa de formatação.
    return md === inicialSerializado.current ? ultimoSalvo.current : md;
  }, []);

  const aplicarNota = useCallback(
    (n: Nota, remontar: boolean) => {
      setNota(n);
      baseHash.current = n.hash;
      if (remontar) {
        ultimoSalvo.current = n.corpo;
        const seguro = idaEVoltaSegura(n.corpo);
        inicialSerializado.current = seguro ? documentoParaMarkdown(markdownParaDocumento(n.corpo)) : n.corpo;
        setFonte(n.corpo);
        setTitulo(n.titulo);
        setErroTitulo(null);
        setModoTexto((atual) => (!seguro ? true : motivoRefTexto.current === "escolha" ? atual : false));
        setMotivoTexto((m) => (!seguro ? "seguranca" : m === "escolha" ? "escolha" : null));
        setVersao((v) => v + 1);
        setStatus("salvo");
      }
      aoCarregar(n);
    },
    [aoCarregar],
  );
  // Carrega a nota quando o caminho muda.
  useEffect(() => {
    let cancelado = false;
    setNota(null);
    setErroCarga(null);
    setConflito(null);
    setRemovida(false);
    setErroSalvar(null);
    const guardada = api.emCache(caminho);
    if (guardada) aplicarNota(guardada, true);
    api
      .ler(caminho)
      .then((n) => {
        if (cancelado) return;
        if (!guardada) return aplicarNota(n, true);
        // Já estava na tela pela cópia guardada: só troca se mudou e a pessoa ainda não escreveu nada.
        if (n.hash !== baseHash.current) {
          if (markdownAtual() === ultimoSalvo.current) aplicarNota(n, true);
        } else setNota(n);
      })
      .catch((e) => {
        if (cancelado || guardada) return;
        setErroCarga(e instanceof ErroApi ? e : new ErroApi("Não consegui abrir a nota.", 500, "erro"));
      });
    return () => {
      cancelado = true;
    };
  }, [caminho, aplicarNota, markdownAtual]);

  // O envio que ficou no aparelho chegou na nuvem, ou bateu com uma versão mais nova.
  useEffect(() => {
    const sincronizou = (e: Event) => {
      const n = (e as CustomEvent<Nota>).detail;
      if (!n || n.caminho !== caminhoRef.current || !baseHash.current) return;
      baseHash.current = n.hash;
      if (markdownAtual() === n.corpo) {
        ultimoSalvo.current = n.corpo;
        setNota((anterior) => (anterior ? { ...anterior, ...n } : n));
        setStatus("salvo");
      }
    };
    const conflito = (e: Event) => {
      const d = (e as CustomEvent<{ caminho: string; minha: string; disco?: VersaoDoDisco }>).detail;
      if (!d || d.caminho !== caminhoRef.current || !d.disco) return;
      setConflito({ minha: d.minha, disco: d.disco });
      setStatus("pendente");
    };
    window.addEventListener("ipd-nota-sincronizada", sincronizou);
    window.addEventListener("ipd-nota-conflito", conflito);
    return () => {
      window.removeEventListener("ipd-nota-sincronizada", sincronizou);
      window.removeEventListener("ipd-nota-conflito", conflito);
    };
  }, [markdownAtual]);

  const salvar = useCallback(
    async (opcoes: { keepalive?: boolean } = {}) => {
      if (temporizador.current) {
        clearTimeout(temporizador.current);
        temporizador.current = null;
      }
      if (conflitoRef.current || !baseHash.current) return;
      if (salvando.current) {
        deNovo.current = true;
        return;
      }
      const md = markdownAtual();
      if (md === ultimoSalvo.current) {
        setStatus("salvo");
        return;
      }
      const alvo = caminhoRef.current;
      salvando.current = true;
      setStatus("salvando");
      try {
        const n = await api.salvar({ caminho: alvo, corpo: md, baseHash: baseHash.current }, opcoes);
        if (alvo !== caminhoRef.current) return;
        baseHash.current = n.hash;
        ultimoSalvo.current = md;
        inicialSerializado.current = "\u0000"; // depois da primeira gravação, compara sempre o texto de verdade
        tentativas.current = 0;
        setErroSalvar(null);
        setNota((anterior) => (anterior ? { ...n } : n));
        setStatus(markdownAtual() === md ? "salvo" : "pendente");
      } catch (e) {
        if (alvo !== caminhoRef.current) return;
        if (e instanceof ErroApi && e.codigo === "conflito" && e.disco) {
          setConflito({ minha: md, disco: e.disco });
          setStatus("pendente");
        } else if (e instanceof ErroApi && e.status === 404) {
          setRemovida(true);
          setStatus("erro");
        } else {
          const msg = e instanceof Error ? e.message : "Não consegui salvar.";
          setErroSalvar(msg);
          setStatus("erro");
          // Tenta de novo sozinho, cada vez esperando mais. O texto continua na tela.
          tentativas.current++;
          const espera = Math.min(30_000, 1500 * 2 ** (tentativas.current - 1));
          temporizador.current = setTimeout(() => void salvar(), espera);
        }
      } finally {
        salvando.current = false;
        if (deNovo.current) {
          deNovo.current = false;
          void salvar();
        }
      }
    },
    [markdownAtual],
  );

  const aoMudar = useCallback(() => {
    if (conflitoRef.current) return;
    setStatus("pendente");
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => void salvar(), ESPERA_PARA_SALVAR);
  }, [salvar]);

  // Ao trocar de nota ou fechar a aba, grava o que estiver pendente.
  useEffect(() => {
    const antesDeSair = (e: BeforeUnloadEvent) => {
      if (markdownAtual() !== ultimoSalvo.current && baseHash.current) {
        void salvar({ keepalive: true });
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", antesDeSair);
    return () => {
      window.removeEventListener("beforeunload", antesDeSair);
    };
  }, [markdownAtual, salvar]);

  useEffect(() => {
    return () => {
      if (baseHash.current && markdownAtual() !== ultimoSalvo.current && !conflitoRef.current) {
        void api.salvar({ caminho: caminhoRef.current, corpo: markdownAtual(), baseHash: baseHash.current }, { keepalive: true }).catch(() => {});
      }
      if (temporizador.current) clearTimeout(temporizador.current);
      baseHash.current = "";
    };
  }, [caminho, markdownAtual]);

  // Mudanças feitas fora do app (outro editor, iCloud, agente pelo MCP).
  // Só valem eventos que chegaram depois de a nota abrir (o último evento antigo fica guardado no App).
  const primeiroEvento = useRef(evento?.n ?? 0);
  useEffect(() => {
    if (!evento || evento.n <= primeiroEvento.current || evento.caminho !== caminho || !baseHash.current) return;
    if (evento.tipo === "alterada" && evento.hash && evento.hash !== baseHash.current && !salvando.current) {
      const temTextoNaoSalvo = markdownAtual() !== ultimoSalvo.current;
      api
        .ler(caminho)
        .then((n) => {
          if (n.hash === baseHash.current) return;
          if (temTextoNaoSalvo || markdownAtual() !== ultimoSalvo.current) {
            setConflito({ minha: markdownAtual(), disco: { corpo: n.corpo, hash: n.hash, tags: n.tags, fixada: n.fixada } });
          } else {
            aplicarNota(n, true);
            avisar({ tom: "ok", titulo: "Nota atualizada", texto: "Ela mudou em outro lugar (outro aparelho, editor ou o agente) e a tela foi atualizada." });
          }
        })
        .catch(() => {});
    }
    if (evento.tipo === "removida") {
      // Espera um pouco: pode ser um renomear feito aqui mesmo.
      const t = setTimeout(() => {
        if (caminhoRef.current !== caminho) return;
        api.ler(caminho).catch((e) => {
          if (e instanceof ErroApi && e.status === 404 && caminhoRef.current === caminho) setRemovida(true);
        });
      }, 500);
      return () => clearTimeout(t);
    }
  }, [evento, caminho, markdownAtual, aplicarNota, avisar]);

  const alternarModo = useCallback(() => {
    if (!modoRef.current) {
      const md = markdownAtual();
      setFonte(md);
      setModoTexto(true);
      setMotivoTexto("escolha");
      return;
    }
    const md = fonteRef.current;
    if (!idaEVoltaSegura(md)) {
      avisar({
        tom: "erro",
        titulo: "Esta nota fica no modo texto",
        texto: "Ela tem formatação que o editor visual não mostra (HTML, notas de rodapé…). Para não perder nada, continue no Markdown.",
      });
      return;
    }
    inicialSerializado.current = documentoParaMarkdown(markdownParaDocumento(md));
    if (md !== ultimoSalvo.current) inicialSerializado.current = "\u0000"; // há mudança pendente: o próximo salvar grava
    setModoTexto(false);
    setMotivoTexto(null);
    setVersao((v) => v + 1);
  }, [avisar, markdownAtual]);

  const salvarCabecalho = useCallback(
    async (mudanca: { tags?: string[]; fixada?: boolean }) => {
      await salvar();
      if (conflitoRef.current) return;
      try {
        const n = await api.salvar({ caminho: caminhoRef.current, baseHash: baseHash.current, ...mudanca });
        baseHash.current = n.hash;
        setNota(n);
        aoCarregar(n);
      } catch (e) {
        avisar({ tom: "erro", titulo: "Não deu para salvar", texto: e instanceof Error ? e.message : undefined });
      }
    },
    [salvar, avisar, aoCarregar],
  );

  const anexar = useCallback(
    async (arquivos: File[]) => {
      const srcs: string[] = [];
      for (const a of arquivos) {
        try {
          const r = await api.anexar(a, caminhoRef.current);
          srcs.push(r.relativo);
        } catch (e) {
          avisar({ tom: "erro", titulo: `Não deu para anexar ${a.name || "a imagem"}`, texto: e instanceof Error ? e.message : undefined });
        }
      }
      return srcs;
    },
    [avisar],
  );

  const inserirLink = useCallback((t: string) => {
    if (modoRef.current) {
      const campo = document.querySelector<HTMLTextAreaElement>(".fonte");
      const texto = `[[${t}]]`;
      if (campo) {
        const ini = campo.selectionStart;
        const fim = campo.selectionEnd;
        const novo = campo.value.slice(0, ini) + texto + campo.value.slice(fim);
        setFonte(novo);
        fonteRef.current = novo;
        requestAnimationFrame(() => {
          campo.focus();
          campo.setSelectionRange(ini + texto.length, ini + texto.length);
        });
        aoMudar();
      }
      return;
    }
    visual.current?.inserirLink(t);
  }, [aoMudar]);

  const inserirTexto = useCallback(
    (texto: string, cortada: boolean) => {
      const dito = cortada ? `${texto}\n\n(A tela apagou e o resto da gravação não entrou.)` : texto;
      if (modoRef.current) {
        const novo = `${fonteRef.current.trimEnd()}${fonteRef.current.trim() ? "\n\n" : ""}${dito}\n`;
        setFonte(novo);
        fonteRef.current = novo;
      } else {
        visual.current?.inserirTexto(dito);
      }
      setTemTexto(true);
      aoMudar();
    },
    [aoMudar],
  );

  useImperativeHandle(
    refExterna,
    () =>
      nota
        ? {
            caminho: nota.caminho,
            titulo: nota.titulo,
            pasta: nota.pasta,
            diario: nota.diario,
            fixada: nota.fixada,
            alternarFixada: () => salvarCabecalho({ fixada: !nota.fixada }),
            alternarModo,
            inserirLink,
            salvarAgora: () => salvar(),
          }
        : (null as unknown as ComandosDaNota),
    [nota, salvarCabecalho, alternarModo, inserirLink, salvar],
  );

  async function confirmarTitulo() {
    if (!nota || nota.diario) return;
    const novo = titulo.trim();
    if (!novo || novo === nota.titulo) {
      setTitulo(nota.titulo);
      setErroTitulo(null);
      return;
    }
    await salvar();
    try {
      await renomear(nota.caminho, novo);
      setErroTitulo(null);
    } catch (e) {
      setErroTitulo(e instanceof Error ? e.message : "Não deu para renomear.");
    }
  }

  // ───────── telas de estado ─────────

  if (erroCarga) {
    const sumiu = erroCarga.status === 404;
    return (
      <>
        {barraTopo(null)}
        <div className="rolagem">
          <div className="estado" role="alert">
            <h1 className="estado__titulo">{sumiu ? "Essa nota não existe mais" : "Não consegui abrir esta nota"}</h1>
            <p className="estado__texto">
              {sumiu ? "Ela pode ter sido apagada, renomeada ou movida por fora do app." : erroCarga.message}
            </p>
            <div className="estado__acoes">
              {!sumiu && (
                <button className="botao" onClick={() => window.location.reload()}>
                  Tentar de novo
                </button>
              )}
              <button className={sumiu ? "botao" : "botao botao--contorno"} onClick={() => abrirCaminho("")}>
                Voltar ao início
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (!nota) {
    return (
      <>
        {barraTopo(null)}
        <div className="rolagem" aria-busy="true">
          <div className="documento">
            <div className="esqueleto" style={{ height: 14, width: 180, marginBottom: 20 }} />
            <div className="esqueleto" style={{ height: 42, width: "60%", marginBottom: 32 }} />
            <div className="esqueleto" style={{ height: 16, width: "92%", marginBottom: 12 }} />
            <div className="esqueleto" style={{ height: 16, width: "84%", marginBottom: 12 }} />
            <div className="esqueleto" style={{ height: 16, width: "70%" }} />
            <span className="so-leitor">Abrindo a nota…</span>
          </div>
        </div>
      </>
    );
  }

  const tagsDoTexto = nota.tags.filter((t) => !nota.tagsDoCabecalho.includes(t));
  const alt = teclaAlt();
  const cmd = teclaCmd();

  const acoes = (
    <>
      <EstadoSalvo status={status} erro={erroSalvar} atualizada={nota.atualizada} />
      <button
        className="botao-icone"
        aria-label={nota.fixada ? `Desafixar (${alt}P)` : `Fixar no topo (${alt}P)`}
        title={nota.fixada ? `Desafixar (${alt}P)` : `Fixar no topo (${alt}P)`}
        aria-pressed={nota.fixada}
        onClick={() => void salvarCabecalho({ fixada: !nota.fixada })}
      >
        <Icone.Fixar />
      </button>
      <button className="botao-icone" aria-label={`Ligar a outra nota (${alt}L)`} title={`Ligar a outra nota (${alt}L)`} onClick={pedirLigar}>
        <Icone.Link />
      </button>
      <button className="botao-icone" aria-label={`Mover (${alt}M)`} title={`Mover (${alt}M)`} onClick={pedirMover}>
        <Icone.Mover />
      </button>
      <button
        className="botao-icone"
        aria-label={`Modo texto / Markdown (${alt}E)`}
        title={`Modo texto / Markdown (${alt}E)`}
        aria-pressed={modoTexto}
        onClick={alternarModo}
      >
        <Icone.Markdown />
      </button>
      <button
        className="botao-icone"
        aria-label="Mover para a lixeira"
        title="Mover para a lixeira"
        onClick={() => {
          if (window.confirm(`Mover “${nota.titulo}” para a lixeira? O arquivo vai para .ipd-notes/lixeira dentro da pasta de notas.`)) {
            void salvar().then(() => lixeira(nota.caminho));
          }
        }}
      >
        <Icone.Lixeira />
      </button>
    </>
  );

  return (
    <>
      {barraTopo(acoes)}
      {removida && (
        <div className="faixa faixa--erro" role="alert">
          <span>Esta nota foi apagada ou movida fora do app. O texto da tela ainda está aqui.</span>
          <button
            className="botao"
            onClick={async () => {
              try {
                const n = await api.criar({ titulo: nota.titulo, pasta: nota.pasta, corpo: markdownAtual() });
                setRemovida(false);
                aplicarNota(n, true);
                avisar({ tom: "ok", titulo: "Nota recriada" });
              } catch (e) {
                avisar({ tom: "erro", titulo: "Não deu para recriar", texto: e instanceof Error ? e.message : undefined });
              }
            }}
          >
            Recriar com este texto
          </button>
        </div>
      )}
      {status === "erro" && erroSalvar && !removida && (
        <div className="faixa faixa--erro" role="alert">
          <span>Não salvou: {erroSalvar} Seu texto continua na tela e vou tentar de novo.</span>
          <button className="botao" onClick={() => void salvar()}>
            Tentar agora
          </button>
        </div>
      )}
      <div className="rolagem">
        <article className="documento" ref={documento}>
          <div className="documento__meta">
            {nota.pasta && <span>{nota.pasta}</span>}
            {nota.diario && <span>Diário</span>}
            {nota.cabecalhoInvalido && <span className="estado-salvo--erro">cabeçalho com erro de formatação</span>}
          </div>

          {nota.diario ? (
            <h1 className="titulo-nota">{dataPorExtenso(nota.titulo)}</h1>
          ) : (
            <textarea
              className="titulo-nota"
              aria-label="Nome da nota"
              rows={1}
              ref={(el) => {
                // Título longo quebra linha: a altura acompanha o texto.
                if (el) {
                  el.style.height = "auto";
                  el.style.height = `${el.scrollHeight}px`;
                }
              }}
              value={titulo}
              maxLength={120}
              onChange={(e) => setTitulo(e.target.value.replace(/\n/g, " "))}
              onBlur={() => void confirmarTitulo()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.target as HTMLTextAreaElement).blur();
                  visual.current?.focar();
                }
                if (e.key === "Escape") {
                  setTitulo(nota.titulo);
                  setErroTitulo(null);
                  (e.target as HTMLTextAreaElement).blur();
                }
              }}
            />
          )}
          {erroTitulo && (
            <p className="erro-campo" role="alert">
              {erroTitulo}
            </p>
          )}

          <div className="tags" aria-label="Tags">
            {nota.tagsDoCabecalho.map((t) => (
              <span key={t} className="chip">
                #{t}
                <button aria-label={`Tirar a tag ${t}`} onClick={() => void salvarCabecalho({ tags: nota.tags.filter((x) => x !== t) })}>
                  <Icone.Fechar tamanho={12} />
                </button>
              </span>
            ))}
            {tagsDoTexto.map((t) => (
              <span key={t} className="chip chip--texto" title="Esta tag está escrita no texto">
                #{t}
              </span>
            ))}
            {novaTag === null ? (
              <button className="chip" onClick={() => setNovaTag("")}>
                + tag
              </button>
            ) : (
              <input
                className="chip-campo"
                autoFocus
                value={novaTag}
                placeholder="nome da tag"
                aria-label="Nova tag"
                maxLength={60}
                onChange={(e) => setNovaTag(e.target.value.replace(/\s/g, "-"))}
                onBlur={() => setNovaTag(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const t = novaTag.replace(/^#+/, "").trim();
                    setNovaTag(null);
                    if (t) void salvarCabecalho({ tags: [...nota.tags, t] });
                  }
                  if (e.key === "Escape") setNovaTag(null);
                }}
              />
            )}
          </div>

          {props.comMicrofone && <Microfone aoTexto={inserirTexto} grande={!temTexto && !fonte.trim()} />}

          {modoTexto ? (
            <>
              <div className="aviso-modo">
                <Icone.Markdown tamanho={18} />
                <span>
                  {motivoTexto === "seguranca"
                    ? "Esta nota tem formatação que o editor visual não mostra (HTML, notas de rodapé…). Ela abriu em Markdown puro para nada se perder."
                    : `Você está editando o Markdown puro do arquivo. ${alt}E volta para o editor visual.`}
                </span>
              </div>
              <textarea
                className="fonte"
                value={fonte}
                aria-label="Markdown da nota"
                spellCheck
                onChange={(e) => {
                  setFonte(e.target.value);
                  fonteRef.current = e.target.value;
                  aoMudar();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Tab" && !e.shiftKey) {
                    e.preventDefault();
                    const c = e.currentTarget;
                    const ini = c.selectionStart;
                    const novo = c.value.slice(0, ini) + "  " + c.value.slice(c.selectionEnd);
                    setFonte(novo);
                    fonteRef.current = novo;
                    requestAnimationFrame(() => c.setSelectionRange(ini + 2, ini + 2));
                    aoMudar();
                  }
                }}
                onPaste={async (e) => {
                  const arquivos = Array.from(e.clipboardData.files).filter((a) => a.type.startsWith("image/"));
                  if (!arquivos.length) return;
                  e.preventDefault();
                  const c = e.currentTarget;
                  const ini = c.selectionStart;
                  const srcs = await anexar(arquivos);
                  const texto = srcs.map((s) => `![](${s})`).join("\n");
                  const novo = c.value.slice(0, ini) + texto + c.value.slice(ini);
                  setFonte(novo);
                  fonteRef.current = novo;
                  aoMudar();
                }}
              />
            </>
          ) : (
            <Visual
              key={`${nota.caminho}#${versao}`}
              inicial={fonteRef.current}
              pasta={nota.pasta}
              notas={lista.notas}
              aoMudar={aoMudar}
              aoAbrirLink={(t) => {
                void salvar();
                abrirTitulo(t, nota.pasta);
              }}
              anexar={anexar}
              aoPronto={(v) => {
                visual.current = v;
              }}
            />
          )}

          <section className="mencoes" aria-labelledby="mencoes-titulo">
            <h2 className="rotulo" id="mencoes-titulo">
              Mencionada em {nota.backlinks.length ? `· ${nota.backlinks.length}` : ""}
            </h2>
            {nota.backlinks.length === 0 ? (
              <p className="mencoes__vazio">
                Nenhuma nota aponta para esta ainda. Em outra nota, escreva [[{nota.titulo}]] ou use {alt}L.
              </p>
            ) : (
              nota.backlinks.map((b) => (
                <button key={b.caminho} className="mencao" onClick={() => abrirCaminho(b.caminho)}>
                  <span className="mencao__titulo">{b.caminho.startsWith("diario/") ? dataPorExtenso(b.titulo) : b.titulo}</span>
                  {b.trecho && <span className="mencao__trecho">{b.trecho}</span>}
                </button>
              ))
            )}
          </section>
          <p className="estado__nota" aria-hidden="true">
            {cmd}K buscar · {alt}N nova nota · {alt}D hoje · {alt}/ todos os atalhos
          </p>
        </article>
      </div>
      {!modoTexto && <Sumario documento={documento} chave={`${nota.caminho}#${versao}`} />}
      {nota.reuniao && <PlayerDaReuniao reuniaoId={nota.reuniao} />}

      {conflito && (
        <TelaDeConflito
          titulo={nota.titulo}
          minha={conflito.minha}
          disco={conflito.disco.corpo}
          ficarComMinha={async () => {
            const n = await api.salvar({ caminho: nota.caminho, corpo: conflito.minha, baseHash: conflito.disco.hash });
            setConflito(null);
            aplicarNota(n, true);
            avisar({ tom: "ok", titulo: "Sua versão foi salva" });
          }}
          ficarComDisco={async () => {
            const n = await api.ler(nota.caminho);
            setConflito(null);
            aplicarNota(n, true);
          }}
          guardarAmbas={async () => {
            const agora = new Date();
            const carimbo = `${agora.toLocaleDateString("pt-BR").replace(/\//g, "-")} ${String(agora.getHours()).padStart(2, "0")}h${String(agora.getMinutes()).padStart(2, "0")}`;
            const nome = `${nota.titulo.slice(0, 80)} (minha versão ${carimbo})`;
            const copia = await api.criar({ titulo: nome, pasta: nota.pasta, corpo: conflito.minha });
            const n = await api.ler(nota.caminho);
            setConflito(null);
            aplicarNota(n, true);
            avisar({
              tom: "ok",
              titulo: "As duas versões foram guardadas",
              texto: `Seu texto está em “${copia.titulo}”.`,
              acao: { rotulo: "Abrir", fazer: () => abrirCaminho(copia.caminho) },
            });
          }}
        />
      )}
    </>
  );
});

function EstadoSalvo({ status, erro, atualizada }: { status: Status; erro: string | null; atualizada: number }) {
  const [, forcar] = useState(0);
  useEffect(() => {
    const t = setInterval(() => forcar((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (status === "erro") {
    return (
      <span className="estado-salvo estado-salvo--erro barra-topo__caminho" title={erro ?? undefined}>
        Não salvou
      </span>
    );
  }
  if (status === "pendente" || status === "salvando") {
    return (
      <span className="estado-salvo barra-topo__caminho" aria-live="polite">
        <span className="estado-salvo__ponto" aria-hidden="true" />
        {status === "salvando" ? "Salvando…" : "Editando"}
      </span>
    );
  }
  return (
    <span className="estado-salvo barra-topo__caminho" aria-live="polite">
      Salvo · {quando(atualizada)}
    </span>
  );
}
