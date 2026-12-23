import type { AnyExtension, NodeViewRenderer } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import { WikiLink, type OpcoesWikiLink } from "./wikilink";
import { DestaqueDeTags } from "./destaques";
import { CampoSeguroNo } from "./campo-seguro";

export type OpcoesExtensoes = {
  aoAbrirLink?: OpcoesWikiLink["aoAbrir"];
  /** Converte o caminho salvo no Markdown no endereço para mostrar a imagem. */
  enderecoDaImagem?: (src: string) => string;
  /** Desenho do campo seguro (React). Nos testes fica sem, e o Markdown sai igual. */
  vistaDoCampoSeguro?: NodeViewRenderer;
};

/** Imagem que guarda o caminho original no Markdown e mostra pelo servidor local. */
function imagem(enderecoDaImagem: (src: string) => string) {
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        src: {
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute("data-src") ?? el.getAttribute("src"),
          renderHTML: (attrs: { src?: string | null }) =>
            attrs.src ? { src: enderecoDaImagem(attrs.src), "data-src": attrs.src } : {},
        },
      };
    },
  }).configure({ allowBase64: false, inline: false });
}

/** Mesmo conjunto no navegador e nos testes, para o Markdown sair igual nos dois. */
export function extensoesDoEditor(opcoes: OpcoesExtensoes = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      underline: false, // Markdown não tem sublinhado
      link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } },
      heading: { levels: [1, 2, 3, 4] },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    imagem(opcoes.enderecoDaImagem ?? ((s) => s)),
    WikiLink.configure({ aoAbrir: opcoes.aoAbrirLink ?? (() => {}) }),
    DestaqueDeTags,
    CampoSeguroNo.configure({ vista: opcoes.vistaDoCampoSeguro ?? null }),
  ];
}
