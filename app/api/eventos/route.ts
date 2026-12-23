import { servico } from "@/core/servico";
import { modo } from "@/online/config";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Canal de eventos (SSE): avisa a tela quando arquivos mudam no disco. */
export function GET(req: Request) {
  // No modo online os avisos vêm do tempo real do Supabase, direto no navegador.
  if (modo() === "online") return new Response(null, { status: 204 });
  const { observador } = servico();
  const codificar = new TextEncoder();
  let parar = () => {};
  const corpo = new ReadableStream<Uint8Array>({
    start(controle) {
      const enviar = (texto: string) => {
        try {
          controle.enqueue(codificar.encode(texto));
        } catch {
          parar();
        }
      };
      enviar("retry: 2000\n\n");
      const desligar = observador.ouvir((e) => enviar(`data: ${JSON.stringify(e)}\n\n`));
      const pulso = setInterval(() => enviar(": pulso\n\n"), 20_000);
      parar = () => {
        clearInterval(pulso);
        desligar();
      };
      req.signal.addEventListener("abort", () => {
        parar();
        try {
          controle.close();
        } catch {
          /* já fechado */
        }
      });
    },
    cancel() {
      parar();
    },
  });
  return new Response(corpo, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive" },
  });
}
