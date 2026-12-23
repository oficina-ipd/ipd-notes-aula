/**
 * Baixa uma versão nova sem tocar no .env nem na pasta .vercel.
 * Recusa se esta pasta não está ligada a um site.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { unzipSync } from "fflate";
import { carregarAmbiente, RAIZ_DO_PROJETO } from "./ambiente";
import { comandosSql } from "./preparar-logica";
import { sslDoBanco } from "./ssl-do-banco";
import { cabecalhosDaVersao, consultaDeVersao, enderecoDaVersao, lerRespostaDeVersao, pacoteConfere, podeSubstituirNaAtualizacao } from "../src/core/versao-publica";

carregarAmbiente();

const ligado = path.join(RAIZ_DO_PROJETO, ".vercel", "project.json");
if (!fs.existsSync(ligado)) {
  console.error("Esta pasta não está ligada a um site. O atualizar parou.");
  console.error("Numa instalação nova, use npm run instalar. O atualizar só serve para um site que já é seu.");
  process.exit(2);
}

const pacote = JSON.parse(fs.readFileSync(path.join(RAIZ_DO_PROJETO, "package.json"), "utf8")) as { version?: string };
const instalada = pacote.version?.trim() || "0.0.0";
console.log(`Versão instalada: ${instalada}`);

const aviso = await perguntar(instalada);
if (!aviso.novidade) {
  console.log("Sem novidade.");
  process.exit(0);
}
console.log(`Versão nova: ${aviso.versao}`);
if (!aviso.url) {
  console.log("O endereço de versão não mandou o arquivo para baixar. Nada foi trocado.");
  process.exit(0);
}

if (!aviso.sha256) {
  console.log("O endereço de versão não mandou a impressão SHA-256 do pacote. Sem ela não aplico nada. Nada foi trocado.");
  process.exit(0);
}

const zip = await baixar(aviso.url);
if (!(await pacoteConfere(zip, aviso.sha256))) {
  console.error("A impressão SHA-256 do arquivo baixado não bate com a informada. Nada foi trocado.");
  process.exit(3);
}
console.log("Impressão SHA-256 conferida.");
aplicarArquivos(zip);
await aplicarMigracoes();
await publicar();
console.log(`Atualizado para ${aviso.versao}. O .env e a pasta .vercel ficaram como estavam.`);

async function perguntar(versao: string) {
  const url = consultaDeVersao(enderecoDaVersao(process.env), versao);
  try {
    const r = await fetch(url, { headers: cabecalhosDaVersao(process.env.IPD_NOTES_CHAVE_COMPRA), signal: AbortSignal.timeout(15000) });
    return lerRespostaDeVersao(r.status, await r.text(), versao);
  } catch {
    console.log("Não houve resposta do endereço de versão. Tratei como sem novidade.");
    return { novidade: false as const };
  }
}

async function baixar(url: string): Promise<Uint8Array> {
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error("Não consegui baixar a versão nova.");
  return new Uint8Array(await r.arrayBuffer());
}

function aplicarArquivos(zip: Uint8Array) {
  let conteudo: Record<string, Uint8Array>;
  try {
    conteudo = unzipSync(zip);
  } catch {
    throw new Error("O arquivo da versão nova não é um .zip válido.");
  }
  const caminhos = Object.keys(conteudo).filter((n) => n && !n.endsWith("/"));
  const raiz = raizUnica(caminhos);
  // 1) Confere tudo e monta a pasta de preparo antes de tocar no projeto.
  const preparo = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-"));
  const aplicar: string[] = [];
  try {
    for (const nome of caminhos) {
      const rel = (raiz ? nome.slice(raiz.length) : nome).replace(/^\/+/, "");
      if (!podeSubstituirNaAtualizacao(rel)) continue;
      const destino = path.resolve(RAIZ_DO_PROJETO, rel);
      if (!destino.startsWith(path.resolve(RAIZ_DO_PROJETO) + path.sep)) throw new Error(`Caminho fora do projeto no pacote: ${rel}`);
      const posto = path.join(preparo, rel);
      fs.mkdirSync(path.dirname(posto), { recursive: true });
      fs.writeFileSync(posto, conteudo[nome]);
      aplicar.push(rel);
    }
    if (!aplicar.includes("package.json")) throw new Error("O pacote não traz package.json. Nada foi trocado.");
    // 2) Só agora copia para o projeto, guardando o que havia para voltar atrás se algo falhar.
    const antes = new Map<string, Buffer | null>();
    try {
      for (const rel of aplicar) {
        const destino = path.join(RAIZ_DO_PROJETO, rel);
        antes.set(rel, fs.existsSync(destino) ? fs.readFileSync(destino) : null);
        fs.mkdirSync(path.dirname(destino), { recursive: true });
        fs.copyFileSync(path.join(preparo, rel), destino);
      }
    } catch (erro) {
      for (const [rel, dados] of antes) {
        const destino = path.join(RAIZ_DO_PROJETO, rel);
        if (dados === null) fs.rmSync(destino, { force: true });
        else fs.writeFileSync(destino, dados);
      }
      throw erro;
    }
  } finally {
    fs.rmSync(preparo, { recursive: true, force: true });
  }
}

function raizUnica(caminhos: string[]): string {
  const primeiros = new Set(caminhos.map((c) => c.split("/")[0]));
  if (primeiros.size !== 1) return "";
  const unico = [...primeiros][0];
  return caminhos.every((c) => c.startsWith(`${unico}/`)) ? `${unico}/` : "";
}

async function aplicarMigracoes() {
  const uri = process.env.SUPABASE_DB_URL?.trim();
  if (!uri) {
    console.log("Sem SUPABASE_DB_URL nesta máquina. As tabelas novas não foram aplicadas.");
    return;
  }
  const cliente = new pg.Client({ connectionString: uri, ssl: sslDoBanco() });
  await cliente.connect();
  try {
    await cliente.query(
      `create table if not exists public.ipd_notes_migracoes (
        arquivo text primary key,
        aplicada_em timestamptz not null default now()
      )`,
    );
    const pasta = path.join(RAIZ_DO_PROJETO, "supabase", "migrations");
    for (const arquivo of fs.readdirSync(pasta).filter((n) => n.endsWith(".sql")).sort()) {
      const ja = await cliente.query("select 1 from public.ipd_notes_migracoes where arquivo = $1", [arquivo]);
      if (ja.rowCount) continue;
      const comandos = comandosSql(fs.readFileSync(path.join(pasta, arquivo), "utf8"));
      await cliente.query("begin");
      try {
        for (const comando of comandos) await cliente.query(comando);
        await cliente.query("insert into public.ipd_notes_migracoes (arquivo) values ($1)", [arquivo]);
        await cliente.query("commit");
        console.log(`Tabela nova aplicada: ${arquivo}`);
      } catch (erro) {
        await cliente.query("rollback");
        const msg = erro instanceof Error ? erro.message : "erro";
        throw new Error(`A migration ${arquivo} falhou. ${msg.slice(0, 200)}`);
      }
    }
  } finally {
    await cliente.end();
  }
}

function publicar(): Promise<void> {
  return new Promise((resolve, reject) => {
    const filho = spawn("npx", ["vercel", "deploy", "--prod", "--yes"], {
      cwd: RAIZ_DO_PROJETO,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let erro = "";
    filho.stderr.on("data", (b) => {
      erro += String(b);
    });
    filho.on("error", reject);
    filho.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`A publicação terminou com ${code}. ${erro.slice(0, 300)}`));
    });
  });
}
