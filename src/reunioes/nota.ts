// A reunião vira uma NOTA comum do ipd-notes: cabeçalho YAML com a ligação
// (`reuniao: <id>`), resumo por modelo, próximos passos como tarefas e a
// transcrição com horários em `hh:mm:ss` (clicar no horário toca o áudio).
// O Markdown sai no mesmo formato que o editor visual grava, para abrir e
// fechar a nota sem mudar o arquivo.
import { juntar } from "@/core/frontmatter";
import { tituloSeguro } from "@/core/nomes";
import type { Modelo } from "./modelos";
import { textoSemLinks } from "./identificacao";
import type { Fala, ItemDeLista, ItemDeTarefa, Reuniao, ResumoGuardado } from "./tipos";
import { hms, hojeSP, semAcento } from "./util";

export const PASTA_DAS_REUNIOES = "Reuniões";
export const TAG_DA_REUNIAO = "reuniao";
export const SUFIXO_NOVO_RESUMO = " (novo resumo)";

/** O que a nota precisa saber da reunião. */
type Vinculo = { falante: string; nome: string; papel: string; alvo?: string };
export type DadosDaNota = Pick<Reuniao, "id" | "titulo" | "data" | "duracao_seg" | "participantes" | "falas" | "resumo" | "resumo_erro"> & {
  vinculos?: Vinculo[];
  projetos?: string[];
};

// Caracteres que não podem aparecer em nome de nota (os mesmos de @/core/nomes).
const PROIBIDOS = /[\\/:*?"<>|#^[\]\u0000-\u001f\u007f]/g;
const TITULO_MAXIMO = 90;

/**
 * Nome da nota: "AAAA-MM-DD Título". O título é cortado para sobrar espaço
 * para o sufixo " (novo resumo)" e para o " (2)" de nome repetido, dentro do
 * limite de 120 caracteres das notas.
 */
export function nomeDaNota(data: string, titulo: string, sufixo = ""): string {
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : hojeSP();
  const limpo = String(titulo ?? "")
    .normalize("NFC")
    .replace(PROIBIDOS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "");
  const curto = [...limpo].slice(0, TITULO_MAXIMO).join("").replace(/[.\s]+$/, "");
  return tituloSeguro(`${dia} ${curto || "Reunião"}${sufixo}`);
}

const umaLinha = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim();
// Só o formato hh:mm:ss entra entre crases: nada vindo da IA fecha a crase e vira link.
const marcaTempo = (m: string | null | undefined) => (m && /^\d{1,2}:\d{2}(:\d{2})?$/.test(m) ? ` · \`${m}\`` : "");
// Texto que veio da IA, da transcrição ou de nomes: uma linha e sem links (só o app põe links na nota).
const inerte = (t: unknown) => textoSemLinks(umaLinha(t));
const dataBR = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split("-").reverse().join("/") : d);
const wiki = (titulo: string) => `[[${titulo}]]`;
const nomeDoFalante = (i: Vinculo) => i.alvo ? wiki(i.alvo) : textoSemLinks(i.nome || i.falante);

function linhaDeDados(r: DadosDaNota, modelo: Modelo): string {
  const partes = [`**Data:** ${dataBR(r.data)}`];
  if (r.duracao_seg != null) partes.push(`**Duração:** ${hms(r.duracao_seg)}`);
  partes.push(`**Modelo:** ${modelo.nome}`);
  const quem = r.vinculos
    ? [...new Set(r.vinculos.map((i) => `${nomeDoFalante(i)}${i.papel ? ` (${textoSemLinks(i.papel)})` : ""}`))]
    : (r.participantes || []).map(inerte).filter(Boolean);
  if (quem.length) partes.push(`**Participantes:** ${quem.join(", ")}`);
  return partes.join(" · ");
}

/** Blocos de Markdown do resumo (cada bloco é separado do seguinte por uma linha em branco). */
function blocosDoResumo(resumo: ResumoGuardado | null, modelo: Modelo, falhou: boolean, vinculos?: Vinculo[]): string[] {
  if (!resumo) {
    return [
      falhou
        ? "> **Resumo pendente.** A IA não conseguiu resumir esta reunião. A transcrição está logo abaixo; em Reuniões dá para tentar de novo."
        : "> **Resumo pendente.** A transcrição está logo abaixo; em Reuniões dá para pedir o resumo.",
    ];
  }
  const texto = inerte;
  const confirmados = new Map(vinculos?.filter((v) => v.alvo).map((v) => [semAcento(v.nome), v.alvo!]));
  const blocos: string[] = [];
  for (const s of modelo.secoes) {
    const v = resumo.secoes?.[s.chave];
    blocos.push(`## ${s.titulo}`);
    if (s.tipo === "texto") {
      const paragrafos = typeof v === "string" ? v.split(/\n\s*\n/).map(texto).filter(Boolean) : [];
      if (paragrafos.length) blocos.push(...paragrafos);
      else blocos.push("*Nada registrado.*");
      continue;
    }
    const itens = Array.isArray(v) ? v : [];
    if (!itens.length) {
      blocos.push("*Nada registrado.*");
      continue;
    }
    if (s.tipo === "tarefas") {
      blocos.push(
        (itens as ItemDeTarefa[])
          .map((it) => {
            const alvo = it.responsavel && confirmados.get(semAcento(umaLinha(it.responsavel)));
            const quem = alvo ? wiki(alvo) : it.responsavel ? `**${texto(it.responsavel)}**` : "*sem responsável*";
            const prazo = it.prazo ? ` · até ${texto(it.prazo)}` : "";
            return `- [${it.feita ? "x" : " "}] ${texto(it.tarefa)} — ${quem}${prazo}${marcaTempo(it.momento)}`;
          })
          .join("\n"),
      );
    } else {
      blocos.push((itens as ItemDeLista[]).map((it) => `- ${texto(it.texto)}${marcaTempo(it.momento)}`).join("\n"));
    }
  }
  return blocos;
}

export function resumoParaMarkdown(resumo: ResumoGuardado | null, modelo: Modelo, { falhou = false } = {}): string {
  return `${blocosDoResumo(resumo, modelo, falhou).join("\n\n")}\n`;
}

export function falasParaMarkdown(falas: Fala[], vinculos?: Vinculo[]): string {
  const mapa = new Map(vinculos?.map((v) => [v.falante, v]));
  return falas.map((s) => {
    const i = s.falante && mapa.get(s.falante);
    const nome = i ? `${nomeDoFalante(i)}: ` : s.falante ? `**${inerte(s.falante)}:** ` : "";
    return `- \`${hms(s.inicio)}\` ${nome}${inerte(s.texto)}`;
  }).join("\n");
}

/** O texto da nota sem o cabeçalho YAML (é o que o editor mostra). */
export function corpoDaNota(r: DadosDaNota, modelo: Modelo): string {
  const blocos = [
    linhaDeDados(r, modelo),
    ...(r.projetos?.length ? [`**Projetos ligados:** ${r.projetos.map(wiki).join(", ")}`] : []),
    ...blocosDoResumo(r.resumo, modelo, Boolean(r.resumo_erro), r.vinculos),
    "---",
    "## Transcrição",
    falasParaMarkdown(r.falas || [], r.vinculos) || "*Nenhuma fala reconhecida na gravação.*",
  ];
  return `${blocos.join("\n\n")}\n`;
}

/** O arquivo inteiro da nota: cabeçalho (ligação com a reunião, data e a tag) + corpo. */
export function textoDaNota(r: DadosDaNota, modelo: Modelo): string {
  return juntar({ bruto: `reuniao: ${r.id}\ndata: ${r.data}`, invalido: false }, corpoDaNota(r, modelo), { tags: [TAG_DA_REUNIAO] });
}

/** Texto de busca da reunião (coluna texto_busca): sem acento, minúsculo, tudo junto. */
export function textoBusca(r: Pick<Reuniao, "titulo" | "participantes" | "tags" | "resumo" | "falas" | "identidades">): string {
  const partes: string[] = [r.titulo, (r.participantes || []).join(" "), (r.tags || []).join(" ")];
  for (const i of r.identidades ?? []) partes.push(i.nome, i.papel);
  for (const v of Object.values(r.resumo?.secoes || {})) {
    if (Array.isArray(v)) {
      for (const it of v as Array<Partial<ItemDeLista & ItemDeTarefa>>) partes.push(it.texto || it.tarefa || "", it.responsavel || "");
    } else if (typeof v === "string") partes.push(v);
  }
  for (const f of r.falas || []) partes.push(`${f.falante || ""} ${f.texto}`);
  return semAcento(partes.filter(Boolean).join("\n"));
}
