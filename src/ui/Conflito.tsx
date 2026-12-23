"use client";

import { useMemo, useState } from "react";
import { diferencaDeLinhas } from "./util";

type Props = {
  titulo: string;
  minha: string;
  disco: string;
  ficarComMinha: () => Promise<void>;
  ficarComDisco: () => Promise<void>;
  guardarAmbas: () => Promise<void>;
};

/**
 * A nota mudou no disco (outro editor, celular, agente) enquanto havia texto não salvo aqui.
 * Nada é gravado até a pessoa escolher. As linhas diferentes aparecem destacadas.
 */
export function TelaDeConflito({ titulo, minha, disco, ficarComMinha, ficarComDisco, guardarAmbas }: Props) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const linhas = useMemo(() => diferencaDeLinhas(minha, disco), [minha, disco]);
  const soMinha = linhas.filter((l) => l.tipo !== "so-b");
  const soDisco = linhas.filter((l) => l.tipo !== "so-a");
  const diferentes = linhas.filter((l) => l.tipo !== "igual").length;

  const fazer = (nome: string, acao: () => Promise<void>) => async () => {
    setOcupado(nome);
    setErro(null);
    try {
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu certo. Seu texto continua aqui; tente de novo.");
      setOcupado(null);
    }
  };

  return (
    <div className="veu">
      <div className="dialogo dialogo--largo" role="alertdialog" aria-modal="true" aria-labelledby="conflito-titulo">
        <div className="dialogo__cabeca">
          <div>
            <h2 className="dialogo__titulo" id="conflito-titulo">
              “{titulo}” mudou em outro lugar
            </h2>
            <p className="dialogo__texto">
              Enquanto você escrevia, a nota foi alterada em outro lugar (outro aparelho, outro editor ou o agente). Nada foi
              gravado ainda. Escolha o que fazer: {diferentes} {diferentes === 1 ? "linha diferente" : "linhas diferentes"}.
            </p>
          </div>
        </div>

        <div className="conflito__colunas">
          <section className="conflito__coluna" aria-label="Sua versão">
            <div className="conflito__cabeca">
              <span>Sua versão</span>
              <span>não salva</span>
            </div>
            <pre className="conflito__texto">
              {soMinha.map((l, i) => (
                <span key={i} className={`conflito__linha${l.tipo === "so-a" ? " conflito__linha--diferente" : ""}`}>
                  {l.texto || " "}
                </span>
              ))}
            </pre>
          </section>
          <section className="conflito__coluna" aria-label="Versão no disco">
            <div className="conflito__cabeca">
              <span>Versão no disco</span>
              <span>a que está no arquivo agora</span>
            </div>
            <pre className="conflito__texto">
              {soDisco.map((l, i) => (
                <span key={i} className={`conflito__linha${l.tipo === "so-b" ? " conflito__linha--outra" : ""}`}>
                  {l.texto || " "}
                </span>
              ))}
            </pre>
          </section>
        </div>

        {erro && (
          <p className="erro-campo" role="alert">
            {erro}
          </p>
        )}

        <div className="dialogo__acoes">
          <button className="botao" disabled={!!ocupado} onClick={fazer("ambas", guardarAmbas)}>
            {ocupado === "ambas" ? "Guardando…" : "Guardar as duas"}
          </button>
          <button className="botao botao--contorno" disabled={!!ocupado} onClick={fazer("minha", ficarComMinha)}>
            {ocupado === "minha" ? "Salvando…" : "Ficar com a minha"}
          </button>
          <button className="botao botao--contorno" disabled={!!ocupado} onClick={fazer("disco", ficarComDisco)}>
            {ocupado === "disco" ? "Abrindo…" : "Ficar com a do disco"}
          </button>
        </div>
        <p className="estado__nota" style={{ marginTop: 14 }}>
          “Guardar as duas” cria uma nota nova com o seu texto e abre a versão do disco. Nada se perde.
        </p>
      </div>
    </div>
  );
}
