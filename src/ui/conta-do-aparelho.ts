import { BANCO_SEM_DONO, DONO_LOCAL, MARCADOR_DA_CONTA, cachesDeNotas, donoValido, escolherDono, nomeDoBanco } from "@/offline/conta";
import * as dispositivo from "./dispositivo";

/**
 * De quem é a cópia deste aparelho, e a limpeza ao sair.
 * A sessão do Supabase manda. Sem rede, vale a última conta que entrou aqui.
 */

type Config = { modo: "local" | "online"; supabaseUrl?: string; chavePublica?: string } | null;

let config: Config = null;

/** Só o que a limpeza usa do navegador. Os testes trocam por versões de mentira. */
export type Ambiente = {
  indexedDB?: Pick<IDBFactory, "deleteDatabase">;
  caches?: Pick<CacheStorage, "keys" | "delete">;
  serviceWorker?: { getRegistration(): Promise<{ active?: { postMessage(m: unknown, t: Transferable[]): void } | null } | undefined> };
  localStorage?: Pick<Storage, "removeItem">;
  MessageChannel?: typeof MessageChannel;
  avisar?: (mensagem: string, erro?: unknown) => void;
  prazoMs?: number;
};

function ambienteDoNavegador(): Ambiente {
  return {
    indexedDB: typeof indexedDB !== "undefined" ? indexedDB : undefined,
    caches: typeof caches !== "undefined" ? caches : undefined,
    serviceWorker: typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
    localStorage: typeof localStorage !== "undefined" ? localStorage : undefined,
    MessageChannel: typeof MessageChannel !== "undefined" ? MessageChannel : undefined,
  };
}

function lerMarcador(): string | null {
  try {
    return localStorage.getItem(MARCADOR_DA_CONTA);
  } catch {
    return null;
  }
}

function gravarMarcador(dono: string): void {
  try {
    localStorage.setItem(MARCADOR_DA_CONTA, dono);
  } catch (e) {
    console.warn("ipd-notes: não deu para lembrar a conta deste aparelho.", e);
  }
}

async function clienteSupabase() {
  if (!config?.supabaseUrl || !config.chavePublica) return null;
  const { supabaseNoNavegador } = await import("./supabase-navegador");
  return supabaseNoNavegador(config.supabaseUrl, config.chavePublica);
}

/** Id da conta com sessão aberta neste navegador. Lê o cookie; só usa a rede se precisar renovar. */
async function sessaoAtual(): Promise<{ id: string | null; semRede: boolean }> {
  const semRede = typeof navigator !== "undefined" && navigator.onLine === false;
  try {
    const sb = await clienteSupabase();
    if (!sb) return { id: null, semRede: true };
    const { data, error } = await sb.auth.getSession();
    return { id: data.session?.user.id ?? null, semRede: semRede || error?.name === "AuthRetryableFetchError" };
  } catch {
    return { id: null, semRede: true };
  }
}

/**
 * Chamada uma vez ao abrir o app, com a resposta de /api/saude (ou `null` se ela não veio).
 * Abre a cópia da conta certa e avisa o service worker de quem é a sessão.
 */
export async function prepararConta(saude: Config): Promise<string | null> {
  config = saude;
  const marcador = lerMarcador();
  let sessao: string | null = null;
  let semRede = typeof navigator !== "undefined" && navigator.onLine === false;
  if (saude?.modo === "online") ({ id: sessao, semRede } = await sessaoAtual());
  const dono = escolherDono({ modo: saude?.modo ?? null, sessao, semRede, marcador });
  if (dono && dono !== marcador) gravarMarcador(dono);
  dispositivo.definirDono(dono);
  if (saude?.modo === "online") avisarServiceWorker(dono);
  return dono;
}

/** O service worker guarda as notas numa caixa por conta. Sem conta, não guarda nem devolve nada. */
export function avisarServiceWorker(dono: string | null): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.ready
    .then((r) => r.active?.postMessage({ tipo: "conta", dono }))
    .catch((e) => console.warn("ipd-notes: não deu para avisar o service worker da conta.", e));
}

/** Confere de novo, na hora de enviar, que a sessão ainda é da conta dona da fila. */
export async function contaConfirmada(): Promise<string | null> {
  if (config?.modo === "local") return DONO_LOCAL;
  if (config?.modo !== "online") return null;
  return (await sessaoAtual()).id;
}

/** Quantas notas têm alteração feita sem internet que ainda não subiu. */
export async function pendenciasDaConta(): Promise<number> {
  try {
    return (await dispositivo.lerFila()).length;
  } catch (e) {
    console.warn("ipd-notes: não deu para ler as pendências deste aparelho.", e);
    return 0;
  }
}

function comPrazo<T>(promessa: Promise<T>, ms: number, rotulo: string): Promise<T> {
  let prazo: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promessa,
    new Promise<T>((_, rejeitar) => (prazo = setTimeout(() => rejeitar(new Error(`${rotulo}: demorou demais`)), ms))),
  ]).finally(() => clearTimeout(prazo));
}

function apagarBanco(idb: Pick<IDBFactory, "deleteDatabase">, nome: string, avisar: (m: string, e?: unknown) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const pedido = idb.deleteDatabase(nome);
    pedido.onsuccess = () => resolve();
    pedido.onerror = () => reject(pedido.error);
    // Outra aba ainda segura o banco. O navegador apaga assim que ela soltar; o logout não espera.
    pedido.onblocked = () => {
      avisar(`ipd-notes: o banco ${nome} será apagado quando as outras abas do app fecharem.`);
      resolve();
    };
  });
}

/**
 * Apaga deste aparelho o que é da conta: banco do navegador, fila de envio e caches de notas do service worker.
 * Faz o possível: uma parte que falha não impede as outras nem o logout, mas sempre deixa aviso no console.
 * Devolve o que falhou.
 */
export async function limparAparelho(dono: string | null, ambiente: Ambiente = ambienteDoNavegador()): Promise<string[]> {
  const avisar = ambiente.avisar ?? ((m: string, e?: unknown) => console.warn(m, e ?? ""));
  const prazo = ambiente.prazoMs ?? 3000;
  const falhas: string[] = [];
  const etapa = async (nome: string, fazer: () => Promise<unknown>) => {
    try {
      await comPrazo(fazer(), prazo, nome);
    } catch (e) {
      falhas.push(nome);
      avisar(`ipd-notes: ao sair, não deu para limpar ${nome}.`, e);
    }
  };

  await etapa("a conta lembrada", async () => ambiente.localStorage?.removeItem(MARCADOR_DA_CONTA));

  const idb = ambiente.indexedDB;
  if (idb) {
    const nomes = [BANCO_SEM_DONO, ...(donoValido(dono) ? [nomeDoBanco(dono)] : [])];
    for (const nome of nomes) await etapa(`o banco ${nome}`, () => apagarBanco(idb, nome, avisar));
  }

  const caixas = ambiente.caches;
  if (caixas) {
    await etapa("as notas guardadas pelo service worker", async () => {
      const nomes = cachesDeNotas(await caixas.keys());
      await Promise.all(nomes.map((n) => caixas.delete(n)));
    });
  }

  const sw = ambiente.serviceWorker;
  const Canal = ambiente.MessageChannel;
  if (sw) {
    await etapa("o service worker", async () => {
      const ativo = (await sw.getRegistration())?.active;
      if (!ativo) return;
      if (!Canal) {
        ativo.postMessage({ tipo: "sair" }, []);
        return;
      }
      const canal = new Canal();
      const resposta = new Promise<void>((resolve) => (canal.port1.onmessage = () => resolve()));
      ativo.postMessage({ tipo: "sair" }, [canal.port2]);
      await resposta;
    });
  }

  return falhas;
}

/** Sair da conta: para a cópia local, encerra a sessão e limpa o aparelho antes de ir para a tela de entrar. */
export async function sairDaConta(): Promise<void> {
  const dono = dispositivo.donoDoAparelho();
  dispositivo.definirDono(null);
  try {
    const sb = await clienteSupabase();
    if (sb) {
      const { error } = await sb.auth.signOut();
      if (error) {
        console.warn("ipd-notes: o servidor não confirmou a saída; encerrando só neste aparelho.", error);
        await sb.auth.signOut({ scope: "local" });
      }
    }
  } catch (e) {
    console.warn("ipd-notes: não deu para encerrar a sessão.", e);
  }
  await limparAparelho(dono);
}

/** Outra aba saiu ou trocou de conta: esta recarrega para não gravar na cópia errada. */
export function vigiarOutrasAbas(): () => void {
  const mudou = (e: StorageEvent) => {
    if (e.key !== MARCADOR_DA_CONTA && e.key !== null) return;
    const meu = dispositivo.donoDoAparelho();
    if (meu && lerMarcador() !== meu) window.location.reload();
  };
  window.addEventListener("storage", mudou);
  return () => window.removeEventListener("storage", mudou);
}
