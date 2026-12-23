// Um segredo por porta. Cada integração sem sessão (Recall, AssemblyAI, diário
// e MCP) tem o seu. Instalações antigas só têm IPD_NOTES_WEBHOOK_SEGREDO: enquanto
// o segredo próprio da porta não existir, ela usa esse, e o servidor avisa uma
// vez no log (sem o valor). Só no servidor; nada daqui vai para o navegador.
import { createHmac, timingSafeEqual } from "node:crypto";
import { CABECALHO_DO_WEBHOOK } from "@/reunioes/transcricao";
import { iguais } from "@/reunioes/util";

export type Porta = "recall" | "assemblyai" | "diario" | "mcp";

export const VARIAVEL_DA_PORTA: Record<Porta, string> = {
  recall: "IPD_NOTES_SEGREDO_RECALL",
  assemblyai: "IPD_NOTES_SEGREDO_ASSEMBLYAI",
  diario: "IPD_NOTES_SEGREDO_DIARIO",
  mcp: "IPD_NOTES_SEGREDO_MCP",
};

/** O segredo compartilhado das versões até a 0.4.0. Vale só onde a porta ainda não tem o seu. */
export const VARIAVEL_ANTIGA = "IPD_NOTES_WEBHOOK_SEGREDO";

/** Segredo de assinatura da Recall (começa com whsec_). Pode ter mais de um, separados por espaço. */
export const VARIAVEL_ASSINATURA_RECALL = "RECALL_SEGREDO_ASSINATURA";

/** Quanto o horário assinado pela Recall pode estar longe do nosso. */
export const TOLERANCIA_DA_ASSINATURA_MS = 5 * 60 * 1000;

const avisados = new Set<string>();

function avisarUmaVez(chave: string, texto: string) {
  if (avisados.has(chave)) return;
  avisados.add(chave);
  console.warn(`[ipd-notes] ${texto}`);
}

/** Só para os testes: esquece quais avisos já saíram. */
export function esquecerAvisos() {
  avisados.clear();
}

export function segredoDaPorta(porta: Porta): { valor: string; proprio: boolean } {
  const nome = VARIAVEL_DA_PORTA[porta];
  const proprio = process.env[nome]?.trim() ?? "";
  if (proprio) return { valor: proprio, proprio: true };
  const antigo = process.env[VARIAVEL_ANTIGA]?.trim() ?? "";
  if (antigo) {
    avisarUmaVez(`porta:${porta}`, `${nome} não está configurado. Esta porta ainda usa ${VARIAVEL_ANTIGA}, o segredo compartilhado. Veja "Um segredo por porta" no README.`);
  }
  return { valor: antigo, proprio: false };
}

function segredoDoCron(): string {
  return process.env.CRON_SECRET?.trim() ?? "";
}

/** O valor depois de "Bearer ". Sem esse começo, vazio. */
export function bearerDe(req: Request): string {
  const cru = req.headers.get("authorization") ?? "";
  const achado = /^Bearer\s+(.+)$/i.exec(cru.trim());
  return achado ? achado[1].trim() : "";
}

function tokenDaUrl(req: Request): string {
  try {
    return new URL(req.url).searchParams.get("token") ?? "";
  } catch {
    return "";
  }
}

/**
 * Instalação antiga (a porta ainda sem segredo próprio): aceita exatamente o que
 * aceitava antes, para nada quebrar no dia do deploy. Vale o segredo compartilhado
 * ou o CRON_SECRET, no cabeçalho Authorization (com ou sem "Bearer ") ou em
 * `?token=`. Quem usa `?token=` recebe um aviso no log para trocar.
 */
function comoAntes(req: Request, porta: "mcp" | "diario", compartilhado: string): boolean {
  const autorizacao = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const cron = segredoDoCron();
  const vale = (x: string) => (!!compartilhado && iguais(x, compartilhado)) || (!!cron && iguais(x, cron));
  if (autorizacao && vale(autorizacao)) return true;
  const token = tokenDaUrl(req);
  if (token && vale(token)) {
    avisarUmaVez(`${porta}:url`, `A porta ${porta} recebeu o segredo em ?token=. Mande em Authorization: Bearer e configure ${VARIAVEL_DA_PORTA[porta]}; aí a URL deixa de valer.`);
    return true;
  }
  return false;
}

/**
 * MCP: com IPD_NOTES_SEGREDO_MCP, só ele e só em `Authorization: Bearer`.
 * Sem ele (instalação antiga), como antes.
 */
export function autorizaMcp(req: Request): boolean {
  const { valor, proprio } = segredoDaPorta("mcp");
  if (proprio) return iguais(bearerDe(req), valor);
  return comoAntes(req, "mcp", valor);
}

/**
 * Diário: com IPD_NOTES_SEGREDO_DIARIO, só ele e só em `Authorization: Bearer`.
 * Sem ele (instalação antiga), como antes.
 */
export function autorizaDiario(req: Request): boolean {
  const { valor, proprio } = segredoDaPorta("diario");
  if (proprio) return iguais(bearerDe(req), valor);
  return comoAntes(req, "diario", valor);
}

/** AssemblyAI: só o cabeçalho que o app pede para ela mandar ao criar a transcrição. */
export function autorizaAssemblyAI(req: Request): boolean {
  return iguais(req.headers.get(CABECALHO_DO_WEBHOOK), segredoDaPorta("assemblyai").valor);
}

/** Os segredos de assinatura da Recall configurados (zero, um ou vários). */
export function segredosDeAssinaturaDaRecall(): string[] {
  return (process.env[VARIAVEL_ASSINATURA_RECALL] ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function chaveDaAssinatura(segredo: string): Buffer | null {
  const base = segredo.startsWith("whsec_") ? segredo.slice("whsec_".length) : segredo;
  if (!/^[A-Za-z0-9+/=_-]+$/.test(base)) return null;
  const chave = Buffer.from(base, "base64");
  return chave.length ? chave : null;
}

/**
 * Assinatura no padrão da Svix ("Standard Webhooks"), que a Recall usa:
 * cabeçalhos webhook-id/timestamp/signature (ou svix-*), HMAC-SHA256 de
 * "id.timestamp.corpo" com o segredo whsec_ decodificado de base64.
 * Recusa horário a mais de 5 minutos do nosso. Compara em tempo constante.
 */
export function assinaturaDaRecallValida(entrada: { cabecalhos: Headers; corpo: string; segredos: string[]; agora?: number }): boolean {
  const h = entrada.cabecalhos;
  const id = h.get("webhook-id") ?? h.get("svix-id");
  const horario = h.get("webhook-timestamp") ?? h.get("svix-timestamp");
  const assinaturas = h.get("webhook-signature") ?? h.get("svix-signature");
  if (!id || !horario || !assinaturas) return false;
  if (id.length > 256 || assinaturas.length > 4096 || !/^\d{1,12}$/.test(horario)) return false;
  const segundos = Number(horario);
  const agora = entrada.agora ?? Date.now();
  if (Math.abs(agora - segundos * 1000) > TOLERANCIA_DA_ASSINATURA_MS) return false;

  const recebidas: Buffer[] = [];
  for (const item of assinaturas.split(" ").slice(0, 20)) {
    const [versao, valor] = item.split(",", 2);
    if (versao === "v1" && valor) recebidas.push(Buffer.from(valor, "base64"));
  }
  if (!recebidas.length) return false;

  const assinado = `${id}.${horario}.${entrada.corpo}`;
  let ok = false;
  for (const segredo of entrada.segredos) {
    const chave = chaveDaAssinatura(segredo);
    if (!chave) continue;
    const esperada = createHmac("sha256", chave).update(assinado).digest();
    for (const r of recebidas) {
      // sem sair no primeiro acerto: o tempo não diz qual segredo bateu
      if (r.length === esperada.length && timingSafeEqual(r, esperada)) ok = true;
    }
  }
  return ok;
}

/**
 * Recall: com RECALL_SEGREDO_ASSINATURA, só vale pedido assinado (a URL não leva
 * segredo). Sem ele, continua o `?token=` na URL, porque o aviso em tempo real da
 * Recall não manda cabeçalho nosso.
 */
export function autorizaRecall(req: Request, corpo: string, agora?: number): boolean {
  const segredos = segredosDeAssinaturaDaRecall();
  if (segredos.length) return assinaturaDaRecallValida({ cabecalhos: req.headers, corpo, segredos, agora });
  return iguais(tokenDaUrl(req), segredoDaPorta("recall").valor);
}

/** Endereço que vai para a Recall em cada anotador. Null se não há como autenticar. */
export function enderecoDoWebhookDaRecall(base: string): string | null {
  if (!base.startsWith("https://")) return null;
  const url = `${base.replace(/\/+$/, "")}/api/webhooks/recall`;
  if (segredosDeAssinaturaDaRecall().length) return url;
  const { valor } = segredoDaPorta("recall");
  return valor ? `${url}?token=${encodeURIComponent(valor)}` : null;
}
