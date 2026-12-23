// O texto do diário de um dia. Não fala com o banco: a rota junta os fatos e chama isto.

export type TipoDoAcontecimento = "compromisso" | "pedido" | "convite" | "nota" | "reuniao" | "outro";

export type Acontecimento = {
  tipo: TipoDoAcontecimento;
  texto: string;
  projeto?: string;
};

const ROTULO: Record<TipoDoAcontecimento, string> = {
  compromisso: "Compromissos",
  pedido: "Pedidos",
  convite: "Convites",
  reuniao: "Reuniões",
  nota: "Notas do dia",
  outro: "Outros",
};

const ORDEM: TipoDoAcontecimento[] = ["compromisso", "reuniao", "pedido", "convite", "nota", "outro"];

export function marcaDoDia(data: string): string {
  return `<!-- coletado ${data} -->`;
}

function umaLinha(t: string): string {
  return t.replace(/\s+/g, " ").trim();
}

/** Markdown de um dia, agrupado por projeto e, dentro dele, por tipo. */
export function textoDoDia(data: string, itens: Acontecimento[]): string {
  const limpos = itens
    .map((i) => ({ ...i, texto: umaLinha(i.texto), projeto: umaLinha(i.projeto || "") || "Sem projeto" }))
    .filter((i) => i.texto);
  const linhas = [`## ${data}`, "", marcaDoDia(data), ""];
  if (!limpos.length) {
    linhas.push("Nada registrado neste dia.");
    return linhas.join("\n");
  }
  const porProjeto = new Map<string, Acontecimento[]>();
  for (const item of limpos) {
    const lista = porProjeto.get(item.projeto!) ?? [];
    lista.push(item);
    porProjeto.set(item.projeto!, lista);
  }
  for (const [projeto, lista] of porProjeto) {
    linhas.push(`### ${projeto}`, "");
    for (const tipo of ORDEM) {
      const doTipo = lista.filter((i) => i.tipo === tipo);
      if (!doTipo.length) continue;
      linhas.push(`**${ROTULO[tipo]}**`);
      for (const item of doTipo) linhas.push(`- ${item.texto}`);
      linhas.push("");
    }
  }
  return linhas.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
