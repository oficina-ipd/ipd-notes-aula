import { z } from "zod";

const caminho = z.string({ message: "Caminho da nota faltando." }).min(1).max(1024);
const tag = z.string().max(80);

export const esquemaCriar = z.object({
  titulo: z.string({ message: "Dê um nome para a nota." }).max(400),
  pasta: z.string().max(1024).optional(),
  corpo: z.string().max(5 * 1024 * 1024).optional(),
  tags: z.array(tag).max(100).optional(),
});

export const esquemaSalvar = z.object({
  caminho,
  baseHash: z.string().regex(/^[a-f0-9]{40}$/, "Versão da nota inválida."),
  corpo: z.string().max(5 * 1024 * 1024).optional(),
  tags: z.array(tag).max(100).optional(),
  fixada: z.boolean().optional(),
  forcar: z.boolean().optional(),
});

export const esquemaRenomear = z.object({ caminho, titulo: z.string().max(400) });
export const esquemaMover = z.object({ caminho, pasta: z.string().max(1024) });
export const esquemaCaminho = z.object({ caminho });
export const esquemaDiario = z.object({ data: z.string().max(10).optional() }).optional();
export const esquemaAcrescentar = z.object({ caminho, texto: z.string().min(1).max(200_000) });
