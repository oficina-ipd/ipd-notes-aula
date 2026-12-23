// Envio de gravação: o arquivo vai do navegador DIRETO para o Storage (link
// assinado), sem passar pelo servidor da Vercel, que corta pedidos em 4,5 MB.
// A fila mora fora do React de propósito: se a pessoa sair da tela de
// Reuniões para ver uma nota, o envio continua e reaparece quando ela voltar.
import { apiReunioes, mensagemDoErro } from "./api";

export type Envio = {
  chave: string;
  nome: string;
  fase: "enviando" | "erro";
  /** 0 a 1. */
  progresso: number;
  erro: string | null;
};

type Interno = Envio & { arquivo: File; modelo: string; presencial: boolean; reuniaoId: string | null; chegou: boolean };

export type FotoDosEnvios = { itens: Envio[]; /** Quantos envios terminaram: a tela recarrega a lista quando muda. */ concluidos: number };

let fila: Interno[] = [];
let concluidos = 0;
let foto: FotoDosEnvios = { itens: [], concluidos: 0 };
const FOTO_VAZIA: FotoDosEnvios = foto;
const ouvintes = new Set<() => void>();

const avisoDeSaida = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = "";
};

function publicar() {
  foto = { itens: fila.map(({ chave, nome, fase, progresso, erro }) => ({ chave, nome, fase, progresso, erro })), concluidos };
  if (typeof window !== "undefined") {
    // fechar a aba no meio do envio perde a gravação: o navegador pergunta antes
    if (fila.some((e) => e.fase === "enviando")) window.addEventListener("beforeunload", avisoDeSaida);
    else window.removeEventListener("beforeunload", avisoDeSaida);
  }
  for (const f of ouvintes) f();
}

function mudar(chave: string, campos: Partial<Interno>) {
  fila = fila.map((e) => (e.chave === chave ? { ...e, ...campos } : e));
  publicar();
}

export function assinarEnvios(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}
export const fotoDosEnvios = (): FotoDosEnvios => foto;
export const fotoDosEnviosNoServidor = (): FotoDosEnvios => FOTO_VAZIA;

function subir(url: string, arquivo: File, aoProgresso: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", arquivo.type || "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) aoProgresso(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      if (xhr.status === 413) return reject(new Error("O arquivo passa do limite de tamanho do armazenamento (50 MB no plano gratuito do Supabase)."));
      reject(new Error(`O envio falhou (${xhr.status}). ${xhr.responseText.slice(0, 160)}`.trim()));
    };
    xhr.onerror = () => reject(new Error("A conexão caiu durante o envio."));
    xhr.onabort = () => reject(new Error("O envio foi interrompido."));
    xhr.send(arquivo);
  });
}

async function executar(chave: string) {
  const item = fila.find((e) => e.chave === chave);
  if (!item) return;
  try {
    let id = item.reuniaoId;
    if (!id || !item.chegou) {
      const { reuniao, envio } = await apiReunioes.criar({ arquivo: item.arquivo.name, tamanho: item.arquivo.size, mime: item.arquivo.type, modelo: item.modelo, presencial: item.presencial });
      id = reuniao.id;
      mudar(chave, { reuniaoId: id });
      let ultimo = -1;
      await subir(envio.url, item.arquivo, (p) => {
        const pct = Math.round(p * 100);
        if (pct !== ultimo) mudar(chave, { progresso: p });
        ultimo = pct;
      });
      mudar(chave, { chegou: true, progresso: 1 });
    }
    // manda transcrever; se a transcrição não começar, a reunião aparece na lista com o erro
    await apiReunioes.processar(id);
    fila = fila.filter((e) => e.chave !== chave);
    concluidos++;
    publicar();
  } catch (e) {
    mudar(chave, { fase: "erro", erro: mensagemDoErro(e, "O envio não deu certo.") });
  }
}

/** Cria a reunião, envia o arquivo e manda transcrever. Acompanhe pela foto dos envios. */
export function enviarGravacao(arquivo: File, modelo: string, presencial = false): void {
  const chave = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  fila = [...fila, { chave, nome: arquivo.name, fase: "enviando", progresso: 0, erro: null, arquivo, modelo, presencial, reuniaoId: null, chegou: false }];
  publicar();
  void executar(chave);
}

/** Envio que nunca chegou não serve para nada: tira a reunião vazia do banco (sem travar a tela se falhar). */
function limparIncompleto(item: Interno) {
  if (item.reuniaoId && !item.chegou) void apiReunioes.apagar(item.reuniaoId).catch(() => {});
}

export function tentarEnvioDeNovo(chave: string): void {
  const item = fila.find((e) => e.chave === chave);
  if (!item || item.fase !== "erro") return;
  limparIncompleto(item);
  mudar(chave, { fase: "enviando", erro: null, progresso: item.chegou ? 1 : 0, ...(item.chegou ? {} : { reuniaoId: null }) });
  void executar(chave);
}

export function dispensarEnvio(chave: string): void {
  const item = fila.find((e) => e.chave === chave);
  if (!item || item.fase !== "erro") return;
  // desistiu deste envio: a reunião pela metade (e o arquivo, se chegou) sai do banco
  if (item.reuniaoId) void apiReunioes.apagar(item.reuniaoId).catch(() => {});
  fila = fila.filter((e) => e.chave !== chave);
  publicar();
}
