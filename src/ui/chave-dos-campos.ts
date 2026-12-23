"use client";

import { cifraValida } from "@/core/campo-seguro";
import { chaveBaseDaFrase, chaveDoSal, cifrar, deBase64url, decifrar, ErroDeFrase, novoSal, paraBase64url, salDaCifra } from "@/core/campo-seguro-cripto";

/**
 * A frase do cofre aberta nesta aba. Fica só em memória, como chave não exportável;
 * a frase digitada não é guardada. Tranca sozinha depois de alguns minutos sem uso,
 * quando a aba sai da frente e ao sair da conta. Nada disso vai para o servidor.
 */

export const MINUTOS_PARA_TRANCAR = 5;
const VERIFICADOR = "ipd-notes:campos-seguros:verificador";
const TEXTO_DO_VERIFICADOR = "ipd-notes: frase do cofre conferida";

type Aberta = {
  base: CryptoKey;
  /** Chaves AES já derivadas, por sal (cada derivação leva meio segundo de propósito). */
  chaves: Map<string, Promise<CryptoKey>>;
  /** Sal usado nos campos novos desta sessão. */
  sal: Uint8Array<ArrayBuffer>;
};

let aberta: Aberta | null = null;
let temporizador: ReturnType<typeof setTimeout> | null = null;
const ouvintes = new Set<() => void>();

function avisar() {
  for (const f of ouvintes) f();
}

/** Chamado quando tranca ou destranca. Devolve a função que para de ouvir. */
export function ouvirCofre(f: () => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

export function cofreAberto(): boolean {
  return aberta !== null;
}

export function trancarCofre() {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  if (!aberta) return;
  aberta = null;
  avisar();
}

/** Uso recente: adia o trancamento automático. */
export function usarCofre() {
  if (!aberta) return;
  if (temporizador) clearTimeout(temporizador);
  temporizador = setTimeout(trancarCofre, MINUTOS_PARA_TRANCAR * 60_000);
}

function chaveDe(a: Aberta, sal: string): Promise<CryptoKey> {
  let p = a.chaves.get(sal);
  if (!p) {
    p = chaveDoSal(a.base, deBase64url(sal));
    a.chaves.set(sal, p);
  }
  return p;
}

function verificadorGuardado(): string | null {
  try {
    return localStorage.getItem(VERIFICADOR);
  } catch {
    return null;
  }
}

/** Já houve frase do cofre neste aparelho? (Guarda só um texto cifrado de controle, nunca a frase.) */
export function temFraseNesteAparelho(): boolean {
  const v = verificadorGuardado();
  return v !== null && cifraValida(v);
}

/**
 * Abre o cofre com a frase. Confere a frase decifrando `amostra` (um campo da nota) ou, sem campo,
 * o texto de controle deste aparelho. Frase errada: lança ErroDeFrase e nada fica aberto.
 * Sem amostra e sem controle, é a primeira vez: a tela já pediu a frase duas vezes.
 */
export async function abrirCofre(frase: string, amostra?: string | null): Promise<void> {
  const base = await chaveBaseDaFrase(frase);
  const nova: Aberta = { base, chaves: new Map(), sal: novoSal() };
  const controle = verificadorGuardado();
  const controleValido = controle !== null && cifraValida(controle);
  const conferir = amostra || (controleValido ? controle : null);
  if (conferir) {
    const sal = salDaCifra(conferir); // amostra estragada: ErroDeFrase com aviso próprio
    try {
      await decifrar(await chaveDe(nova, sal), conferir);
    } catch {
      throw new ErroDeFrase(
        amostra
          ? "Essa frase não abre este campo. Confira a frase (maiúsculas e acentos contam). Se ela estiver certa, o campo foi mexido fora do app. Nada foi mudado."
          : "Essa não é a frase do cofre usada neste aparelho. Confira a frase (maiúsculas e acentos contam).",
      );
    }
    nova.sal = deBase64url(sal); // campos novos reaproveitam a chave já derivada
  }
  if (!controleValido) {
    try {
      localStorage.setItem(VERIFICADOR, await cifrar(await chaveDe(nova, paraBase64url(nova.sal)), nova.sal, TEXTO_DO_VERIFICADOR));
    } catch {
      /* sem localStorage: só não lembra que já houve frase */
    }
  }
  aberta = nova;
  usarCofre();
  avisar();
}

export async function revelarCampo(cifra: string): Promise<string> {
  if (!aberta) throw new ErroDeFrase("O cofre está trancado. Digite a frase do cofre.");
  const a = aberta;
  const valor = await decifrar(await chaveDe(a, salDaCifra(cifra)), cifra);
  usarCofre();
  return valor;
}

export async function cifrarCampo(valor: string): Promise<string> {
  if (!aberta) throw new ErroDeFrase("O cofre está trancado. Digite a frase do cofre.");
  const a = aberta;
  const cifra = await cifrar(await chaveDe(a, paraBase64url(a.sal)), a.sal, valor);
  usarCofre();
  return cifra;
}

// Tranca ao esconder a aba (trocar de app, bloquear a tela) e ao sair da página.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") trancarCofre();
  });
  window.addEventListener("pagehide", trancarCofre);
  // "Sem uso" quer dizer sem tecla nem clique: enquanto a pessoa trabalha na aba, o prazo recomeça.
  for (const tipo of ["keydown", "pointerdown"] as const) document.addEventListener(tipo, usarCofre, { capture: true, passive: true });
}

/** Copia e, depois de 30 s, limpa a área de transferência se ela ainda tiver o mesmo valor. */
export const SEGUNDOS_NA_COPIA = 30;
export async function copiarComPrazo(valor: string): Promise<void> {
  await navigator.clipboard.writeText(valor);
  setTimeout(async () => {
    try {
      const agora = await navigator.clipboard.readText();
      if (agora === valor) await navigator.clipboard.writeText("");
    } catch {
      // Sem permissão para ler (ou a aba não está em foco): limpa assim mesmo, por segurança.
      await navigator.clipboard.writeText("").catch(() => {});
    }
  }, SEGUNDOS_NA_COPIA * 1000);
}
