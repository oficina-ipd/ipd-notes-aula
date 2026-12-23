// As duas rotas sem sessão (webhook da transcrição e tarefa agendada) só valem com o segredo certo.
// Nenhum teste aqui chega ao banco nem à rede: os pedidos param na conferência do segredo.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as cron } from "../../app/api/cron/manutencao/route";
import { POST as webhook } from "../../app/api/webhooks/assemblyai/route";
import { CABECALHO_DO_WEBHOOK } from "@/reunioes/transcricao";

const VARIAVEIS = ["IPD_NOTES_WEBHOOK_SEGREDO", "CRON_SECRET", "IPD_NOTES_MODO"] as const;
let antes: Record<string, string | undefined>;

beforeEach(() => {
  antes = Object.fromEntries(VARIAVEIS.map((v) => [v, process.env[v]]));
  for (const v of VARIAVEIS) delete process.env[v];
});

afterEach(() => {
  for (const v of VARIAVEIS) {
    if (antes[v] === undefined) delete process.env[v];
    else process.env[v] = antes[v];
  }
});

const aviso = (cabecalhos: Record<string, string>, corpo: unknown = { transcript_id: "abc", status: "completed" }) =>
  webhook(new Request("https://notas.exemplo.com/api/webhooks/assemblyai", { method: "POST", headers: cabecalhos, body: JSON.stringify(corpo) }));

describe("webhook da AssemblyAI", () => {
  it("sem segredo, com segredo errado ou em outro cabeçalho: 401", async () => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = "segredo-do-webhook";
    expect((await aviso({})).status).toBe(401);
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "errado" })).status).toBe(401);
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "segredo-do-webhook-e-mais" })).status).toBe(401);
    expect((await aviso({ authorization: "Bearer segredo-do-webhook" })).status).toBe(401);
  });

  it("sem a variável configurada, ninguém entra (nem com cabeçalho vazio)", async () => {
    expect((await aviso({})).status).toBe(401);
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "" })).status).toBe(401);
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "qualquer" })).status).toBe(401);
  });

  it("com o segredo certo, mas sem transcript_id: 400", async () => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = "segredo-do-webhook";
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "segredo-do-webhook" }, {})).status).toBe(400);
    expect((await aviso({ [CABECALHO_DO_WEBHOOK]: "segredo-do-webhook" }, { transcript_id: 42 })).status).toBe(400);
  });
});

const tarefa = (autorizacao?: string) =>
  cron(new Request("https://notas.exemplo.com/api/cron/manutencao", { headers: autorizacao === undefined ? {} : { authorization: autorizacao } }));

describe("tarefa agendada de manutenção", () => {
  it("sem Bearer, com segredo errado ou sem a variável: 401", async () => {
    expect((await tarefa()).status).toBe(401);
    expect((await tarefa("Bearer ")).status).toBe(401);
    expect((await tarefa("Bearer qualquer")).status).toBe(401);
    process.env.CRON_SECRET = "segredo-do-cron";
    expect((await tarefa()).status).toBe(401);
    expect((await tarefa("Bearer errado")).status).toBe(401);
    expect((await tarefa("segredo-do-cron")).status).toBe(401);
  });

  it("com o segredo certo no modo local, não toca em nada", async () => {
    process.env.CRON_SECRET = "segredo-do-cron";
    const r = await tarefa("Bearer segredo-do-cron");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, pulado: "Reuniões funcionam no modo online." });
  });
});
