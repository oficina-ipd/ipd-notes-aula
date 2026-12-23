/**
 * Cria o projeto Free, grava o .env e publica o site.
 * Não imprime senha, chave, URI nem token. Não cria um segundo projeto se já houver ref.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { RAIZ_DO_PROJETO } from "./ambiente";
import { comandosSql, enderecoPublicado, esconderSegredos } from "./preparar-logica";
import {
  argumentosDaVariavel,
  argumentosDoDeploy,
  argumentosDoKeychain,
  argumentosDoLink,
  argumentosDoProjeto,
  contasDoKeychain,
  escolherToken,
  gravarArquivoOculto,
  instalar,
  lerTimes,
  novaSenhaDoBanco,
  type EstadoInstalacao,
} from "./instalar-logica";
import { sslDoBanco } from "./ssl-do-banco";

const ESTADO = path.join(RAIZ_DO_PROJETO, ".ipd-instalacao.json");
const ENV = path.join(RAIZ_DO_PROJETO, ".env");

function caminhosDoToken(): string[] {
  const casa = os.homedir();
  return [
    path.join(casa, ".supabase", "access-token"),
    path.join(casa, "Library", "Application Support", "supabase", "access-token"),
    path.join(casa, ".config", "supabase", "access-token"),
  ];
}

function lerArquivo(caminho: string): string {
  if (!fs.existsSync(caminho)) return "";
  return fs.readFileSync(caminho, "utf8");
}

function lerPerfil(): string {
  const casa = process.env.SUPABASE_HOME?.trim() || path.join(os.homedir(), ".supabase");
  const texto = lerArquivo(path.join(casa, "profile")).trim();
  return texto.split("\n")[0]?.trim() ?? "";
}

function saidaDe(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    const filho = spawn(cmd, args, { cwd: RAIZ_DO_PROJETO, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let saida = "";
    filho.stdout.on("data", (bloco) => {
      saida += String(bloco);
    });
    filho.on("error", () => resolve(""));
    filho.on("close", () => resolve(saida));
  });
}

async function lerKeychain(): Promise<string> {
  if (process.platform !== "darwin") return "";
  for (const conta of contasDoKeychain(lerPerfil())) {
    const cru = await saidaDe("security", argumentosDoKeychain(conta));
    if (cru.trim()) return cru;
  }
  return "";
}

async function lerToken(): Promise<string> {
  const arquivos = caminhosDoToken().map(lerArquivo);
  return escolherToken({
    keychain: await lerKeychain(),
    arquivos,
    ambiente: process.env.SUPABASE_ACCESS_TOKEN,
  });
}

function lerEstado(): EstadoInstalacao | null {
  if (!fs.existsSync(ESTADO)) return null;
  let lido: unknown;
  try {
    lido = JSON.parse(fs.readFileSync(ESTADO, "utf8"));
  } catch {
    throw new Error("O arquivo de retomada está ilegível. Nada novo foi criado.");
  }
  if (!lido || typeof lido !== "object") throw new Error("O arquivo de retomada está ilegível. Nada novo foi criado.");
  const item = lido as EstadoInstalacao;
  if (item.ref && !/^[a-z0-9]+$/i.test(item.ref)) throw new Error("O arquivo de retomada está ilegível. Nada novo foi criado.");
  return item;
}

function pastaTemArquivo(nome: string): boolean {
  const pasta = path.join(RAIZ_DO_PROJETO, nome);
  if (!fs.existsSync(pasta)) return false;
  return fs.readdirSync(pasta).length > 0;
}

function codigoDe(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const filho = spawn(cmd, args, { cwd: RAIZ_DO_PROJETO, env: process.env, stdio: "inherit" });
    filho.on("error", () => resolve(1));
    filho.on("close", (code) => resolve(code ?? 1));
  });
}

function rodar(cmd: string, args: string[], stdin: string | null): Promise<string> {
  return new Promise((resolve, reject) => {
    const filho = spawn(cmd, args, {
      cwd: RAIZ_DO_PROJETO,
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let saida = "";
    if (stdin !== null) {
      filho.stdin.write(stdin);
      filho.stdin.end();
    } else {
      filho.stdin.end();
    }
    filho.stdout.on("data", (bloco) => {
      saida += String(bloco);
    });
    filho.stderr.on("data", () => {
      /* o detalhe pode repetir um segredo; a mensagem fica genérica */
    });
    filho.on("error", () => reject(new Error("Não consegui rodar um comando.")));
    filho.on("close", (code) => {
      if (code === 0) resolve(saida);
      else reject(new Error("Um comando falhou. O instalar parou."));
    });
  });
}

const binario = (nome: string) => path.join(RAIZ_DO_PROJETO, "node_modules", ".bin", nome);

async function api(metodo: string, caminho: string, corpo?: unknown) {
  const token = await lerToken();
  if (!token) return { status: 401, corpo: null };
  try {
    const resposta = await fetch(`https://api.supabase.com${caminho}`, {
      method: metodo,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(30_000),
    });
    const texto = await resposta.text();
    let lido: unknown = null;
    if (texto) {
      try {
        lido = JSON.parse(texto);
      } catch {
        lido = null;
      }
    }
    return { status: resposta.status, corpo: lido };
  } catch {
    return { status: 599, corpo: null };
  }
}

/** Projeto recém-criado: o pooler pode levar alguns segundos para conhecer o banco. */
async function conectar(uri: string): Promise<pg.Client> {
  for (let tentativa = 1; ; tentativa++) {
    const cliente = new pg.Client({ connectionString: uri, ssl: sslDoBanco(), connectionTimeoutMillis: 15_000 });
    try {
      await cliente.connect();
      return cliente;
    } catch (erro) {
      await cliente.end().catch(() => {});
      if (tentativa >= 6) throw erro;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
}

async function migrar(uri: string) {
  const cliente = await conectar(uri);
  try {
    await cliente.query(
      `create table if not exists public.ipd_notes_migracoes (
        arquivo text primary key,
        aplicada_em timestamptz not null default now()
      )`,
    );
    const pasta = path.join(RAIZ_DO_PROJETO, "supabase", "migrations");
    for (const arquivo of fs.readdirSync(pasta).filter((nome) => nome.endsWith(".sql")).sort()) {
      const ja = await cliente.query("select 1 from public.ipd_notes_migracoes where arquivo = $1", [arquivo]);
      if (ja.rowCount) continue;
      const comandos = comandosSql(fs.readFileSync(path.join(pasta, arquivo), "utf8"));
      await cliente.query("begin");
      try {
        for (const comando of comandos) await cliente.query(comando);
        await cliente.query("insert into public.ipd_notes_migracoes (arquivo) values ($1)", [arquivo]);
        await cliente.query("commit");
        console.log(`Tabela aplicada: ${arquivo}`);
      } catch {
        await cliente.query("rollback");
        throw new Error(`A migration ${arquivo} falhou.`);
      }
    }
  } finally {
    await cliente.end();
  }
}

async function perguntar(texto: string): Promise<string> {
  const linha = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await linha.question(`${texto} `);
  } finally {
    linha.close();
  }
}

function mensagemSegura(erro: unknown): string {
  const bruto = erro instanceof Error ? erro.message : "O instalar parou.";
  const valores: string[] = [];
  if (fs.existsSync(ENV)) {
    for (const linha of fs.readFileSync(ENV, "utf8").split("\n")) {
      const corte = linha.indexOf("=");
      if (corte < 1) continue;
      const valor = linha.slice(corte + 1).trim().replace(/^"|"$/g, "");
      if (valor) valores.push(valor);
    }
  }
  return esconderSegredos(bruto, valores)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "•••")
    .replace(/sb_(?:secret|publishable)_[^\s"']+/g, "•••");
}

function lerOpcoes(argv: string[]): { email?: string; org?: string; escopo?: string } {
  const opcoes: { email?: string; org?: string; escopo?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    const valor = (nome: string) => (item.startsWith(`${nome}=`) ? item.slice(nome.length + 1) : argv[++i]);
    if (item === "--email" || item.startsWith("--email=")) opcoes.email = valor("--email");
    else if (item === "--org" || item.startsWith("--org=")) opcoes.org = valor("--org");
    else if (item === "--scope" || item.startsWith("--scope=")) opcoes.escopo = valor("--scope");
  }
  return opcoes;
}

async function principal() {
  const opcoes = lerOpcoes(process.argv.slice(2));
  let escopoAtual = opcoes.escopo ?? "";
  try {
    await instalar({
      node: process.version,
      sinais: {
        env: fs.existsSync(ENV),
        casas: fs.existsSync(path.join(RAIZ_DO_PROJETO, "casas.local.json")),
        vercel: fs.existsSync(path.join(RAIZ_DO_PROJETO, ".vercel", "project.json")),
        notas: pastaTemArquivo("notas") || pastaTemArquivo("notes"),
      },
      lerEstado,
      gravarEstado: (estado) => gravarArquivoOculto(ESTADO, `${JSON.stringify(estado)}\n`),
      lerEnv: () => (fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : ""),
      gravarEnv: (texto) => gravarArquivoOculto(ENV, texto.endsWith("\n") ? texto : `${texto}\n`),
      perguntar,
      tty: process.stdin.isTTY === true,
      emailInformado: opcoes.email ?? null,
      orgInformada: opcoes.org ?? null,
      escopoInformado: opcoes.escopo ?? null,
      login: async () => {
        console.log("Abra o navegador e clique em Autorizar na conta Supabase.");
        const code = await codigoDe(binario("supabase"), ["login"]);
        if (code !== 0) throw new Error("O login do Supabase não terminou. Nada foi criado.");
        if (!(await lerToken())) throw new Error("O login terminou, mas o token não ficou legível no Keychain. Nada foi criado.");
      },
      logout: async () => {
        const code = await codigoDe(binario("supabase"), ["logout", "--yes"]);
        if (code !== 0) console.log("Não consegui sair da conta Supabase. Rode o logout --yes da CLI que está em node_modules antes de fechar o terminal.");
      },
      api,
      migrar,
      vercelLogin: async () => {
        console.log("Abra o navegador e clique em Autorizar na conta Vercel.");
        const code = await codigoDe(binario("vercel"), ["login"]);
        if (code !== 0) throw new Error("O login da Vercel não terminou. O projeto não será criado outra vez.");
      },
      listarTimes: async () => {
        const saida = await rodar(binario("vercel"), ["teams", "list", "--json", "--non-interactive"], null);
        return lerTimes(saida);
      },
      vercelPreparar: async (nome, escopo) => {
        escopoAtual = escopo;
        if (fs.existsSync(path.join(RAIZ_DO_PROJETO, ".vercel", "project.json"))) return;
        await rodar(binario("vercel"), argumentosDoProjeto(nome, escopo), null);
        await rodar(binario("vercel"), argumentosDoLink(nome, escopo), null);
      },
      vercelVariavel: async (nome, valor, sensivel) => {
        if (!escopoAtual) throw new Error("Falta o time da Vercel. O projeto do Supabase não será criado outra vez.");
        await rodar(binario("vercel"), argumentosDaVariavel(nome, sensivel, escopoAtual), `${valor}\n`);
      },
      vercelPublicar: async (escopo) => {
        const saida = await rodar(binario("vercel"), argumentosDoDeploy(escopo), null);
        const url = enderecoPublicado(saida);
        if (!url) throw new Error("A Vercel não devolveu o endereço do site.");
        return url;
      },
      dizer: (texto) => console.log(texto),
      esperar: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      senha: novaSenhaDoBanco,
      tentativasDeSaude: 40,
    });
  } catch (erro) {
    console.error(mensagemSegura(erro));
    process.exitCode = 1;
  }
}

const chamadoDireto = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (chamadoDireto) await principal();
