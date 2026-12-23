"use client";

import { useMemo, useRef, useState } from "react";
import { api } from "./api";
import { Icone } from "./icones";
import { tituloDoCaminho } from "./util";

type Sugestao = { de: string; para: string; motivo: string };
type Etapa = "inicio" | "pensando" | "revisar" | "aplicando" | "pronto";

const chaveDoPar = (s: Sugestao) => `${s.de}\u0000${s.para}`;
const pastaCurta = (c: string) => {
  const partes = c.split("/").slice(0, -1);
  return partes.length > 2 ? `… › ${partes.slice(-2).join(" › ")}` : partes.join(" › ");
};

/**
 * Ligar com IA: sugere ligações entre notas que falam do mesmo cliente, projeto ou pessoa.
 * A pessoa revisa; ao aplicar, cada nota de origem ganha uma seção "## Ligadas" com [[links]].
 */
export function Ligar({ aoFechar, aoAplicar }: { aoFechar: () => void; aoAplicar: () => void }) {
  const [etapa, setEtapa] = useState<Etapa>("inicio");
  const [escopo, setEscopo] = useState<"soltas" | "todas">("soltas");
  const [erro, setErro] = useState<string | null>(null);
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [fora, setFora] = useState<Set<string>>(() => new Set());
  const [progresso, setProgresso] = useState({ feito: 0, total: 0, texto: "" });
  const [resultado, setResultado] = useState({ ligacoes: 0, falhas: 0 });
  const parar = useRef(false);

  async function comecar() {
    setErro(null);
    setEtapa("pensando");
    parar.current = false;
    try {
      setProgresso({ feito: 0, total: 0, texto: "Lendo a biblioteca…" });
      const l = await api.ligarLista(escopo);
      if (!l.total) {
        setErro(escopo === "soltas" ? "Todas as notas já têm alguma ligação. Tente com todas as notas." : "Ainda não há notas para ligar.");
        setEtapa("inicio");
        return;
      }
      const achadas: Sugestao[] = [];
      for (let i = 0; i < l.caminhos.length && !parar.current; i += 30) {
        setProgresso({ feito: i, total: l.caminhos.length, texto: "Procurando notas que falam da mesma coisa…" });
        achadas.push(...(await api.ligarSugerir(l.caminhos.slice(i, i + 30))));
        setSugestoes([...achadas]);
      }
      // A mesma ligação pode vir dos dois lados em lotes diferentes: fica uma.
      const unicas = new Map<string, Sugestao>();
      for (const s of achadas) {
        const k = [s.de, s.para].sort().join("\u0000");
        if (!unicas.has(k)) unicas.set(k, s);
      }
      setSugestoes([...unicas.values()]);
      setEtapa("revisar");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A IA não respondeu. Tente de novo.");
      setEtapa(sugestoes.length ? "revisar" : "inicio");
    }
  }

  async function aplicar() {
    const marcadas = sugestoes.filter((s) => !fora.has(chaveDoPar(s)));
    const porOrigem = new Map<string, string[]>();
    for (const s of marcadas) porOrigem.set(s.de, [...(porOrigem.get(s.de) ?? []), s.para]);
    const itens = [...porOrigem.entries()].map(([de, para]) => ({ de, para }));
    setEtapa("aplicando");
    setErro(null);
    let ligacoes = 0;
    let falhas = 0;
    try {
      for (let i = 0; i < itens.length; i += 20) {
        setProgresso({ feito: i, total: itens.length, texto: "Gravando as ligações nas notas…" });
        const r = await api.ligarAplicar(itens.slice(i, i + 20));
        ligacoes += r.ligacoes;
        falhas += r.falhas.length;
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Parou no meio. O que já foi gravado continua.");
    }
    setResultado({ ligacoes, falhas });
    setEtapa("pronto");
    aoAplicar();
  }

  const grupos = useMemo(() => {
    const mapa = new Map<string, Sugestao[]>();
    for (const s of sugestoes) mapa.set(s.de, [...(mapa.get(s.de) ?? []), s]);
    return [...mapa.entries()].sort((a, b) => b[1].length - a[1].length || tituloDoCaminho(a[0]).localeCompare(tituloDoCaminho(b[0]), "pt-BR"));
  }, [sugestoes]);
  const marcadas = sugestoes.length - fora.size;
  const alternar = (chaves: string[], ligar: boolean) =>
    setFora((atual) => {
      const novo = new Set(atual);
      for (const c of chaves) (ligar ? novo.delete(c) : novo.add(c));
      return novo;
    });
  const notasTocadas = new Set(sugestoes.flatMap((s) => [s.de, s.para])).size;

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && etapa !== "aplicando" && aoFechar()} onKeyDown={(e) => e.key === "Escape" && etapa !== "aplicando" && aoFechar()}>
      <div className="dialogo dialogo--largo" role="dialog" aria-modal="true" aria-labelledby="ligar-titulo">
        <div className="dialogo__cabeca">
          <div>
            <h2 className="dialogo__titulo" id="ligar-titulo">
              Ligar notas com IA
            </h2>
            <p className="dialogo__texto">
              A IA procura notas que falam do mesmo cliente, projeto ou pessoa e sugere ligações. Você revisa; nada muda sem o seu ok.
            </p>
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
            <div className="org__escolha" role="radiogroup" aria-label="Quais notas analisar">
              <button className="cartao" role="radio" aria-checked={escopo === "soltas"} onClick={() => setEscopo("soltas")}>
                <span className="cartao__titulo">Só as notas sem ligação</span>
                <span className="cartao__resumo">As que ainda não apontam para nenhuma outra nem são citadas. O mais rápido para começar.</span>
              </button>
              <button className="cartao" role="radio" aria-checked={escopo === "todas"} onClick={() => setEscopo("todas")}>
                <span className="cartao__titulo">Todas as notas</span>
                <span className="cartao__resumo">Procura ligações novas também entre as que já têm alguma. O diário não entra.</span>
              </button>
            </div>
            <p className="estado__nota">
              Para sugerir, o título, a pasta, as tags e a primeira linha de cada nota vão para a Claude (Anthropic), com a chave de IA deste
              ipd-notes. O texto completo não é enviado. Ao aplicar, cada nota ganha no fim uma seção “Ligadas” com os links; dá para apagar como
              qualquer texto.
            </p>
            <div className="dialogo__acoes">
              <button className="botao botao--grande" onClick={() => void comecar()}>
                <Icone.Link /> Sugerir ligações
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
                    {etapa === "pensando" && sugestoes.length > 0 && ` · ${sugestoes.length} ligações achadas até agora`}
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
            {sugestoes.length === 0 ? (
              <p className="dialogo__texto">A IA não achou ligações fortes entre essas notas. Pelo nome e pela primeira linha, elas tratam de assuntos diferentes.</p>
            ) : (
              <>
                <p className="estado__nota">
                  {sugestoes.length} ligações entre {notasTocadas} notas. Desmarque o que não fizer sentido.
                </p>
                <div className="org__grupos">
                  {grupos.map(([de, itens]) => {
                    const chaves = itens.map(chaveDoPar);
                    const todas = chaves.every((c) => !fora.has(c));
                    return (
                      <section key={de} className="org__grupo">
                        <label className="org__pasta">
                          <input type="checkbox" checked={todas} onChange={(e) => alternar(chaves, e.target.checked)} />
                          <Icone.Nota tamanho={15} />
                          <span>{tituloDoCaminho(de)}</span>
                          <span className="org__de">{pastaCurta(de)}</span>
                        </label>
                        {itens.map((s) => (
                          <label key={chaveDoPar(s)} className="org__nota">
                            <input type="checkbox" checked={!fora.has(chaveDoPar(s))} onChange={(e) => alternar([chaveDoPar(s)], e.target.checked)} />
                            <Icone.Link tamanho={13} />
                            <span className="org__nome">{tituloDoCaminho(s.para)}</span>
                            <span className="org__de">{pastaCurta(s.para)}</span>
                            {s.motivo && <span className="org__motivo">{s.motivo}</span>}
                          </label>
                        ))}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
            <div className="dialogo__acoes">
              <button className="botao botao--grande" disabled={marcadas === 0} onClick={() => void aplicar()}>
                Ligar {marcadas} {marcadas === 1 ? "par" : "pares"}
              </button>
              <button className="botao botao--contorno botao--grande" onClick={aoFechar}>
                Não ligar nada
              </button>
            </div>
          </>
        )}

        {etapa === "pronto" && (
          <>
            <p className="dialogo__texto">
              {resultado.ligacoes} {resultado.ligacoes === 1 ? "ligação gravada" : "ligações gravadas"}. Abra a Rede para ver os fios.
              {resultado.falhas > 0 && ` ${resultado.falhas} notas não puderam ser alteradas (talvez tenham sido apagadas ou renomeadas agora).`}
            </p>
            <div className="dialogo__acoes">
              <button className="botao botao--grande" onClick={aoFechar}>
                Ver a rede
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
