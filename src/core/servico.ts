import { Cofre } from "./cofre";
import { arquivoDoIndice, pastaDasNotas } from "./config";
import { Observador } from "./observador";

type Servico = { cofre: Cofre; observador: Observador; raiz: string; iniciadoEm: number };

const chave = Symbol.for("ipd-notes.servico");
const global = globalThis as unknown as { [chave]?: Servico };

/**
 * Uma instância por processo do servidor: abre a pasta de notas, sincroniza o índice
 * e começa a observar mudanças. Se a pasta mudou no .env, reabre.
 */
export function servico(): Servico {
  const raiz = pastaDasNotas();
  const atual = global[chave];
  if (atual && atual.raiz === raiz) return atual;
  if (atual) {
    void atual.observador.parar();
    atual.cofre.fechar();
  }
  const cofre = new Cofre(raiz, arquivoDoIndice(raiz));
  cofre.sincronizar();
  const observador = new Observador(cofre);
  observador.iniciar();
  const novo: Servico = { cofre, observador, raiz, iniciadoEm: Date.now() };
  global[chave] = novo;
  return novo;
}
