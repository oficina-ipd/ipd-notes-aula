import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as webhook } from "../../app/api/webhooks/recall/route";
import { assinarEstado, cifrar, decifrar, lerEstado } from "@/reunioes/cofre";
import {
  compromissosDoGoogle,
  corpoDoAnotador,
  downloadDe,
  efeitoDoStatus,
  encaixarFalas,
  falasDoRecall,
  lerEventoRecall,
  linkDaReuniao,
  ultimoCodigo,
  unirCompromissos,
} from "@/reunioes/meet";
import { horaSP, juntarFalas } from "@/reunioes/util";

describe("link da reunião", () => {
  it("canoniza o Meet e ignora o que não é chamada", () => {
    expect(linkDaReuniao("meet.google.com/abc-defg-hij?authuser=0")).toEqual({
      url: "https://meet.google.com/abc-defg-hij",
      codigo: "abc-defg-hij",
      plataforma: "meet",
    });
    expect(linkDaReuniao("https://meet.google.com/lookup/alguma-coisa")).toBeNull();
    expect(linkDaReuniao("https://exemplo.com/abc-defg-hij")).toBeNull();
    expect(linkDaReuniao("")).toBeNull();
  });

  it("guarda a senha do Zoom e separa reuniões diferentes", () => {
    const z = linkDaReuniao("https://us02web.zoom.us/j/12345678901?pwd=segredo");
    expect(z?.codigo).toBe("zoom-12345678901");
    expect(z?.url).toContain("pwd=segredo");
    expect(linkDaReuniao("https://zoom.us/j/123")).toBeNull();
  });
});

describe("duas agendas", () => {
  const inicio = "2026-11-19T17:00:00-03:00";
  const item = { evento: "ev1", inicio, fim: inicio, titulo: "Com a Ana", url: "https://meet.google.com/abc-defg-hij" };

  it("o mesmo horário nas duas contas vira um compromisso", () => {
    const u = unirCompromissos([
      { email: "a@exemplo.com", itens: [item] },
      { email: "b@exemplo.com", itens: [{ ...item, evento: "ev2", titulo: "Com a Ana (cópia)" }] },
    ]);
    expect(u).toHaveLength(1);
    expect(u[0].contas).toEqual(["a@exemplo.com", "b@exemplo.com"]);
    expect(u[0].codigo).toBe("abc-defg-hij");
    expect(u[0].url).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("a mesma sala na semana seguinte continua sendo outra reunião", () => {
    const u = unirCompromissos([
      {
        email: "a@exemplo.com",
        itens: [item, { ...item, evento: "ev3", inicio: "2026-11-26T17:00:00-03:00" }],
      },
    ]);
    expect(u.map((c) => c.inicio)).toEqual([inicio, "2026-11-26T17:00:00-03:00"]);
  });

  it("lê o link do Google e ignora o dia inteiro e o cancelado", () => {
    const itens = compromissosDoGoogle({
      items: [
        { id: "1", status: "confirmed", summary: "Standup", start: { dateTime: inicio }, end: { dateTime: inicio }, hangoutLink: "https://meet.google.com/abc-defg-hij" },
        { id: "2", status: "confirmed", summary: "Folga", start: { date: "2026-11-20" }, end: { date: "2026-11-21" } },
        { id: "3", status: "cancelled", summary: "Não", start: { dateTime: inicio }, hangoutLink: "https://meet.google.com/abc-defg-hij" },
        { id: "4", status: "confirmed", summary: "Zoom", start: { dateTime: inicio }, location: "https://zoom.us/j/12345678901?pwd=x" },
      ],
    });
    expect(itens.map((i) => i.titulo)).toEqual(["Standup", "Zoom"]);
  });
});

describe("status da chamada", () => {
  it("sala de espera, gravação, recusa e término", () => {
    expect(efeitoDoStatus("in_waiting_room", null, false)).toEqual({ tipo: "seguir", status: "entrando" });
    expect(efeitoDoStatus("in_call_recording", null, false)).toEqual({ tipo: "seguir", status: "gravando" });
    expect(efeitoDoStatus("recording_permission_denied", null, true).tipo).toBe("falhou");
    expect(efeitoDoStatus("bot.kicked", null, false)).toEqual({ tipo: "esperar" });
    const recusa = efeitoDoStatus("call_ended", "bot_kicked_from_waiting_room", false);
    expect(recusa).toEqual({ tipo: "falhou", motivo: "Quem organiza a reunião recusou a entrada do anotador." });
    expect(efeitoDoStatus("call_ended", "call_ended_by_host", true)).toEqual({ tipo: "esperar" });
    expect(efeitoDoStatus("fatal", "meeting_not_found", false).tipo).toBe("falhou");
    expect(efeitoDoStatus("fatal", "google_meet_internal_error", true)).toEqual({ tipo: "esperar" });
    expect(efeitoDoStatus("done", null, true)).toEqual({ tipo: "baixar" });
  });

  it("usa o status mais novo do bot", () => {
    expect(
      ultimoCodigo({
        status_changes: [
          { code: "joining_call", created_at: "2026-11-19T17:00:00Z" },
          { code: "in_call_recording", created_at: "2026-11-19T17:01:00Z" },
        ],
      }),
    ).toEqual({ code: "in_call_recording", sub: null });
  });
});

describe("falas com nome", () => {
  const evento = {
    event: "transcript.data",
    data: {
      data: {
        words: [
          { text: "A proposta", start_timestamp: { relative: 12.2 }, end_timestamp: { relative: 13 } },
          { text: "fica com a Ana", start_timestamp: { relative: 13 }, end_timestamp: { relative: 14.4 } },
        ],
        participant: { id: 2, name: "Marina", is_host: false, platform: "desktop", extra_data: null, email: null },
      },
      bot: { id: "bot-1", metadata: { reuniao_id: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e" } },
    },
  };

  it("guarda o nome de quem falou, não Pessoa 1", () => {
    expect(falasDoRecall(evento)).toEqual([{ inicio: 12.2, fim: 14.4, falante: "Marina", texto: "A proposta fica com a Ana" }]);
    expect(juntarFalas([{ inicio: 0, fim: 1, falante: "Marina", texto: "Oi" }])).toEqual([{ inicio: 0, fim: 1, falante: "Pessoa 1", texto: "Oi" }]);
  });

  it("junta a fala seguinte da mesma pessoa e ignora a repetida", () => {
    const base = falasDoRecall(evento);
    const mais = encaixarFalas(base, [{ inicio: 14.6, fim: 16, falante: "Marina", texto: "Pode seguir." }]);
    expect(mais).toEqual([{ inicio: 12.2, fim: 16, falante: "Marina", texto: "A proposta fica com a Ana Pode seguir." }]);
    expect(encaixarFalas(base, base)).toEqual(base);
  });

  it("lê o aviso e o link da transcrição", () => {
    const lido = lerEventoRecall(evento);
    expect(lido?.botId).toBe("bot-1");
    expect(lido?.reuniaoId).toBe("3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e");
    expect(lido?.nome).toBe("transcript.data");
    expect(lerEventoRecall({ event: "bot.done" })).toBeNull();
    const url = downloadDe(
      { recordings: [{ media_shortcuts: { transcript: { data: { download_url: "https://arquivos.exemplo/t.json" } }, audio_mixed: { download_url: "http://inseguro/a.mp3" } } }] },
      "transcript",
    );
    expect(url).toBe("https://arquivos.exemplo/t.json");
    expect(downloadDe({ recordings: [{ media_shortcuts: { audio_mixed: { download_url: "http://inseguro/a.mp3" } } }] }, "audio_mixed")).toBeNull();
  });
});

describe("pedido do anotador", () => {
  it("manda o aviso para a sala e não leva chave nenhuma", () => {
    const corpo = corpoDoAnotador({
      url: "https://meet.google.com/abc-defg-hij",
      reuniaoId: "id-1",
      dono: "dono-1",
      webhookUrl: "https://notas.exemplo/api/webhooks/recall?token=segredo",
      idioma: "pt",
    });
    expect(corpo.bot_name).toBe("Anotador IPD");
    expect(corpo.metadata).toEqual({ reuniao_id: "id-1", dono: "dono-1" });
    expect(JSON.stringify(corpo)).toContain("A conversa está sendo gravada");
    expect(JSON.stringify(corpo)).not.toContain("RECALL");
    const realtime = (corpo.recording_config as { realtime_endpoints: { events: string[] }[] }).realtime_endpoints;
    expect(realtime[0].events).toEqual(["transcript.data"]);
  });

  it("sem endereço público, não inventa webhook", () => {
    const corpo = corpoDoAnotador({ url: "https://meet.google.com/abc-defg-hij", reuniaoId: "id-1", dono: "dono-1", webhookUrl: null, idioma: "pt" });
    expect(corpo.recording_config).not.toHaveProperty("realtime_endpoints");
  });
});

describe("cofre do Google", () => {
  const antes = process.env.IPD_NOTES_COFRE_CHAVE;
  beforeEach(() => {
    process.env.IPD_NOTES_COFRE_CHAVE = "chave-de-teste-bem-longa";
  });
  afterEach(() => {
    if (antes === undefined) delete process.env.IPD_NOTES_COFRE_CHAVE;
    else process.env.IPD_NOTES_COFRE_CHAVE = antes;
  });

  it("cifra e lê de volta, e o estado vencido não vale", () => {
    const pacote = cifrar("1//refresh-de-teste");
    expect(pacote.startsWith("v1.")).toBe(true);
    expect(pacote).not.toContain("refresh-de-teste");
    expect(decifrar(pacote)).toBe("1//refresh-de-teste");
    const estado = assinarEstado("3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e", 1_000);
    expect(lerEstado(estado, 1_000 + 1000).dono).toBe("3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e");
    expect(() => lerEstado(estado, 1_000 + 11 * 60 * 1000)).toThrow(/expirou/);
    expect(() => lerEstado(`${estado}x`, 1_000)).toThrow(/expirou/);
  });
});

describe("webhook da Recall", () => {
  const antes = process.env.IPD_NOTES_WEBHOOK_SEGREDO;
  afterEach(() => {
    if (antes === undefined) delete process.env.IPD_NOTES_WEBHOOK_SEGREDO;
    else process.env.IPD_NOTES_WEBHOOK_SEGREDO = antes;
  });

  const aviso = (token: string | null, corpo: unknown = {}) =>
    webhook(
      new Request(`https://notas.exemplo.com/api/webhooks/recall${token === null ? "" : `?token=${encodeURIComponent(token)}`}`, {
        method: "POST",
        body: JSON.stringify(corpo),
      }),
    );

  it("sem o segredo certo, ninguém entra", async () => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = "segredo-do-webhook";
    expect((await aviso(null)).status).toBe(401);
    expect((await aviso("errado")).status).toBe(401);
    expect((await aviso("")).status).toBe(401);
    delete process.env.IPD_NOTES_WEBHOOK_SEGREDO;
    expect((await aviso("segredo-do-webhook")).status).toBe(401);
  });

  it("com o segredo certo, mas sem bot, recusa antes de mexer em qualquer reunião", async () => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = "segredo-do-webhook";
    expect((await aviso("segredo-do-webhook", {})).status).toBe(400);
    expect((await aviso("segredo-do-webhook", { event: "bot.done" })).status).toBe(400);
  });
});

describe("horário de São Paulo", () => {
  it("mostra 14h07 para 17:07 UTC", () => {
    expect(horaSP("2026-11-19T17:07:00Z")).toBe("14h07");
    expect(horaSP("não é data")).toBe("");
  });
});
