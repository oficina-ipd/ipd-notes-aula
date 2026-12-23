"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Icone } from "./icones";
import { itensDoSumario, type ItemDoSumario } from "./sumario-itens";

type Props = {
  /** O artigo da nota. O sumário lê os títulos do editor visual que está dentro dele. */
  documento: RefObject<HTMLElement | null>;
  /** Muda quando outra nota abre ou o editor é remontado. */
  chave: string;
};

const MINIMO = 2;

/**
 * Sumário da nota: os títulos (#, ##, ###) viram uma lista para pular de trecho em trecho.
 * Tela larga: fica fixo à direita. Celular e tela menor: um botão abre a lista.
 */
export function Sumario({ documento, chave }: Props) {
  const [itens, setItens] = useState<ItemDoSumario[]>([]);
  const [ativo, setAtivo] = useState(0);
  const [aberto, setAberto] = useState(false);
  const titulos = useRef<HTMLElement[]>([]);
  const raiz = useRef<HTMLElement | null>(null);

  // Lê os títulos agora e de novo sempre que o texto muda (com uma folga para não pesar na digitação).
  useEffect(() => {
    setAberto(false);
    setAtivo(0);
    const doc = documento.current;
    if (!doc) return;
    let espera: ReturnType<typeof setTimeout> | null = null;
    const ler = () => {
      const conteudo = doc.querySelector(".conteudo");
      const lista = conteudo ? Array.from(conteudo.querySelectorAll<HTMLElement>("h1, h2, h3")) : [];
      titulos.current = lista;
      setItens(itensDoSumario(lista.map((h) => ({ nivel: Number(h.tagName.slice(1)), texto: h.textContent ?? "" }))));
    };
    const agendar = () => {
      if (espera) clearTimeout(espera);
      espera = setTimeout(ler, 300);
    };
    ler();
    const observador = new MutationObserver(agendar);
    observador.observe(doc, { childList: true, subtree: true, characterData: true });
    return () => {
      observador.disconnect();
      if (espera) clearTimeout(espera);
    };
  }, [documento, chave]);

  // Marca o trecho que está na tela.
  useEffect(() => {
    const rolagem = documento.current?.closest(".rolagem");
    if (!rolagem || itens.length < MINIMO) return;
    let quadro = 0;
    const medir = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const topo = rolagem.getBoundingClientRect().top + 96;
        let atual = 0;
        titulos.current.forEach((h, i) => {
          if (h.getBoundingClientRect().top <= topo) atual = i;
        });
        setAtivo(atual);
      });
    };
    medir();
    rolagem.addEventListener("scroll", medir, { passive: true });
    return () => {
      rolagem.removeEventListener("scroll", medir);
      cancelAnimationFrame(quadro);
    };
  }, [documento, itens]);

  // Fecha a lista ao tocar fora dela ou apertar Esc.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  if (itens.length < MINIMO) return null;

  function ir(i: number) {
    titulos.current[i]?.scrollIntoView({ behavior: "smooth", block: "start" });
    setAtivo(i);
    setAberto(false);
  }

  return (
    <nav ref={raiz} className={`sumario${aberto ? " sumario--aberto" : ""}`} aria-label="Sumário da nota">
      <button type="button" className="sumario__botao" aria-expanded={aberto} aria-controls="sumario-lista" onClick={() => setAberto((a) => !a)}>
        <Icone.Lista tamanho={18} />
        <span>Sumário</span>
      </button>
      <div className="sumario__painel" id="sumario-lista">
        <p className="rotulo">Nesta nota · {itens.length}</p>
        <ol className="sumario__lista">
          {itens.map((item, i) => (
            <li key={i}>
              <button
                type="button"
                className={`sumario__item sumario__item--n${item.recuo}${i === ativo ? " sumario__item--ativo" : ""}`}
                aria-current={i === ativo ? "location" : undefined}
                onClick={() => ir(i)}
              >
                {item.texto}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}
