/**
 * Modelos de nota: o texto inicial de uma nota nova.
 * Os de fábrica estão aqui. Qualquer nota na pasta "Modelos" também vira modelo,
 * nos dois modos (local e online), sem tabela nova: é só uma nota.
 */

export const PASTA_DE_MODELOS = "Modelos";

export type Modelo = {
  id: string;
  nome: string;
  descricao: string;
  corpo: (quando: Date) => string;
};

export function dataCurta(quando: Date): string {
  const d = String(quando.getDate()).padStart(2, "0");
  const m = String(quando.getMonth() + 1).padStart(2, "0");
  return `${d}-${m}-${quando.getFullYear()}`;
}

function dataPorExtenso(quando: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(quando);
}

/** Cada linha já tem um texto-guia: item vazio some no editor visual. */
const linhas = (...l: string[]) => `${l.join("\n")}\n`;

export const MODELOS: Modelo[] = [
  {
    id: "reuniao",
    nome: "Reunião",
    descricao: "Pauta, anotações, decisões e próximos passos",
    corpo: (q) =>
      linhas(
        `Data: ${dataPorExtenso(q)}`,
        "",
        "Pessoas: quem estava.",
        "",
        "## Pauta",
        "",
        "- Assunto que precisa sair resolvido",
        "",
        "## Anotações",
        "",
        "O que foi dito de importante.",
        "",
        "## Decisões",
        "",
        "- O que ficou combinado",
        "",
        "## Próximos passos",
        "",
        "- [ ] Quem faz o quê, até quando",
      ),
  },
  {
    id: "projeto",
    nome: "Projeto",
    descricao: "Objetivo, entregas, prazos e pessoas",
    corpo: () =>
      linhas(
        "## Objetivo",
        "",
        "O que muda quando este projeto terminar.",
        "",
        "## Por que agora",
        "",
        "O motivo de começar agora e não depois.",
        "",
        "## Entregas",
        "",
        "- [ ] Primeira entrega",
        "",
        "## Prazos",
        "",
        "- Marco e data",
        "",
        "## Pessoas",
        "",
        "- Quem decide, quem faz",
        "",
        "## Links",
        "",
        "- Documentos, pastas e conversas",
      ),
  },
  {
    id: "ideia",
    nome: "Ideia",
    descricao: "A ideia, por que importa e o primeiro passo",
    corpo: () =>
      linhas(
        "## A ideia",
        "",
        "Em uma ou duas frases.",
        "",
        "## Por que importa",
        "",
        "Quem ganha com isso e quanto.",
        "",
        "## O primeiro passo",
        "",
        "- [ ] A menor coisa que dá para fazer esta semana",
      ),
  },
  {
    id: "semana",
    nome: "Planejamento da semana",
    descricao: "Três prioridades, compromissos, tarefas e revisão",
    corpo: (q) =>
      linhas(
        `Semana de ${dataPorExtenso(q)}.`,
        "",
        "## Três prioridades",
        "",
        "1. A mais importante",
        "2. A segunda",
        "3. A terceira",
        "",
        "## Compromissos",
        "",
        "- Dia, hora e com quem",
        "",
        "## Tarefas",
        "",
        "- [ ] Tarefa",
        "",
        "## Revisão de sexta",
        "",
        "O que andou, o que travou, o que fica para a próxima.",
      ),
  },
];

export function ehModelo(pasta: string): boolean {
  return pasta === PASTA_DE_MODELOS || pasta.startsWith(`${PASTA_DE_MODELOS}/`);
}

/** Nome da nota quando a pessoa escolhe um modelo sem digitar nada. */
export function tituloPadrao(nome: string, quando: Date): string {
  return `${nome} ${dataCurta(quando)}`;
}

/**
 * Texto de um modelo da própria pessoa: tira o cabeçalho (tags e fixada do modelo
 * não passam para a nota nova) e troca {{data}} e {{titulo}}.
 */
export function corpoDoModeloPessoal(corpo: string, titulo: string, quando: Date): string {
  const semCabecalho = corpo.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  return semCabecalho.replace(/\{\{\s*data\s*\}\}/gi, dataPorExtenso(quando)).replace(/\{\{\s*titulo\s*\}\}/gi, titulo);
}
