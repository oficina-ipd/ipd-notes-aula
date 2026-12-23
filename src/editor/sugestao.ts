import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";

export type ItemDeSugestao = { titulo: string; semEspaco?: boolean };

/** Liga o "[[" do editor à lista de sugestões desenhada em React. */
export type Ponte = {
  abrir: (p: SuggestionProps<ItemDeSugestao>) => void;
  atualizar: (p: SuggestionProps<ItemDeSugestao>) => void;
  tecla: (p: SuggestionKeyDownProps) => boolean;
  fechar: () => void;
};

export const chaveDaSugestao = new PluginKey("ipd-sugestao-link");

export const SugestaoDeLink = Extension.create<{ ponte: Ponte | null }>({
  name: "sugestaoDeLink",
  addOptions() {
    return { ponte: null };
  },
  addProseMirrorPlugins() {
    const ponte = () => this.options.ponte;
    return [
      Suggestion<ItemDeSugestao>({
        editor: this.editor,
        pluginKey: chaveDaSugestao,
        char: "[[",
        allowSpaces: true,
        allowedPrefixes: null,
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: "wikiLink", attrs: { alvo: props.titulo } },
              // Quem fechou o link digitando "]]" escolhe o próximo caractere; pela lista, já vem o espaço.
              ...(props.semEspaco ? [] : [{ type: "text", text: " " }]),
            ])
            .run();
        },
        items: () => [],
        render: () => ({
          onStart: (p) => ponte()?.abrir(p),
          onUpdate: (p) => ponte()?.atualizar(p),
          onKeyDown: (p) => ponte()?.tecla(p) ?? false,
          onExit: () => ponte()?.fechar(),
        }),
      }),
    ];
  },
});
