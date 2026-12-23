import type { ChildProcess, SpawnOptions } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";

/** O membro cola estas. O resto o preparar gera ou descobre. */
export const CHAVES_OBRIGATORIAS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "IPD_NOTES_EMAILS",
  "SUPABASE_DB_URL",
] as const;

export const CHAVES_GERADAS = ["CRON_SECRET", "IPD_NOTES_COFRE_CHAVE"] as const;

/** Um segredo por porta (Recall, AssemblyAI, diário e MCP). Instalação nova ganha os quatro. */
export const SEGREDOS_POR_PORTA = [
  "IPD_NOTES_SEGREDO_RECALL",
  "IPD_NOTES_SEGREDO_ASSEMBLYAI",
  "IPD_NOTES_SEGREDO_DIARIO",
  "IPD_NOTES_SEGREDO_MCP",
] as const;

/** O segredo único das versões até a 0.4.0. Quem já tem continua com ele até trocar. */
export const SEGREDO_COMPARTILHADO = "IPD_NOTES_WEBHOOK_SEGREDO";

/**
 * O que o preparar gera. Os segredos por porta só nascem em instalação nova:
 * quem já tem IPD_NOTES_WEBHOOK_SEGREDO tem a Recall, o diário e o MCP chamando
 * com ele, e trocar sem avisar quebraria essas chamadas.
 */
export function chavesParaGerar(env: Record<string, string | undefined>): string[] {
  const falta = (nome: string) => !env[nome]?.trim();
  const saida: string[] = CHAVES_GERADAS.filter(falta);
  if (falta(SEGREDO_COMPARTILHADO)) saida.push(...SEGREDOS_POR_PORTA.filter(falta));
  return saida;
}

/** Instalação antiga: alguma porta ainda cai no segredo compartilhado. */
export function portasNoSegredoCompartilhado(env: Record<string, string | undefined>): string[] {
  if (!env[SEGREDO_COMPARTILHADO]?.trim()) return [];
  return SEGREDOS_POR_PORTA.filter((nome) => !env[nome]?.trim());
}

const PUBLICAS = new Set([
  "IPD_NOTES_MODO",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "IPD_NOTES_EMAILS",
  "APP_URL",
  "RECALL_REGIAO",
  "RECALL_IDIOMA",
  "IPD_NOTES_MODELO_IA",
  "RESUMO_PROVEDOR",
  "RESUMO_API_URL",
  "RESUMO_MODELO",
  "ANTHROPIC_URL",
  "IPD_NOTES_VERSAO_URL",
  "IPD_NOTES_CSP",
]);

const DO_SITE = [
  "IPD_NOTES_MODO",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "IPD_NOTES_EMAILS",
  "APP_URL",
  "CRON_SECRET",
  "IPD_NOTES_WEBHOOK_SEGREDO",
  "IPD_NOTES_SEGREDO_RECALL",
  "IPD_NOTES_SEGREDO_ASSEMBLYAI",
  "IPD_NOTES_SEGREDO_DIARIO",
  "IPD_NOTES_SEGREDO_MCP",
  "IPD_NOTES_COFRE_CHAVE",
  "RECALL_API_KEY",
  "RECALL_SEGREDO_ASSINATURA",
  "RECALL_REGIAO",
  "RECALL_IDIOMA",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_URL",
  "ASSEMBLYAI_API_KEY",
  "IPD_NOTES_MODELO_IA",
  "RESUMO_PROVEDOR",
  "RESUMO_API_URL",
  "RESUMO_API_CHAVE",
  "RESUMO_MODELO",
  "IPD_NOTES_CASAS",
  "IPD_NOTES_VERSAO_URL",
  "IPD_NOTES_CHAVE_COMPRA",
  "IPD_NOTES_CSP",
];

export function faltando(env: Record<string, string | undefined>): string[] {
  return CHAVES_OBRIGATORIAS.filter((chave) => !env[chave]?.trim());
}

export function novoSegredo(): string {
  return randomBytes(24).toString("hex");
}

export function nomeDoProjeto(sufixo: string): string {
  const limpo = sufixo.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
  return `ipd-notes-${limpo || "membro"}`;
}

export type Variavel = { nome: string; valor: string; sensivel: boolean };

/** O que vai para a Vercel. A URL do banco e o token da Vercel ficam só na máquina. */
export function variaveisDoSite(env: Record<string, string | undefined>): Variavel[] {
  const saida: Variavel[] = [];
  for (const nome of DO_SITE) {
    const valor = env[nome]?.trim();
    if (!valor) continue;
    saida.push({ nome, valor, sensivel: !PUBLICAS.has(nome) });
  }
  return saida;
}

/** Arquivo só do dono (0600), também quando ele já existia com outra permissão. */
export function gravarArquivoOculto(caminho: string, texto: string) {
  fs.writeFileSync(caminho, texto, { mode: 0o600 });
  fs.chmodSync(caminho, 0o600);
}

/**
 * Endereço do webhook da Recall para colar no painel. Com o segredo de assinatura
 * da Recall, vai sem segredo nenhum na URL. Sem ele, leva o ?token= da porta da
 * Recall (ou o compartilhado, em instalação antiga).
 */
export function enderecoDoWebhookDaRecall(url: string, env: Record<string, string | undefined>): string | null {
  const base = `${url.trim().replace(/\/+$/, "")}/api/webhooks/recall`;
  if (env.RECALL_SEGREDO_ASSINATURA?.trim()) return base;
  const token = env.IPD_NOTES_SEGREDO_RECALL?.trim() || env[SEGREDO_COMPARTILHADO]?.trim();
  return token ? `${base}?token=${encodeURIComponent(token)}` : null;
}

/** A variável vai no stdin do `vercel env add`, nunca na lista de argumentos (que aparece no `ps`). */
export function argumentosDaVariavelDoSite(nome: string, sensivel: boolean): string[] {
  return ["vercel", "env", "add", nome, "production", "--yes", "--force", sensivel ? "--sensitive" : "--no-sensitive"];
}

export type Gerar = (cmd: string, args: string[], opcoes: SpawnOptions) => ChildProcess;

/** Roda um comando. O stdin, se houver, entra pelo cano e não aparece na linha de comando. */
export function rodarComando(
  gerar: Gerar,
  cmd: string,
  args: string[],
  opcoes: { cwd: string; env: NodeJS.ProcessEnv; stdin?: string | null; segredos: string[] },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const filho = gerar(cmd, args, { cwd: opcoes.cwd, env: opcoes.env, stdio: ["pipe", "pipe", "pipe"] });
    let saida = "";
    let erro = "";
    filho.stdout?.on("data", (b) => {
      saida += String(b);
    });
    filho.stderr?.on("data", (b) => {
      erro += String(b);
    });
    filho.on("error", reject);
    filho.on("close", (code) => {
      if (code === 0) resolve(saida + "\n" + erro);
      else reject(new Error(esconderSegredos(`${cmd} terminou com ${code}\n${erro || saida}`.slice(0, 800), opcoes.segredos)));
    });
    if (opcoes.stdin != null) filho.stdin?.write(opcoes.stdin);
    filho.stdin?.end();
  });
}

/** Grava uma variável no site da Vercel, com o valor pelo stdin. */
export function gravarVariavelNaVercel(
  gerar: Gerar,
  variavel: Variavel,
  opcoes: { cwd: string; env: NodeJS.ProcessEnv; segredos: string[] },
): Promise<string> {
  return rodarComando(gerar, "npx", argumentosDaVariavelDoSite(variavel.nome, variavel.sensivel), { ...opcoes, stdin: `${variavel.valor}\n` });
}

function citar(valor: string): string {
  return `"${valor.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Grava ou troca chaves num .env, sem apagar o que já estava. */
export function definirNoEnv(texto: string, pares: Record<string, string>): string {
  let saida = texto;
  for (const [chave, valor] of Object.entries(pares)) {
    const linha = `${chave}=${citar(valor)}`;
    const re = new RegExp(`^${chave}=.*$`, "m");
    if (re.test(saida)) saida = saida.replace(re, linha);
    else saida += `${saida.endsWith("\n") || saida === "" ? "" : "\n"}${linha}\n`;
  }
  return saida;
}

/** Separa o SQL em comandos, sem cortar no meio de texto ou de função ($$). */
export function comandosSql(texto: string): string[] {
  const saida: string[] = [];
  let atual = "";
  let i = 0;
  let bloco: string | null = null;
  while (i < texto.length) {
    if (bloco) {
      if (texto.startsWith(bloco, i)) {
        atual += bloco;
        i += bloco.length;
        bloco = null;
        continue;
      }
      atual += texto[i];
      i++;
      continue;
    }
    if (texto[i] === "'") {
      atual += "'";
      i++;
      while (i < texto.length) {
        if (texto[i] === "'" && texto[i + 1] === "'") {
          atual += "''";
          i += 2;
          continue;
        }
        atual += texto[i];
        if (texto[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (texto[i] === "$") {
      const marca = /^\$[A-Za-z0-9_]*\$/.exec(texto.slice(i));
      if (marca) {
        bloco = marca[0];
        atual += bloco;
        i += bloco.length;
        continue;
      }
    }
    if (texto[i] === "-" && texto[i + 1] === "-") {
      const fim = texto.indexOf("\n", i);
      i = fim < 0 ? texto.length : fim + 1;
      continue;
    }
    if (texto[i] === ";") {
      if (atual.trim()) saida.push(atual.trim());
      atual = "";
      i++;
      continue;
    }
    atual += texto[i];
    i++;
  }
  if (atual.trim()) saida.push(atual.trim());
  return saida;
}

export function enderecoPublicado(saida: string): string | null {
  // com --non-interactive a Vercel responde em JSON: { status, deployment: { url, productionUrl } }
  const json = saida.match(/"productionUrl"\s*:\s*"(https:\/\/[^"\s]+)"/);
  if (json) return json[1];
  const alias = saida.match(/Aliased\s+(https:\/\/\S+)/);
  if (alias) return alias[1];
  const producao = saida.match(/Production\s+(https:\/\/\S+)/);
  return producao ? producao[1] : null;
}

/** Configuração pública do Auth: GET /auth/v1/settings. Não leva a chave secret. */
export function enderecoDasSettings(url: string): string | null {
  const base = url.trim().replace(/\/$/, "");
  if (!/^https:\/\/[^\s/]+/i.test(base)) return null;
  return `${base}/auth/v1/settings`;
}

export const ORIENTACAO_CONFIRMACAO_DESLIGADA =
  "O preparar parou. A configuração pública deste projeto diz que a confirmação de e-mail está desligada (mailer_autoconfirm). No Supabase, em Authentication → Providers → Email, ligue Confirm email e rode de novo. Sem isso, alguém que só sabe o e-mail pode criar a senha.";

export const ORIENTACAO_CONFIRMACAO_ILEGIVEL =
  "O preparar parou. Não deu para ler a configuração pública do Supabase (GET /auth/v1/settings, campo mailer_autoconfirm). Ligue Confirm email em Authentication → Providers → Email. Se já estiver ligada, grave IPD_NOTES_CONFIRMA_EMAIL=sim no .env e rode de novo. Não cole o valor no chat.";

function autoConfirm(settings: unknown): boolean | null {
  if (!settings || typeof settings !== "object") return null;
  const corpo = settings as Record<string, unknown>;
  if (typeof corpo.mailer_autoconfirm === "boolean") return corpo.mailer_autoconfirm;
  if (typeof corpo.autoconfirm === "boolean") return corpo.autoconfirm;
  return null;
}

function confirmouNoEnv(valor: string | undefined): boolean {
  const texto = valor?.trim().toLowerCase();
  return texto === "sim" || texto === "1" || texto === "true";
}

/**
 * Segue se a configuração pública exige a confirmação.
 * A frase no .env só vale quando essa leitura não veio. Se a leitura diz que está desligada, para mesmo assim.
 */
export function decidirConfirmacaoDeEmail(
  settings: unknown,
  confirmacaoExplicita: string | undefined,
): { seguir: true } | { seguir: false; orientacao: string } {
  const auto = autoConfirm(settings);
  if (auto === false) return { seguir: true };
  if (auto === true) return { seguir: false, orientacao: ORIENTACAO_CONFIRMACAO_DESLIGADA };
  if (confirmouNoEnv(confirmacaoExplicita)) return { seguir: true };
  return { seguir: false, orientacao: ORIENTACAO_CONFIRMACAO_ILEGIVEL };
}

export function esconderSegredos(texto: string, segredos: string[]): string {
  let saida = texto;
  for (const segredo of segredos) {
    if (segredo.length < 8) continue;
    saida = saida.split(segredo).join("•••");
  }
  return saida;
}
