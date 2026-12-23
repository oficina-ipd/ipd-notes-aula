// Importa um zip do Google Takeout (Keep) como notas. Não imprime o texto.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { unzipSync } from "fflate";
import { ArmazemSupabase } from "../src/online/armazem-supabase";
import { JaExiste } from "../src/core/erros";
import { limparTag } from "../src/core/frontmatter";
import { tituloSeguro } from "../src/core/nomes";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const chaveBanco = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
const zipPath = process.argv[2];
if (!url || !chaveBanco || !zipPath) {
  console.error("Faltam o banco ou o caminho do zip.");
  process.exit(1);
}

type ItemLista = { text?: string; isChecked?: boolean };
type Anotacao = { title?: string; url?: string };
type NotaKeep = {
  title?: string;
  textContent?: string;
  isTrashed?: boolean;
  isArchived?: boolean;
  isPinned?: boolean;
  createdTimestampUsec?: number;
  userEditedTimestampUsec?: number;
  labels?: Array<{ name?: string }>;
  listContent?: ItemLista[];
  annotations?: Anotacao[];
};

const db = createClient(url, chaveBanco, { auth: { persistSession: false, autoRefreshToken: false } });

function idDoArquivo(nome: string): string {
  return createHash("sha256").update(nome).digest("hex").slice(0, 16);
}

function diaSP(usec: number | undefined): string {
  const d = usec ? new Date(usec / 1000) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short" }).format(d);
}

function tituloDa(nota: NotaKeep, dia: string): string {
  const direto = (nota.title || "").replace(/\s+/g, " ").trim();
  if (direto) return direto.slice(0, 110);
  const linha = (nota.textContent || nota.listContent?.find((i) => i.text?.trim())?.text || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  const base = linha.replace(/\s+/g, " ").trim().slice(0, 80);
  return (base || `Nota ${dia || "do Keep"}`).slice(0, 110);
}

function corpo(nota: NotaKeep, id: string, dia: string): string {
  const linhas: string[] = [];
  if (dia) linhas.push(`**Editada:** ${dia}`, "");
  if (nota.isArchived) linhas.push("*Arquivada no Keep.*", "");
  const texto = (nota.textContent || "").trim();
  if (texto) linhas.push(texto, "");
  const itens = nota.listContent ?? [];
  if (itens.length) {
    for (const item of itens) {
      const t = (item.text || "").trim();
      if (!t) continue;
      linhas.push(`- [${item.isChecked ? "x" : " "}] ${t}`);
    }
    linhas.push("");
  }
  for (const a of nota.annotations ?? []) {
    const link = (a.url || "").trim();
    const nome = (a.title || "").trim();
    if (link) linhas.push(nome ? `[${nome.replace(/[\[\]]/g, "")}](${link})` : link, "");
    else if (nome) linhas.push(nome, "");
  }
  linhas.push(`<!-- keep:${id} -->`);
  return linhas.join("\n");
}

function tagsDa(nota: NotaKeep): string[] {
  const tags = new Set<string>(["keep"]);
  if (nota.isArchived) tags.add("arquivada");
  for (const lab of nota.labels ?? []) {
    const tag = limparTag(lab.name || "");
    if (tag) tags.add(tag);
  }
  return [...tags];
}

async function jaImportados(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let de = 0; ; de += 200) {
    const { data, error } = await db.from("ipd_notes_notas").select("texto").ilike("texto", "%<!-- keep:%").range(de, de + 199);
    if (error) throw new Error("Não consegui ver o que já foi importado.");
    for (const linha of data ?? []) {
      const m = /<!-- keep:([0-9a-f]+) -->/.exec(String(linha.texto ?? ""));
      if (m) ids.add(m[1]);
    }
    if (!data || data.length < 200) break;
  }
  return ids;
}

async function main() {
  const bruto = unzipSync(new Uint8Array(readFileSync(zipPath)));
  const notasKeep: Array<{ id: string; nota: NotaKeep }> = [];
  let lixeira = 0;
  for (const [nome, bytes] of Object.entries(bruto)) {
    if (!nome.endsWith(".json") || nome.endsWith("/")) continue;
    const nota = JSON.parse(new TextDecoder().decode(bytes)) as NotaKeep;
    if (nota.isTrashed) {
      lixeira++;
      continue;
    }
    notasKeep.push({ id: idDoArquivo(nome), nota });
  }

  const { data, error } = await db.from("ipd_notes_notas").select("dono").limit(1);
  if (error || !data?.[0]) throw new Error("Sem caderno.");
  const notas = new ArmazemSupabase(db, data[0].dono as string);
  const feitos = await jaImportados();
  const ocupados = new Set((await notas.listar()).map((n) => n.titulo));
  let criadas = 0;
  let puladas = 0;
  let falhas = 0;

  for (const { id, nota } of notasKeep) {
    if (feitos.has(id)) {
      puladas++;
      continue;
    }
    const dia = diaSP(nota.userEditedTimestampUsec || nota.createdTimestampUsec);
    let titulo = "";
    try {
      titulo = tituloSeguro(tituloDa(nota, dia));
    } catch {
      titulo = tituloSeguro(`Nota ${dia || "do Keep"}`);
    }
    let livre = titulo;
    let gravou = false;
    for (let n = 2; n < 20 && !gravou; n++) {
      try {
        await notas.criar({ titulo: livre, pasta: "Keep", corpo: corpo(nota, id, dia), tags: tagsDa(nota) });
        ocupados.add(livre);
        criadas++;
        gravou = true;
      } catch (e) {
        if (e instanceof JaExiste) {
          livre = tituloSeguro(`${titulo.slice(0, 100)} (${n})`);
          continue;
        }
        falhas++;
        gravou = true;
        if (falhas === 1) console.log(JSON.stringify({ primeira: e instanceof Error ? e.message.slice(0, 160) : "erro" }));
      }
    }
    if (!gravou) falhas++;
  }
  console.log(JSON.stringify({ criadas, puladas, falhas, lixeira, noZip: notasKeep.length + lixeira }));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : "A importação falhou.");
  process.exit(1);
});
