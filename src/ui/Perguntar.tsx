"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, ErroApi, type EscopoDaPergunta, type RespostaDaPergunta, type TrechoDaPergunta } from "./api";
import type { EventoDoDisco } from "@/core/observador";
import { Icone } from "./icones";

/**
 * Perguntar às notas: painel ao lado da nota.
 * 1. A pessoa pergunta; o app mostra os trechos achados no escopo escolhido (sem IA).
 * 2. Se quiser, manda os trechos marcados para a IA escrever uma resposta curta, com fonte em cada frase.
 * Nada fica guardado: fechar o painel apaga a conversa. Sem histórico, sem cópia no navegador.
 */

export type AberturaDaPergunta = {
  /** De onde veio: nota aberta, pasta na tela ou a biblioteca toda. */
  inicial: "nota" | "pasta" | "todas";
  caminho?: string;
  tituloDaNota?: string;
  pasta?: string;
  retomar?: boolean;
  n: number;
};

type Fase = "pergunta" | "buscando" | "previa" | "respondendo" | "resposta";
type Previa = { trechos: TrechoDaPergunta[]; parcial: boolean; notasLidas: number; ia: boolean };

const chave = (t: { caminho: string; indice: number }) => `${t.caminho}#${t.indice}`;
const hojeLocal = () => new Date().toLocaleDateString("sv-SE");

function rotuloDaFonte(t: TrechoDaPergunta): string {
  const nome = t.diario ? `Diário ${t.data ?? t.titulo}` : t.titulo;
  return [nome, !t.diario && t.data ? t.data : null, t.horario].filter(Boolean).join(" · ");
}

export function Perguntar({
  abertura,
  evento,
  iaNoServidor,
  iaServico,
  aoFechar,
  abrirFonte,
}: {
  abertura: AberturaDaPergunta;
  evento: (EventoDoDisco & { n: number }) | null;
  iaNoServidor: boolean;
  iaServico?: string;
  aoFechar: () => void;
  abrirFonte: (t: TrechoDaPergunta) => void;
}) {
  const [tipoEscopo, setTipoEscopo] = useState<"nota" | "pasta" | "todas">(abertura.inicial);
  const [texto, setTexto] = useState("");
  const [fase, setFase] = useState<Fase>("pergunta");
  const [perguntaAtual, setPerguntaAtual] = useState<{ pergunta: string; anterior?: string; modo: "pergunta" | "retomar" } | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [fora, setFora] = useState<Set<string>>(() => new Set());
  const [consentiu, setConsentiu] = useState(false);
  const [pedindoConsentimento, setPedindoConsentimento] = useState(false);
  const [resposta, setResposta] = useState<{ resposta: RespostaDaPergunta; trechos: TrechoDaPergunta[] } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mudou, setMudou] = useState(false);
  const [semRede, setSemRede] = useState(false);
  const [recolhido, setRecolhido] = useState(false);
  const campo = useRef<HTMLTextAreaElement | null>(null);
  const rodada = useRef(0);

  const escopo: EscopoDaPergunta = useMemo(() => {
    if (tipoEscopo === "nota" && abertura.caminho) return { tipo: "nota", caminho: abertura.caminho };
    if (tipoEscopo === "pasta" && abertura.pasta) return { tipo: "pasta", pasta: abertura.pasta };
    return { tipo: "todas" };
  }, [tipoEscopo, abertura.caminho, abertura.pasta]);

  const nomeDoEscopo = escopo.tipo === "nota" ? "nesta nota" : escopo.tipo === "pasta" ? `na pasta ${escopo.pasta}` : "em todas as suas notas";

  useEffect(() => {
    const atualizar = () => setSemRede(typeof navigator !== "undefined" && navigator.onLine === false);
    atualizar();
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  // Abriu de novo (outro atalho, "Onde paramos?"): começa do zero com o escopo de onde veio.
  useEffect(() => {
    rodada.current++;
    setTipoEscopo(abertura.inicial);
    limpar();
    setRecolhido(false);
    if (abertura.retomar) void consultar("Onde paramos?", "retomar", undefined, abertura.inicial);
    else setTimeout(() => campo.current?.focus(), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abertura.n]);

  // Nota usada mudou ou saiu: a resposta deixa de valer.
  const emUso = useRef<Set<string>>(new Set());
  emUso.current = new Set([...(previa?.trechos ?? []), ...(resposta?.trechos ?? [])].map((t) => t.caminho));
  useEffect(() => {
    // Evento sem caminho (lista recarregada) não invalida: o servidor confere a versão de cada nota antes e depois da IA.
    if (!evento?.caminho || !emUso.current.has(evento.caminho)) return;
    rodada.current++; // descarta o que estiver a caminho
    setResposta(null);
    setPrevia(null);
    setPedindoConsentimento(false);
    setMudou(true);
    setFase("pergunta");
  }, [evento]);

  function limpar() {
    setTexto("");
    setFase("pergunta");
    setPerguntaAtual(null);
    setPrevia(null);
    setFora(new Set());
    setResposta(null);
    setAviso(null);
    setMudou(false);
    setPedindoConsentimento(false);
  }

  function escopoDe(tipo: "nota" | "pasta" | "todas"): EscopoDaPergunta {
    if (tipo === "nota" && abertura.caminho) return { tipo: "nota", caminho: abertura.caminho };
    if (tipo === "pasta" && abertura.pasta) return { tipo: "pasta", pasta: abertura.pasta };
    return { tipo: "todas" };
  }

  async function consultar(pergunta: string, modo: "pergunta" | "retomar", anterior?: string, tipo = tipoEscopo) {
    const minha = ++rodada.current;
    setAviso(null);
    setMudou(false);
    setResposta(null);
    setPedindoConsentimento(false);
    setFase("buscando");
    setPerguntaAtual({ pergunta, anterior, modo });
    try {
      const r = await api.perguntarBuscar({ pergunta, anterior, modo, escopo: escopoDe(tipo) });
      if (minha !== rodada.current) return;
      // Trecho que a pessoa tirou não volta sozinho nesta conversa.
      setPrevia(r);
      setFase("previa");
    } catch (e) {
      if (minha !== rodada.current) return;
      setAviso(e instanceof ErroApi && e.semConexao ? "Sem conexão. Perguntar às notas precisa falar com o servidor." : e instanceof Error ? e.message : "Não deu para consultar.");
      setFase("pergunta");
    }
  }

  function enviarPergunta() {
    const p = texto.trim();
    if (!p || semRede) return;
    // Continuação: a pergunta anterior ajuda a achar o assunto. A resposta anterior nunca vai junto.
    const anterior = perguntaAtual && (previa || resposta) ? perguntaAtual.pergunta : undefined;
    setTexto("");
    void consultar(p, "pergunta", anterior);
  }

  const marcados = previa ? previa.trechos.filter((t) => !fora.has(chave(t))) : [];

  async function responderComIa(acabouDeConsentir = false) {
    if (!previa || !perguntaAtual || !marcados.length) return;
    if (!consentiu && !acabouDeConsentir) {
      setPedindoConsentimento(true);
      return;
    }
    const minha = ++rodada.current;
    setPedindoConsentimento(false);
    setAviso(null);
    setFase("respondendo");
    try {
      const r = await api.perguntarResponder({
        ...perguntaAtual,
        escopo,
        hoje: hojeLocal(),
        trechos: marcados.map((t) => ({ caminho: t.caminho, hash: t.hash, indice: t.indice })),
      });
      if (minha !== rodada.current) return;
      if (r.mudou) {
        setPrevia(null);
        setMudou(true);
        setFase("pergunta");
        return;
      }
      if (r.semIa) {
        setAviso("A IA não está ligada neste servidor. Os trechos acima continuam valendo.");
        setFase("previa");
        return;
      }
      if (r.erroIa) {
        setAviso(r.erroIa);
        setFase("previa");
        return;
      }
      if (r.resposta && r.trechos) {
        setResposta({ resposta: r.resposta, trechos: r.trechos });
        setFase("resposta");
      }
    } catch (e) {
      if (minha !== rodada.current) return;
      setAviso(e instanceof ErroApi && e.semConexao ? "Sem conexão. A resposta não chegou." : e instanceof Error ? e.message : "Não deu para responder.");
      setFase("previa");
    }
  }

  function alternarTrecho(t: TrechoDaPergunta) {
    setFora((atual) => {
      const novo = new Set(atual);
      const k = chave(t);
      if (novo.has(k)) novo.delete(k);
      else novo.add(k);
      return novo;
    });
  }

  function abrir(t: TrechoDaPergunta) {
    abrirFonte(t);
    if (window.matchMedia("(max-width: 760px)").matches) setRecolhido(true);
  }

  if (recolhido) {
    return (
      <button type="button" className="perguntar-volta" onClick={() => setRecolhido(false)}>
        <Icone.Pergunta tamanho={16} />
        <span>Voltar à resposta</span>
      </button>
    );
  }

  const trechosPorNota = (lista: TrechoDaPergunta[]) => {
    const grupos = new Map<string, TrechoDaPergunta[]>();
    for (const t of lista) grupos.set(t.caminho, [...(grupos.get(t.caminho) ?? []), t]);
    return [...grupos.values()];
  };
  const ia = iaNoServidor && (previa?.ia ?? true);
  const ocupado = fase === "buscando" || fase === "respondendo";

  return (
    <aside
      className="perguntar"
      aria-label="Perguntar às notas"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          aoFechar();
        }
      }}
    >
      <header className="perguntar__cabeca">
        <div>
          <h2 className="perguntar__titulo">Perguntar às notas</h2>
          <p className="perguntar__apoio">Responde só com o que está escrito {nomeDoEscopo}.</p>
        </div>
        <button className="botao-icone" aria-label="Fechar e apagar a conversa" title="Fechar (a conversa não fica guardada)" onClick={aoFechar}>
          <Icone.Fechar />
        </button>
      </header>

      <div className="perguntar__escopo" role="radiogroup" aria-label="Onde procurar">
        {abertura.caminho && (
          <button role="radio" aria-checked={tipoEscopo === "nota"} className="perguntar__chip" disabled={ocupado} onClick={() => { setTipoEscopo("nota"); limpar(); }}>
            Esta nota
          </button>
        )}
        {abertura.pasta && (
          <button role="radio" aria-checked={tipoEscopo === "pasta"} className="perguntar__chip" disabled={ocupado} onClick={() => { setTipoEscopo("pasta"); limpar(); }} title={abertura.pasta}>
            Esta pasta
          </button>
        )}
        <button role="radio" aria-checked={tipoEscopo === "todas"} className="perguntar__chip" disabled={ocupado} onClick={() => { setTipoEscopo("todas"); limpar(); }}>
          Minhas notas
        </button>
      </div>

      <div className="perguntar__rolagem rolagem">
        {semRede && <p className="perguntar__faixa perguntar__faixa--aviso" role="status">Sem internet. Perguntar às notas volta quando a conexão voltar.</p>}

        {mudou && (
          <div className="perguntar__faixa perguntar__faixa--aviso" role="status">
            <span>Uma das notas usadas mudou ou saiu. A resposta antiga foi descartada.</span>
            {perguntaAtual && (
              <button className="botao botao--contorno perguntar__mini" onClick={() => void consultar(perguntaAtual.pergunta, perguntaAtual.modo, perguntaAtual.anterior)}>
                Consultar de novo
              </button>
            )}
          </div>
        )}

        {perguntaAtual && fase !== "pergunta" && (
          <p className="perguntar__pergunta">
            <span className="perguntar__rotulo">{perguntaAtual.modo === "retomar" ? "Retomar" : "Pergunta"}</span>
            {perguntaAtual.pergunta}
          </p>
        )}

        {fase === "buscando" && (
          <p className="perguntar__estado" role="status">
            <span className="girando" aria-hidden="true" /> Procurando {nomeDoEscopo}…
          </p>
        )}

        {fase === "resposta" && resposta && (
          <section className="perguntar__resposta" aria-label="Resposta">
            {resposta.resposta.conflito && <p className="perguntar__faixa perguntar__faixa--aviso">{resposta.resposta.conflito}</p>}
            {resposta.resposta.frases.map((f, i) => (
              <p key={i} className="perguntar__frase">
                {f.texto}{" "}
                {f.fontes.map((k) => {
                  const t = resposta.trechos[k];
                  return t ? (
                    <button key={k} className="perguntar__fonte" onClick={() => abrir(t)} title="Ver na nota">
                      {rotuloDaFonte(t)}
                    </button>
                  ) : null;
                })}
              </p>
            ))}
            {resposta.resposta.lacuna && <p className="perguntar__lacuna">{resposta.resposta.lacuna}</p>}
            <p className="perguntar__nota">Resposta escrita pela IA a partir dos trechos marcados. Confira na fonte antes de decidir.</p>
          </section>
        )}

        {(fase === "previa" || fase === "respondendo" || fase === "resposta") && previa && (
          <section className="perguntar__trechos" aria-label="Trechos encontrados">
            {previa.trechos.length === 0 ? (
              <div className="perguntar__vazio">
                <p>Não encontrei nada sobre isso {nomeDoEscopo}.</p>
                {escopo.tipo !== "todas" && perguntaAtual && (
                  <button
                    className="botao botao--contorno perguntar__mini"
                    onClick={() => {
                      setTipoEscopo("todas");
                      void consultar(perguntaAtual.pergunta, perguntaAtual.modo, perguntaAtual.anterior, "todas");
                    }}
                  >
                    Procurar em Minhas notas
                  </button>
                )}
              </div>
            ) : (
              <>
                <h3 className="perguntar__subtitulo">
                  {fase === "resposta" ? "Trechos usados" : `${previa.trechos.length} ${previa.trechos.length === 1 ? "trecho" : "trechos"} em ${trechosPorNota(previa.trechos).length} ${trechosPorNota(previa.trechos).length === 1 ? "nota" : "notas"}`}
                </h3>
                {previa.parcial && (
                  <p className="perguntar__faixa" role="status">
                    Mostro só os trechos mais próximos da pergunta. Pode haver mais coisa {nomeDoEscopo}.
                  </p>
                )}
                {trechosPorNota(fase === "resposta" && resposta ? resposta.trechos : previa.trechos).map((grupo) => (
                  <div key={grupo[0].caminho} className="perguntar__grupo">
                    <p className="perguntar__nota-titulo">{rotuloDaFonte({ ...grupo[0], horario: null })}</p>
                    {grupo.map((t) => (
                      <div key={chave(t)} className={`perguntar__trecho${fora.has(chave(t)) ? " perguntar__trecho--fora" : ""}`}>
                        {fase !== "resposta" && (
                          <input
                            type="checkbox"
                            aria-label="Usar este trecho na resposta"
                            checked={!fora.has(chave(t))}
                            disabled={ocupado}
                            onChange={() => alternarTrecho(t)}
                          />
                        )}
                        <div>
                          {(t.secao || t.horario) && <p className="perguntar__meta">{[t.secao, t.horario].filter(Boolean).join(" · ")}</p>}
                          <p className="perguntar__texto">{t.texto}</p>
                          <button className="perguntar__ver" onClick={() => abrir(t)}>
                            Ver na nota
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </section>
        )}

        {aviso && (
          <p className="perguntar__faixa perguntar__faixa--erro" role="alert">
            {aviso}
          </p>
        )}

        {pedindoConsentimento && (
          <div className="perguntar__consentimento" role="dialog" aria-label="Enviar para a IA">
            <p>
              A pergunta e {marcados.length === 1 ? "o trecho marcado vão" : `os ${marcados.length} trechos marcados vão`} para {iaServico === "Anthropic" || !iaServico ? "a Anthropic (a empresa da IA)" : iaServico === "OpenRouter" ? "o OpenRouter (que repassa ao modelo de IA escolhido)" : `o serviço de IA ${iaServico}`}, inclusive no modo local. O
              resto da nota não vai. Nada fica guardado no app.
            </p>
            <div className="perguntar__acoes">
              <button
                className="botao"
                onClick={() => {
                  setConsentiu(true);
                  void responderComIa(true);
                }}
              >
                Enviar
              </button>
              <button className="botao botao--contorno" onClick={() => setPedindoConsentimento(false)}>
                Só buscar
              </button>
            </div>
          </div>
        )}

        {fase === "previa" && previa && previa.trechos.length > 0 && !pedindoConsentimento && (
          <div className="perguntar__acoes">
            {ia ? (
              <button className="botao" disabled={!marcados.length || semRede} onClick={() => void responderComIa()}>
                Responder com IA
              </button>
            ) : (
              <p className="perguntar__nota">A IA não está ligada neste servidor. Os trechos acima são o resultado da busca.</p>
            )}
          </div>
        )}
        {fase === "respondendo" && (
          <p className="perguntar__estado" role="status">
            <span className="girando" aria-hidden="true" /> Escrevendo a resposta com os trechos marcados…
          </p>
        )}

        {escopo.tipo === "nota" && fase === "pergunta" && !perguntaAtual && (
          <p className="perguntar__nota">Vale o que já está salvo na nota. Texto que você ainda está digitando entra depois que salvar.</p>
        )}
      </div>

      <form
        className="perguntar__entrada"
        onSubmit={(e) => {
          e.preventDefault();
          enviarPergunta();
        }}
      >
        <textarea
          ref={campo}
          className="perguntar__campo"
          rows={2}
          maxLength={400}
          placeholder={perguntaAtual ? "Continuar no assunto ou perguntar outra coisa" : "Ex.: Para quando ficou a abertura?"}
          value={texto}
          disabled={ocupado}
          aria-label="Sua pergunta"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviarPergunta();
            }
          }}
        />
        <div className="perguntar__acoes">
          <button type="submit" className="botao" disabled={!texto.trim() || ocupado || semRede}>
            Buscar nas notas
          </button>
          <button type="button" className="botao botao--contorno" disabled={ocupado || semRede} onClick={() => {
              const assunto = texto.trim();
              setTexto("");
              void consultar(assunto ? `Onde paramos: ${assunto}` : "Onde paramos?", "retomar");
            }}>
            Onde paramos?
          </button>
          {perguntaAtual && (
            <button type="button" className="botao botao--contorno" disabled={ocupado} onClick={limpar}>
              Nova pergunta
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
