// Junta o dia de cada caderno e escreve no diário. O webhook e o MCP chamam isto.
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { clienteDeServico } from "@/online/clientes";
import { agendaDoDono } from "@/reunioes/google";
import { banco } from "@/reunioes/reunioes";
import { hojeSP } from "@/reunioes/util";
import { marcaDoDia, textoDoDia, type Acontecimento, type TipoDoAcontecimento } from "./coletar";

const NOTAS = "ipd_notes_notas";
const TIPOS = new Set<TipoDoAcontecimento>(["compromisso", "pedido", "convite", "nota", "reuniao", "outro"]);
const SENSIVEL = /senha|credencial|credential|token|secret|acesso pessoal|\.env/i;

export function diaPadrao(agora = new Date()): string {
  return hojeSP(new Date(agora.getTime() - 3 * 60 * 60 * 1000));
}

export function lerAcontecimentos(bruto: unknown): Acontecimento[] {
  if (!bruto || typeof bruto !== "object" || !Array.isArray((bruto as { acontecimentos?: unknown }).acontecimentos)) return [];
  const saida: Acontecimento[] = [];
  for (const item of (bruto as { acontecimentos: unknown[] }).acontecimentos) {
    if (!item || typeof item !== "object") continue;
    const tipo = (item as { tipo?: unknown }).tipo;
    const texto = (item as { texto?: unknown }).texto;
    const projeto = (item as { projeto?: unknown }).projeto;
    if (typeof tipo !== "string" || !TIPOS.has(tipo as TipoDoAcontecimento)) continue;
    if (typeof texto !== "string" || !texto.trim() || SENSIVEL.test(texto)) continue;
    saida.push({
      tipo: tipo as TipoDoAcontecimento,
      texto: texto.trim().slice(0, 280),
      projeto: typeof projeto === "string" ? projeto.trim().slice(0, 80) : undefined,
    });
  }
  return saida.slice(0, 80);
}

async function donos(): Promise<string[]> {
  const { data, error } = await banco().from(NOTAS).select("dono").is("na_lixeira_em", null).limit(5000);
  if (error || !data) return [];
  return [...new Set(data.map((l) => l.dono as string).filter(Boolean))];
}

async function fatosDoDono(dono: string, data: string): Promise<Acontecimento[]> {
  const fatos: Acontecimento[] = [];
  const reunioes = await banco().from("reunioes").select("titulo,status,nota_caminho").eq("dono", dono).eq("data", data).limit(50);
  for (const r of reunioes.data ?? []) {
    const titulo = String(r.titulo ?? "Reunião");
    if (SENSIVEL.test(titulo)) continue;
    const onde = r.nota_caminho ? ` [[${String(r.nota_caminho).split("/").pop()?.replace(/\.md$/i, "")}]]` : "";
    fatos.push({ tipo: "reuniao", projeto: "Reuniões", texto: `${titulo}${r.status === "pronta" ? "" : ` (${r.status})`}${onde}` });
  }

  const inicio = new Date(`${data}T00:00:00-03:00`).toISOString();
  const fim = new Date(new Date(`${data}T00:00:00-03:00`).getTime() + 24 * 60 * 60 * 1000).toISOString();
  const notas = await banco()
    .from(NOTAS)
    .select("titulo,caminho,atualizada_em")
    .eq("dono", dono)
    .is("na_lixeira_em", null)
    .gte("atualizada_em", inicio)
    .lt("atualizada_em", fim)
    .limit(80);
  for (const n of notas.data ?? []) {
    const caminho = String(n.caminho ?? "");
    if (caminho.startsWith("diario/")) continue;
    const titulo = String(n.titulo ?? "");
    if (!titulo || SENSIVEL.test(titulo)) continue;
    const pasta = caminho.includes("/") ? caminho.slice(0, caminho.lastIndexOf("/")) : "raiz";
    fatos.push({ tipo: "nota", projeto: pasta.split("/")[0] || "Notas", texto: `${titulo} · ${pasta}` });
  }

  try {
    const agenda = await agendaDoDono(dono);
    for (const c of agenda.compromissos) {
      if (hojeSP(new Date(c.inicio)) !== data) continue;
      if (SENSIVEL.test(c.titulo)) continue;
      fatos.push({ tipo: "compromisso", texto: c.titulo || "Compromisso" });
    }
  } catch {
    /* agenda ainda não configurada, ou a conta falhou: o dia segue sem ela */
  }
  return fatos;
}

/** Escreve o dia no diário de cada caderno. Se o dia já foi coletado, não duplica. */
export async function registrarDia(data: string, extras: Acontecimento[] = [], donoAlvo?: string): Promise<{ data: string; cadernos: number; escritos: number }> {
  const lista = (await donos()).filter((d) => !donoAlvo || d === donoAlvo);
  let escritos = 0;
  for (const dono of lista) {
    const notas = new ArmazemSupabase(clienteDeServico(), dono);
    const diario = await notas.diario(data);
    if (diario.corpo.includes(marcaDoDia(data))) continue;
    const fatos = [...(await fatosDoDono(dono, data)), ...(lista.length === 1 || dono === donoAlvo ? extras : [])];
    await notas.acrescentar(diario.caminho, textoDoDia(data, fatos));
    escritos++;
  }
  return { data, cadernos: lista.length, escritos };
}
