import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  abrirTerminal,
  argumentosDaVariavel,
  argumentosDoKeychain,
  corpoDoProjeto,
  escolherToken,
  gravarArquivoOculto,
  instalar,
  MENSAGEM_ORGANIZACAO_PAGA,
  MENSAGEM_SEM_TERMINAL,
  novaSenhaDoBanco,
  type DepsInstalacao,
  argumentosDoDeploy,
  argumentosDoLink,
  argumentosDoProjeto,
  urlDoBanco,
  urlPeloPooler,
  type EstadoInstalacao,
} from "../../scripts/instalar-logica";

const PUBLICA = "sb_publishable_TESTE_UNICO_abc";
const SECRETA = "sb_secret_TESTE_UNICO_xyz";
const SENHA = "SENHA-UNICA-DE-TESTE-1234567890";
const VAZIO = { env: false, casas: false, vercel: false, notas: false };

function cenario(opcoes: {
  node?: string;
  sinais?: DepsInstalacao["sinais"];
  orgs?: unknown;
  estado?: EstadoInstalacao | null;
  env?: string;
  semChaves?: boolean;
  interromperSaude?: boolean;
  orgsStatus?: number;
  planoDetalhe?: string;
  tty?: boolean;
  email?: string | null;
  org?: string | null;
  escopo?: string | null;
  times?: { slug: string; name: string }[];
  pooler?: { status: number; corpo: unknown };
} = {}) {
  const migradas: string[] = [];
  const posts: { caminho: string; corpo: unknown }[] = [];
  const saida: string[] = [];
  const argv: string[][] = [];
  const stdin: string[] = [];
  let env = opcoes.env ?? "";
  let estado = opcoes.estado ?? null;
  let modo = 0;
  let logins = 0;
  let logouts = 0;
  let saude = 0;
  const deps: DepsInstalacao = {
    node: opcoes.node ?? "v22.13.0",
    sinais: opcoes.sinais ?? VAZIO,
    lerEstado: () => estado,
    gravarEstado: (proximo) => {
      estado = structuredClone(proximo);
    },
    lerEnv: () => env,
    gravarEnv: (texto) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-instalar-"));
      const arquivo = path.join(dir, ".env");
      gravarArquivoOculto(arquivo, texto);
      modo = fs.statSync(arquivo).mode & 0o777;
      env = texto;
      fs.rmSync(dir, { recursive: true, force: true });
    },
    perguntar: async (pergunta) => (pergunta.includes("organização") ? "1" : "pessoa@exemplo.com"),
    login: async () => {
      logins += 1;
    },
    logout: async () => {
      logouts += 1;
    },
    api: async (metodo, caminho, corpo) => {
      if (metodo === "POST" || metodo === "PATCH") posts.push({ caminho, corpo });
      if (caminho === "/v1/organizations") {
        return { status: opcoes.orgsStatus ?? 200, corpo: opcoes.orgsStatus ? { vazou: SECRETA } : opcoes.orgs };
      }
      if (caminho.startsWith("/v1/organizations/")) {
        return { status: opcoes.planoDetalhe ? 200 : 404, corpo: opcoes.planoDetalhe ? { plan: opcoes.planoDetalhe } : {} };
      }
      if (caminho === "/v1/projects" && metodo === "POST") return { status: 201, corpo: { id: "abc123" } };
      if (caminho.endsWith("/health")) {
        saude += 1;
        if (opcoes.interromperSaude && saude === 1) throw new Error("interrompeu");
        return {
          status: 200,
          corpo: [
            { name: "db", status: "ACTIVE_HEALTHY" },
            { name: "auth", status: "ACTIVE_HEALTHY" },
          ],
        };
      }
      if (caminho.includes("/api-keys") && metodo === "GET") {
        const criadas = posts.filter((item) => item.caminho.includes("/api-keys")).length;
        if (opcoes.semChaves && criadas < 2) return { status: 200, corpo: [] };
        return {
          status: 200,
          corpo: [
            { type: "publishable", name: "default", api_key: PUBLICA },
            { type: "secret", name: "default", api_key: SECRETA },
          ],
        };
      }
      if (caminho.includes("/api-keys") && metodo === "POST") {
        const tipo = (corpo as { type?: string } | undefined)?.type;
        return { status: 201, corpo: { type: tipo, name: "default", api_key: tipo === "secret" ? SECRETA : PUBLICA } };
      }
      if (caminho === "/v1/projects/abc123/config/database/pooler") return opcoes.pooler ?? { status: 404, corpo: {} };
      if (caminho.includes("/config/auth")) return { status: 200, corpo: {} };
      return { status: 404, corpo: { vazou: SENHA } };
    },
    migrar: async (uri) => {
      migradas.push(uri);
    },
    tty: opcoes.tty ?? true,
    emailInformado: opcoes.email ?? null,
    orgInformada: opcoes.org ?? null,
    escopoInformado: opcoes.escopo ?? null,
    vercelLogin: async () => {},
    listarTimes: async () => opcoes.times ?? [{ slug: "pessoa", name: "Pessoa" }],
    vercelPreparar: async () => {},
    vercelVariavel: async (nome, valor, sensivel) => {
      argv.push(argumentosDaVariavel(nome, sensivel, opcoes.escopo ?? "pessoa"));
      stdin.push(valor);
    },
    vercelPublicar: async () => "https://ipd-notes-teste.vercel.app",
    dizer: (texto) => saida.push(texto),
    esperar: async () => {},
    senha: () => SENHA,
    tentativasDeSaude: 3,
  };
  return {
    deps,
    migradas,
    posts,
    saida,
    argv,
    stdin,
    logins: () => logins,
    logouts: () => logouts,
    estado: () => estado,
    env: () => env,
    modo: () => modo,
  };
}

function desfazerAspasShell(texto: string): string {
  if (!texto.startsWith("'")) throw new Error("aspas de fora faltando");
  let valor = "";
  for (let i = 1; i < texto.length; i++) {
    if (texto.startsWith("'\\''", i)) {
      valor += "'";
      i += 3;
      continue;
    }
    if (texto[i] === "'") return valor;
    valor += texto[i];
  }
  throw new Error("aspas de fora abertas");
}

function desfazerAspasApple(texto: string): string {
  let valor = "";
  for (let i = 0; i < texto.length; i++) {
    if (texto[i] === "\\" && (texto[i + 1] === "\\" || texto[i + 1] === '"')) {
      valor += texto[i + 1];
      i += 1;
      continue;
    }
    valor += texto[i];
  }
  return valor;
}

function lerAspasSimples(texto: string, inicio: number): { valor: string; fim: number } {
  if (texto[inicio] !== "'") throw new Error("esperava aspas simples");
  let valor = "";
  for (let i = inicio + 1; i < texto.length; i++) {
    if (texto.startsWith("'\\''", i)) {
      valor += "'";
      i += 3;
      continue;
    }
    if (texto[i] === "'") return { valor, fim: i + 1 };
    valor += texto[i];
  }
  throw new Error("aspas simples abertas");
}

function scriptDentroDoOsascript(linha: string): string {
  const prefixo = "osascript -e ";
  if (!linha.startsWith(prefixo)) throw new Error("não é osascript");
  const apple = desfazerAspasShell(linha.slice(prefixo.length));
  const marca = 'tell application "Terminal" to do script "';
  if (!apple.startsWith(marca) || !apple.endsWith('"')) throw new Error("apple script inesperado");
  return desfazerAspasApple(apple.slice(marca.length, -1));
}

function textoVazado(partes: string[]): string | undefined {
  const junto = partes.join("\n");
  return [SENHA, PUBLICA, SECRETA, "postgresql://"].find((segredo) => junto.includes(segredo));
}

describe("instalar o site do comprador", () => {
  it("recusa Node antigo sem entrar na conta", async () => {
    const cena = cenario({ node: "v20.11.0", orgs: [{ id: "livre", name: "Livre", plan: "free" }] });
    await expect(instalar(cena.deps)).rejects.toThrow(/22\.13/);
    expect(cena.logins()).toBe(0);
    expect(cena.posts).toHaveLength(0);
  });

  it("recusa pasta que já tem .env, mapa, site ou notas", async () => {
    for (const sinais of [
      { ...VAZIO, env: true },
      { ...VAZIO, casas: true },
      { ...VAZIO, vercel: true },
      { ...VAZIO, notas: true },
    ]) {
      const cena = cenario({ sinais, orgs: [{ id: "livre", name: "Livre", plan: "free" }] });
      await expect(instalar(cena.deps)).rejects.toThrow(/parou/);
      expect(cena.logins()).toBe(0);
      expect(cena.posts).toHaveLength(0);
    }
  });

  it("não cria projeto em organização paga e sai da conta", async () => {
    const cena = cenario({ orgs: [{ id: "paga", name: "Paga", plan: "pro" }] });
    await expect(instalar(cena.deps)).rejects.toThrow(MENSAGEM_ORGANIZACAO_PAGA);
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(0);
    expect(cena.logins()).toBe(1);
    expect(cena.logouts()).toBe(1);
    expect(textoVazado(cena.saida)).toBeUndefined();
  });

  it("não trata plano ausente como Free", async () => {
    const cena = cenario({ orgs: [{ id: "sem", name: "Sem" }] });
    await expect(instalar(cena.deps)).rejects.toThrow(/plano Free/);
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(0);
  });

  it("cria o projeto só na organização Free, sem tamanho cobrado", async () => {
    const cena = cenario({ orgs: [{ id: "livre", name: "Livre", plan: "free" }] });
    const resultado = await instalar(cena.deps);
    const corpo = cena.posts.find((item) => item.caminho === "/v1/projects")?.corpo as Record<string, unknown>;
    expect(corpo.organization_slug).toBe("livre");
    expect(corpo.db_pass).toBe(SENHA);
    expect(corpo.region_selection).toEqual({ type: "smartGroup", code: "americas" });
    expect(corpo).not.toHaveProperty("desired_instance_size");
    expect(resultado.endereco).toBe("https://ipd-notes-teste.vercel.app");
    expect(cena.modo()).toBe(0o600);
    expect(cena.estado()?.senha).toBeUndefined();
    expect(cena.env()).toContain(PUBLICA);
    expect(cena.env()).toContain("IPD_NOTES_EMAILS");
    expect(textoVazado(cena.saida)).toBeUndefined();
    expect(cena.argv.flat().join(" ")).not.toContain("--value");
    expect(textoVazado(cena.argv.flat())).toBeUndefined();
    expect(cena.argv.flat()).not.toContain("SUPABASE_DB_URL");
    expect(cena.stdin.join("\n")).toContain(SECRETA);
    expect(cena.logouts()).toBe(1);
  });

  it("instalação nova ganha um segredo por porta, todos diferentes, e não o compartilhado", async () => {
    const cena = cenario({ orgs: [{ id: "livre", name: "Livre", plan: "free" }] });
    await instalar(cena.deps);
    const valores = ["IPD_NOTES_SEGREDO_RECALL", "IPD_NOTES_SEGREDO_ASSEMBLYAI", "IPD_NOTES_SEGREDO_DIARIO", "IPD_NOTES_SEGREDO_MCP"].map((nome) => {
      const linha = cena.env().split("\n").find((l) => l.startsWith(`${nome}=`)) ?? "";
      expect(linha.length).toBeGreaterThan(nome.length + 20);
      expect(cena.argv.some((a) => a.includes(nome))).toBe(true);
      return linha.slice(nome.length + 1);
    });
    expect(new Set(valores).size).toBe(4);
    expect(cena.env()).not.toContain("IPD_NOTES_WEBHOOK_SEGREDO=");
    for (const valor of valores) expect(cena.argv.flat().join(" ")).not.toContain(valor.replace(/"/g, ""));
  });

  it("pede as chaves quando a lista vem vazia e não as imprime", async () => {
    const cena = cenario({ orgs: [{ id: "livre", name: "Livre", plan: "Free" }], semChaves: true });
    await instalar(cena.deps);
    const chaves = cena.posts.filter((item) => item.caminho.includes("/api-keys"));
    expect(chaves.map((item) => (item.corpo as { type?: string }).type)).toEqual(["publishable", "secret"]);
    expect(textoVazado(cena.saida)).toBeUndefined();
  });

  it("não imprime o corpo de erro da API", async () => {
    const cena = cenario({ orgsStatus: 500 });
    let mensagem = "";
    try {
      await instalar(cena.deps);
    } catch (erro) {
      mensagem = erro instanceof Error ? erro.message : "";
    }
    expect(mensagem).toMatch(/organizações/);
    expect(mensagem).not.toContain(SECRETA);
  });

  it("retoma depois da interrupção sem criar outro projeto", async () => {
    const cena = cenario({ orgs: [{ id: "livre", name: "Livre", plan: "free" }], interromperSaude: true });
    await expect(instalar(cena.deps)).rejects.toThrow(/interrompeu/);
    expect(cena.estado()?.ref).toBe("abc123");
    expect(cena.logouts()).toBe(1);
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(1);
    const resultado = await instalar(cena.deps);
    expect(resultado.endereco).toBe("https://ipd-notes-teste.vercel.app");
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(1);
    expect(cena.estado()?.senha).toBeUndefined();
    expect(cena.logouts()).toBe(2);
  });

  it("para se a senha do banco sumiu e o .env não tem a URI", async () => {
    const cena = cenario({
      orgs: [{ id: "livre", name: "Livre", plan: "free" }],
      estado: { fase: "projeto", ref: "abc123" },
    });
    await expect(instalar(cena.deps)).rejects.toThrow(/painel do Supabase/);
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(0);
  });

  it("grava o arquivo com permissão 600", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-modo-"));
    const arquivo = path.join(dir, ".env");
    gravarArquivoOculto(arquivo, "A=1\n");
    expect(fs.statSync(arquivo).mode & 0o777).toBe(0o600);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("gera senha forte e diferente a cada vez", () => {
    const uma = novaSenhaDoBanco();
    const outra = novaSenhaDoBanco();
    expect(uma).not.toBe(outra);
    expect(uma.length).toBeGreaterThanOrEqual(32);
    expect(uma).toMatch(/[A-Z]/);
    expect(uma).toMatch(/[a-z]/);
    expect(uma).toMatch(/[0-9]/);
  });

  it("não coloca o valor da variável na lista de argumentos", () => {
    expect(argumentosDaVariavel("SUPABASE_SECRET_KEY", true, "pessoa")).toEqual([
      "env",
      "add",
      "SUPABASE_SECRET_KEY",
      "production",
      "--yes",
      "--force",
      "--sensitive",
      "--scope",
      "pessoa",
      "--non-interactive",
    ]);
    expect(corpoDoProjeto("ipd-notes-teste", "livre", SENHA).desired_instance_size).toBeUndefined();
  });

  it("não repete a palavra vercel nos argumentos: o programa já é ela", () => {
    for (const lista of [argumentosDaVariavel("X", false, "p"), argumentosDoProjeto("n", "p"), argumentosDoLink("n", "p"), argumentosDoDeploy("p")]) {
      expect(lista).not.toContain("vercel");
    }
  });

  const POOLER = [
    { database_type: "READ_REPLICA", db_host: "aws-9-sa-east-1.pooler.supabase.com" },
    { database_type: "PRIMARY", db_host: "aws-1-sa-east-1.pooler.supabase.com", db_port: 6543, pool_mode: "transaction" },
  ];

  it("troca o endereço direto, só IPv6, pelo pooler em modo de sessão", () => {
    const direta = urlDoBanco("abc123", "a/b@c:d");
    expect(urlPeloPooler(POOLER, direta, "abc123")).toBe("postgresql://postgres.abc123:a%2Fb%40c%3Ad@aws-1-sa-east-1.pooler.supabase.com:5432/postgres");
    expect(urlPeloPooler([{ database_type: "PRIMARY", db_host: "outro.exemplo.com" }], direta, "abc123")).toBeNull();
    expect(urlPeloPooler({}, direta, "abc123")).toBeNull();
    expect(urlPeloPooler(POOLER, "postgresql://u:s@meu-banco.exemplo.com/postgres", "abc123")).toBeNull();
  });

  it("cria as tabelas pelo pooler e guarda esse endereço no .env", async () => {
    const c = cenario({ orgs: [{ id: "livre", name: "Pessoal", plan: "free" }], pooler: { status: 200, corpo: POOLER } });
    await instalar(c.deps);
    const esperada = `postgresql://postgres.abc123:${SENHA}@aws-1-sa-east-1.pooler.supabase.com:5432/postgres`;
    expect(c.migradas).toEqual([esperada]);
    expect(c.env()).toContain(esperada);
    expect(c.saida.join("\n")).not.toContain(SENHA);
  });

  it("segue pelo endereço direto quando o pooler não responde", async () => {
    const c = cenario({ orgs: [{ id: "livre", name: "Pessoal", plan: "free" }] });
    await instalar(c.deps);
    expect(c.migradas).toEqual([urlDoBanco("abc123", SENHA)]);
  });

  it("busca o plano quando a lista da organização não traz plan", async () => {
    const cena = cenario({
      orgs: [{ id: "abc", slug: "livre", name: "Livre" }],
      planoDetalhe: "free",
    });
    await instalar(cena.deps);
    expect(cena.posts.some((item) => item.caminho === "/v1/projects")).toBe(true);
    const corpo = cena.posts.find((item) => item.caminho === "/v1/projects")?.corpo as { organization_slug?: string };
    expect(corpo.organization_slug).toBe("livre");
  });

  it("não cria projeto se o detalhe da organização é pago", async () => {
    const cena = cenario({
      orgs: [{ id: "abc", slug: "paga", name: "Paga" }],
      planoDetalhe: "pro",
    });
    await expect(instalar(cena.deps)).rejects.toThrow(MENSAGEM_ORGANIZACAO_PAGA);
    expect(cena.posts.filter((item) => item.caminho === "/v1/projects")).toHaveLength(0);
  });

  it("lê o token do Keychain sem colocar o valor na saída", () => {
    const token = "sbp_token_teste_nao_imprimir";
    const embrulhado = `go-keyring-base64:${Buffer.from(token).toString("base64")}`;
    expect(escolherToken({ keychain: embrulhado, arquivos: ["", ""] })).toBe(token);
    expect(escolherToken({ keychain: "", arquivos: [""], ambiente: "" })).toBe("");
    const args = argumentosDoKeychain("supabase");
    expect(args).toEqual(["find-generic-password", "-s", "Supabase CLI", "-a", "supabase", "-w"]);
    expect(args.join(" ")).not.toContain(token);
    expect(MENSAGEM_SEM_TERMINAL).not.toContain(token);
  });

  it("sem TTY não entra na conta nem faz pergunta", async () => {
    const cena = cenario({
      tty: false,
      email: "pessoa@exemplo.com",
      orgs: [{ id: "livre", name: "Livre", plan: "free" }],
    });
    await expect(instalar(cena.deps)).rejects.toThrow(/Terminal/);
    expect(cena.logins()).toBe(0);
    try {
      await instalar(cena.deps);
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "";
      expect(mensagem).toContain("--email");
      expect(mensagem).toContain("pessoa@exemplo.com");
      expect(mensagem).not.toContain(SENHA);
    }
  });

  it("o comando de verdade não passa segredo com --value", () => {
    const fonte = fs.readFileSync(path.join(import.meta.dirname, "../../scripts/instalar.ts"), "utf8");
    expect(fonte).not.toContain("--value");
    expect(fonte).not.toContain("npx --yes");
    expect(fonte).not.toContain("rejectUnauthorized: false");
    const certificado = fs.readFileSync(path.join(import.meta.dirname, "../../supabase/prod-ca-2021.crt"), "utf8");
    expect(certificado).toContain("BEGIN CERTIFICATE");
  });

  it("monta o Terminal com aspas, espaços e caracteres especiais sem soltar o texto", () => {
    const pasta = `/Users/joão/Pasta do "Kit" $(rm) ; \`id\` /it's \\tmp`;
    const email = `pessoa+nota' "x"@exemplo.com`;
    const aberto = abrirTerminal(pasta, email, "org-free", "time_1");
    const script = scriptDentroDoOsascript(aberto.osascript);
    expect(script).toBe(aberto.planoB);
    expect(lerAspasSimples(script, script.indexOf("cd ") + 3).valor).toBe(pasta);
    const emailEm = script.indexOf("--email ") + "--email ".length;
    expect(lerAspasSimples(script, emailEm).valor).toBe(email);
    expect(lerAspasSimples(script, script.indexOf("--org ") + "--org ".length).valor).toBe("org-free");
    expect(lerAspasSimples(script, script.indexOf("--scope ") + "--scope ".length).valor).toBe("time_1");
    expect(aberto.osascript.startsWith("osascript -e ")).toBe(true);
    expect(aberto.planoB).not.toMatch(/&& npm run instalar -- --email [^']/);
  });

  it("recusa pasta relativa, quebra de linha e time com texto livre", () => {
    expect(() => abrirTerminal("relativa", "a@b.com")).toThrow(/pasta/);
    expect(() => abrirTerminal("/tmp/a\nb", "a@b.com")).toThrow(/pasta/);
    expect(() => abrirTerminal("/tmp/ok", "sem-arroba")).toThrow(/e-mail/);
    expect(() => abrirTerminal("/tmp/ok", "a@b.com", "org;rm")).toThrow(/inválido/);
  });

  it("atualizar continua sem o token de administração", () => {
    const fonte = fs.readFileSync(path.join(import.meta.dirname, "../../scripts/atualizar.ts"), "utf8");
    expect(fonte).not.toMatch(/supabase login/);
    expect(fonte).not.toMatch(/access-token/);
    expect(fonte).not.toMatch(/api\.supabase\.com/);
  });
});
