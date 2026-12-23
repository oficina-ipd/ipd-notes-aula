import { Node, mergeAttributes, nodeInputRule, nodePasteRule } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type OpcoesWikiLink = {
  /** Chamado ao clicar num link: abre (ou cria) a nota. */
  aoAbrir: (titulo: string) => void;
};

export type ArmazenamentoWikiLink = {
  /** Chaves (título em minúsculas) das notas que existem, para marcar links sem nota. */
  existentes: Set<string>;
};

const WIKI = /^\[\[([^[\]|#\n]+)(#[^[\]|\n]*)?(?:\|([^[\]\n]+))?\]\]/;
export const chaveDeLink = (t: string) => t.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
export const metaExistentes = new PluginKey("ipd-wikilink-existentes");

declare module "@tiptap/core" {
  interface Storage {
    wikiLink: ArmazenamentoWikiLink;
  }
}

/** Link entre notas: [[Nome]], [[Nome#Seção]] ou [[Nome|texto]]. Guardado no Markdown como está. */
export const WikiLink = Node.create<OpcoesWikiLink, ArmazenamentoWikiLink>({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { aoAbrir: () => {} };
  },

  addStorage() {
    return { existentes: new Set<string>() };
  },

  addAttributes() {
    return {
      alvo: { default: "" },
      secao: { default: null },
      apelido: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-wiki]",
        getAttrs: (el) => ({
          alvo: (el as HTMLElement).getAttribute("data-wiki") ?? "",
          secao: (el as HTMLElement).getAttribute("data-secao"),
          apelido: (el as HTMLElement).getAttribute("data-apelido"),
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { alvo, secao, apelido } = node.attrs as { alvo: string; secao: string | null; apelido: string | null };
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-wiki": alvo,
        ...(secao ? { "data-secao": secao } : {}),
        ...(apelido ? { "data-apelido": apelido } : {}),
        class: "wikilink",
        role: "link",
        title: `Abrir “${alvo}”`,
      }),
      apelido || (secao ? `${alvo} › ${secao}` : alvo),
    ];
  },

  renderText({ node }) {
    return textoDoLink(node.attrs as AtributosLink);
  },

  markdownTokenizer: {
    name: "wikiLink",
    level: "inline",
    start: (src: string) => src.indexOf("[["),
    tokenize(src: string) {
      const m = WIKI.exec(src);
      if (!m) return undefined;
      return {
        type: "wikiLink",
        raw: m[0],
        alvo: m[1].trim(),
        secao: m[2] && m[2].length > 1 ? m[2].slice(1).trim() : null,
        apelido: m[3]?.trim() ?? null,
      };
    },
  },

  parseMarkdown(token) {
    const t = token as unknown as AtributosLink;
    return { type: "wikiLink", attrs: { alvo: t.alvo, secao: t.secao ?? null, apelido: t.apelido ?? null } };
  },

  renderMarkdown(node) {
    return textoDoLink(node.attrs as AtributosLink);
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: /\[\[([^[\]|#\n]+)(?:\|([^[\]\n]+))?\]\]$/,
        type: this.type,
        getAttributes: (m) => ({ alvo: m[1].trim(), apelido: m[2]?.trim() ?? null }),
      }),
    ];
  },

  addPasteRules() {
    return [
      nodePasteRule({
        find: /\[\[([^[\]|#\n]+)(?:\|([^[\]\n]+))?\]\]/g,
        type: this.type,
        getAttributes: (m) => ({ alvo: m[1].trim(), apelido: m[2]?.trim() ?? null }),
      }),
    ];
  },

  addProseMirrorPlugins() {
    const extensao = this;
    return [
      new Plugin({
        key: metaExistentes,
        props: {
          decorations(state) {
            const decoracoes: Decoration[] = [];
            state.doc.descendants((no, pos) => {
              if (no.type.name !== "wikiLink") return;
              const existe = extensao.storage.existentes.has(chaveDeLink(String(no.attrs.alvo)));
              if (!existe) decoracoes.push(Decoration.node(pos, pos + no.nodeSize, { class: "wikilink--nova" }));
            });
            return DecorationSet.create(state.doc, decoracoes);
          },
          handleClickOn(_view, _pos, no, _nodePos, evento) {
            if (no.type.name !== "wikiLink") return false;
            evento.preventDefault();
            extensao.options.aoAbrir(String(no.attrs.alvo));
            return true;
          },
          handleKeyDown(view, evento) {
            // Enter sobre um link selecionado abre a nota (atalho de teclado).
            if (evento.key !== "Enter" || evento.shiftKey || evento.metaKey || evento.ctrlKey) return false;
            const sel = view.state.selection as unknown as { node?: { type: { name: string }; attrs: Record<string, unknown> } };
            if (sel.node?.type.name !== "wikiLink") return false;
            extensao.options.aoAbrir(String(sel.node.attrs.alvo));
            return true;
          },
        },
      }),
    ];
  },
});

type AtributosLink = { alvo: string; secao?: string | null; apelido?: string | null };

export function textoDoLink({ alvo, secao, apelido }: AtributosLink): string {
  return `[[${alvo}${secao ? `#${secao}` : ""}${apelido ? `|${apelido}` : ""}]]`;
}
