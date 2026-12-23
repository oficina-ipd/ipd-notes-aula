import { api, ErroApi } from "./api";
import { contaConfirmada } from "./conta-do-aparelho";
import {
  baixarNota,
  contaDoAparelho,
  gravarProgresso,
  hashesGuardados,
  lerFila,
  depoisDoEnvio,
  marcarConflito,
  type ProgressoCopia,
} from "./dispositivo";

export type { ProgressoCopia };

let baixando = false;
let enviando = false;

/** Sobe o que foi escrito sem internet. Uma nota por vez, para não atropelar um salvamento mais novo. */
export async function enviarPendencias(): Promise<void> {
  if (enviando || typeof navigator === "undefined" || !navigator.onLine) return;
  enviando = true;
  try {
    // A fila é da conta que escreveu. Se a sessão agora é de outra (outra aba trocou de conta), nada sobe.
    const dono = await contaDoAparelho();
    if (!dono) return;
    const sessao = await contaConfirmada();
    if (sessao !== dono) {
      if (sessao) console.warn("ipd-notes: a sessão é de outra conta; as pendências deste aparelho não foram enviadas.");
      return;
    }
    for (;;) {
      if (!navigator.onLine) return;
      const fila = await lerFila();
      const item = fila.find((f) => !f.conflito && f.dono === dono);
      if (!item) return;
      try {
        const nota = await api.salvar(
          { caminho: item.caminho, corpo: item.corpo, baseHash: item.baseHash },
          { daFila: true },
        );
        await depoisDoEnvio(
          { caminho: item.caminho, geracao: item.geracao, corpo: item.corpo, baseHash: item.baseHash },
          nota,
        );
        window.dispatchEvent(new CustomEvent("ipd-nota-sincronizada", { detail: nota }));
      } catch (e) {
        if (e instanceof ErroApi && (e.semConexao || e.codigo === "conflito")) {
          if (e.codigo === "conflito") {
            await marcarConflito(item.caminho);
            window.dispatchEvent(
              new CustomEvent("ipd-nota-conflito", {
                detail: { caminho: item.caminho, minha: item.corpo, disco: e.disco },
              }),
            );
          }
          if (e.semConexao) return;
          continue;
        }
        return;
      }
    }
  } finally {
    enviando = false;
  }
}

/**
 * Copia o texto das notas para este aparelho.
 * Áudio de reunião fica na nuvem: o que viaja no bolso é o escrito.
 */
export async function baixarBiblioteca(avisar: (p: ProgressoCopia) => void): Promise<void> {
  if (baixando || typeof navigator === "undefined" || !navigator.onLine) return;
  baixando = true;
  try {
    const persistir = navigator.storage?.persist;
    if (persistir) void persistir.call(navigator.storage);
    const lista = await api.lista();
    const hashes = await hashesGuardados();
    const pendentes = new Set((await lerFila()).map((f) => f.caminho));
    const faltam = lista.notas.filter((n) => !pendentes.has(n.caminho) && hashes.get(n.caminho) !== n.hash);
    const total = lista.notas.length;
    let guardadas = total - faltam.length;
    const publicar = (fase: ProgressoCopia["fase"]) => {
      const progresso = { total, guardadas, fase };
      avisar(progresso);
      void gravarProgresso(progresso);
    };
    if (!faltam.length) {
      publicar("pronta");
      return;
    }
    publicar("baixando");
    let cursor = 0;
    let parar = false;
    const trabalhador = async () => {
      for (;;) {
        if (parar || !navigator.onLine) return;
        const i = cursor++;
        if (i >= faltam.length) return;
        const resultado = await baixarNota(faltam[i].caminho);
        if (resultado === "parar") {
          parar = true;
          return;
        }
        if (resultado === "ok") guardadas++;
        if (guardadas % 8 === 0 || guardadas === total) publicar(navigator.onLine ? "baixando" : "pausada");
      }
    };
    await Promise.all([trabalhador(), trabalhador()]);
    publicar(guardadas >= total ? "pronta" : "pausada");
  } catch {
    /* Sem rede ou sem sessão: a próxima abertura continua de onde parou. */
  } finally {
    baixando = false;
  }
}
