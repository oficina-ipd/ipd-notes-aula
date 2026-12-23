import { NextResponse } from "next/server";
import { z } from "zod";
import { ErroDeUso } from "@/core/erros";
import { armazem, lerJson, responder } from "@/servidor/http";
import { aindaIguais, recuperar, trechosConferidos, type Escopo, type Trecho } from "@/perguntar/recuperar";
import { iaConfigurada, perguntarLigado, redigir } from "@/perguntar/redigir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const escopo = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("nota"), caminho: z.string().min(1).max(1024) }),
  z.object({ tipo: z.literal("pasta"), pasta: z.string().max(1024) }),
  z.object({ tipo: z.literal("todas") }),
]);
const pergunta = z.string().trim().min(1, "Escreva a pergunta.").max(400, "Pergunta longa demais. Resuma em até 400 letras.");
const comum = {
  pergunta,
  anterior: z.string().trim().max(400).optional(),
  modo: z.enum(["pergunta", "retomar"]).default("pergunta"),
  escopo,
};
const esquema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("buscar"), ...comum }),
  z.object({
    acao: z.literal("responder"),
    ...comum,
    hoje: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    trechos: z
      .array(z.object({ caminho: z.string().min(1).max(1024), hash: z.string().min(1).max(200), indice: z.number().int().min(0).max(100_000) }))
      .min(1, "Escolha pelo menos um trecho.")
      .max(12),
  }),
]);

/** O que a tela recebe de cada trecho (sem nada além do que ela já pode ver na nota). */
const paraTela = (t: Trecho) => ({
  caminho: t.caminho,
  titulo: t.titulo,
  pasta: t.pasta,
  hash: t.hash,
  data: t.data,
  diario: t.diario,
  indice: t.indice,
  texto: t.texto,
  secao: t.secao,
  horario: t.horario,
});

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const hojeNoServidor = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/**
 * Perguntar às notas. Duas ações:
 * - "buscar": acha os trechos no escopo escolhido. Sem IA, nada sai do app.
 * - "responder": recebe os trechos que a pessoa aprovou, confere de novo se as notas são as
 *   mesmas e pede à IA uma resposta curta, com cada frase ligada a um trecho.
 * Nada é guardado: nem pergunta, nem resposta, nem registro com texto de nota.
 * Só com a sessão do app (a chave pessoal do agente/backup não usa esta rota).
 */
export function POST(req: Request) {
  return responder(async () => {
    if (!perguntarLigado()) return NextResponse.json({ erro: "Perguntar às notas está desligado neste servidor.", codigo: "desligado" }, { status: 404 });
    if (req.headers.get("authorization")) {
      return NextResponse.json({ erro: "Perguntar às notas só funciona dentro do app, com a sua sessão.", codigo: "so-no-app" }, { status: 403 });
    }
    const entrada = await lerJson(req, esquema);
    const a = await armazem(req);
    const alvo = entrada.escopo as Escopo;

    if (entrada.acao === "buscar") {
      const r = await recuperar(a, { pergunta: entrada.pergunta, anterior: entrada.anterior, escopo: alvo, modo: entrada.modo });
      return { trechos: r.trechos.map(paraTela), notasLidas: r.notasLidas, parcial: r.parcial, ia: iaConfigurada() };
    }

    const trechos = await trechosConferidos(a, alvo, entrada.trechos);
    if (!trechos) return { mudou: true };
    if (!iaConfigurada()) return { semIa: true };
    const hoje = dataBR(entrada.hoje ?? hojeNoServidor());
    let resposta;
    try {
      resposta = await redigir({ pergunta: entrada.pergunta, anterior: entrada.anterior, trechos, hoje, modo: entrada.modo });
    } catch (e) {
      // Sem registro: a mensagem de erro da IA pode repetir texto da nota.
      const conhecida = e instanceof ErroDeUso || (e instanceof Error && /^A IA /.test(e.message));
      return { erroIa: conhecida ? (e as Error).message : "A IA não conseguiu responder agora. Tente de novo em instantes." };
    }
    if (!(await aindaIguais(a, trechos))) return { mudou: true };
    return { resposta, trechos: trechos.map(paraTela) };
  });
}
