// Funções puras do anotador: link, falas com nome, agenda e o que o status
// da chamada significa. Sem banco e sem rede, para dar para testar sozinho.
import type { Fala } from "./tipos";
import { juntarFalas, slug, type Segmento } from "./util";

export type Plataforma = "meet" | "zoom" | "teams";

export type LinkDaReuniao = { url: string; codigo: string; plataforma: Plataforma };

/** Aceita o link colado (com ou sem https) e devolve a forma canônica. */
export function linkDaReuniao(entrada: string): LinkDaReuniao | null {
  const bruto = String(entrada ?? "").trim();
  if (!bruto || bruto.length > 500) return null;
  const comProtocolo = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`;
  let u: URL;
  try {
    u = new URL(comProtocolo);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\./, "").toLowerCase();

  if (host === "meet.google.com") {
    const m = u.pathname.match(/^\/([a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3})\/?$/i);
    if (!m) return null;
    const codigo = m[1].toLowerCase();
    return { url: `https://meet.google.com/${codigo}`, codigo, plataforma: "meet" };
  }

  if (host === "zoom.us" || host.endsWith(".zoom.us")) {
    const m = u.pathname.match(/\/j\/(\d{9,12})/);
    if (!m) return null;
    return { url: u.toString(), codigo: `zoom-${m[1]}`, plataforma: "zoom" };
  }

  if (host === "teams.microsoft.com" || host === "teams.live.com") {
    if (!u.pathname || u.pathname === "/") return null;
    return { url: u.toString(), codigo: `teams-${slug(u.pathname).slice(0, 60)}`, plataforma: "teams" };
  }

  return null;
}

export type CompromissoBruto = { evento: string; inicio: string; fim: string; titulo: string; url: string };
export type CompromissoUnido = CompromissoBruto & { codigo: string; plataforma: Plataforma; contas: string[] };

/** Junta as duas agendas: o mesmo horário na mesma sala aparece uma vez. */
export function unirCompromissos(porConta: { email: string; itens: CompromissoBruto[] }[]): CompromissoUnido[] {
  const mapa = new Map<string, CompromissoUnido>();
  for (const conta of porConta) {
    for (const item of conta.itens) {
      const link = linkDaReuniao(item.url);
      if (!link || !item.inicio || !item.evento) continue;
      const chave = `${link.codigo}|${item.inicio}`;
      const ja = mapa.get(chave);
      if (ja) {
        if (!ja.contas.includes(conta.email)) ja.contas.push(conta.email);
        continue;
      }
      mapa.set(chave, {
        evento: item.evento,
        inicio: item.inicio,
        fim: item.fim || item.inicio,
        titulo: item.titulo || "Reunião",
        url: link.url,
        codigo: link.codigo,
        plataforma: link.plataforma,
        contas: [conta.email],
      });
    }
  }
  return [...mapa.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** Tira os compromissos com link de uma resposta do Google Calendar. */
export function compromissosDoGoogle(corpo: unknown): CompromissoBruto[] {
  const items = corpo && typeof corpo === "object" && Array.isArray((corpo as { items?: unknown }).items) ? (corpo as { items: unknown[] }).items : [];
  const saida: CompromissoBruto[] = [];
  for (const bruto of items) {
    if (!bruto || typeof bruto !== "object") continue;
    const ev = bruto as {
      id?: unknown;
      status?: unknown;
      summary?: unknown;
      location?: unknown;
      description?: unknown;
      start?: { dateTime?: unknown };
      end?: { dateTime?: unknown };
      hangoutLink?: unknown;
      conferenceData?: { entryPoints?: { uri?: unknown }[] };
    };
    if (ev.status === "cancelled") continue;
    const inicio = typeof ev.start?.dateTime === "string" ? ev.start.dateTime : "";
    const fim = typeof ev.end?.dateTime === "string" ? ev.end.dateTime : inicio;
    const evento = typeof ev.id === "string" ? ev.id.slice(0, 1024) : "";
    if (!inicio || !evento) continue;
    const url = urlDoEvento(ev);
    if (!url) continue;
    const titulo = String(ev.summary || "Reunião").replace(/\s+/g, " ").trim().slice(0, 200) || "Reunião";
    saida.push({ evento, inicio, fim, titulo, url });
  }
  return saida;
}

function urlDoEvento(ev: {
  location?: unknown;
  description?: unknown;
  hangoutLink?: unknown;
  conferenceData?: { entryPoints?: { uri?: unknown }[] };
}): string | null {
  const pontos = ev.conferenceData?.entryPoints;
  if (Array.isArray(pontos)) {
    for (const p of pontos) {
      if (typeof p?.uri === "string" && linkDaReuniao(p.uri)) return p.uri;
    }
  }
  if (typeof ev.hangoutLink === "string" && linkDaReuniao(ev.hangoutLink)) return ev.hangoutLink;
  const texto = `${typeof ev.location === "string" ? ev.location : ""}\n${typeof ev.description === "string" ? ev.description : ""}`;
  const m = texto.match(/https?:\/\/(?:meet\.google\.com\/[a-z0-9-]+|[\w.-]*zoom\.us\/j\/\d+[^\s<>]*|teams\.microsoft\.com\/\S+|teams\.live\.com\/\S+)/i);
  return m ? m[0].replace(/[>)\].,]+$/, "") : null;
}

const AVISO_SALA =
  "O Anotador IPD entrou para transcrever esta reunião e organizar as notas no IPD Notes. A conversa está sendo gravada.";

/** Corpo do Create Bot. Metadados são texto, como a Recall exige. */
export function corpoDoAnotador(opts: { url: string; reuniaoId: string; dono: string; webhookUrl: string | null; idioma: string }): Record<string, unknown> {
  const realtime = opts.webhookUrl
    ? [{ type: "webhook", url: opts.webhookUrl, events: ["transcript.data"] }]
    : undefined;
  return {
    meeting_url: opts.url,
    bot_name: "Anotador IPD",
    metadata: { reuniao_id: opts.reuniaoId, dono: opts.dono },
    chat: { on_bot_join: { send_to: "everyone", message: AVISO_SALA } },
    automatic_leave: { waiting_room_timeout: 600, noone_joined_timeout: 600, everyone_left_timeout: 30 },
    recording_config: {
      transcript: {
        provider: { recallai_streaming: { language_code: opts.idioma || "pt" } },
      },
      ...(realtime ? { realtime_endpoints: realtime } : {}),
    },
  };
}

export type EfeitoDoStatus =
  | { tipo: "seguir"; status: "entrando" | "gravando" }
  | { tipo: "esperar" }
  | { tipo: "baixar" }
  | { tipo: "falhou"; motivo: string };

const MOTIVOS: Record<string, string> = {
  bot_kicked_from_waiting_room: "Quem organiza a reunião recusou a entrada do anotador.",
  timeout_exceeded_waiting_room: "Ninguém admitiu o anotador a tempo. Ele saiu da sala de espera.",
  call_ended_by_platform_waiting_room_timeout: "Ninguém admitiu o anotador a tempo. Ele saiu da sala de espera.",
  bot_kicked_from_call: "O anotador foi removido da reunião.",
  bot_received_leave_call: "Você encerrou o anotador.",
  meeting_not_found: "Esse link não abre. Confira se a reunião ainda existe.",
  meeting_link_invalid: "Esse link não abre. Confira se a reunião ainda existe.",
  meeting_link_expired: "Esse link expirou.",
  meeting_ended: "Essa reunião já terminou.",
  meeting_not_started: "A reunião ainda não começou. Envie o anotador de novo na hora.",
  meeting_locked: "A reunião está trancada.",
  meeting_full: "A reunião está cheia.",
  meeting_requires_sign_in: "Essa reunião só deixa entrar quem está logado na organização.",
  meeting_requires_registration: "Essa reunião pede um cadastro que o anotador não consegue fazer.",
  google_meet_organisation_restricted: "O Meet desta conta não deixa alguém de fora da organização entrar.",
  google_meet_bot_blocked: "O Meet bloqueou a entrada do anotador.",
  google_meet_knocking_disabled: "O Meet não está pedindo para o anfitrião admitir participantes.",
  google_meet_sign_in_failed: "O Meet pediu um login que o anotador não conseguiu fazer.",
  google_meet_sign_in_captcha_failed: "O Meet pediu um login que o anotador não conseguiu fazer.",
  google_meet_sign_in_missing_login_credentials: "O Meet desta reunião exige login e o anotador não tem um.",
  failed_to_launch_in_time: "O anotador não entrou a tempo. Tente enviar de novo.",
  recording_permission_denied: "Quem organiza a reunião não deixou gravar.",
};

function motivoDoSub(sub: string | null, reserva: string): string {
  if (sub && MOTIVOS[sub]) return MOTIVOS[sub];
  if (sub) return `${reserva} (${sub})`;
  return reserva;
}

/**
 * Traduz o código de status da Recall. Código desconhecido não vira erro:
 * a documentação avisa que códigos novos podem aparecer.
 * `jaGravou` é verdade depois que a captura começou.
 */
export function efeitoDoStatus(code: string, sub: string | null, jaGravou: boolean): EfeitoDoStatus {
  switch (code) {
    case "joining_call":
    case "in_waiting_room":
    case "in_call_not_recording":
      return { tipo: "seguir", status: "entrando" };
    case "recording_permission_allowed":
    case "in_call_recording":
      return { tipo: "seguir", status: "gravando" };
    case "recording_permission_denied":
      return { tipo: "falhou", motivo: motivoDoSub(sub, "Quem organiza a reunião não deixou gravar.") };
    case "done":
      return { tipo: "baixar" };
    case "fatal":
      if (jaGravou) return { tipo: "esperar" };
      return { tipo: "falhou", motivo: motivoDoSub(sub, "O anotador não conseguiu entrar na reunião.") };
    case "call_ended":
      if (!jaGravou) return { tipo: "falhou", motivo: motivoDoSub(sub, "O anotador saiu antes de começar a gravar.") };
      return { tipo: "esperar" };
    default:
      return { tipo: "esperar" };
  }
}

/** O status mais recente de um bot da Recall. */
export function ultimoCodigo(bot: unknown): { code: string; sub: string | null } | null {
  if (!bot || typeof bot !== "object") return null;
  const o = bot as { status_changes?: unknown; status?: { code?: unknown; sub_code?: unknown } };
  if (Array.isArray(o.status_changes) && o.status_changes.length) {
    const ordenada = [...o.status_changes].sort((a, b) => {
      const da = a && typeof a === "object" ? String((a as { created_at?: unknown }).created_at ?? "") : "";
      const db = b && typeof b === "object" ? String((b as { created_at?: unknown }).created_at ?? "") : "";
      return da.localeCompare(db);
    });
    const u = ordenada.at(-1) as { code?: unknown; sub_code?: unknown } | undefined;
    if (u && typeof u.code === "string" && u.code) return { code: u.code, sub: typeof u.sub_code === "string" ? u.sub_code : null };
  }
  if (typeof o.status?.code === "string" && o.status.code) {
    return { code: o.status.code, sub: typeof o.status.sub_code === "string" ? o.status.sub_code : null };
  }
  return null;
}

function carimbo(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && typeof (v as { relative?: unknown }).relative === "number") return (v as { relative: number }).relative;
  return 0;
}

function limparTexto(texto: string): string {
  return texto.replace(/\s+([,.;!?…])/g, "$1").replace(/\s+/g, " ").trim();
}

function utterancesDe(corpo: unknown): unknown[] {
  if (Array.isArray(corpo)) return corpo;
  if (!corpo || typeof corpo !== "object") return [];
  const o = corpo as Record<string, unknown>;
  if (o.words || o.participant) return [o];
  const interno = (v: unknown): unknown[] => {
    if (!v || typeof v !== "object") return [];
    const d = v as Record<string, unknown>;
    if (d.words || d.participant) return [d];
    if (d.data) return interno(d.data);
    return [];
  };
  const aninhado = interno(o.data);
  if (aninhado.length) return aninhado;
  for (const chave of ["transcript", "utterances", "results"]) {
    if (Array.isArray(o[chave])) return o[chave] as unknown[];
  }
  return [];
}

function segmentoDe(item: unknown): Segmento | null {
  if (!item || typeof item !== "object") return null;
  const o = item as { words?: unknown; participant?: { name?: unknown }; speaker?: unknown };
  const words = Array.isArray(o.words) ? o.words : [];
  const pedacos: string[] = [];
  let inicio = 0;
  let fim = 0;
  let viu = false;
  for (const w of words) {
    if (!w || typeof w !== "object") continue;
    const palavra = w as { text?: unknown; start_timestamp?: unknown; end_timestamp?: unknown };
    if (typeof palavra.text === "string" && palavra.text.trim()) pedacos.push(palavra.text.trim());
    const s = carimbo(palavra.start_timestamp);
    const e = carimbo(palavra.end_timestamp) || s;
    if (!viu) inicio = s;
    fim = e || fim;
    viu = true;
  }
  const texto = limparTexto(pedacos.join(" "));
  if (!texto) return null;
  const nome = typeof o.participant?.name === "string" ? o.participant.name : typeof o.speaker === "string" ? o.speaker : null;
  return { inicio, fim: fim || inicio, falante: nome, texto };
}

/** Transcrição da Recall (evento ao vivo ou arquivo final) → falas com o nome de quem falou. */
export function falasDoRecall(corpo: unknown): Fala[] {
  const segmentos = utterancesDe(corpo).map(segmentoDe).filter((s): s is Segmento => Boolean(s));
  return juntarFalas(segmentos, { preservarNome: true });
}

/** Encaixa falas novas nas que já estão na reunião, sem duplicar o mesmo trecho. */
export function encaixarFalas(atuais: Fala[], novas: Fala[]): Fala[] {
  const frescas = novas.filter((n) => !atuais.some((a) => a.falante === n.falante && a.texto === n.texto && Math.abs(a.inicio - n.inicio) < 0.4));
  if (!frescas.length) return atuais;
  return juntarFalas([...atuais, ...frescas], { preservarNome: true });
}

/** Link https de um atalho de mídia do bot (transcript, audio_mixed…). */
export function downloadDe(bot: unknown, chave: string): string | null {
  if (!bot || typeof bot !== "object") return null;
  const recordings = (bot as { recordings?: unknown }).recordings;
  if (!Array.isArray(recordings)) return null;
  for (const rec of recordings) {
    if (!rec || typeof rec !== "object") continue;
    const atalhos = (rec as { media_shortcuts?: unknown }).media_shortcuts;
    if (!atalhos || typeof atalhos !== "object") continue;
    const atalho = (atalhos as Record<string, unknown>)[chave];
    const url = urlDoAtalho(atalho);
    if (url) return url;
  }
  return null;
}

function urlDoAtalho(atalho: unknown): string | null {
  if (!atalho || typeof atalho !== "object") return null;
  const o = atalho as { download_url?: unknown; data?: { download_url?: unknown } };
  const url = typeof o.data?.download_url === "string" ? o.data.download_url : typeof o.download_url === "string" ? o.download_url : "";
  if (!url.startsWith("https://")) return null;
  return url;
}

export type EventoRecall = {
  nome: string;
  botId: string;
  reuniaoId: string | null;
  sub: string | null;
  utterance: unknown;
};

/** Lê o webhook da Recall. Devolve null se não tiver bot. */
export function lerEventoRecall(corpo: unknown): EventoRecall | null {
  if (!corpo || typeof corpo !== "object") return null;
  const o = corpo as { event?: unknown; data?: { data?: unknown; bot?: { id?: unknown; metadata?: { reuniao_id?: unknown } } } };
  const nome = typeof o.event === "string" ? o.event : "";
  const botId = typeof o.data?.bot?.id === "string" ? o.data.bot.id : "";
  if (!nome || !botId) return null;
  const reuniao = o.data?.bot?.metadata?.reuniao_id;
  const subcodigo = o.data?.data && typeof o.data.data === "object" ? (o.data.data as { sub_code?: unknown }).sub_code : null;
  return {
    nome,
    botId,
    reuniaoId: typeof reuniao === "string" ? reuniao : null,
    sub: typeof subcodigo === "string" ? subcodigo : null,
    utterance: o.data?.data ?? null,
  };
}
