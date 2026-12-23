import crypto from "node:crypto";

/**
 * Limite de tentativas das telas de conta (pedir código, conferir código, esqueci a senha).
 * Conta por e-mail e por IP, numa janela de tempo. No banco fica só um HMAC de cada um.
 * A conta vale para qualquer e-mail, esteja ele na lista ou não: o limite não revela quem tem acesso.
 */
export type AcaoDaConta = "codigo" | "conta" | "senha";

export const LIMITES: Record<AcaoDaConta, { porEmail: number; porIp: number; janelaSeg: number }> = {
  codigo: { porEmail: 3, porIp: 10, janelaSeg: 15 * 60 },
  senha: { porEmail: 3, porIp: 10, janelaSeg: 15 * 60 },
  conta: { porEmail: 5, porIp: 20, janelaSeg: 15 * 60 },
};

export const AVISO_DE_TENTATIVAS = "Muitas tentativas. Espere alguns minutos e tente de novo.";

export class MuitasTentativas extends Error {
  readonly status = 429;
  constructor() {
    super(AVISO_DE_TENTATIVAS);
    this.name = "MuitasTentativas";
  }
}

/** Soma uma tentativa naquela chave e devolve quantas já houve na janela atual. */
export type Contador = (chave: string, janelaSeg: number) => Promise<number>;

export function chaveDaTentativa(acao: AcaoDaConta, tipo: "email" | "ip", valor: string, segredo: string): string {
  const texto = `ipd-notes-conta:${acao}:${tipo}:${valor.trim().toLowerCase()}`;
  return segredo
    ? crypto.createHmac("sha256", segredo).update(texto).digest("hex")
    : crypto.createHash("sha256").update(texto).digest("hex");
}

/**
 * IP de quem pede. Na Vercel, x-real-ip e o primeiro item de x-forwarded-for vêm da própria Vercel.
 * Sem eles (outra hospedagem), todo mundo cai no mesmo balde e o limite por e-mail continua valendo.
 */
export function ipDoPedido(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const encaminhado = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return encaminhado || "sem-ip";
}

export async function conferirTentativas(
  acao: AcaoDaConta,
  quem: { email: string; ip: string },
  contar: Contador,
  segredo: string,
): Promise<void> {
  const limite = LIMITES[acao];
  const [porEmail, porIp] = await Promise.all([
    contar(chaveDaTentativa(acao, "email", quem.email, segredo), limite.janelaSeg),
    contar(chaveDaTentativa(acao, "ip", quem.ip, segredo), limite.janelaSeg),
  ]);
  if (porEmail > limite.porEmail || porIp > limite.porIp) throw new MuitasTentativas();
}

/** Contador na memória do servidor. Serve de reserva quando o banco não responde e nos testes. */
export function contadorEmMemoria(agora: () => number = Date.now): Contador {
  const contas = new Map<string, number>();
  return async (chave, janelaSeg) => {
    const janela = Math.floor(agora() / 1000 / janelaSeg);
    const id = `${chave}:${janela}`;
    const total = (contas.get(id) ?? 0) + 1;
    contas.set(id, total);
    if (contas.size > 5000) {
      for (const k of contas.keys()) if (!k.endsWith(`:${janela}`)) contas.delete(k);
    }
    return total;
  };
}

/**
 * Usa o banco (ipd_notes_conta_tentar, só o servidor chama). Se o banco falhar,
 * por exemplo antes da migration, conta na memória desta instância em vez de travar o login.
 */
export function contadorComReserva(noBanco: Contador, reserva: Contador): Contador {
  return async (chave, janelaSeg) => {
    try {
      return await noBanco(chave, janelaSeg);
    } catch (e) {
      console.error("[ipd-notes] limite de tentativas sem banco, contando na memória", e instanceof Error ? e.message : e);
      return reserva(chave, janelaSeg);
    }
  };
}

/** Espera até a resposta levar pelo menos `ms`, para o tempo não dizer qual caminho o pedido seguiu. */
export async function comTempoMinimo<T>(ms: number, acao: () => Promise<T>, esperar = dormir, agora: () => number = Date.now): Promise<T> {
  const inicio = agora();
  try {
    return await acao();
  } finally {
    const falta = inicio + ms - agora();
    if (falta > 0) await esperar(falta);
  }
}

const dormir = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
