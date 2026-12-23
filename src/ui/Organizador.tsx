"use client";

import { useMemo, useRef, useState } from "react";
import { api } from "./api";
import { Icone } from "./icones";
import { pastaDoCaminho, tituloDoCaminho } from "./util";

const SO_TAGS = "\u0000so-tags";

type Pasta = { pasta: string; descricao: string };
type Sugestao = { caminho: string; pasta: string; tags: string[]; motivo: string };
type Etapa = "inicio" | "pensando" | "revisar" | "aplicando" | "pronto";

/**
 * Organizador com IA: propõe pastas e tags; nada muda até a pessoa aprovar.
 * Passos: 1) plano de pastas  2) cada nota ganha uma sugestão  3) revisar e aplicar.
 */
export function Organizador({ aoFechar, aoAplicar, totalSoltas, total }: { aoFechar: () => void; aoAplicar: () => void; totalSoltas: number; total: number }) {
  const [etapa, setEtapa] = useState<Etapa>("inicio");
  const [escopo, setEscopo] = useState<"soltas" | "todas">(totalSoltas > 0 ? "soltas" : "todas");
  const [erro, setErro] = useState<string | null>(null);
  const [plano, setPlano] = useState<Pasta[]>([]);
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [fora, setFora] = useState<Set<string>>(() => new Set());
  const [progresso, setProgresso] = useState({ feito: 0, total: 0, texto: "" });
  const [resultado, setResultado] = useState({ movidas: 0, falhas: 0 });
  const parar = useRef(false);

  async function comecar() {
    setErro(null);
    setEtapa("pensando");
    parar.current = false;
    try {
      setProgresso({ feito: 0, total: 0, texto: "Lendo os assuntos e montando o plano de pastas…" });
      const p = await api.organizarPlano(escopo);
      if (!p.total) {
        setErro(escopo === "soltas" ? "Não há notas soltas para organizar. Tente com todas as notas." : "Ainda não há notas para organizar.");
        setEtapa("inicio");
        return;
      }
      setPlano(p.plano);
      const achadas: Sugestao[] = [];
      for (let i = 0; i < p.caminhos.length && !parar.current; i += 50) {
        setProgresso({ feito: i, total: p.caminhos.length, texto: "Escolhendo a pasta de cada nota…" });
        const lote = await api.organizarClassificar(p.plano, p.caminhos.slice(i, i + 50));
        achadas.push(...lote);
        setSugestoes([...achadas]);
      }
      setSugestoes(achadas);
      setEtapa("revisar");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A IA não respondeu. Tente de novo.");
      setEtapa(sugestoes.length ? "revisar" : "inicio");
    }
  }

  async function aplicar() {
    const itens = sugestoes.filter((s) => !fora.has(s.caminho));
    setEtapa("aplicando");
    setErro(null);
    let movidas = 0;
    let falhas = 0;
    try {
      for (let i = 0; i < itens.length; i += 20) {
        setProgresso({ feito: i, total: itens.length, texto: "Movendo as notas…" });
        const r = await api.organizarAplicar(itens.slice(i, i + 20));
        movidas += r.feitos.length;
        falhas += r.falhas.length;
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Parou no meio. O que já foi movido continua movido.");
    }
    setResultado({ movidas, falhas });
    setEtapa("pronto");
    aoAplicar();
  }

  const grupos = useMemo(() => {
    const mapa = new Map<string, Sugestao[]>();
    for (const s of sugestoes) {
      // Quem não muda de pasta (só ganha tags) vai para um grupo à parte, no fim.
      const chave = s.pasta === pastaDoCaminho(s.caminho) ? SO_TAGS : s.pasta;
      mapa.set(chave, [...(mapa.get(chave) ?? []), s]);
    }
    return [...mapa.entries()].sort((a, b) => Number(a[0] === SO_TAGS) - Number(b[0] === SO_TAGS) || a[0].localeCompare(b[0], "pt-BR"));
  }, [sugestoes]);
  const marcadas = sugestoes.length - fora.size;
  const alternar = (caminhos: string[], ligar: boolean) =>
    setFora((atual) => {
      const novo = new Set(atual);
      for (const c of caminhos) (ligar ? novo.delete(c) : novo.add(c));
      return novo;
    });

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && etapa !== "aplicando" && aoFechar()} onKeyDown={(e) => e.key === "Escape" && etapa !== "aplicando" && aoFechar()}>
      <div className="dialogo dialogo--largo" role="dialog" aria-modal="true" aria-labelledby="org-titulo">
        <div className="dialogo__cabeca">
          <div>
            <h2 className="dialogo__titulo" id="org-titulo">
              Organizar com IA
            </h2>
            <p className="dialogo__texto">A IA lê os assuntos, sugere as pastas e onde cada nota fica. Você revisa antes; nada muda sem o seu ok.</p>
          </div>
          <button className="botao-icone" aria-label="Fechar" onClick={aoFechar} disabled={etapa === "aplicando"} autoFocus>
            <Icone.Fechar />
          </button>
        </div>

        {erro && (
          <p className="erro-campo" role="alert">
            {erro}
          </p>
        )}

        {etapa === "inicio" && (
          <>
            <div className="org__escolha" role="radiogroup" aria-label="O que organizar">
              <button className="cartao" role="radio" aria-checked={escopo === "soltas"} disabled={totalSoltas === 0} onClick={() => setEscopo("soltas")}>
                <span className="cartao__titulo">Só as soltas e importadas</span>
                <span className="cartao__resumo">Notas sem pasta e as que vieram de uma importação. O que você já arrumou fica como está.</span>
                <span className="cartao__meta">{totalSoltas} notas</span>
              </button>
              <button className="cartao" role="radio" aria-checked={escopo === "todas"} onClick={() => setEscopo("todas")}>
                <span className="cartao__titulo">Todas as notas</span>
                <span className="cartao__resumo">Repensa a organização inteira. O diário não entra.</span>
                <span className="cartao__meta">{total} notas</span>
              </button>
            </div>
            <p className="estado__nota">
              Para sugerir, o título, as tags e a primeira linha de cada nota são enviados à Claude (Anthropic), com a chave de IA configurada neste
              ipd-notes. O texto completo das notas não é enviado.
            </p>
            <div className="dialogo__acoes">
              <button className="botao botao--grande" onClick={() => void comecar()}>
                <Icone.Organizar /> Sugerir organização
              </button>
            </div>
          </>
        )}

        {(etapa === "pensando" || etapa === "aplicando") && (
          <div className="org__andamento" aria-live="polite">
            <div className="girando" aria-hidden="true" />
            <div>
              <p className="dialogo__texto">{progresso.texto}</p>
              {progresso.total > 0 && (
                <>
                  <div className="barra-progresso" aria-hidden="true">
                    <span style={{ width: `${Math.round((progresso.feito / progresso.total) * 100)}%` }} />
                  </div>
                  <p className="estado__nota">
                    {progresso.feito} de {progresso.total}
                  </p>
                </>
              )}
            </div>
            {etapa === "pensando" && progresso.total > 0 && (
              <button className="botao botao--contorno" onClick={() => (parar.current = true)}>
                Parar e revisar o que já tem
              </button>
            )}
          </div>
        )}

        {etapa === "revisar" && (
          <>
            {plano.length > 0 && (
              <details className="org__plano">
                <summary className="rotulo">Plano de pastas · {plano.length}</summary>
                <dl>
                  {plano.map((p) => (
                    <div key={p.pasta}>
                      <dt>{p.pasta}</dt>
                      <dd>{p.descricao}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
            {sugestoes.length === 0 ? (
              <p className="dialogo__texto">A IA não achou nada para mudar: do jeito que está já faz sentido.</p>
            ) : (
              <div className="org__grupos">
                {grupos.map(([pasta, itens]) => {
                  const todos = itens.every((s) => !fora.has(s.caminho));
                  return (
                    <section key={pasta} className="org__grupo">
                      <label className="org__pasta">
                        <input type="checkbox" checked={todos} onChange={(e) => alternar(itens.map((s) => s.caminho), e.target.checked)} />
                        {pasta === SO_TAGS ? <Icone.Tag tamanho={15} /> : <Icone.Pasta tamanho={15} />}
                        <span>{pasta === SO_TAGS ? "Ficam onde estão, só ganham tags" : pasta || "Sem pasta"}</span>
                        <span className="item__conta">{itens.length}</span>
                      </label>
                      {itens.map((s) => (
                        <label key={s.caminho} className="org__nota">
                          <input type="checkbox" checked={!fora.has(s.caminho)} onChange={(e) => alternar([s.caminho], e.target.checked)} />
                          <span className="org__nome">{tituloDoCaminho(s.caminho)}</span>
                          {pasta !== SO_TAGS && (
                            <span className="org__de">{s.caminho.includes("/") ? `estava em ${pastaDoCaminho(s.caminho)}` : "estava sem pasta"}</span>
                          )}
                          {s.tags.map((t) => (
                            <span key={t} className="chip chip--texto">
                              #{t}
                            </span>
                          ))}
                          {s.motivo && <span className="org__motivo">{s.motivo}</span>}
                        </label>
                      ))}
                    </section>
                  );
                })}
              </div>
            )}
            <div className="dialogo__acoes">
              <button className="botao botao--grande" disabled={marcadas === 0} onClick={() => void aplicar()}>
                Aplicar em {marcadas} {marcadas === 1 ? "nota" : "notas"}
              </button>
              <button className="botao botao--contorno botao--grande" onClick={aoFechar}>
                Não mudar nada
              </button>
            </div>
            <p className="estado__nota">Mover não quebra links: eles apontam pelo nome da nota. Dá para mover de volta a qualquer momento.</p>
          </>
        )}

        {etapa === "pronto" && (
          <>
            <p className="dialogo__texto">
              {resultado.movidas} {resultado.movidas === 1 ? "nota organizada" : "notas organizadas"}.
              {resultado.falhas > 0 && ` ${resultado.falhas} não puderam ser movidas (provavelmente já existe nota com o mesmo nome no destino).`}
            </p>
            <div className="dialogo__acoes">
              <button className="botao botao--grande" onClick={aoFechar}>
                Ver minhas notas
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
