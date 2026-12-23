"use client";
// Página pública de um recorte (/c/<token>): toca só o arquivo do trecho, que já
// vem cortado. A gravação inteira nunca chega aqui.
import { useEffect, useRef, useState } from "react";
import type { RecortePublico } from "@/reunioes/tipos";
import { hms } from "@/reunioes/util";
import { apiReunioes, mensagemDoErro } from "./api";
import "./reunioes.css";

export function Recorte({ token }: { token: string }) {
  const [recorte, setRecorte] = useState<RecortePublico | null>(null);
  const [erro, setErro] = useState("");
  const midia = useRef<HTMLMediaElement | null>(null);

  useEffect(() => {
    let vivo = true;
    apiReunioes
      .recortePublico(token)
      .then((r) => vivo && setRecorte(r))
      .catch((e) => vivo && setErro(mensagemDoErro(e, "Não deu para abrir este trecho.")));
    return () => {
      vivo = false;
    };
  }, [token]);

  function ouvirDeNovo() {
    const m = midia.current;
    if (!m) return;
    m.currentTime = 0;
    void m.play().catch(() => {});
  }

  if (erro) {
    return (
      <main className="rolagem rolagem--pagina">
        <div className="estado" role="alert">
          <h1 className="estado__titulo">Este trecho não está disponível</h1>
          <p className="estado__texto">{erro}</p>
        </div>
      </main>
    );
  }

  if (!recorte) {
    return (
      <main className="rolagem rolagem--pagina" aria-busy="true">
        <div className="estado">
          <div className="girando" aria-hidden="true" />
          <p className="estado__texto">Abrindo o trecho…</p>
        </div>
      </main>
    );
  }

  const guardar = (el: HTMLMediaElement | null) => {
    midia.current = el;
  };
  return (
    <main className="rolagem rolagem--pagina">
      <article className="reu-recorte">
        <p className="reu-rotulo">
          Trecho de reunião · {recorte.data.split("-").reverse().join("/")} · {hms(recorte.inicio)} a {hms(recorte.fim)}
        </p>
        <h1 className="reu-recorte__titulo">
          {recorte.titulo}
          <span className="ponto">.</span>
        </h1>
        {recorte.texto && <blockquote className="reu-recorte__fala">“{recorte.texto}”</blockquote>}
        {recorte.audio ? (
          <>
            <audio className="reu-recorte__midia" ref={guardar} controls preload="metadata" src={recorte.audio} />
            <div className="estado__acoes">
              <button className="botao botao--contorno" onClick={ouvirDeNovo}>
                Ouvir o trecho de novo
              </button>
            </div>
          </>
        ) : (
          <p className="reu-nota" role="note">
            O áudio deste trecho precisa de um link novo. Peça a quem enviou para criar o recorte de novo.
          </p>
        )}
        <p className="reu-nota">
          Só este trecho foi compartilhado com você. O link vale até {new Date(recorte.expira_em).toLocaleDateString("pt-BR")}. Feito com o ipd-notes, da
          Oficina IPD.
        </p>
      </article>
    </main>
  );
}
