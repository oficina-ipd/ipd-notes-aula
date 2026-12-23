// Um segredo por porta (Recall, AssemblyAI, diário, MCP), com o segredo antigo
// como reserva, e a assinatura da Recall. Nenhum teste chega ao banco nem à rede:
// os pedidos autorizados param numa validação do corpo (400) antes de qualquer escrita.
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as mcp } from "../../app/api/mcp/route";
import { GET as cron } from "../../app/api/cron/manutencao/route";
import { POST as assemblyai } from "../../app/api/webhooks/assemblyai/route";
import { POST as diario } from "../../app/api/webhooks/diario/route";
import { POST as recall } from "../../app/api/webhooks/recall/route";
import { CABECALHO_DO_WEBHOOK } from "@/reunioes/transcricao";
import {
  assinaturaDaRecallValida,
  autorizaAssemblyAI,
  autorizaDiario,
  autorizaMcp,
  autorizaRecall,
  enderecoDoWebhookDaRecall,
  esquecerAvisos,
  segredoDaPorta,
} from "@/servidor/segredos";
import {
  argumentosDaVariavelDoSite,
  chavesParaGerar,
  enderecoDoWebhookDaRecall as enderecoNoPreparar,
  gravarArquivoOculto,
  gravarVariavelNaVercel,
  portasNoSegredoCompartilhado,
  variaveisDoSite,
  type Gerar,
} from "../../scripts/preparar-logica";

const VARIAVEIS = [
  "IPD_NOTES_WEBHOOK_SEGREDO",
  "IPD_NOTES_SEGREDO_RECALL",
  "IPD_NOTES_SEGREDO_ASSEMBLYAI",
  "IPD_NOTES_SEGREDO_DIARIO",
  "IPD_NOTES_SEGREDO_MCP",
  "RECALL_SEGREDO_ASSINATURA",
  "CRON_SECRET",
  "IPD_NOTES_MODO",
] as const;

const ANTIGO = "segredo-antigo-compartilhado";
const PROPRIOS = {
  IPD_NOTES_SEGREDO_RECALL: "segredo-so-da-recall",
  IPD_NOTES_SEGREDO_ASSEMBLYAI: "segredo-so-da-assemblyai",
  IPD_NOTES_SEGREDO_DIARIO: "segredo-so-do-diario",
  IPD_NOTES_SEGREDO_MCP: "segredo-so-do-mcp",
};
const CRON = "segredo-do-cron-da-vercel";
// segredo de assinatura no formato da Recall/Svix: whsec_ + base64
const WHSEC = `whsec_${Buffer.from("chave-de-assinatura-de-teste-32b").toString("base64")}`;
const OUTRO_WHSEC = `whsec_${Buffer.from("outra-chave-de-assinatura-teste!").toString("base64")}`;

let antes: Record<string, string | undefined>;
let aviso: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  antes = Object.fromEntries(VARIAVEIS.map((v) => [v, process.env[v]]));
  for (const v of VARIAVEIS) delete process.env[v];
  esquecerAvisos();
  aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  for (const v of VARIAVEIS) {
    if (antes[v] === undefined) delete process.env[v];
    else process.env[v] = antes[v];
  }
  aviso.mockRestore();
});

const BASE = "https://notas.exemplo.com";
const pedido = (caminho: string, cabecalhos: Record<string, string> = {}, corpo = "{}") =>
  new Request(`${BASE}${caminho}`, { method: "POST", headers: cabecalhos, body: corpo });
const bearer = (valor: string) => ({ authorization: `Bearer ${valor}` });

function assinar(corpo: string, segredo: string, opcoes: { id?: string; segundos?: number; prefixo?: "webhook" | "svix" } = {}) {
  const id = opcoes.id ?? "msg_teste_123";
  const segundos = opcoes.segundos ?? Math.floor(Date.now() / 1000);
  const chave = Buffer.from(segredo.replace(/^whsec_/, ""), "base64");
  const assinatura = createHmac("sha256", chave).update(`${id}.${segundos}.${corpo}`).digest("base64");
  const p = opcoes.prefixo ?? "webhook";
  return { [`${p}-id`]: id, [`${p}-timestamp`]: String(segundos), [`${p}-signature`]: `v1,${assinatura}` };
}

describe("um segredo por porta", () => {
  beforeEach(() => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = ANTIGO;
    Object.assign(process.env, PROPRIOS);
    process.env.CRON_SECRET = CRON;
  });

  it("cada segredo abre só a sua porta", () => {
    const todos = [...Object.values(PROPRIOS), ANTIGO, CRON];
    const portas: Array<[string, (valor: string) => boolean]> = [
      [PROPRIOS.IPD_NOTES_SEGREDO_MCP, (v) => autorizaMcp(pedido("/api/mcp", bearer(v)))],
      [PROPRIOS.IPD_NOTES_SEGREDO_DIARIO, (v) => autorizaDiario(pedido("/api/webhooks/diario", bearer(v)))],
      [PROPRIOS.IPD_NOTES_SEGREDO_ASSEMBLYAI, (v) => autorizaAssemblyAI(pedido("/api/webhooks/assemblyai", { [CABECALHO_DO_WEBHOOK]: v }))],
      [PROPRIOS.IPD_NOTES_SEGREDO_RECALL, (v) => autorizaRecall(pedido(`/api/webhooks/recall?token=${encodeURIComponent(v)}`), "{}")],
    ];
    for (const [certo, abre] of portas) {
      for (const valor of todos) expect(abre(valor)).toBe(valor === certo);
    }
    expect(aviso).not.toHaveBeenCalled();
  });

  it("nas rotas: o segredo certo passa da porta, o de outra porta volta 401", async () => {
    // autorizado, mas o corpo é inválido: 400 antes de tocar no banco
    expect((await mcp(pedido("/api/mcp", bearer(PROPRIOS.IPD_NOTES_SEGREDO_MCP)))).status).toBe(400);
    expect((await mcp(pedido("/api/mcp", bearer(PROPRIOS.IPD_NOTES_SEGREDO_DIARIO)))).status).toBe(401);
    expect((await diario(pedido("/api/webhooks/diario", bearer(PROPRIOS.IPD_NOTES_SEGREDO_DIARIO), '{"data":"ontem"}'))).status).toBe(400);
    expect((await diario(pedido("/api/webhooks/diario", bearer(PROPRIOS.IPD_NOTES_SEGREDO_MCP), '{"data":"ontem"}'))).status).toBe(401);
    expect((await assemblyai(pedido("/api/webhooks/assemblyai", { [CABECALHO_DO_WEBHOOK]: PROPRIOS.IPD_NOTES_SEGREDO_ASSEMBLYAI }))).status).toBe(400);
    expect((await assemblyai(pedido("/api/webhooks/assemblyai", { [CABECALHO_DO_WEBHOOK]: PROPRIOS.IPD_NOTES_SEGREDO_RECALL }))).status).toBe(401);
    expect((await recall(pedido(`/api/webhooks/recall?token=${PROPRIOS.IPD_NOTES_SEGREDO_RECALL}`))).status).toBe(400);
    expect((await recall(pedido(`/api/webhooks/recall?token=${PROPRIOS.IPD_NOTES_SEGREDO_ASSEMBLYAI}`))).status).toBe(401);
  });

  it("com o segredo próprio, o antigo e o CRON_SECRET deixam de valer no diário e no MCP", () => {
    for (const v of [ANTIGO, CRON]) {
      expect(autorizaMcp(pedido("/api/mcp", bearer(v)))).toBe(false);
      expect(autorizaDiario(pedido("/api/webhooks/diario", bearer(v)))).toBe(false);
    }
  });

  it("segredo na URL não vale onde dá para mandar cabeçalho", async () => {
    const diarioNaUrl = `/api/webhooks/diario?token=${PROPRIOS.IPD_NOTES_SEGREDO_DIARIO}`;
    expect(autorizaDiario(pedido(diarioNaUrl))).toBe(false);
    expect((await diario(pedido(diarioNaUrl, {}, '{"data":"ontem"}'))).status).toBe(401);
    expect(autorizaMcp(pedido(`/api/mcp?token=${PROPRIOS.IPD_NOTES_SEGREDO_MCP}`))).toBe(false);
    expect(autorizaAssemblyAI(pedido(`/api/webhooks/assemblyai?token=${PROPRIOS.IPD_NOTES_SEGREDO_ASSEMBLYAI}`))).toBe(false);
    const tarefa = await cron(new Request(`${BASE}/api/cron/manutencao?token=${CRON}`));
    expect(tarefa.status).toBe(401);
  });

  it("Bearer sem o prefixo não vale onde a porta tem segredo próprio", () => {
    expect(autorizaMcp(pedido("/api/mcp", { authorization: PROPRIOS.IPD_NOTES_SEGREDO_MCP }))).toBe(false);
    expect(autorizaDiario(pedido("/api/webhooks/diario", { authorization: PROPRIOS.IPD_NOTES_SEGREDO_DIARIO }))).toBe(false);
  });
});

describe("instalação antiga: só o segredo compartilhado", () => {
  beforeEach(() => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = ANTIGO;
    process.env.CRON_SECRET = CRON;
  });

  it("as quatro portas continuam abrindo com ele, como antes", () => {
    expect(autorizaMcp(pedido("/api/mcp", bearer(ANTIGO)))).toBe(true);
    expect(autorizaDiario(pedido("/api/webhooks/diario", bearer(ANTIGO)))).toBe(true);
    expect(autorizaDiario(pedido(`/api/webhooks/diario?token=${ANTIGO}`))).toBe(true);
    expect(autorizaAssemblyAI(pedido("/api/webhooks/assemblyai", { [CABECALHO_DO_WEBHOOK]: ANTIGO }))).toBe(true);
    expect(autorizaRecall(pedido(`/api/webhooks/recall?token=${ANTIGO}`), "{}")).toBe(true);
    expect(enderecoDoWebhookDaRecall(BASE)).toBe(`${BASE}/api/webhooks/recall?token=${ANTIGO}`);
  });

  it("avisa uma vez por porta, sem o valor", () => {
    segredoDaPorta("mcp");
    segredoDaPorta("mcp");
    segredoDaPorta("diario");
    expect(aviso).toHaveBeenCalledTimes(2);
    const textos = aviso.mock.calls.map((c: unknown[]) => c.join(" ")).join("\n");
    expect(textos).toContain("IPD_NOTES_SEGREDO_MCP");
    expect(textos).toContain("IPD_NOTES_SEGREDO_DIARIO");
    expect(textos).not.toContain(ANTIGO);
  });

  it("MCP no modo antigo aceita o que aceitava antes, inclusive ?token=", () => {
    expect(autorizaMcp(pedido(`/api/mcp?token=${ANTIGO}`))).toBe(true);
    expect(autorizaMcp(pedido("/api/mcp?token=errado"))).toBe(false);
  });

  it("CRON_SECRET no modo antigo: cabeçalho e ?token=, como antes", () => {
    expect(autorizaDiario(pedido("/api/webhooks/diario", bearer(CRON)))).toBe(true);
    expect(autorizaMcp(pedido("/api/mcp", bearer(CRON)))).toBe(true);
    expect(autorizaDiario(pedido(`/api/webhooks/diario?token=${CRON}`))).toBe(true);
    expect(autorizaMcp(pedido(`/api/mcp?token=${CRON}`))).toBe(true);
  });

  it("com segredo próprio, ?token= e CRON_SECRET deixam de valer", async () => {
    process.env.IPD_NOTES_SEGREDO_MCP = PROPRIOS.IPD_NOTES_SEGREDO_MCP;
    process.env.IPD_NOTES_SEGREDO_DIARIO = PROPRIOS.IPD_NOTES_SEGREDO_DIARIO;
    expect(autorizaMcp(pedido(`/api/mcp?token=${PROPRIOS.IPD_NOTES_SEGREDO_MCP}`))).toBe(false);
    expect((await mcp(pedido(`/api/mcp?token=${PROPRIOS.IPD_NOTES_SEGREDO_MCP}`))).status).toBe(401);
    expect(autorizaMcp(pedido("/api/mcp", bearer(CRON)))).toBe(false);
    expect(autorizaDiario(pedido(`/api/webhooks/diario?token=${CRON}`))).toBe(false);
    expect(autorizaDiario(pedido("/api/webhooks/diario", bearer(CRON)))).toBe(false);
  });

  it("uma porta com segredo próprio não muda as outras", () => {
    process.env.IPD_NOTES_SEGREDO_DIARIO = PROPRIOS.IPD_NOTES_SEGREDO_DIARIO;
    expect(autorizaDiario(pedido("/api/webhooks/diario", bearer(ANTIGO)))).toBe(false);
    expect(autorizaMcp(pedido("/api/mcp", bearer(ANTIGO)))).toBe(true);
  });

  it("sem nenhum segredo configurado, ninguém entra", () => {
    delete process.env.IPD_NOTES_WEBHOOK_SEGREDO;
    delete process.env.CRON_SECRET;
    expect(autorizaMcp(pedido("/api/mcp", bearer("")))).toBe(false);
    expect(autorizaDiario(pedido("/api/webhooks/diario?token="))).toBe(false);
    expect(autorizaAssemblyAI(pedido("/api/webhooks/assemblyai", { [CABECALHO_DO_WEBHOOK]: "" }))).toBe(false);
    expect(autorizaRecall(pedido("/api/webhooks/recall?token="), "{}")).toBe(false);
    expect(enderecoDoWebhookDaRecall(BASE)).toBeNull();
  });
});

describe("assinatura da Recall (Svix)", () => {
  const corpo = JSON.stringify({ event: "transcript.data", data: { bot: { id: "bot_1" } } });

  it("vale com webhook-* e com svix-*", () => {
    for (const prefixo of ["webhook", "svix"] as const) {
      expect(assinaturaDaRecallValida({ cabecalhos: new Headers(assinar(corpo, WHSEC, { prefixo })), corpo, segredos: [WHSEC] })).toBe(true);
    }
  });

  it("recusa assinatura errada, corpo trocado ou outro segredo", () => {
    const cab = assinar(corpo, WHSEC);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers({ ...cab, "webhook-signature": "v1,AAAA" }), corpo, segredos: [WHSEC] })).toBe(false);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(cab), corpo: corpo.replace("bot_1", "bot_2"), segredos: [WHSEC] })).toBe(false);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(cab), corpo, segredos: [OUTRO_WHSEC] })).toBe(false);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers({ "webhook-id": "x" }), corpo, segredos: [WHSEC] })).toBe(false);
  });

  it("recusa horário com mais de 5 minutos de diferença", () => {
    const agora = Date.now();
    const velho = assinar(corpo, WHSEC, { segundos: Math.floor(agora / 1000) - 6 * 60 });
    const futuro = assinar(corpo, WHSEC, { segundos: Math.floor(agora / 1000) + 6 * 60 });
    const recente = assinar(corpo, WHSEC, { segundos: Math.floor(agora / 1000) - 4 * 60 });
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(velho), corpo, segredos: [WHSEC], agora })).toBe(false);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(futuro), corpo, segredos: [WHSEC], agora })).toBe(false);
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(recente), corpo, segredos: [WHSEC], agora })).toBe(true);
  });

  it("aceita qualquer um de vários segredos e de várias assinaturas no cabeçalho", () => {
    const cab = assinar(corpo, OUTRO_WHSEC);
    const varias = { ...cab, "webhook-signature": `v1,AAAA ${cab["webhook-signature"]}` };
    expect(assinaturaDaRecallValida({ cabecalhos: new Headers(varias), corpo, segredos: [WHSEC, OUTRO_WHSEC] })).toBe(true);
  });

  it("na rota: com o segredo de assinatura, o token da URL sozinho não vale mais", async () => {
    process.env.IPD_NOTES_WEBHOOK_SEGREDO = ANTIGO;
    process.env.IPD_NOTES_SEGREDO_RECALL = PROPRIOS.IPD_NOTES_SEGREDO_RECALL;
    process.env.RECALL_SEGREDO_ASSINATURA = `${OUTRO_WHSEC} ${WHSEC}`;
    expect((await recall(pedido(`/api/webhooks/recall?token=${PROPRIOS.IPD_NOTES_SEGREDO_RECALL}`))).status).toBe(401);
    expect((await recall(pedido("/api/webhooks/recall", { "webhook-id": "a", "webhook-timestamp": "1", "webhook-signature": "v1,x" }))).status).toBe(401);
    // assinado e sem bot: passa da porta e para no 400, sem mexer em reunião
    expect((await recall(pedido("/api/webhooks/recall", assinar("{}", WHSEC), "{}"))).status).toBe(400);
    expect(enderecoDoWebhookDaRecall(BASE)).toBe(`${BASE}/api/webhooks/recall`);
  });
});

describe("preparar: segredos fora da linha de comando", () => {
  function gerarFalso() {
    const chamadas: { cmd: string; args: string[]; stdin: string }[] = [];
    const gerar: Gerar = (cmd, args) => {
      const chamada = { cmd, args, stdin: "" };
      chamadas.push(chamada);
      const filho = new EventEmitter() as EventEmitter & Record<string, unknown>;
      filho.stdout = new EventEmitter();
      filho.stderr = new EventEmitter();
      filho.stdin = {
        write: (texto: string) => {
          chamada.stdin += texto;
          return true;
        },
        end: () => setImmediate(() => filho.emit("close", 0)),
      };
      return filho as unknown as ReturnType<Gerar>;
    };
    return { gerar, chamadas };
  }

  it("manda cada valor pelo stdin do vercel env add, nunca em --value", async () => {
    const { gerar, chamadas } = gerarFalso();
    const env = { SUPABASE_SECRET_KEY: "sb_secret_UNICO_DE_TESTE", CRON_SECRET: CRON, IPD_NOTES_SEGREDO_MCP: PROPRIOS.IPD_NOTES_SEGREDO_MCP, APP_URL: BASE };
    for (const variavel of variaveisDoSite(env)) {
      await gravarVariavelNaVercel(gerar, variavel, { cwd: os.tmpdir(), env: process.env, segredos: [] });
    }
    expect(chamadas).toHaveLength(4);
    for (const c of chamadas) {
      expect(c.cmd).toBe("npx");
      expect(c.args.slice(0, 3)).toEqual(["vercel", "env", "add"]);
      expect(c.args).not.toContain("--value");
      for (const valor of Object.values(env)) expect(c.args.join(" ")).not.toContain(valor);
      expect(c.stdin).toBe(`${env[c.args[3] as keyof typeof env]}\n`);
    }
    expect(argumentosDaVariavelDoSite("SUPABASE_SECRET_KEY", true)).toContain("--sensitive");
  });

  it("o preparar.ts não usa mais --value nem grava o .env sem 0600", () => {
    const fonte = fs.readFileSync(path.join(import.meta.dirname, "../../scripts/preparar.ts"), "utf8");
    expect(fonte).not.toContain('"--value"');
    expect(fonte).not.toContain("writeFileSync");
    expect(fonte).toContain("gravarVariavelNaVercel");
  });

  it("regrava um .env que já existia com 0644 como 0600", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-env-"));
    const arquivo = path.join(dir, ".env");
    fs.writeFileSync(arquivo, "A=1\n", { mode: 0o644 });
    fs.chmodSync(arquivo, 0o644);
    gravarArquivoOculto(arquivo, "A=2\n");
    expect(fs.statSync(arquivo).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(arquivo, "utf8")).toBe("A=2\n");
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("instalação nova ganha os quatro segredos; a antiga não troca nada sozinha", () => {
    expect(chavesParaGerar({})).toEqual([
      "CRON_SECRET",
      "IPD_NOTES_COFRE_CHAVE",
      "IPD_NOTES_SEGREDO_RECALL",
      "IPD_NOTES_SEGREDO_ASSEMBLYAI",
      "IPD_NOTES_SEGREDO_DIARIO",
      "IPD_NOTES_SEGREDO_MCP",
    ]);
    expect(chavesParaGerar({ IPD_NOTES_WEBHOOK_SEGREDO: ANTIGO, CRON_SECRET: CRON, IPD_NOTES_COFRE_CHAVE: "x" })).toEqual([]);
    expect(portasNoSegredoCompartilhado({ IPD_NOTES_WEBHOOK_SEGREDO: ANTIGO, IPD_NOTES_SEGREDO_MCP: "x" })).toEqual([
      "IPD_NOTES_SEGREDO_RECALL",
      "IPD_NOTES_SEGREDO_ASSEMBLYAI",
      "IPD_NOTES_SEGREDO_DIARIO",
    ]);
    expect(portasNoSegredoCompartilhado({})).toEqual([]);
  });

  it("endereço da Recall para o painel: sem token quando há assinatura", () => {
    expect(enderecoNoPreparar(`${BASE}/`, { RECALL_SEGREDO_ASSINATURA: WHSEC, IPD_NOTES_SEGREDO_RECALL: "r" })).toBe(`${BASE}/api/webhooks/recall`);
    expect(enderecoNoPreparar(BASE, { IPD_NOTES_SEGREDO_RECALL: "r", IPD_NOTES_WEBHOOK_SEGREDO: ANTIGO })).toBe(`${BASE}/api/webhooks/recall?token=r`);
    expect(enderecoNoPreparar(BASE, { IPD_NOTES_WEBHOOK_SEGREDO: ANTIGO })).toBe(`${BASE}/api/webhooks/recall?token=${ANTIGO}`);
    expect(enderecoNoPreparar(BASE, {})).toBeNull();
  });

  it("os segredos novos vão para a Vercel como sensíveis", () => {
    const vars = variaveisDoSite({ ...PROPRIOS, RECALL_SEGREDO_ASSINATURA: WHSEC });
    expect(vars).toHaveLength(5);
    expect(vars.every((v) => v.sensivel)).toBe(true);
  });
});
