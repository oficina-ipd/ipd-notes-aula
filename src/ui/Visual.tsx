"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, ReactNodeViewRenderer, useEditor, type Editor } from "@tiptap/react";
import Placeholder from "@tiptap/extension-placeholder";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import { extensoesDoEditor } from "@/editor/extensoes";
import { documentoParaMarkdown, markdownParaDocumento } from "@/editor/markdown";
import { SugestaoDeLink, type ItemDeSugestao, type Ponte } from "@/editor/sugestao";
import { metaExistentes } from "@/editor/wikilink";
import type { ResumoNota } from "./api";
import { CampoSeguroVista, InserirCampoSeguro } from "./CampoSeguro";
import { Icone } from "./icones";
import { chave, enderecoDaImagem, filtrarPorTitulo, teclaCmd, tituloExibido } from "./util";

type Props = {
  inicial: string;
  pasta: string;
  notas: ResumoNota[];
  somenteLeitura?: boolean;
  aoMudar: () => void;
  aoAbrirLink: (titulo: string) => void;
  anexar: (arquivos: File[]) => Promise<string[]>;
  aoPronto: (api: ApiVisual | null) => void;
};

export type ApiVisual = {
  markdown: () => string;
  inserirLink: (titulo: string) => void;
  inserirTexto: (texto: string) => void;
  focar: () => void;
  inserirImagens: (srcs: string[]) => void;
};

type EstadoSugestao = {
  query: string;
  rect: DOMRect | null;
  comando: (item: ItemDeSugestao) => void;
};

export function Visual({ inicial, pasta, notas, somenteLeitura, aoMudar, aoAbrirLink, anexar, aoPronto }: Props) {
  const [sugestao, setSugestao] = useState<EstadoSugestao | null>(null);
  const [ativa, setAtiva] = useState(0);
  const [soltando, setSoltando] = useState(false);
  const [inserindoCampo, setInserindoCampo] = useState(false);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const criadoEm = useRef(Date.now());

  // Referências estáveis para callbacks usados dentro do editor.
  const ref = useRef({ aoMudar, aoAbrirLink, anexar, notas, sugestao, ativa });
  ref.current = { aoMudar, aoAbrirLink, anexar, notas, sugestao, ativa };

  const itens = useMemo(() => {
    if (!sugestao) return [];
    const lista = filtrarPorTitulo(notas, sugestao.query, 8).map((n) => ({ titulo: n.titulo, rotulo: tituloExibido(n), pasta: n.pasta, nova: false }));
    const q = sugestao.query.trim();
    if (q && !notas.some((n) => n.chave === chave(q))) lista.push({ titulo: q, rotulo: `Nova nota “${q}”`, pasta: "", nova: true });
    return lista;
  }, [sugestao, notas]);
  const itensRef = useRef(itens);
  itensRef.current = itens;

  const ponte = useMemo<Ponte>(
    () => ({
      abrir: (p: SuggestionProps<ItemDeSugestao>) => {
        setAtiva(0);
        setSugestao({ query: p.query, rect: p.clientRect?.() ?? null, comando: p.command });
      },
      atualizar: (p: SuggestionProps<ItemDeSugestao>) => {
        // Quem digita o link inteiro ("[[Nome]]") fecha a sugestão sozinho.
        if (p.query.endsWith("]]")) {
          const titulo = p.query.slice(0, -2).trim();
          if (titulo) p.command({ titulo, semEspaco: true });
          return;
        }
        setAtiva(0);
        setSugestao({ query: p.query, rect: p.clientRect?.() ?? null, comando: p.command });
      },
      tecla: (p: SuggestionKeyDownProps) => {
        const lista = itensRef.current;
        if (p.event.key === "Escape") {
          setSugestao(null);
          return true;
        }
        if (!lista.length) return false;
        if (p.event.key === "ArrowDown") {
          setAtiva((a) => (a + 1) % lista.length);
          return true;
        }
        if (p.event.key === "ArrowUp") {
          setAtiva((a) => (a - 1 + lista.length) % lista.length);
          return true;
        }
        if (p.event.key === "Enter" || p.event.key === "Tab") {
          const item = lista[ref.current.ativa] ?? lista[0];
          ref.current.sugestao?.comando({ titulo: item.titulo });
          return true;
        }
        return false;
      },
      fechar: () => setSugestao(null),
    }),
    [],
  );

  const enviarArquivos = async (editor: Editor, arquivos: File[], posicao?: number) => {
    const imagens = arquivos.filter((a) => a.type.startsWith("image/"));
    if (!imagens.length) return false;
    const srcs = await ref.current.anexar(imagens);
    const nos = srcs.map((src) => ({ type: "image", attrs: { src, alt: "" } }));
    if (!nos.length) return true;
    if (posicao !== undefined) editor.chain().focus().insertContentAt(posicao, nos).run();
    else editor.chain().focus().insertContent(nos).run();
    return true;
  };

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editable: !somenteLeitura,
    extensions: [
      ...extensoesDoEditor({
        aoAbrirLink: (t) => ref.current.aoAbrirLink(t),
        enderecoDaImagem: (src) => enderecoDaImagem(src, pasta),
        vistaDoCampoSeguro: ReactNodeViewRenderer(CampoSeguroVista),
      }),
      Placeholder.configure({ placeholder: "Escreva aqui. [[ liga a outra nota, # cria uma tag." }),
      SugestaoDeLink.configure({ ponte }),
    ],
    content: markdownParaDocumento(inicial),
    editorProps: {
      attributes: { class: "conteudo-editor", "aria-label": "Texto da nota", spellcheck: "true" },
      handlePaste(view, evento) {
        const arquivos = Array.from(evento.clipboardData?.files ?? []);
        if (arquivos.some((a) => a.type.startsWith("image/")) && editorAtual.current) {
          evento.preventDefault();
          void enviarArquivos(editorAtual.current, arquivos);
          return true;
        }
        // Texto em Markdown colado de outro lugar vira formatação de verdade.
        const html = evento.clipboardData?.getData("text/html");
        const texto = evento.clipboardData?.getData("text/plain") ?? "";
        const pareceMarkdown = /(^|\n)(#{1,4} |[-*+] |\d+\. |> |```|\|.+\|)|\*\*[^*]+\*\*|\[\[[^\]]+\]\]/.test(texto);
        if (!html && texto.includes("\n") && pareceMarkdown && editorAtual.current && !view.state.selection.$from.parent.type.spec.code) {
          evento.preventDefault();
          const doc = markdownParaDocumento(texto);
          editorAtual.current.chain().focus().insertContent(doc.content ?? []).run();
          return true;
        }
        return false;
      },
      handleDrop(view, evento) {
        const arquivos = Array.from((evento as DragEvent).dataTransfer?.files ?? []);
        if (!arquivos.length || !editorAtual.current) return false;
        evento.preventDefault();
        setSoltando(false);
        const pos = view.posAtCoords({ left: (evento as DragEvent).clientX, top: (evento as DragEvent).clientY })?.pos;
        void enviarArquivos(editorAtual.current, arquivos, pos);
        return true;
      },
    },
    autofocus: inicial.trim() === "" && !somenteLeitura ? "end" : false,
    // Ao abrir, extensões arrumam o documento (ex.: tabelas) sem a pessoa ter digitado nada.
    // Essas mudanças iniciais não contam como edição.
    onCreate: () => {
      criadoEm.current = Date.now();
    },
    onUpdate: ({ editor: e }) => {
      if (Date.now() - criadoEm.current < 400 && !e.isFocused) return;
      ref.current.aoMudar();
    },
  });

  const editorAtual = useRef<Editor | null>(null);
  editorAtual.current = editor;

  // Mantém atualizada a lista de notas que existem (link tracejado = nota ainda não criada).
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.storage.wikiLink.existentes = new Set(notas.map((n) => n.chave));
    editor.view.dispatch(editor.state.tr.setMeta(metaExistentes, true).setMeta("addToHistory", false));
  }, [editor, notas]);

  useEffect(() => {
    if (!editor) return;
    aoPronto({
      markdown: () => documentoParaMarkdown(editor.getJSON()),
      inserirLink: (titulo) => {
        editor
          .chain()
          .focus()
          .insertContent([
            { type: "wikiLink", attrs: { alvo: titulo } },
            { type: "text", text: " " },
          ])
          .run();
      },
      inserirTexto: (texto) => {
        const blocos = texto
          .split(/\n{2,}/)
          .map((b) => b.trim())
          .filter(Boolean)
          .map((b) => ({ type: "paragraph", content: [{ type: "text", text: b }] }));
        if (!blocos.length) return;
        if (editor.isEmpty) editor.chain().setContent(blocos).focus("end").run();
        else editor.chain().focus("end").insertContent(blocos).run();
      },
      focar: () => editor.commands.focus(),
      inserirImagens: (srcs) => editor.chain().focus().insertContent(srcs.map((src) => ({ type: "image", attrs: { src, alt: "" } }))).run(),
    });
    return () => aoPronto(null);
  }, [editor, aoPronto]);

  const ativo = (nome: string, attrs?: Record<string, unknown>) => editor?.isActive(nome, attrs) ?? false;
  const cmd = teclaCmd();

  return (
    <>
      {!somenteLeitura && (
        <div className="ferramentas" role="toolbar" aria-label="Formatação">
          <Botao rotulo="Título 1" ativo={ativo("heading", { level: 1 })} fazer={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Icone.T1 />
          </Botao>
          <Botao rotulo="Título 2" ativo={ativo("heading", { level: 2 })} fazer={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Icone.T2 />
          </Botao>
          <Botao rotulo="Título 3" ativo={ativo("heading", { level: 3 })} fazer={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}>
            <Icone.T3 />
          </Botao>
          <span className="ferramentas__separador" />
          <Botao rotulo={`Negrito (${cmd}B)`} ativo={ativo("bold")} fazer={() => editor?.chain().focus().toggleBold().run()}>
            <Icone.Negrito />
          </Botao>
          <Botao rotulo={`Itálico (${cmd}I)`} ativo={ativo("italic")} fazer={() => editor?.chain().focus().toggleItalic().run()}>
            <Icone.Italico />
          </Botao>
          <Botao rotulo="Riscado" ativo={ativo("strike")} fazer={() => editor?.chain().focus().toggleStrike().run()}>
            <Icone.Riscado />
          </Botao>
          <Botao rotulo={`Código (${cmd}E)`} ativo={ativo("code")} fazer={() => editor?.chain().focus().toggleCode().run()}>
            <Icone.Codigo />
          </Botao>
          <span className="ferramentas__separador" />
          <Botao rotulo="Lista" ativo={ativo("bulletList")} fazer={() => editor?.chain().focus().toggleBulletList().run()}>
            <Icone.Lista />
          </Botao>
          <Botao rotulo="Lista numerada" ativo={ativo("orderedList")} fazer={() => editor?.chain().focus().toggleOrderedList().run()}>
            <Icone.ListaNumerada />
          </Botao>
          <Botao rotulo="Lista de tarefas" ativo={ativo("taskList")} fazer={() => editor?.chain().focus().toggleTaskList().run()}>
            <Icone.Tarefa />
          </Botao>
          <Botao rotulo="Citação" ativo={ativo("blockquote")} fazer={() => editor?.chain().focus().toggleBlockquote().run()}>
            <Icone.Citacao />
          </Botao>
          <Botao rotulo="Bloco de código" ativo={ativo("codeBlock")} fazer={() => editor?.chain().focus().toggleCodeBlock().run()}>
            <Icone.BlocoCodigo />
          </Botao>
          <span className="ferramentas__separador" />
          <Botao
            rotulo="Tabela"
            ativo={ativo("table")}
            fazer={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <Icone.Tabela />
          </Botao>
          <Botao rotulo="Imagem" fazer={() => arquivoRef.current?.click()}>
            <Icone.Imagem />
          </Botao>
          <Botao rotulo="Divisória" fazer={() => editor?.chain().focus().setHorizontalRule().run()}>
            <Icone.Divisoria />
          </Botao>
          <Botao rotulo="Campo seguro (senha, código, token)" fazer={() => setInserindoCampo(true)}>
            <Icone.Cadeado />
          </Botao>
          {ativo("table") && (
            <>
              <span className="ferramentas__separador" />
              <button className="chip" onClick={() => editor?.chain().focus().addRowAfter().run()}>
                + linha
              </button>
              <button className="chip" onClick={() => editor?.chain().focus().addColumnAfter().run()}>
                + coluna
              </button>
              <button className="chip" onClick={() => editor?.chain().focus().deleteRow().run()}>
                − linha
              </button>
              <button className="chip" onClick={() => editor?.chain().focus().deleteColumn().run()}>
                − coluna
              </button>
            </>
          )}
          <input
            ref={arquivoRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
            multiple
            hidden
            onChange={(e) => {
              const arquivos = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (editor && arquivos.length) void enviarArquivos(editor, arquivos);
            }}
          />
        </div>
      )}

      <div
        className={`conteudo${soltando ? " zona-soltar" : ""}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) setSoltando(true);
        }}
        onDragLeave={() => setSoltando(false)}
      >
        <EditorContent editor={editor} />
      </div>

      {inserindoCampo && editor && <InserirCampoSeguro editor={editor} aoFechar={() => setInserindoCampo(false)} />}

      {sugestao && sugestao.rect && (
        <div
          className="sugestoes"
          role="listbox"
          aria-label="Ligar a uma nota"
          style={{ left: Math.min(sugestao.rect.left, window.innerWidth - 336), top: sugestao.rect.bottom + 6 }}
        >
          {itens.length === 0 && <div className="paleta__vazio">Digite o nome da nota.</div>}
          {itens.map((item, i) => (
            <button
              key={`${item.titulo}-${i}`}
              role="option"
              aria-selected={i === ativa}
              className={`opcao${i === ativa ? " opcao--ativa" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                sugestao.comando({ titulo: item.titulo });
              }}
              onMouseMove={() => setAtiva(i)}
            >
              <span className="opcao__icone">{item.nova ? <Icone.Mais /> : <Icone.Nota />}</span>
              <span className="opcao__corpo">
                <span className="opcao__rotulo">{item.rotulo}</span>
                {item.pasta && <span className="opcao__detalhe">{item.pasta}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Botao({ rotulo, ativo, fazer, children }: { rotulo: string; ativo?: boolean; fazer: () => void; children: React.ReactNode }) {
  return (
    <button
      className="botao-icone"
      aria-label={rotulo}
      title={rotulo}
      aria-pressed={ativo ?? undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={fazer}
    >
      {children}
    </button>
  );
}
