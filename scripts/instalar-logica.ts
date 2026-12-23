import { randomBytes } from "node:crypto";
import { definirNoEnv, gravarArquivoOculto, nomeDoProjeto, novoSegredo, SEGREDOS_POR_PORTA, variaveisDoSite } from "./preparar-logica";

export { gravarArquivoOculto };

export const MENSAGEM_ORGANIZACAO_PAGA =
  "A única organização desta conta é paga. Criar um projeto nela pode gerar cobrança. Crie uma organização no plano Free no painel do Supabase e rode de novo. Nada foi criado.";

export const MENSAGEM_RETOMADA =
  "O projeto já existia. Continuo nele, sem criar outro.";

export const MENSAGEM_SEM_TERMINAL =
  "Este terminal não aceita o login do Supabase: a CLI recusa o navegador quando não há TTY. Abra o app Terminal, cole o comando e dê Enter. O agente não roda este comando.";

export const SERVICO_KEYCHAIN = "Supabase CLI";
export const CONTA_PADRAO = "supabase";
export const CONTA_LEGADA = "access-token";

export type Org = { id: string; name: string; plan: string; slug?: string };
export type Time = { slug: string; name: string };

export type EstadoInstalacao = {
  fase: "projeto" | "env" | "auth" | "email" | "migrado" | "publicado";
  ref?: string;
  regiao?: string;
  organizacao?: string;
  nome?: string;
  /** Só fica aqui até o .env existir. Não pode ir para o terminal. */
  senha?: string;
};

export type RespostaApi = { status: number; corpo: unknown };

export type DepsInstalacao = {
  node: string;
  sinais: { env: boolean; casas: boolean; vercel: boolean; notas: boolean };
  lerEstado: () => EstadoInstalacao | null;
  gravarEstado: (estado: EstadoInstalacao) => void;
  lerEnv: () => string;
  gravarEnv: (texto: string) => void;
  perguntar: (pergunta: string) => Promise<string>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  api: (metodo: string, caminho: string, corpo?: unknown) => Promise<RespostaApi>;
  migrar: (uri: string) => Promise<void>;
  tty: boolean;
  emailInformado: string | null;
  orgInformada: string | null;
  escopoInformado: string | null;
  vercelLogin: () => Promise<void>;
  listarTimes: () => Promise<Time[]>;
  vercelPreparar: (nome: string, escopo: string) => Promise<void>;
  vercelVariavel: (nome: string, valor: string, sensivel: boolean) => Promise<void>;
  vercelPublicar: (escopo: string) => Promise<string>;
  dizer: (texto: string) => void;
  esperar: (ms: number) => Promise<void>;
  senha: () => string;
  tentativasDeSaude: number;
};

export function nodeServe(versao: string): boolean {
  const lido = /^v?(\d+)\.(\d+)/.exec(versao.trim());
  if (!lido) return false;
  const maior = Number(lido[1]);
  const menor = Number(lido[2]);
  return maior > 22 || (maior === 22 && menor >= 13);
}

export function motivoDePastaOcupada(
  sinais: { env: boolean; casas: boolean; vercel: boolean; notas: boolean },
  retomando: boolean,
): string | null {
  if (retomando) return null;
  if (sinais.env) return "Esta pasta já tem um .env. O instalar parou para não misturar com outra instalação.";
  if (sinais.casas) return "Esta pasta já tem casas.local.json, que é o mapa de outra pessoa. O instalar parou.";
  if (sinais.vercel) return "Esta pasta já está ligada a um site. O instalar parou para não publicar no site de outra pessoa.";
  if (sinais.notas) return "Esta pasta já tem notas. O instalar parou para não usar as notas de outra pessoa.";
  return null;
}

export function lerOrganizacoes(corpo: unknown): Org[] {
  if (!Array.isArray(corpo)) return [];
  const saida: Org[] = [];
  for (const item of corpo) {
    if (!item || typeof item !== "object") continue;
    const org = item as Record<string, unknown>;
    const id = typeof org.id === "string" ? org.id : "";
    const name = typeof org.name === "string" ? org.name : id;
    const plan = typeof org.plan === "string" ? org.plan.toLowerCase() : "";
    const slug = typeof org.slug === "string" ? org.slug : undefined;
    if (id) saida.push({ id, name, plan, slug });
  }
  return saida;
}

export function decidirOrganizacao(
  orgs: Org[],
  escolha: string | null,
): { tipo: "usar"; org: Org } | { tipo: "parar"; mensagem: string } | { tipo: "perguntar"; opcoes: Org[] } {
  const livres = orgs.filter((o) => o.plan === "free");
  const pagas = orgs.filter((o) => o.plan !== "" && o.plan !== "free");
  if (!orgs.length) {
    return { tipo: "parar", mensagem: "Não encontrei organização nesta conta. Crie uma no plano Free e rode de novo. Nada foi criado." };
  }
  if (!livres.length && pagas.length) return { tipo: "parar", mensagem: MENSAGEM_ORGANIZACAO_PAGA };
  if (!livres.length) {
    return { tipo: "parar", mensagem: "Não deu para confirmar que a organização é do plano Free. Nada foi criado. Crie uma organização Free e rode de novo." };
  }
  if (escolha) {
    const numero = Number(escolha);
    if (String(numero) === escolha && Number.isInteger(numero) && livres[numero - 1]) {
      return { tipo: "usar", org: livres[numero - 1] };
    }
    const achou = livres.find((org) => org.slug === escolha || org.id === escolha || org.name.toLowerCase() === escolha.toLowerCase());
    if (achou) return { tipo: "usar", org: achou };
    return { tipo: "parar", mensagem: "A organização informada não é do plano Free. Nada foi criado." };
  }
  if (livres.length === 1) return { tipo: "usar", org: livres[0] };
  return { tipo: "perguntar", opcoes: livres };
}

export function planoDe(corpo: unknown): string {
  if (!corpo || typeof corpo !== "object") return "";
  const plan = (corpo as { plan?: unknown }).plan;
  return typeof plan === "string" ? plan.toLowerCase() : "";
}

export function comandoNoTerminal(email: string | null, org: string | null, escopo: string | null): string {
  const partes = ["npm run instalar --", "--email", email && emailValido(email) ? email : "voce@exemplo.com"];
  if (org) partes.push("--org", org);
  if (escopo) partes.push("--scope", escopo);
  return partes.join(" ");
}

export function decodificarTokenDoKeychain(cru: string): string {
  const texto = cru.trim();
  const prefixo = "go-keyring-base64:";
  if (!texto.startsWith(prefixo)) return texto;
  try {
    return Buffer.from(texto.slice(prefixo.length), "base64").toString("utf8").trim();
  } catch {
    return "";
  }
}

/** O login acabou de gravar o Keychain. Ele vem antes do arquivo e da variável de ambiente. */
export function escolherToken(fontes: { keychain?: string; arquivos: string[]; ambiente?: string }): string {
  const keychain = fontes.keychain ? decodificarTokenDoKeychain(fontes.keychain) : "";
  if (keychain) return keychain;
  for (const arquivo of fontes.arquivos) {
    const texto = arquivo.trim();
    if (texto) return texto;
  }
  return fontes.ambiente?.trim() ?? "";
}

export function contasDoKeychain(perfil: string | null): string[] {
  const nome = perfil?.trim() && /^[\w.-]+$/.test(perfil.trim()) ? perfil.trim() : CONTA_PADRAO;
  return nome === CONTA_LEGADA ? [nome] : [nome, CONTA_LEGADA];
}

export function argumentosDoKeychain(conta: string): string[] {
  return ["find-generic-password", "-s", SERVICO_KEYCHAIN, "-a", conta, "-w"];
}

export function lerTimes(texto: string): Time[] {
  const inicioLista = texto.indexOf("[");
  const inicioObj = texto.indexOf("{");
  const corte = inicioLista >= 0 && (inicioObj < 0 || inicioLista < inicioObj) ? texto.slice(inicioLista) : inicioObj >= 0 ? texto.slice(inicioObj) : "";
  if (!corte) return [];
  let lido: unknown;
  try {
    lido = JSON.parse(corte);
  } catch {
    return [];
  }
  const lista = Array.isArray(lido)
    ? lido
    : lido && typeof lido === "object" && Array.isArray((lido as { teams?: unknown }).teams)
      ? (lido as { teams: unknown[] }).teams
      : [];
  const saida: Time[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const time = item as { slug?: unknown; name?: unknown };
    const slug = typeof time.slug === "string" ? time.slug : "";
    if (!slug) continue;
    saida.push({ slug, name: typeof time.name === "string" ? time.name : slug });
  }
  return saida;
}

export function decidirEscopo(
  times: Time[],
  escolha: string | null,
): { tipo: "usar"; time: Time } | { tipo: "parar"; mensagem: string } | { tipo: "perguntar"; opcoes: Time[] } {
  if (!times.length) {
    return { tipo: "parar", mensagem: "Não encontrei time na Vercel. Rode de novo com --scope e o slug do time. O projeto do Supabase não será criado outra vez." };
  }
  if (escolha) {
    const achou = times.find((time) => time.slug === escolha || time.name === escolha);
    if (!achou) return { tipo: "parar", mensagem: "Não achei esse time na Vercel. O projeto do Supabase não será criado outra vez." };
    return { tipo: "usar", time: achou };
  }
  if (times.length === 1) return { tipo: "usar", time: times[0] };
  return { tipo: "perguntar", opcoes: times };
}

export function novaSenhaDoBanco(): string {
  const maiusculas = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const minusculas = "abcdefghijkmnopqrstuvwxyz";
  const numeros = "23456789";
  const simbolos = "-_";
  const tudo = maiusculas + minusculas + numeros + simbolos;
  const bytes = randomBytes(32);
  const chars = [
    maiusculas[bytes[0] % maiusculas.length],
    minusculas[bytes[1] % minusculas.length],
    numeros[bytes[2] % numeros.length],
    simbolos[bytes[3] % simbolos.length],
  ];
  for (let i = 4; i < bytes.length; i++) chars.push(tudo[bytes[i] % tudo.length]);
  return chars.join("");
}

export function corpoDoProjeto(nome: string, slug: string, senha: string): Record<string, unknown> {
  return {
    name: nome,
    organization_slug: slug,
    db_pass: senha,
    region_selection: { type: "smartGroup", code: "americas" },
  };
}

export function refDoProjeto(corpo: unknown): string | null {
  if (!corpo || typeof corpo !== "object") return null;
  const item = corpo as Record<string, unknown>;
  const ref = item.ref ?? item.id;
  return typeof ref === "string" && /^[a-z0-9]+$/i.test(ref) ? ref : null;
}

export function projetoSaudavel(corpo: unknown): boolean {
  const lista = Array.isArray(corpo)
    ? corpo
    : corpo && typeof corpo === "object" && Array.isArray((corpo as { services?: unknown }).services)
      ? (corpo as { services: unknown[] }).services
      : null;
  if (!lista || lista.length === 0) return false;
  return lista.every((item) => !!item && typeof item === "object" && (item as { status?: string }).status === "ACTIVE_HEALTHY");
}

export function extrairChaves(corpo: unknown): { publishable?: string; secret?: string } {
  const lista = Array.isArray(corpo) ? corpo : corpo && typeof corpo === "object" ? [corpo] : [];
  const saida: { publishable?: string; secret?: string } = {};
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const chave = item as { type?: string; api_key?: string };
    if (typeof chave.api_key !== "string" || !chave.api_key) continue;
    if (chave.type === "publishable") saida.publishable = chave.api_key;
    if (chave.type === "secret") saida.secret = chave.api_key;
  }
  return saida;
}

export function urlDoBanco(ref: string, senha: string): string {
  return `postgresql://postgres:${encodeURIComponent(senha)}@db.${ref}.supabase.co:5432/postgres`;
}

/**
 * No plano Free o endereço direto (db.<ref>.supabase.co) só responde em IPv6, e muita internet de casa
 * é só IPv4. O pooler em modo de sessão (porta 5432) responde nas duas. Devolve null se não der para montar.
 */
export function urlPeloPooler(corpo: unknown, uriDireta: string, ref: string): string | null {
  let direta: URL;
  try {
    direta = new URL(uriDireta);
  } catch {
    return null;
  }
  if (direta.hostname !== `db.${ref}.supabase.co` || !Array.isArray(corpo)) return null;
  const principal = corpo.find((item) => item && typeof item === "object" && (item as { database_type?: unknown }).database_type === "PRIMARY") as
    | { db_host?: unknown }
    | undefined;
  const host = principal?.db_host;
  if (typeof host !== "string" || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)) return null;
  // direta.password já vem codificada
  return `postgresql://postgres.${ref}:${direta.password}@${host}:5432/postgres`;
}

export function urlDoProjeto(ref: string): string {
  return `https://${ref}.supabase.co`;
}

/** A variável vai no stdin do processo, nunca na lista de argumentos. */
export function argumentosDaVariavel(nome: string, sensivel: boolean, escopo: string): string[] {
  return ["env", "add", nome, "production", "--yes", "--force", sensivel ? "--sensitive" : "--no-sensitive", "--scope", escopo, "--non-interactive"];
}

export function argumentosDoProjeto(nome: string, escopo: string): string[] {
  return ["project", "create", nome, "--scope", escopo, "--non-interactive"];
}

export function argumentosDoLink(nome: string, escopo: string): string[] {
  return ["link", "--yes", "--project", nome, "--scope", escopo, "--non-interactive"];
}

export function argumentosDoDeploy(escopo: string): string[] {
  return ["deploy", "--prod", "--yes", "--scope", escopo, "--non-interactive"];
}

export function emailValido(valor: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor.trim().toLowerCase());
}

const CONTROLE = /[\u0000-\u001f\u007f]/;

/** Uma palavra entre aspas simples, no shell. Aspas internas viram '\'' . */
export function aspasSimplesShell(valor: string): string {
  return `'${valor.replace(/'/g, `'\\''`)}'`;
}

/** Aspas duplas de um texto do AppleScript. */
export function aspasDuplasApple(valor: string): string {
  return `"${valor.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function validarPasta(pasta: string): string {
  if (!pasta.startsWith("/") || pasta.length > 1024 || CONTROLE.test(pasta)) {
    throw new Error("A pasta não serve. Use o caminho absoluto, sem quebra de linha. Nada foi montado.");
  }
  return pasta;
}

function validarEmailDeComando(email: string): string {
  const texto = email.trim();
  if (!texto || texto.length > 254 || CONTROLE.test(texto) || texto.startsWith("-") || !texto.includes("@")) {
    throw new Error("O e-mail não serve. Nada foi montado.");
  }
  return texto;
}

function validarSlugOpcional(valor: string | null | undefined): string | null {
  if (!valor?.trim()) return null;
  const texto = valor.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(texto)) {
    throw new Error("Organização ou time inválido. Nada foi montado.");
  }
  return texto;
}

/** Comando que o Terminal vai executar. Pasta e e-mail só entram entre aspas. */
export function scriptDoInstalar(pasta: string, email: string, org?: string | null, escopo?: string | null): string {
  const caminho = validarPasta(pasta);
  const endereco = validarEmailDeComando(email);
  const organizacao = validarSlugOpcional(org);
  const time = validarSlugOpcional(escopo);
  let script = `cd ${aspasSimplesShell(caminho)} && npm run instalar -- --email ${aspasSimplesShell(endereco)}`;
  if (organizacao) script += ` --org ${aspasSimplesShell(organizacao)}`;
  if (time) script += ` --scope ${aspasSimplesShell(time)}`;
  return script;
}

export type AberturaDoTerminal = { osascript: string; planoB: string; apple: string };

/**
 * Abre o app Terminal com o instalar. O plano B é a única linha para colar
 * se o macOS negar a permissão de Automação.
 */
export function abrirTerminal(pasta: string, email: string, org?: string | null, escopo?: string | null): AberturaDoTerminal {
  const planoB = scriptDoInstalar(pasta, email, org, escopo);
  const apple = `tell application "Terminal" to do script ${aspasDuplasApple(planoB)}`;
  return { planoB, apple, osascript: `osascript -e ${aspasSimplesShell(apple)}` };
}

function slugDe(org: Org): string {
  return org.slug || org.id;
}

function semSenha(estado: EstadoInstalacao): EstadoInstalacao {
  const copia = { ...estado };
  delete copia.senha;
  return copia;
}

/**
 * Cria o site do comprador. Não imprime senha, chave nem URI.
 * Se já houver um ref guardado, não chama de novo a criação do projeto.
 */
export async function instalar(deps: DepsInstalacao): Promise<{ endereco: string }> {
  if (!nodeServe(deps.node)) {
    throw new Error("Precisa do Node.js 22.13 ou mais novo. Nada foi criado.");
  }
  const estadoInicial = deps.lerEstado();
  const ocupada = motivoDePastaOcupada(deps.sinais, !!estadoInicial?.ref);
  if (ocupada) throw new Error(ocupada);
  if (!deps.tty) {
    throw new Error(`${MENSAGEM_SEM_TERMINAL}\n${comandoNoTerminal(deps.emailInformado, deps.orgInformada, deps.escopoInformado)}`);
  }

  let entrou = false;
  try {
    await deps.login();
    entrou = true;
    const lista = await deps.api("GET", "/v1/organizations");
    if (lista.status >= 400) throw new Error("Não consegui ler as organizações. Nada foi criado.");
    const orgs: Org[] = [];
    for (const org of lerOrganizacoes(lista.corpo)) {
      if (org.plan) {
        orgs.push(org);
        continue;
      }
      const slug = org.slug || org.id;
      const detalhe = await deps.api("GET", `/v1/organizations/${encodeURIComponent(slug)}`);
      orgs.push({ ...org, slug, plan: detalhe.status < 400 ? planoDe(detalhe.corpo) : "" });
    }
    let decisao = decidirOrganizacao(orgs, deps.orgInformada);
    if (decisao.tipo === "perguntar") {
      const linhas = decisao.opcoes.map((org, i) => `${i + 1}. ${org.name}`).join("\n");
      deps.dizer(`Há mais de uma organização Free.\n${linhas}`);
      const escolha = await deps.perguntar("Digite o número da organização Free.");
      decisao = decidirOrganizacao(decisao.opcoes, escolha.trim());
    }
    if (decisao.tipo === "parar") throw new Error(decisao.mensagem);
    if (decisao.tipo !== "usar") throw new Error("Não deu para escolher a organização. Nada foi criado.");
    const org = decisao.org;

    let estado = estadoInicial ?? { fase: "projeto" as const, organizacao: slugDe(org) };
    if (!estado.ref) {
      const senha = deps.senha();
      const nome = nomeDoProjeto(novoSegredo().slice(0, 8));
      const criado = await deps.api("POST", "/v1/projects", corpoDoProjeto(nome, slugDe(org), senha));
      const ref = criado.status < 400 ? refDoProjeto(criado.corpo) : null;
      if (!ref) throw new Error("Não consegui criar o projeto. Nada mais foi criado.");
      estado = { fase: "projeto", ref, organizacao: slugDe(org), nome, senha };
      deps.gravarEstado(estado);
    } else {
      deps.dizer(MENSAGEM_RETOMADA);
    }
    const ref = estado.ref;
    if (!ref) throw new Error("Não achei o projeto para continuar. Nenhum outro foi criado.");

    let saudavel = false;
    for (let i = 0; i < deps.tentativasDeSaude; i++) {
      const saude = await deps.api("GET", `/v1/projects/${ref}/health`);
      if (saude.status < 400 && projetoSaudavel(saude.corpo)) {
        saudavel = true;
        break;
      }
      await deps.esperar(5000);
    }
    if (!saudavel) throw new Error("O projeto não ficou pronto. Rode de novo; ele não será criado outra vez.");

    let chaves = extrairChaves((await deps.api("GET", `/v1/projects/${ref}/api-keys?reveal=true`)).corpo);
    if (!chaves.publishable) {
      const criada = await deps.api("POST", `/v1/projects/${ref}/api-keys?reveal=true`, { type: "publishable", name: "default" });
      chaves = { ...chaves, ...extrairChaves(criada.corpo) };
    }
    if (!chaves.secret) {
      const criada = await deps.api("POST", `/v1/projects/${ref}/api-keys?reveal=true`, {
        type: "secret",
        name: "default",
        secret_jwt_template: { role: "service_role" },
      });
      chaves = { ...chaves, ...extrairChaves(criada.corpo) };
    }
    if (!chaves.publishable || !chaves.secret) {
      chaves = { ...chaves, ...extrairChaves((await deps.api("GET", `/v1/projects/${ref}/api-keys?reveal=true`)).corpo) };
    }
    if (!chaves.publishable || !chaves.secret) throw new Error("Não consegui obter as chaves do projeto. Rode de novo; ele não será criado outra vez.");

    let env = deps.lerEnv();
    const senha = estado.senha;
    if (!env.includes("SUPABASE_DB_URL=") && !senha) {
      throw new Error("O projeto existe, mas a senha do banco não ficou gravada. Troque a senha no painel do Supabase, grave o SUPABASE_DB_URL no .env e rode de novo. Nenhum outro projeto foi criado.");
    }
    if (!env.includes("NEXT_PUBLIC_SUPABASE_URL=")) {
      env = definirNoEnv(env, {
        IPD_NOTES_MODO: "online",
        NEXT_PUBLIC_SUPABASE_URL: urlDoProjeto(ref),
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: chaves.publishable,
        SUPABASE_SECRET_KEY: chaves.secret,
        ...(senha ? { SUPABASE_DB_URL: urlDoBanco(ref, senha) } : {}),
        CRON_SECRET: novoSegredo(),
        // um segredo por porta: Recall, AssemblyAI, diário e MCP
        ...Object.fromEntries(SEGREDOS_POR_PORTA.map((nome) => [nome, novoSegredo()])),
        IPD_NOTES_COFRE_CHAVE: novoSegredo(),
      });
      deps.gravarEnv(env);
    }
    estado = semSenha({ ...estado, fase: "env", ref });
    deps.gravarEstado(estado);

    const auth = await deps.api("PATCH", `/v1/projects/${ref}/config/auth`, { mailer_autoconfirm: false });
    if (auth.status >= 400) throw new Error("Não consegui ligar a confirmação de e-mail. Rode de novo; o projeto não será criado outra vez.");

    env = deps.lerEnv();
    if (!/^IPD_NOTES_EMAILS=.+/m.test(env)) {
      let email = deps.emailInformado?.trim().toLowerCase() ?? "";
      for (let i = 0; i < 3 && !emailValido(email); i++) {
        email = (await deps.perguntar("Qual é o e-mail da sua conta Supabase?")).trim().toLowerCase();
      }
      if (!emailValido(email)) throw new Error("O e-mail não parece válido. Rode de novo e use o e-mail da conta Supabase.");
      env = definirNoEnv(env, { IPD_NOTES_EMAILS: email });
      deps.gravarEnv(env);
    }
    let uri = lerValor(deps.lerEnv(), "SUPABASE_DB_URL");
    if (!uri) throw new Error("Falta o endereço do banco no .env. Rode de novo; o projeto não será criado outra vez.");
    const pooler = await deps.api("GET", `/v1/projects/${ref}/config/database/pooler`);
    const peloPooler = pooler.status < 400 ? urlPeloPooler(pooler.corpo, uri, ref) : null;
    if (peloPooler) {
      uri = peloPooler;
      deps.gravarEnv(definirNoEnv(deps.lerEnv(), { SUPABASE_DB_URL: uri }));
    }
    await deps.migrar(uri);

    await deps.vercelLogin();
    const times = await deps.listarTimes();
    let escopo = decidirEscopo(times, deps.escopoInformado);
    if (escopo.tipo === "perguntar") {
      const linhas = escopo.opcoes.map((time, i) => `${i + 1}. ${time.name} (${time.slug})`).join("\n");
      deps.dizer(`Há mais de um time na Vercel.\n${linhas}`);
      const escolha = (await deps.perguntar("Digite o número do time.")).trim();
      const numero = Number(escolha);
      escopo = String(numero) === escolha && Number.isInteger(numero) && escopo.opcoes[numero - 1]
        ? { tipo: "usar", time: escopo.opcoes[numero - 1] }
        : decidirEscopo(times, escolha);
    }
    if (escopo.tipo !== "usar") {
      throw new Error(escopo.tipo === "parar" ? escopo.mensagem : "Não deu para escolher o time da Vercel. O projeto do Supabase não será criado outra vez.");
    }
    const time = escopo.time.slug;
    await deps.vercelPreparar(estado.nome || nomeDoProjeto(ref.slice(0, 8)), time);
    for (const par of variaveisDoSite(registroDoEnv(deps.lerEnv()))) {
      await deps.vercelVariavel(par.nome, par.valor, par.sensivel);
    }
    let endereco = await deps.vercelPublicar(time);
    const comEndereco = definirNoEnv(deps.lerEnv(), { APP_URL: endereco, IPD_NOTES_URL: endereco });
    deps.gravarEnv(comEndereco);
    await deps.vercelVariavel("APP_URL", endereco, false);
    await deps.vercelVariavel("IPD_NOTES_URL", endereco, false);
    endereco = await deps.vercelPublicar(time);
    const site = await deps.api("PATCH", `/v1/projects/${ref}/config/auth`, { mailer_autoconfirm: false, site_url: endereco });
    if (site.status >= 400) {
      deps.dizer("O site está no ar. Se o e-mail abrir em localhost, no Supabase, em Authentication → URL Configuration, coloque o endereço do site.");
    }
    deps.gravarEstado(semSenha({ ...estado, fase: "publicado", ref }));
    deps.dizer(`Site no ar: ${endereco}`);
    deps.dizer("Abra esse endereço, peça o primeiro acesso e confirme o código que chegar no e-mail.");
    return { endereco };
  } finally {
    if (entrou) await deps.logout();
  }
}

function lerValor(texto: string, chave: string): string {
  const linha = texto.split("\n").find((l) => l.startsWith(`${chave}=`));
  if (!linha) return "";
  const cru = linha.slice(chave.length + 1).trim();
  if (cru.startsWith('"') && cru.endsWith('"')) return cru.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  return cru;
}

function registroDoEnv(texto: string): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const linha of texto.split("\n")) {
    const corte = linha.indexOf("=");
    if (corte < 1 || linha.startsWith("#")) continue;
    const nome = linha.slice(0, corte).trim();
    if (!/^[A-Z0-9_]+$/.test(nome)) continue;
    saida[nome] = lerValor(texto, nome);
  }
  return saida;
}
