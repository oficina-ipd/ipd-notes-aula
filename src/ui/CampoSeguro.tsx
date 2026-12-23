"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { NodeViewWrapper, type Editor, type NodeViewProps } from "@tiptap/react";
import { limparRotulo, MAX_ROTULO } from "@/core/campo-seguro";
import { ErroDeFrase, MAX_VALOR } from "@/core/campo-seguro-cripto";
import {
  abrirCofre,
  cifrarCampo,
  cofreAberto,
  copiarComPrazo,
  ouvirCofre,
  revelarCampo,
  SEGUNDOS_NA_COPIA,
  temFraseNesteAparelho,
  trancarCofre,
} from "./chave-dos-campos";
import { Icone } from "./icones";

export const AVISO_DA_FRASE = "Se esquecer a frase, ninguém recupera esses campos, nem o suporte.";
const MIN_FRASE = 10;
const SEGUNDOS_A_MOSTRA = 30;

function useCofreAberto(): boolean {
  return useSyncExternalStore(ouvirCofre, cofreAberto, () => false);
}

function mensagemDe(e: unknown, padrao: string): string {
  return e instanceof Error && e.message ? e.message : padrao;
}

/** Primeiro campo seguro do documento: serve para conferir a frase antes de criar outro. */
function amostraDoDocumento(editor: Editor): string | null {
  let achada: string | null = null;
  editor.state.doc.descendants((no) => {
    if (achada) return false;
    if (no.type.name === "campoSeguro" && typeof no.attrs.cifra === "string" && no.attrs.cifra) achada = no.attrs.cifra;
    return !achada;
  });
  return achada;
}

type Acao = "mostrar" | "copiar" | "editar";

/** O campo dentro da nota: rótulo, valor mascarado e as ações. O valor só existe aberto em memória. */
export function CampoSeguroVista({ node, editor, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const cifra = String(node.attrs.cifra ?? "");
  const rotulo = (node.attrs.rotulo as string | null) || null;
  const aberto = useCofreAberto();
  const [visivel, setVisivel] = useState<string | null>(null);
  const [pedido, setPedido] = useState<{ acao: Acao; aviso?: string } | null>(null);
  const [editando, setEditando] = useState<{ valor: string } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const podeEditar = editor.isEditable;

  // Trancou (tempo, aba escondida, saída da conta) ou a cifra mudou: esconde o que estava à mostra.
  useEffect(() => {
    if (!aberto) setVisivel(null);
  }, [aberto]);
  useEffect(() => setVisivel(null), [cifra]);
  useEffect(() => {
    if (visivel === null) return;
    const t = setTimeout(() => setVisivel(null), SEGUNDOS_A_MOSTRA * 1000);
    return () => clearTimeout(t);
  }, [visivel]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  async function executar(acao: Acao) {
    setAviso(null);
    if (!cofreAberto()) {
      setPedido({ acao });
      return;
    }
    setOcupado(true);
    try {
      const valor = await revelarCampo(cifra);
      if (acao === "mostrar") setVisivel(valor);
      else if (acao === "copiar") {
        await copiarComPrazo(valor);
        setAviso(`Copiado. A área de transferência é limpa em ${SEGUNDOS_NA_COPIA} s.`);
      } else setEditando({ valor });
    } catch (e) {
      if (e instanceof ErroDeFrase) setPedido({ acao, aviso: "Este campo foi cifrado com outra frase. Digite a frase dele." });
      else setAviso(mensagemDe(e, "Não deu para fazer isso agora."));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <NodeViewWrapper className={`campo-seguro${selected ? " campo-seguro--selecionado" : ""}`} data-campo-seguro="" contentEditable={false}>
      <span className="campo-seguro__icone" aria-hidden="true">
        <Icone.Cadeado />
      </span>
      <span className="campo-seguro__corpo">
        <span className="campo-seguro__nome">{rotulo ?? "Campo seguro"}</span>
        {visivel === null ? (
          <span className="campo-seguro__valor campo-seguro__valor--oculto" aria-label="Valor escondido">
            ••••••••
          </span>
        ) : (
          <code className="campo-seguro__valor" data-testid="valor-do-campo-seguro">
            <span className="campo-seguro__ponto" aria-hidden="true" />
            {visivel}
          </code>
        )}
        {aviso && (
          <span className="campo-seguro__aviso" role="status">
            {aviso}
          </span>
        )}
      </span>
      <span className="campo-seguro__acoes">
        {visivel === null ? (
          <button type="button" className="chip" disabled={ocupado} onClick={() => void executar("mostrar")}>
            Mostrar
          </button>
        ) : (
          <button type="button" className="chip" onClick={() => setVisivel(null)}>
            Esconder
          </button>
        )}
        <button type="button" className="chip" disabled={ocupado} onClick={() => void executar("copiar")}>
          Copiar
        </button>
        {podeEditar && (
          <button type="button" className="chip" disabled={ocupado} onClick={() => void executar("editar")}>
            Editar
          </button>
        )}
        {aberto && (
          <button type="button" className="chip" title="Tranca agora todos os campos seguros desta aba" onClick={trancarCofre}>
            Trancar
          </button>
        )}
      </span>

      {pedido && (
        <DialogoDaFrase
          amostra={cifra}
          aviso={pedido.aviso}
          aoFechar={() => setPedido(null)}
          aoAbrir={() => {
            const acao = pedido.acao;
            setPedido(null);
            void executar(acao);
          }}
        />
      )}
      {editando && (
        <DialogoDoCampo
          inicial={{ rotulo: rotulo ?? "", valor: editando.valor }}
          aoFechar={() => setEditando(null)}
          aoSalvar={(novo) => {
            updateAttributes({ rotulo: novo.rotulo, cifra: novo.cifra });
            setEditando(null);
          }}
          aoApagar={() => {
            setEditando(null);
            deleteNode();
          }}
        />
      )}
    </NodeViewWrapper>
  );
}

/** Botão da barra: confere ou cria a frase, pede rótulo e valor e insere o campo já cifrado. */
export function InserirCampoSeguro({ editor, aoFechar }: { editor: Editor; aoFechar: () => void }) {
  const [etapa, setEtapa] = useState<"frase" | "campo">(() => (cofreAberto() ? "campo" : "frase"));
  if (etapa === "frase") return <DialogoDaFrase amostra={amostraDoDocumento(editor)} aoFechar={aoFechar} aoAbrir={() => setEtapa("campo")} />;
  return (
    <DialogoDoCampo
      inicial={{ rotulo: "", valor: "" }}
      aoFechar={() => {
        aoFechar();
        editor.commands.focus();
      }}
      aoSalvar={({ rotulo, cifra }) => {
        editor.chain().focus().insertContent({ type: "campoSeguro", attrs: { rotulo, cifra } }).run();
        aoFechar();
      }}
    />
  );
}

function Veu({ titulo, idTitulo, aoFechar, children, alerta }: { titulo: string; idTitulo: string; aoFechar: () => void; children: React.ReactNode; alerta?: boolean }) {
  return createPortal(
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()} onKeyDown={(e) => e.key === "Escape" && aoFechar()}>
      <div className="dialogo dialogo--estreito" role={alerta ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={idTitulo}>
        <div className="dialogo__cabeca">
          <h2 className="dialogo__titulo" id={idTitulo}>
            {titulo}
          </h2>
          <button type="button" className="botao-icone" aria-label="Fechar" onClick={aoFechar}>
            <Icone.Fechar />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Pede a frase do cofre. Com `amostra` (ou com o controle deste aparelho), confere a frase antes de abrir.
 * Sem nenhum dos dois é a primeira vez: pede a frase duas vezes e mostra o aviso de que ninguém recupera.
 */
export function DialogoDaFrase({ amostra, aviso, aoAbrir, aoFechar }: { amostra?: string | null; aviso?: string; aoAbrir: () => void; aoFechar: () => void }) {
  const [primeiraVez] = useState(() => !amostra && !temFraseNesteAparelho());
  const [frase, setFrase] = useState("");
  const [repetir, setRepetir] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);

  async function abrir(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (primeiraVez) {
      if (frase.length < MIN_FRASE) return setErro(`Use pelo menos ${MIN_FRASE} caracteres. Uma frase com várias palavras é mais fácil de lembrar.`);
      if (frase !== repetir) return setErro("As duas frases não são iguais.");
    } else if (!frase) return setErro("Digite a frase do cofre.");
    setAbrindo(true);
    try {
      await abrirCofre(frase, amostra);
      aoAbrir();
    } catch (err) {
      setErro(mensagemDe(err, "Não deu para abrir o cofre."));
      setAbrindo(false);
    }
  }

  return (
    <Veu titulo={primeiraVez ? "Criar a frase do cofre" : "Abrir os campos seguros"} idTitulo="frase-do-cofre-titulo" aoFechar={aoFechar} alerta={primeiraVez}>
      <form onSubmit={abrir} className="campo-seguro-form">
        {primeiraVez ? (
          <>
            <p className="dialogo__texto">
              A frase do cofre cifra os campos seguros aqui no navegador. Ela é diferente da senha da conta e não vai para o servidor.
            </p>
            <p className="campo-seguro-form__alerta" role="note">
              <span className="campo-seguro__ponto" aria-hidden="true" />
              {AVISO_DA_FRASE}
            </p>
          </>
        ) : (
          <p className="dialogo__texto">{aviso ?? "Digite a frase do cofre. Ela fica aberta nesta aba até 5 minutos sem uso."}</p>
        )}
        <label className="campo campo-seguro-form__campo">
          <span className="campo-seguro-form__rotulo">Frase do cofre</span>
          <input type="password" autoComplete={primeiraVez ? "new-password" : "current-password"} autoFocus value={frase} onChange={(e) => setFrase(e.target.value)} maxLength={500} />
        </label>
        {primeiraVez && (
          <label className="campo campo-seguro-form__campo">
            <span className="campo-seguro-form__rotulo">Repita a frase</span>
            <input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} maxLength={500} />
          </label>
        )}
        {erro && (
          <p className="campo-seguro-form__erro" role="alert">
            {erro}
          </p>
        )}
        <div className="dialogo__acoes">
          <button type="submit" className="botao" disabled={abrindo}>
            {abrindo ? "Abrindo…" : primeiraVez ? "Criar e abrir" : "Abrir"}
          </button>
          <button type="button" className="botao botao--contorno" onClick={aoFechar}>
            Cancelar
          </button>
        </div>
      </form>
    </Veu>
  );
}

/** Rótulo e valor de um campo. O valor é cifrado aqui, antes de entrar na nota. */
function DialogoDoCampo({
  inicial,
  aoSalvar,
  aoFechar,
  aoApagar,
}: {
  inicial: { rotulo: string; valor: string };
  aoSalvar: (novo: { rotulo: string | null; cifra: string }) => void;
  aoFechar: () => void;
  aoApagar?: () => void;
}) {
  const [rotulo, setRotulo] = useState(inicial.rotulo);
  const [valor, setValor] = useState(inicial.valor);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  const novo = !aoApagar;
  const valorRef = useRef<HTMLTextAreaElement>(null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!valor) {
      valorRef.current?.focus();
      return setErro("Escreva o valor que vai ficar protegido.");
    }
    if (valor.length > MAX_VALOR) return setErro(`O valor passa de ${MAX_VALOR} caracteres.`);
    setSalvando(true);
    try {
      const cifra = await cifrarCampo(valor);
      aoSalvar({ rotulo: limparRotulo(rotulo) || null, cifra });
    } catch (err) {
      setErro(mensagemDe(err, "Não deu para cifrar o campo."));
      setSalvando(false);
    }
  }

  return (
    <Veu titulo={novo ? "Novo campo seguro" : "Editar campo seguro"} idTitulo="campo-seguro-titulo" aoFechar={aoFechar}>
      <form onSubmit={salvar} className="campo-seguro-form">
        <label className="campo campo-seguro-form__campo">
          <span className="campo-seguro-form__rotulo">Rótulo (fica visível)</span>
          <input type="text" autoComplete="off" autoFocus={novo} placeholder="Ex.: Senha do roteador" value={rotulo} onChange={(e) => setRotulo(e.target.value)} maxLength={MAX_ROTULO} />
        </label>
        <label className="campo campo-seguro-form__campo">
          <span className="campo-seguro-form__rotulo">Valor (fica cifrado)</span>
          <textarea
            ref={valorRef}
            className="campo-seguro-form__valor"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            autoFocus={!novo}
            rows={3}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
        </label>
        <p className="dialogo__texto">Rótulo aparece em buscas e para a IA. O valor, nunca: no arquivo fica só o texto cifrado.</p>
        {erro && (
          <p className="campo-seguro-form__erro" role="alert">
            {erro}
          </p>
        )}
        <div className="dialogo__acoes">
          <button type="submit" className="botao" disabled={salvando}>
            {salvando ? "Cifrando…" : "Salvar"}
          </button>
          <button type="button" className="botao botao--contorno" onClick={aoFechar}>
            Cancelar
          </button>
          {aoApagar &&
            (confirmarApagar ? (
              <button type="button" className="botao botao--perigo" onClick={aoApagar}>
                Apagar de vez
              </button>
            ) : (
              <button type="button" className="botao botao--perigo" onClick={() => setConfirmarApagar(true)}>
                Apagar campo
              </button>
            ))}
        </div>
      </form>
    </Veu>
  );
}
