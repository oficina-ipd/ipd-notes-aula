// Duas contas Google: cada uma autoriza a leitura da própria agenda.
// O refresh token fica cifrado. O navegador só vê o e-mail.
import { ErroDeUso } from "@/core/erros";
import { cfg } from "./config";
import { cifrar, decifrar } from "./cofre";
import { compromissosDoGoogle, unirCompromissos, type CompromissoUnido } from "./meet";
import { banco, falhou } from "./reunioes";
import type { ContaGoogleNaTela } from "./tipos";

export const TABELA_CONTAS = "google_contas";

const ESCOPO = "openid email https://www.googleapis.com/auth/calendar.readonly";
const LIMITE_CONTAS = 2;

type ContaGuardada = { id: string; dono: string; email: string; refresh_cifrado: string; ultimo_erro: string | null };

export function uriDeVolta(origem: string): string {
  return `${origem.replace(/\/+$/, "")}/api/reunioes/google/voltar`;
}

export function urlDeAutorizacao(origem: string, state: string): string {
  if (!cfg.google.cliente || !cfg.google.segredo) throw new ErroDeUso("O Google ainda não está configurado neste servidor.");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.searchParams.set("client_id", cfg.google.cliente);
  u.searchParams.set("redirect_uri", uriDeVolta(origem));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", ESCOPO);
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("prompt", "select_account consent");
  u.searchParams.set("state", state);
  return u.toString();
}

export async function listarContas(dono: string): Promise<ContaGoogleNaTela[]> {
  const { data, error } = await banco().from(TABELA_CONTAS).select("id, email, ultimo_erro").eq("dono", dono).order("conectada_em", { ascending: true });
  if (error) {
    console.error("[ipd-notes] contas google", error.message);
    return [];
  }
  return (data ?? []).map((c) => ({ id: String(c.id), email: String(c.email), erro: (c.ultimo_erro as string | null) ?? null }));
}

export async function contarContas(dono: string): Promise<number> {
  const { count, error } = await banco().from(TABELA_CONTAS).select("id", { count: "exact", head: true }).eq("dono", dono);
  falhou(error, "Não consegui contar as contas Google");
  return count ?? 0;
}

async function trocarCodigo(codigo: string, redirectUri: string): Promise<{ access: string; refresh: string | null }> {
  const corpo = new URLSearchParams({
    code: codigo,
    client_id: cfg.google.cliente,
    client_secret: cfg.google.segredo,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const json = await postarToken(corpo);
  return { access: json.access_token, refresh: json.refresh_token ?? null };
}

async function renovar(refresh: string): Promise<{ access: string; refresh: string | null }> {
  const corpo = new URLSearchParams({
    refresh_token: refresh,
    client_id: cfg.google.cliente,
    client_secret: cfg.google.segredo,
    grant_type: "refresh_token",
  });
  const json = await postarToken(corpo);
  return { access: json.access_token, refresh: json.refresh_token ?? null };
}

async function postarToken(corpo: URLSearchParams): Promise<{ access_token: string; refresh_token?: string }> {
  let res: Response;
  try {
    res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: corpo,
    });
  } catch {
    throw new ErroDeUso("Não consegui falar com o Google. Tente de novo.");
  }
  const json = (await res.json().catch(() => null)) as { access_token?: string; refresh_token?: string; error_description?: string } | null;
  if (!res.ok || !json?.access_token) {
    throw new ErroDeUso(json?.error_description ? `O Google não autorizou: ${json.error_description.slice(0, 200)}` : "O Google não autorizou a conexão.");
  }
  return { access_token: json.access_token, refresh_token: json.refresh_token };
}

async function emailDe(access: string): Promise<string> {
  const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", { headers: { Authorization: `Bearer ${access}` } });
  const json = (await res.json().catch(() => null)) as { email?: string } | null;
  const email = json?.email?.trim().toLowerCase() ?? "";
  if (!res.ok || !email.includes("@")) throw new ErroDeUso("O Google não informou o e-mail dessa conta.");
  return email;
}

/** Guarda a conta depois que a pessoa volta do Google. No máximo duas. */
export async function guardarConta(dono: string, codigo: string, redirectUri: string): Promise<ContaGoogleNaTela> {
  if (!cfg.google.cliente || !cfg.google.segredo) throw new ErroDeUso("O Google ainda não está configurado neste servidor.");
  const tokens = await trocarCodigo(codigo, redirectUri);
  if (!tokens.refresh) throw new ErroDeUso("O Google não devolveu a permissão de longo prazo. Tente conectar de novo.");
  const email = await emailDe(tokens.access);
  const { data: existente } = await banco().from(TABELA_CONTAS).select("id").eq("dono", dono).eq("email", email).maybeSingle();
  if (!existente && (await contarContas(dono)) >= LIMITE_CONTAS) {
    throw new ErroDeUso("Dá para conectar duas contas Google. Desconecte uma para trocar.");
  }
  const linha = {
    dono,
    email,
    refresh_cifrado: cifrar(tokens.refresh),
    escopo: ESCOPO,
    ultimo_erro: null,
    conectada_em: new Date().toISOString(),
  };
  const { data, error } = await banco().from(TABELA_CONTAS).upsert(linha, { onConflict: "dono,email" }).select("id, email, ultimo_erro").single();
  falhou(error, "Não consegui guardar a conta Google");
  if (!data) throw new Error("Não consegui guardar a conta Google.");
  return { id: String(data.id), email: String(data.email), erro: null };
}

export async function desconectarConta(dono: string, id: string): Promise<void> {
  const { error } = await banco().from(TABELA_CONTAS).delete().eq("dono", dono).eq("id", id);
  falhou(error, "Não consegui desconectar a conta Google");
}

async function contasCompletas(dono: string): Promise<ContaGuardada[]> {
  const { data, error } = await banco().from(TABELA_CONTAS).select("id, dono, email, refresh_cifrado, ultimo_erro").eq("dono", dono);
  falhou(error, "Não consegui ler as contas Google");
  return (data ?? []) as ContaGuardada[];
}

async function acessoDe(conta: ContaGuardada): Promise<string> {
  let refresh = "";
  try {
    refresh = decifrar(conta.refresh_cifrado);
  } catch {
    throw new ErroDeUso("Não consegui ler a conexão guardada. Conecte a conta de novo.");
  }
  const tokens = await renovar(refresh);
  if (tokens.refresh) {
    await banco().from(TABELA_CONTAS).update({ refresh_cifrado: cifrar(tokens.refresh), ultimo_erro: null }).eq("dono", conta.dono).eq("id", conta.id);
  }
  return tokens.access;
}

async function eventosDe(access: string, agora: Date): Promise<unknown> {
  const min = new Date(agora.getTime() - 30 * 60 * 1000).toISOString();
  const max = new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const u = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  u.searchParams.set("singleEvents", "true");
  u.searchParams.set("orderBy", "startTime");
  u.searchParams.set("timeMin", min);
  u.searchParams.set("timeMax", max);
  u.searchParams.set("maxResults", "20");
  u.searchParams.set("showDeleted", "false");
  const res = await fetch(u, { headers: { Authorization: `Bearer ${access}` } });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new ErroDeUso("Não consegui ler a agenda dessa conta.");
  return json;
}

export async function agendaDoDono(dono: string, agora = new Date()): Promise<{ compromissos: CompromissoUnido[]; erros: { email: string; erro: string }[] }> {
  const contas = await contasCompletas(dono);
  const porConta: { email: string; itens: ReturnType<typeof compromissosDoGoogle> }[] = [];
  const erros: { email: string; erro: string }[] = [];
  for (const conta of contas) {
    try {
      const access = await acessoDe(conta);
      const itens = compromissosDoGoogle(await eventosDe(access, agora));
      porConta.push({ email: conta.email, itens });
      if (conta.ultimo_erro) await banco().from(TABELA_CONTAS).update({ ultimo_erro: null }).eq("dono", dono).eq("id", conta.id);
    } catch (e) {
      const erro = e instanceof Error ? e.message : "Não consegui ler essa agenda.";
      erros.push({ email: conta.email, erro });
      await banco().from(TABELA_CONTAS).update({ ultimo_erro: erro.slice(0, 300) }).eq("dono", dono).eq("id", conta.id);
    }
  }
  return { compromissos: unirCompromissos(porConta), erros };
}
