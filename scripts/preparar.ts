/**
 * Sobe o ipd-notes de um membro a partir das chaves.
 * Não imprime segredo. Não mexe numa pasta que já está ligada a um site, a menos que passem --atualizar.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { carregarAmbiente, RAIZ_DO_PROJETO } from "./ambiente";
import { sslDoBanco } from "./ssl-do-banco";
import {
  chavesParaGerar,
  comandosSql,
  definirNoEnv,
  decidirConfirmacaoDeEmail,
  enderecoDasSettings,
  enderecoDoWebhookDaRecall,
  enderecoPublicado,
  esconderSegredos,
  faltando,
  gravarArquivoOculto,
  gravarVariavelNaVercel,
  nomeDoProjeto,
  novoSegredo,
  portasNoSegredoCompartilhado,
  rodarComando,
  variaveisDoSite,
} from "./preparar-logica";

carregarAmbiente();

const atualizar = process.argv.includes("--atualizar");
const ligado = path.join(RAIZ_DO_PROJETO, ".vercel", "project.json");
if (fs.existsSync(ligado) && !atualizar) {
  console.error("Esta pasta já está ligada a um site. O preparar parou para não mexer nele.");
  console.error("Num clone novo esse arquivo não existe. Para atualizar este site de propósito, rode de novo com --atualizar.");
  process.exit(2);
}

const ausentes = faltando(process.env);
if (ausentes.length) {
  console.error("Faltam chaves no .env: " + ausentes.join(", "));
  console.error("Os nomes estão no .env.example. Não cole o valor no chat.");
  process.exit(1);
}

const confirmacao = decidirConfirmacaoDeEmail(await lerConfiguracaoPublicaDeEmail(), process.env.IPD_NOTES_CONFIRMA_EMAIL);
if (!confirmacao.seguir) {
  console.error(confirmacao.orientacao);
  process.exit(1);
}

const geradas: Record<string, string> = {};
for (const chave of chavesParaGerar(process.env)) geradas[chave] = novoSegredo();
if (!process.env.IPD_NOTES_MODO?.trim()) geradas.IPD_NOTES_MODO = "online";
const arquivoCasas = path.join(RAIZ_DO_PROJETO, "casas.local.json");
if (!process.env.IPD_NOTES_CASAS?.trim() && fs.existsSync(arquivoCasas)) {
  geradas.IPD_NOTES_CASAS = JSON.stringify(JSON.parse(fs.readFileSync(arquivoCasas, "utf8")));
}
if (Object.keys(geradas).length) {
  const envPath = path.join(RAIZ_DO_PROJETO, ".env");
  const atual = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  gravarArquivoOculto(envPath, definirNoEnv(atual, geradas));
  Object.assign(process.env, geradas);
}

const segredos = variaveisDoSite(process.env).filter((v) => v.sensivel).map((v) => v.valor);
const falar = (texto: string) => console.log(esconderSegredos(texto, segredos));
const falhar = (texto: string) => console.error(esconderSegredos(texto, segredos));

let url = "";
try {
  await aplicarMigracoes();
  falar("Tabelas prontas no banco.");
  url = await publicar();
} catch (erro) {
  const msg = erro instanceof Error ? erro.message : "Falhou.";
  falhar(esconderSegredos(msg, [...segredos, process.env.SUPABASE_DB_URL ?? ""]));
  process.exit(1);
}

if (process.env.GOOGLE_CLIENT_ID?.trim()) {
  falar("No Google Cloud, a URI de redirecionamento é " + url + "/api/reunioes/google/voltar");
}
const webhook = process.env.RECALL_API_KEY?.trim() ? enderecoDoWebhookDaRecall(url, process.env) : null;
if (webhook) {
  const envPath = path.join(RAIZ_DO_PROJETO, ".env");
  const atual = fs.readFileSync(envPath, "utf8");
  gravarArquivoOculto(envPath, definirNoEnv(atual, { RECALL_WEBHOOK_URL: webhook }));
  falar("O endereço do webhook da Recall foi gravado no .env (RECALL_WEBHOOK_URL). Cole lá no painel. Ele não vai para o git.");
}
const compartilhadas = portasNoSegredoCompartilhado(process.env);
if (compartilhadas.length) {
  falar(`Este site ainda usa IPD_NOTES_WEBHOOK_SEGREDO onde falta ${compartilhadas.join(", ")}. Funciona igual. Para ter um segredo por porta, veja "Um segredo por porta" no README.`);
}
falar("Site no ar: " + url);
falar("Abra, toque em Primeiro acesso e use o link que chegar no e-mail de IPD_NOTES_EMAILS. Sem esse link, a senha não é criada.");

/** Lê só o documento público do Auth. Não imprime a chave nem o corpo. */
async function lerConfiguracaoPublicaDeEmail(): Promise<unknown> {
  const endereco = enderecoDasSettings(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const chave = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!endereco || !chave) return null;
  try {
    const resposta = await fetch(endereco, { headers: { apikey: chave, Authorization: `Bearer ${chave}` } });
    if (!resposta.ok) return null;
    return await resposta.json();
  } catch {
    return null;
  }
}

async function aplicarMigracoes() {
  const cliente = new pg.Client({
    connectionString: process.env.SUPABASE_DB_URL,
    ssl: sslDoBanco(),
  });
  await cliente.connect();
  try {
    await cliente.query(
      `create table if not exists public.ipd_notes_migracoes (
        arquivo text primary key,
        aplicada_em timestamptz not null default now()
      )`,
    );
    const pasta = path.join(RAIZ_DO_PROJETO, "supabase", "migrations");
    const arquivos = fs.readdirSync(pasta).filter((n) => n.endsWith(".sql")).sort();
    for (const arquivo of arquivos) {
      const ja = await cliente.query("select 1 from public.ipd_notes_migracoes where arquivo = $1", [arquivo]);
      if (ja.rowCount) continue;
      const comandos = comandosSql(fs.readFileSync(path.join(pasta, arquivo), "utf8"));
      await cliente.query("begin");
      try {
        for (const comando of comandos) await cliente.query(comando);
        await cliente.query("insert into public.ipd_notes_migracoes (arquivo) values ($1)", [arquivo]);
        await cliente.query("commit");
      } catch (erro) {
        await cliente.query("rollback");
        falhar(`A migration ${arquivo} falhou.`);
        const bruto = erro instanceof Error ? erro.message : "erro";
        throw new Error(`A migration ${arquivo} falhou. ${bruto.slice(0, 300)}`);
      }
    }
  } finally {
    await cliente.end();
  }
}

async function publicar(): Promise<string> {
  const nome = nomeDoProjeto(novoSegredo());
  if (!fs.existsSync(ligado)) {
    await rodar("npx", ["vercel", "project", "add", nome]);
    await rodar("npx", ["vercel", "link", "--yes", "--project", nome]);
  }
  for (const variavel of variaveisDoSite(process.env)) {
    await gravarVariavelNaVercel(spawn, variavel, { cwd: RAIZ_DO_PROJETO, env: process.env, segredos });
  }
  const primeira = await rodar("npx", ["vercel", "deploy", "--prod", "--yes"]);
  const publicada = enderecoPublicado(primeira);
  if (!publicada) throw new Error("A Vercel não devolveu o endereço do site.");
  if (process.env.APP_URL?.trim() !== publicada) {
    process.env.APP_URL = publicada;
    const envPath = path.join(RAIZ_DO_PROJETO, ".env");
    gravarArquivoOculto(envPath, definirNoEnv(fs.readFileSync(envPath, "utf8"), { APP_URL: publicada, IPD_NOTES_URL: publicada }));
    await gravarVariavelNaVercel(spawn, { nome: "APP_URL", valor: publicada, sensivel: false }, { cwd: RAIZ_DO_PROJETO, env: process.env, segredos });
    await rodar("npx", ["vercel", "deploy", "--prod", "--yes"]);
  }
  return publicada;
}

function rodar(cmd: string, args: string[]): Promise<string> {
  return rodarComando(spawn, cmd, args, { cwd: RAIZ_DO_PROJETO, env: process.env, segredos });
}
