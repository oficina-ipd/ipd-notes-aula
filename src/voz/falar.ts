import { semAcento } from "@/reunioes/util";

/** Quando a fala não cita nenhuma pasta nem projeto. */
export const PASTA_SOLTA = "Caixa de entrada";

const GENERICAS = new Set(["nota", "notas", "projeto", "projetos", "reuniao", "reunioes", "inbox", "caixa de entrada"]);

export type ProjetoFalado = { pasta: string; termos: string[] };

/** "IA pra Donos!" → "ia para donos" */
export function solto(texto: string): string {
  return semAcento(texto)
    .replace(/\bpra\b/g, "para")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A pasta em que a fala entra. Ganha a menção mais longa: o nome de uma pasta
 * que já existe, ou um termo de projeto. Null se nada foi citado.
 */
export function escolherPasta(texto: string, pastas: string[], projetos: ProjetoFalado[]): string | null {
  const fala = ` ${solto(texto)} `;
  if (fala.trim().length < 3) return null;
  const melhor = { pasta: "", tamanho: 0, existe: false, tem: false };
  const considerar = (pasta: string, agulha: string) => {
    const nome = solto(agulha);
    if (nome.length < 3 || GENERICAS.has(nome)) return;
    if (!fala.includes(` ${nome} `)) return;
    const existe = pastas.some((p) => p === pasta);
    const ganha = !melhor.tem || nome.length > melhor.tamanho || (nome.length === melhor.tamanho && existe && !melhor.existe);
    if (!ganha) return;
    melhor.pasta = pasta;
    melhor.tamanho = nome.length;
    melhor.existe = existe;
    melhor.tem = true;
  };
  for (const pasta of pastas) considerar(pasta, pasta.split("/").pop() || pasta);
  for (const projeto of projetos) {
    considerar(projeto.pasta, projeto.pasta.split("/").pop() || projeto.pasta);
    for (const termo of projeto.termos) considerar(projeto.pasta, termo);
  }
  return melhor.tem ? melhor.pasta : null;
}

function hora(agora: Date): string {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(agora);
}

/** Nome curto da nota. O texto inteiro continua no corpo. */
export function tituloDaFala(texto: string, agora = new Date()): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  const primeira = limpo.split(/(?<=[.!?])\s/)[0] ?? limpo;
  let t = primeira.replace(/[.!?…]+$/g, "").trim();
  if (t.length > 64) {
    const curto = t.slice(0, 64);
    const espaco = curto.lastIndexOf(" ");
    t = (espaco > 24 ? curto.slice(0, espaco) : curto).trim();
  }
  t = t.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  if (t.length < 3) return `Nota falada ${hora(agora)}`;
  return t;
}

export function estadoDaTranscricao(
  status: string | undefined,
  texto: string | undefined,
  erro: string | undefined,
): { estado: "ouvindo" | "pronta" | "erro"; texto?: string; erro?: string } {
  if (status === "completed") {
    const t = (texto ?? "").replace(/\s+/g, " ").trim();
    if (!t) return { estado: "erro", erro: "Não entendi nenhuma palavra. Fale de novo, mais perto do microfone." };
    return { estado: "pronta", texto: t };
  }
  if (status === "error") return { estado: "erro", erro: erro || "A transcrição falhou." };
  return { estado: "ouvindo" };
}
