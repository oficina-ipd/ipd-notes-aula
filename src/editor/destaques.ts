import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { pareceCorHex } from "../core/referencias";

const TAG = /(^|[\s(])(#[\p{L}\p{N}_\-/]*\p{L}[\p{L}\p{N}_\-/]*)/gu;

/** Destaca #tags no texto (só visual; o Markdown não muda). */
export const DestaqueDeTags = Extension.create({
  name: "destaqueDeTags",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("ipd-tags"),
        props: {
          decorations(state) {
            const decoracoes: Decoration[] = [];
            state.doc.descendants((no, pos, pai) => {
              if (!no.isText || !no.text) return;
              if (pai?.type.spec.code || no.marks.some((m) => m.type.spec.code || m.type.name === "code" || m.type.name === "link")) return;
              for (const m of no.text.matchAll(TAG)) {
                if (pareceCorHex(m[2].slice(1))) continue;
                const inicio = pos + m.index! + m[1].length;
                decoracoes.push(Decoration.inline(inicio, inicio + m[2].length, { class: "tag-texto" }));
              }
            });
            return DecorationSet.create(state.doc, decoracoes);
          },
        },
      }),
    ];
  },
});
