import { Node, mergeAttributes, type NodeViewRenderer } from "@tiptap/core";
import { blocoDoCampo, cifraValida, lerConteudoDoCampo, limparRotulo, marcadorDoCampo } from "../core/campo-seguro";

export type OpcoesCampoSeguro = {
  /** Desenho do campo na tela (React, só no navegador). Sem ele, vira um bloco simples. */
  vista: NodeViewRenderer | null;
};

// Só o formato que o próprio app grava vira campo. Outro bloco "ipd-seguro" (mal formado,
// com ~~~ ou recuado) continua como bloco de código, intacto, e mesmo assim é redigido no servidor.
const BLOCO = /^```ipd-seguro[ \t]*\n([^\n]*\n)?([^\n]*)\n```[ \t]*(?=\n|$)/;

/**
 * Campo seguro no editor visual: um bloco que guarda o rótulo e o valor cifrado ("v1:…").
 * O valor aberto nunca entra no documento; ele só existe na tela enquanto a pessoa olha.
 */
export const CampoSeguroNo = Node.create<OpcoesCampoSeguro>({
  name: "campoSeguro",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { vista: null };
  },

  addAttributes() {
    return {
      rotulo: { default: null },
      cifra: { default: "" },
    };
  },

  parseHTML() {
    return [
      {
        tag: "div[data-campo-seguro]",
        getAttrs: (el) => {
          const cifra = (el as HTMLElement).getAttribute("data-cifra") ?? "";
          if (!cifraValida(cifra)) return false;
          return { cifra, rotulo: limparRotulo((el as HTMLElement).getAttribute("data-rotulo")) };
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { rotulo, cifra } = node.attrs as { rotulo: string | null; cifra: string };
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-campo-seguro": "",
        "data-cifra": cifra,
        ...(rotulo ? { "data-rotulo": rotulo } : {}),
        class: "campo-seguro",
      }),
      marcadorDoCampo(rotulo),
    ];
  },

  // Copiar para outro app leva só o marcador, nunca a cifra nem o valor.
  renderText({ node }) {
    return marcadorDoCampo((node.attrs as { rotulo: string | null }).rotulo);
  },

  markdownTokenizer: {
    name: "campoSeguro",
    level: "block",
    start: (src: string) => src.indexOf("```ipd-seguro"),
    tokenize(src: string) {
      const m = BLOCO.exec(src);
      if (!m) return undefined;
      const campo = lerConteudoDoCampo(`${m[1] ?? ""}${m[2]}`);
      if (!campo) return undefined;
      return { type: "campoSeguro", raw: m[0], rotulo: campo.rotulo, cifra: campo.cifra };
    },
  },

  parseMarkdown(token) {
    const t = token as unknown as { rotulo: string | null; cifra: string };
    return { type: "campoSeguro", attrs: { rotulo: t.rotulo ?? null, cifra: t.cifra } };
  },

  renderMarkdown(node) {
    const { rotulo, cifra } = (node.attrs ?? {}) as { rotulo?: string | null; cifra?: string };
    return cifra && cifraValida(cifra) ? blocoDoCampo({ rotulo: rotulo ?? null, cifra }) : "";
  },

  addNodeView() {
    return this.options.vista;
  },
});
