/** Fila de escritas feitas sem internet. Uma nota tem um item só: a última versão ganha. */

export type ItemDaFila = {
  caminho: string;
  /** Conta que escreveu. Só sobe com a sessão dessa mesma conta. */
  dono: string;
  /** Hash que o servidor tinha quando a nota foi aberta. Não muda enquanto o envio não concluir. */
  baseHash: string;
  corpo: string;
  geracao: number;
  conflito?: boolean;
};

/** Só as pendências desta conta. Item sem dono, ou de outra conta, nunca sobe. */
export function daConta(fila: ItemDaFila[], dono: string | null): ItemDaFila[] {
  if (!dono) return [];
  return fila.filter((f) => f.dono === dono);
}

export function enfileirar(
  fila: ItemDaFila[],
  item: { caminho: string; baseHash: string; corpo: string; dono: string },
): ItemDaFila[] {
  const i = fila.findIndex((f) => f.caminho === item.caminho);
  const novo = { caminho: item.caminho, dono: item.dono, baseHash: item.baseHash, corpo: item.corpo, geracao: 1 };
  if (i === -1) return [...fila, novo];
  const antigo = fila[i];
  const proximo = fila.slice();
  // Um item de outra conta não empresta versão nem geração: é trocado pelo desta conta.
  if (antigo.dono !== item.dono) {
    proximo[i] = novo;
    return proximo;
  }
  proximo[i] = {
    caminho: item.caminho,
    dono: item.dono,
    baseHash: antigo.baseHash,
    corpo: item.corpo,
    geracao: antigo.geracao + 1,
  };
  return proximo;
}

export type AcaoDepoisDoEnvio = "gravar-servidor" | "manter-corpo" | "ignorar";

/**
 * O envio que estava no ar terminou.
 * Se a pessoa salvou outra versão nesse meio tempo, a resposta velha não pisa na nova.
 * Se ela só continuou escrevendo, o próximo envio usa o hash novo e o texto novo.
 */
export function decidirDepoisDoEnvio(args: {
  fila: ItemDaFila[];
  hashLocal: string | null;
  enviado: { caminho: string; geracao: number; corpo: string; baseHash: string };
  hashServidor: string;
}): { fila: ItemDaFila[]; acao: AcaoDepoisDoEnvio } {
  if (args.hashLocal && args.hashLocal !== args.enviado.baseHash) {
    return {
      fila: args.fila.filter((f) => !(f.caminho === args.enviado.caminho && f.geracao === args.enviado.geracao)),
      acao: "ignorar",
    };
  }
  const atual = args.fila.find((f) => f.caminho === args.enviado.caminho);
  const mesma =
    !atual || (atual.geracao === args.enviado.geracao && atual.corpo === args.enviado.corpo);
  if (mesma) {
    return {
      fila: args.fila.filter((f) => f.caminho !== args.enviado.caminho),
      acao: "gravar-servidor",
    };
  }
  return {
    fila: args.fila.map((f) => (f.caminho === args.enviado.caminho ? { ...f, baseHash: args.hashServidor } : f)),
    acao: "manter-corpo",
  };
}
