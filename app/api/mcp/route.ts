import { NextResponse } from "next/server";
import { diaPadrao, lerAcontecimentos, registrarDia } from "@/diario/registrar";
import { autorizaMcp } from "@/servidor/segredos";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * MCP mínimo para o OpenBot ou o Grok fecharem o diário.
 * Autorização: só `Authorization: Bearer` com IPD_NOTES_SEGREDO_MCP. Instalação
 * antiga, sem ele, aceita no mesmo cabeçalho o segredo compartilhado ou o CRON_SECRET.
 * Ferramenta: `registrar_dia`.
 */
const FERRAMENTA = {
  name: "registrar_dia",
  description: "Junta as reuniões, as notas mexidas e os acontecimentos enviados no diário daquele dia.",
  inputSchema: {
    type: "object",
    properties: {
      data: { type: "string", description: "AAAA-MM-DD em São Paulo. Vazio usa o dia que acabou de fechar." },
      acontecimentos: {
        type: "array",
        items: {
          type: "object",
          properties: {
            tipo: { type: "string", enum: ["compromisso", "pedido", "convite", "nota", "reuniao", "outro"] },
            texto: { type: "string" },
            projeto: { type: "string" },
          },
          required: ["tipo", "texto"],
        },
      },
    },
  },
};

function rpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function erro(id: unknown, code: number, message: string, status: number) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

export async function POST(req: Request) {
  if (!autorizaMcp(req)) return erro(null, -32001, "Não autorizado.", 401);
  const corpo = (await req.json().catch(() => null)) as { id?: unknown; method?: string; params?: { name?: string; arguments?: unknown } } | null;
  if (!corpo || typeof corpo.method !== "string") return erro(null, -32600, "Pedido inválido.", 400);
  if (corpo.method === "initialize") {
    return rpc(corpo.id, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "ipd-notes", version: "0.1.0" } });
  }
  if (corpo.method === "tools/list") return rpc(corpo.id, { tools: [FERRAMENTA] });
  if (corpo.method === "tools/call") {
    if (corpo.params?.name !== "registrar_dia") return erro(corpo.id, -32602, "Ferramenta desconhecida.", 400);
    const args = corpo.params.arguments;
    const dataBruta = args && typeof args === "object" && typeof (args as { data?: unknown }).data === "string" ? (args as { data: string }).data : diaPadrao();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataBruta)) return erro(corpo.id, -32602, "Data inválida. Use AAAA-MM-DD.", 400);
    try {
      const resultado = await registrarDia(dataBruta, lerAcontecimentos(args));
      return rpc(corpo.id, { content: [{ type: "text", text: `Diário de ${resultado.data}: ${resultado.escritos} de ${resultado.cadernos} cadernos.` }] });
    } catch (e) {
      console.error("[ipd-notes] mcp diário", e);
      return erro(corpo.id, -32000, "Não consegui escrever o diário.", 500);
    }
  }
  if (corpo.method === "notifications/initialized" || corpo.method === "ping") return rpc(corpo.id, {});
  return erro(corpo.id, -32601, "Método desconhecido.", 400);
}
