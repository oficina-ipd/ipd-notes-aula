"use client";

import { useEffect, useRef, useState } from "react";
import { papelDaPessoa } from "@/reunioes/identificacao";
import type { AmostraDeFalante, DetalheDaReuniao, Identificacao } from "@/reunioes/tipos";
import { hms } from "@/reunioes/util";
import { api } from "../api";
import { apiReunioes, mensagemDoErro } from "./api";

export function QuemEQuem({ id, erroDoServidor, aoConsolidar }: { id: string; erroDoServidor?: string | null; aoConsolidar: (falantes: Identificacao[]) => Promise<void> }) {
  const [dados, setDados] = useState<DetalheDaReuniao | null>(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [entradas, setEntradas] = useState<Record<string, Omit<Identificacao, "falante">>>({});
  const [tocando, setTocando] = useState<string | null>(null);
  const [erroAudio, setErroAudio] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const trecho = useRef<{ de: number; ate: number } | null>(null);

  useEffect(() => {
    let ativo = true;
    apiReunioes.detalhe(id, true).then((d) => {
      if (ativo) setDados(d);
    }).catch((e) => {
      if (ativo) setErro(mensagemDoErro(e, "Não consegui abrir a revisão."));
    });
    return () => { ativo = false; };
  }, [id, tentativa]);

  function mudar(rotulo: string, valores: Omit<Identificacao, "falante">) {
    setEntradas((e) => ({ ...e, [rotulo]: { ...e[rotulo], ...valores } }));
  }

  function escolher(rotulo: string, nota: string) {
    mudar(rotulo, { nota: nota || undefined, nome: "", papel: "" });
    if (!nota) return;
    void api.ler(nota).then((pessoa) => {
      setEntradas((e) => e[rotulo]?.nota === nota && !e[rotulo]?.papel ? { ...e, [rotulo]: { ...e[rotulo], papel: papelDaPessoa(pessoa.corpo) } } : e);
    }).catch(() => {});
  }

  function parar() {
    trecho.current = null;
    audio.current?.pause();
    setTocando(null);
  }

  function tocar(rotulo: string, amostra: AmostraDeFalante) {
    if (!audio.current) return;
    if (tocando === rotulo) return parar();
    setErroAudio("");
    const a = audio.current;
    a.pause();
    trecho.current = { de: amostra.inicio, ate: amostra.fim };
    try {
      a.currentTime = amostra.inicio;
      void a.play().catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        parar();
        setErroAudio("Não consegui tocar a amostra. Reabra a revisão para renovar o áudio.");
      });
      setTocando(rotulo);
    } catch {
      parar();
      setErroAudio("Não consegui tocar a amostra. Reabra a revisão para renovar o áudio.");
    }
  }

  const revisao = dados?.revisao;
  if (!revisao) return (
    <div className="reu-painel reu-quem" aria-live="polite">
      {erro || (dados ? "Esta reunião não está mais aguardando revisão." : "Carregando os falantes…")}
      {erro && <button className="link-seta" onClick={() => { setErro(""); setTentativa((n) => n + 1); }}>Tentar de novo</button>}
    </div>
  );

  return (
    <form className="reu-painel reu-quem" aria-label="Quem é quem" onSubmit={async (e) => {
      e.preventDefault();
      if (enviando) return;
      parar();
      setErro("");
      setEnviando(true);
      try {
        await aoConsolidar(revisao.falantes.map(({ rotulo }) => ({ falante: rotulo, ...entradas[rotulo] })));
      } catch (motivo) {
        setErro(mensagemDoErro(motivo, "Não consegui consolidar a reunião."));
      } finally {
        setEnviando(false);
      }
    }}>
      <div>
        <h3 className="reu-rotulo">Quem é quem</h3>
        <p className="reu-nota">
          {revisao.falantes.length === 0 ? "A transcrição não veio com falantes separados. Você ainda pode criar a nota." :
            `${revisao.falantes.length} ${revisao.falantes.length === 1 ? "voz detectada" : "vozes detectadas"}. Ouça os trechos e escolha ou crie as pessoas. Campos em branco mantêm o rótulo.`}
        </p>
      </div>
      {dados.audio && (
        <audio ref={audio} src={dados.audio} preload="metadata"
          onLoadedMetadata={() => { if (audio.current && trecho.current) audio.current.currentTime = trecho.current.de; }}
          onTimeUpdate={() => { if (audio.current && trecho.current && audio.current.currentTime >= trecho.current.ate) parar(); }}
          onEnded={parar}
          onError={() => { parar(); setErroAudio("O áudio não abriu. Reabra a revisão para tentar novamente."); }}
        />
      )}
      {erroAudio && <p className="reu-status--erro" role="alert">{erroAudio}</p>}
      {revisao.falantes.map(({ rotulo, amostra, sugestao }) => {
        const escolha = entradas[rotulo] ?? {};
        return (
          <fieldset className="reu-quem__pessoa" key={rotulo} disabled={enviando}>
            <legend>{rotulo}</legend>
            <div className="reu-quem__amostra">
              {amostra && dados.audio && <button type="button" className="chip" onClick={() => tocar(rotulo, amostra)}>{tocando === rotulo ? "Parar amostra" : `Ouvir amostra · ${hms(amostra.inicio)}`}</button>}
              {amostra && <p className="reu-nota">“{amostra.texto}”</p>}
            </div>
            {revisao.pessoas.length > 0 && (
              <label>Nota da pessoa
                <select className="chip-campo" value={escolha.nota ?? ""} onChange={(e) => escolher(rotulo, e.target.value)}>
                  <option value="">Não escolhida</option>
                  {revisao.pessoas.map((p) => <option key={p.caminho} value={p.caminho}>{p.titulo}</option>)}
                </select>
              </label>
            )}
            {!escolha.nota && (
              <label>Nome de {rotulo}
                <input className="chip-campo" value={escolha.nome ?? ""} maxLength={80} placeholder="Deixe em branco se não souber" onChange={(e) => mudar(rotulo, { nome: e.target.value })} />
              </label>
            )}
            {!escolha.nota && sugestao && (
              <button type="button" className="link-seta" onClick={() => {
                const mesma = revisao.pessoas.find((p) => p.titulo.toLocaleLowerCase("pt-BR") === sugestao.toLocaleLowerCase("pt-BR"));
                if (mesma) escolher(rotulo, mesma.caminho);
                else mudar(rotulo, { nome: sugestao });
              }}>Usar sugestão “{sugestao}”</button>
            )}
            <label>Papel de {rotulo} nesta reunião
              <input className="chip-campo" value={escolha.papel ?? ""} maxLength={80} placeholder="Cliente, sócio, fornecedor…" onChange={(e) => mudar(rotulo, { papel: e.target.value })} />
            </label>
          </fieldset>
        );
      })}
      {(erro || erroDoServidor) && <p className="reu-status--erro" role="alert">{erro || erroDoServidor}</p>}
      <button className="botao" disabled={enviando} type="submit">{enviando ? "Salvando…" : "Consolidar nota"}</button>
    </form>
  );
}
