// Importa as reuniões do Fathom como notas. Não imprime transcrição nem a chave.
import { createClient } from "@supabase/supabase-js";
import { ArmazemSupabase } from "../src/online/armazem-supabase";
import { JaExiste } from "../src/core/erros";
import { tituloSeguro } from "../src/core/nomes";
import { projetoDaConversa, tituloDoIndice } from "../src/organizar/casas";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const chaveBanco = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
const chaveFathom = process.env.FATHOM_API_KEY?.trim() ?? "";
if (!url || !chaveBanco || !chaveFathom) {
  console.error("Faltam as chaves do banco ou do Fathom.");
  process.exit(1);
}

type Fala = { speaker?: { display_name?: string }; text?: string; timestamp?: string };
type Item = {
  recording_id?: number;
  title?: string;
  meeting_title?: string;
  recording_start_time?: string;
  scheduled_start_time?: string;
  created_at?: string;
  share_url?: string;
  recorded_by?: { name?: string; display_name?: string } | string;
  calendar_invitees?: Array<{ name?: string }>;
  default_summary?: { markdown_formatted?: string } | null;
  action_items?: Array<{ description?: string; text?: string; title?: string } | string> | null;
  transcript?: Fala[] | null;
};

const db = createClient(url, chaveBanco, { auth: { persistSession: false, autoRefreshToken: false } });

function diaSP(iso: string | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

function horaBR(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}

function nomeDe(valor: Item["recorded_by"]): string {
  if (!valor) return "";
  if (typeof valor === "string") return valor;
  return valor.display_name || valor.name || "";
}

function textoDaTarefa(item: NonNullable<Item["action_items"]>[number]): string {
  if (typeof item === "string") return item.trim();
  return (item.description || item.text || item.title || "").trim();
}

function corpo(item: Item, id: number): string {
  const inicio = item.recording_start_time || item.scheduled_start_time || item.created_at || "";
  const titulo = (item.title || item.meeting_title || "Reunião").trim();
  const quem = nomeDe(item.recorded_by);
  const pessoas = [...new Set((item.calendar_invitees ?? []).map((p) => (p.name || "").trim()).filter(Boolean))];
  const linhas = [`# ${titulo}`, ""];
  if (inicio) linhas.push(`**Quando:** ${horaBR(inicio)}`);
  if (quem) linhas.push(`**Gravou:** ${quem}`);
  if (pessoas.length) linhas.push(`**Participantes:** ${pessoas.join(", ")}`);
  if (item.share_url) linhas.push(`**No Fathom:** ${item.share_url}`);
  linhas.push("");
  const resumo = item.default_summary?.markdown_formatted?.trim();
  linhas.push("## Resumo", "", resumo || "*O Fathom não mandou resumo.*", "");
  const tarefas = (item.action_items ?? []).map(textoDaTarefa).filter(Boolean);
  if (tarefas.length) {
    linhas.push("## Tarefas", "");
    for (const t of tarefas) linhas.push(`- [ ] ${t}`);
    linhas.push("");
  }
  const falas = item.transcript ?? [];
  if (falas.length) {
    linhas.push("## Transcrição", "");
    for (const f of falas) {
      const nome = f.speaker?.display_name?.trim() || "Alguém";
      const tempo = f.timestamp ? ` \`${f.timestamp}\`` : "";
      const texto = (f.text || "").trim();
      if (!texto) continue;
      linhas.push(`**${nome}**${tempo}`, "", texto, "");
    }
  }
  linhas.push(`<!-- fathom:${id} -->`);
  return linhas.join("\n");
}

async function pagina(cursor: string): Promise<{ items: Item[]; next: string }> {
  const q = new URLSearchParams({ include_transcript: "true", include_summary: "true", include_action_items: "true" });
  if (cursor) q.set("cursor", cursor);
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    const resposta = await fetch(`https://api.fathom.ai/external/v1/meetings?${q}`, {
      headers: { "X-Api-Key": chaveFathom, Accept: "application/json" },
    });
    if (resposta.status === 429) {
      const espera = Number(resposta.headers.get("retry-after")) || 20 * (tentativa + 1);
      console.log(JSON.stringify({ espera, tentativa: tentativa + 1 }));
      await new Promise((r) => setTimeout(r, espera * 1000));
      continue;
    }
    if (!resposta.ok) throw new Error(`Fathom respondeu ${resposta.status}.`);
    const body = (await resposta.json()) as { items?: Item[]; next_cursor?: string | null };
    return { items: body.items ?? [], next: body.next_cursor ?? "" };
  }
  throw new Error("O Fathom pediu para esperar demais.");
}

async function jaImportados(): Promise<Set<number>> {
  const ids = new Set<number>();
  for (let de = 0; ; de += 200) {
    const { data, error } = await db.from("ipd_notes_notas").select("texto").ilike("texto", "%<!-- fathom:%").range(de, de + 199);
    if (error) throw new Error("Não consegui ver o que já foi importado.");
    for (const linha of data ?? []) {
      const m = /<!-- fathom:(\d+) -->/.exec(String(linha.texto ?? ""));
      if (m) ids.add(Number(m[1]));
    }
    if (!data || data.length < 200) break;
  }
  return ids;
}

async function main() {
  const { data, error } = await db.from("ipd_notes_notas").select("dono").limit(1);
  if (error || !data?.[0]) throw new Error("Sem caderno.");
  const notas = new ArmazemSupabase(db, data[0].dono as string);
  const feitos = await jaImportados();
  const ocupados = new Set((await notas.listar()).map((n) => n.titulo));
  const indices = new Map<string, string[]>();
  let criadas = 0;
  let puladas = 0;
  let falhas = 0;
  let cursor = "";
  let paginaN = 0;

  while (paginaN < 80) {
    const lote = await pagina(cursor);
    paginaN++;
    console.log(JSON.stringify({ pagina: paginaN, neste: lote.items.length, criadas, puladas, falhas }));
    for (const item of lote.items) {
    const id = item.recording_id;
    if (!id || feitos.has(id)) {
      puladas++;
      continue;
    }
    const inicio = item.recording_start_time || item.scheduled_start_time || item.created_at;
    const dia = diaSP(inicio);
    const bruto = `${dia} ${(item.title || item.meeting_title || "Reunião").replace(/\s+/g, " ").trim()}`.slice(0, 110);
    let titulo = "";
    try {
      titulo = tituloSeguro(bruto);
    } catch {
      titulo = tituloSeguro(`${dia} Reunião`);
    }
    let livre = titulo;
    for (let n = 2; ocupados.has(livre); n++) livre = tituloSeguro(`${titulo.slice(0, 100)} (${n})`);
    try {
      await notas.criar({
        titulo: livre,
        pasta: `Reuniões/${dia.slice(0, 4)}/${dia.slice(5, 7)}`,
        corpo: corpo(item, id),
        tags: ["reuniao", "fathom"],
      });
      ocupados.add(livre);
      criadas++;
      const pasta = projetoDaConversa(`${livre}\n${item.default_summary?.markdown_formatted ?? ""}`);
      if (pasta) {
        const lista = indices.get(pasta) ?? [];
        lista.push(livre);
        indices.set(pasta, lista);
      }
    } catch (e) {
      if (e instanceof JaExiste) puladas++;
      else {
        falhas++;
        if (falhas === 1) console.log(JSON.stringify({ primeira: e instanceof Error ? e.message.slice(0, 160) : "erro" }));
      }
    }
    if ((criadas + falhas) % 25 === 0) console.log(JSON.stringify({ criadas, puladas, falhas }));
    }
    if (!lote.next) break;
    cursor = lote.next;
    await new Promise((r) => setTimeout(r, 8000));
  }

  for (const [pasta, titulos] of indices) {
    const indice = tituloDoIndice(pasta);
    const linhas = titulos.map((t) => `- [[${t}]]`).join("\n");
    const atual = (await notas.listar()).find((n) => n.titulo === indice);
    if (!atual) {
      await notas.criar({ titulo: indice, pasta, corpo: `# ${indice}\n\n${linhas}\n`, tags: ["reuniao"] }).catch(() => {});
      continue;
    }
    const nota = await notas.ler(atual.caminho);
    const novas = titulos.filter((t) => !nota.corpo.includes(`[[${t}]]`));
    if (novas.length) await notas.acrescentar(atual.caminho, novas.map((t) => `- [[${t}]]`).join("\n")).catch(() => {});
  }

  console.log(JSON.stringify({ criadas, puladas, falhas, projetos: indices.size }));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "A importação falhou.");
  process.exit(1);
});
