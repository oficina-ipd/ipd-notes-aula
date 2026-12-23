/**
 * npm run importar -- /caminho/do/zip-ou-da-pasta
 * No modo local, copia para a pasta de notas.
 * No modo online, grava no Supabase da conta do primeiro e-mail de IPD_NOTES_EMAILS.
 * Aceita .zip (Notion, Craft) e pasta. Não imprime segredo.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { carregarAmbiente, silenciarAvisoDoSqlite } from "./ambiente";
import { emLotes, prepararImportacao, type ArquivoBruto } from "../src/core/importacao";

silenciarAvisoDoSqlite();
carregarAmbiente();

const origem = process.argv[2];
if (!origem) {
  console.error("Diga o .zip ou a pasta. Exemplo: npm run importar -- ~/Downloads/notion.zip");
  process.exit(1);
}

const absoluto = path.resolve(origem);
if (!fs.existsSync(absoluto)) {
  console.error("Não achei esse arquivo.");
  process.exit(1);
}

const brutos = lerEntrada(absoluto);
const pronto = prepararImportacao(brutos);
if (!pronto.notas) {
  console.error("Não achei notas nesse arquivo.");
  process.exit(1);
}
const deFora = Object.entries(pronto.ignorados).map(([ext, q]) => `${q} .${ext}`).join(", ");

if (process.env.IPD_NOTES_MODO === "online") await importarOnline(pronto.arquivos);
else await importarLocal(pronto.arquivos);
if (deFora) console.log(`Não entraram: ${deFora}.`);

function lerEntrada(alvo: string): ArquivoBruto[] {
  const stat = fs.statSync(alvo);
  if (stat.isFile()) return [{ caminho: path.basename(alvo), dados: new Uint8Array(fs.readFileSync(alvo)) }];
  const saida: ArquivoBruto[] = [];
  const andar = (dir: string) => {
    for (const nome of fs.readdirSync(dir)) {
      if (nome.startsWith(".")) continue;
      const abs = path.join(dir, nome);
      const st = fs.statSync(abs);
      if (st.isDirectory()) andar(abs);
      else saida.push({ caminho: path.relative(alvo, abs).split(path.sep).join("/"), dados: new Uint8Array(fs.readFileSync(abs)) });
    }
  };
  andar(alvo);
  return saida;
}

async function importarLocal(arquivos: ArquivoBruto[]) {
  const { Cofre } = await import("../src/core/cofre");
  const { arquivoDoIndice, pastaDasNotas } = await import("../src/core/config");
  const pasta = pastaDasNotas();
  const cofre = new Cofre(pasta, arquivoDoIndice(pasta));
  try {
    const r = cofre.importar(arquivos.map((a) => ({ caminho: a.caminho, dados: a.dados })));
    console.log(`Pronto: ${r.notas} notas e ${r.imagens} imagens em ${r.pasta}.`);
    if (r.renomeadas) console.log(`${r.renomeadas} notas ganharam (2) no nome porque já existia uma com o mesmo nome.`);
  } finally {
    cofre.fechar();
  }
}

async function importarOnline(arquivos: ArquivoBruto[]) {
  const { configOnline } = await import("../src/online/config");
  const { ArmazemSupabase } = await import("../src/online/armazem-supabase");
  const { url, chaveSecreta, emails } = configOnline();
  const email = emails[0];
  if (!url || !chaveSecreta || !email) {
    console.error("Faltam chaves do modo online no .env. Não cole o valor no chat.");
    process.exit(1);
  }
  const db = createClient(url, chaveSecreta, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) {
    console.error("Não consegui falar com o Supabase para achar a conta.");
    process.exit(1);
  }
  const dono = data.users.find((u) => u.email?.toLowerCase() === email);
  if (!dono) {
    console.error(`Ainda não existe a conta de ${email}. Abra o site, toque em Primeiro acesso e rode este comando de novo.`);
    process.exit(1);
  }
  const arm = new ArmazemSupabase(db, dono.id, "importar");
  const { lotes, grandes } = emLotes(arquivos);
  let continuar = "";
  let notas = 0;
  let imagens = 0;
  for (const lote of lotes) {
    const r = await arm.importar(
      lote.map((a) => ({ caminho: a.caminho, dados: a.dados })),
      continuar ? { continuar } : {},
    );
    continuar = r.pasta;
    notas += r.notas;
    imagens += r.imagens;
  }
  console.log(`Pronto: ${notas} notas e ${imagens} imagens em ${continuar}.`);
  if (grandes.length) console.log(`${grandes.length} arquivos grandes demais ficaram de fora.`);
}
