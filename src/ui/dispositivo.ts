import type { Nota } from "@/core/cofre";
import type { Lista } from "./api";
import { daConta, decidirDepoisDoEnvio, enfileirar, type ItemDaFila } from "@/offline/fila";
import { nomeDoBanco } from "@/offline/conta";

/** O que este aparelho já guardou da biblioteca. */
export type ProgressoCopia = {
  total: number;
  guardadas: number;
  fase: "ocioso" | "baixando" | "pronta" | "pausada";
};

const VERSAO = 1;
/** Quanto a tela espera saber de quem é a cópia antes de seguir sem ela. */
const ESPERA_PELA_CONTA_MS = 8000;

type HashLinha = { caminho: string; hash: string };
type ListaGuardada = { id: "atual"; lista: Lista };
type Meta = { id: "progresso" } & ProgressoCopia;

/**
 * Cada conta tem o próprio banco (`ipd-notes-aparelho:<id>`).
 * Enquanto não se sabe de quem é a sessão, nada é lido nem gravado.
 */
let dono: string | null = null;
let contaDefinida = false;
let avisarConta: () => void = () => {};
let contaPronta = new Promise<void>((r) => (avisarConta = r));
let abertura: { dono: string; db: Promise<IDBDatabase> } | null = null;

export function aparelhoDisponivel(): boolean {
  return typeof indexedDB !== "undefined";
}

/** Diz de quem é a sessão. `null` fecha a cópia: nada mais é lido nem gravado neste aparelho. */
export function definirDono(novo: string | null): void {
  if (novo !== dono) {
    fecharBanco();
    dono = novo;
  }
  contaDefinida = true;
  avisarConta();
}

export function donoDoAparelho(): string | null {
  return dono;
}

/** Espera a tela dizer de quem é a sessão (ou o prazo acabar) e devolve a conta da cópia. */
export async function contaDoAparelho(): Promise<string | null> {
  await esperarConta();
  return dono;
}

/** Só para testes: volta ao estado de quem acabou de abrir a página. */
export function reiniciarParaTeste(): void {
  fecharBanco();
  dono = null;
  contaDefinida = false;
  contaPronta = new Promise<void>((r) => (avisarConta = r));
}

function fecharBanco(): void {
  const atual = abertura;
  abertura = null;
  atual?.db.then((db) => db.close()).catch(() => {});
}

async function esperarConta(): Promise<void> {
  if (contaDefinida) return;
  let prazo: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([contaPronta, new Promise<void>((r) => (prazo = setTimeout(r, ESPERA_PELA_CONTA_MS)))]);
  clearTimeout(prazo);
}

/** O banco desta conta, ou `null` se não há aparelho ou ainda não se sabe de quem é a sessão. */
async function abrir(): Promise<IDBDatabase | null> {
  if (!aparelhoDisponivel()) return null;
  await esperarConta();
  const d = dono;
  if (!d) return null;
  if (!abertura || abertura.dono !== d) abertura = { dono: d, db: abrirBanco(nomeDoBanco(d)) };
  return abertura.db;
}

function abrirBanco(nome: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const pedido = indexedDB.open(nome, VERSAO);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      if (!db.objectStoreNames.contains("notas")) db.createObjectStore("notas", { keyPath: "caminho" });
      if (!db.objectStoreNames.contains("hashes")) db.createObjectStore("hashes", { keyPath: "caminho" });
      if (!db.objectStoreNames.contains("lista")) db.createObjectStore("lista", { keyPath: "id" });
      if (!db.objectStoreNames.contains("fila")) db.createObjectStore("fila", { keyPath: "caminho" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
    };
    pedido.onsuccess = () => {
      const db = pedido.result;
      // Outra aba saiu da conta e quer apagar este banco: solta na hora.
      db.onversionchange = () => {
        db.close();
        if (abertura?.dono === dono) abertura = null;
      };
      resolve(db);
    };
    pedido.onerror = () => reject(pedido.error);
  });
}

function concluir(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function guardarLista(lista: Lista): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const t = db.transaction("lista", "readwrite");
  t.objectStore("lista").put({ id: "atual", lista } satisfies ListaGuardada);
  await concluir(t);
}

export async function lerLista(): Promise<Lista | null> {
  const db = await abrir();
  if (!db) return null;
  const t = db.transaction("lista", "readonly");
  const pedido = t.objectStore("lista").get("atual") as IDBRequest<ListaGuardada | undefined>;
  const guardada = await new Promise<ListaGuardada | undefined>((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
  return guardada?.lista ?? null;
}

export async function guardarNota(nota: Nota): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const t = db.transaction(["notas", "hashes"], "readwrite");
  t.objectStore("notas").put(nota);
  t.objectStore("hashes").put({ caminho: nota.caminho, hash: nota.hash } satisfies HashLinha);
  await concluir(t);
}

export async function lerNota(caminho: string): Promise<Nota | null> {
  const db = await abrir();
  if (!db) return null;
  const t = db.transaction("notas", "readonly");
  const pedido = t.objectStore("notas").get(caminho) as IDBRequest<Nota | undefined>;
  const nota = await new Promise<Nota | undefined>((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
  return nota ?? null;
}

export async function hashesGuardados(): Promise<Map<string, string>> {
  const db = await abrir();
  if (!db) return new Map();
  const t = db.transaction("hashes", "readonly");
  const pedido = t.objectStore("hashes").getAll() as IDBRequest<HashLinha[]>;
  const linhas = await new Promise<HashLinha[]>((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result ?? []);
    pedido.onerror = () => reject(pedido.error);
  });
  return new Map(linhas.map((h) => [h.caminho, h.hash]));
}

export async function todasAsNotas(): Promise<Nota[]> {
  const db = await abrir();
  if (!db) return [];
  const t = db.transaction("notas", "readonly");
  const pedido = t.objectStore("notas").getAll() as IDBRequest<Nota[]>;
  return new Promise((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result ?? []);
    pedido.onerror = () => reject(pedido.error);
  });
}

async function lerFilaInterna(db: IDBDatabase): Promise<ItemDaFila[]> {
  const t = db.transaction("fila", "readonly");
  const pedido = t.objectStore("fila").getAll() as IDBRequest<ItemDaFila[]>;
  return new Promise((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result ?? []);
    pedido.onerror = () => reject(pedido.error);
  });
}

/** Pendências desta conta. As de outra conta (ou sem dono) ficam de fora e nunca sobem. */
export async function lerFila(): Promise<ItemDaFila[]> {
  const db = await abrir();
  if (!db) return [];
  return daConta(await lerFilaInterna(db), dono);
}

export async function pendente(caminho: string): Promise<ItemDaFila | null> {
  const db = await abrir();
  if (!db) return null;
  const t = db.transaction("fila", "readonly");
  const pedido = t.objectStore("fila").get(caminho) as IDBRequest<ItemDaFila | undefined>;
  const item = await new Promise<ItemDaFila | undefined>((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
  return item && daConta([item], dono).length ? item : null;
}

export async function aplicarEscritaLocal(
  entrada: { caminho: string; baseHash: string; corpo?: string; tags?: string[]; fixada?: boolean },
  conhecida: Nota | null,
): Promise<Nota | null> {
  const db = await abrir();
  const d = dono;
  if (!db || !d) return null;
  const base = conhecida ?? (await lerNota(entrada.caminho));
  if (!base) return null;
  const nota: Nota = {
    ...base,
    corpo: entrada.corpo ?? base.corpo,
    tags: entrada.tags ?? base.tags,
    fixada: entrada.fixada ?? base.fixada,
  };
  await guardarNota(nota);
  const fila = enfileirar(await lerFilaInterna(db), {
    caminho: entrada.caminho,
    baseHash: entrada.baseHash,
    corpo: nota.corpo,
    dono: d,
  });
  const t = db.transaction("fila", "readwrite");
  const loja = t.objectStore("fila");
  loja.clear();
  for (const item of fila) loja.put(item);
  await concluir(t);
  return nota;
}

export async function descartarFila(caminho: string): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const t = db.transaction("fila", "readwrite");
  t.objectStore("fila").delete(caminho);
  await concluir(t);
}

export async function depoisDoEnvio(
  enviado: { caminho: string; geracao: number; corpo: string; baseHash: string },
  notaServidor: Nota,
): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const local = await lerNota(enviado.caminho);
  const plano = decidirDepoisDoEnvio({
    fila: await lerFilaInterna(db),
    hashLocal: local?.hash ?? null,
    enviado,
    hashServidor: notaServidor.hash,
  });
  const t = db.transaction(["fila", "notas", "hashes"], "readwrite");
  const loja = t.objectStore("fila");
  loja.clear();
  for (const item of plano.fila) loja.put(item);
  if (plano.acao === "gravar-servidor") {
    t.objectStore("notas").put(notaServidor);
    t.objectStore("hashes").put({ caminho: notaServidor.caminho, hash: notaServidor.hash } satisfies HashLinha);
  } else if (plano.acao === "manter-corpo" && local) {
    const mantida = { ...local, hash: notaServidor.hash };
    t.objectStore("notas").put(mantida);
    t.objectStore("hashes").put({ caminho: mantida.caminho, hash: mantida.hash } satisfies HashLinha);
  }
  await concluir(t);
}

export async function marcarConflito(caminho: string): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const item = await pendente(caminho);
  if (!item) return;
  const t = db.transaction("fila", "readwrite");
  t.objectStore("fila").put({ ...item, conflito: true });
  await concluir(t);
}

export async function gravarProgresso(progresso: ProgressoCopia): Promise<void> {
  const db = await abrir();
  if (!db) return;
  const t = db.transaction("meta", "readwrite");
  t.objectStore("meta").put({ id: "progresso", ...progresso } satisfies Meta);
  await concluir(t);
}

export async function lerProgresso(): Promise<ProgressoCopia | null> {
  const db = await abrir();
  if (!db) return null;
  const t = db.transaction("meta", "readonly");
  const pedido = t.objectStore("meta").get("progresso") as IDBRequest<Meta | undefined>;
  const meta = await new Promise<Meta | undefined>((resolve, reject) => {
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error);
  });
  if (!meta) return null;
  return { total: meta.total, guardadas: meta.guardadas, fase: meta.fase };
}

/** Baixa uma nota direto para o aparelho, sem encher a memória da tela. */
export async function baixarNota(caminho: string): Promise<"ok" | "pular" | "parar"> {
  if (!(await abrir())) return "parar";
  let resposta: Response;
  try {
    resposta = await fetch(`/api/nota?caminho=${encodeURIComponent(caminho)}`, {
      headers: { "X-IPD-Notes": "1" },
      cache: "no-store",
    });
  } catch {
    return "parar";
  }
  if (resposta.status === 401) return "parar";
  if (!resposta.ok) return "pular";
  const dados = (await resposta.json()) as { nota?: Nota };
  if (!dados.nota) return "pular";
  const pendenteDesta = await pendente(caminho);
  if (pendenteDesta) return "pular";
  await guardarNota(dados.nota);
  return "ok";
}
