// Move as notas importadas cuja casa já é clara. Não imprime conteúdo de nota.
import { createClient } from "@supabase/supabase-js";
import { ArmazemSupabase } from "../src/online/armazem-supabase";
import { destinoImportado } from "../src/organizar/casas";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const chave = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
if (!url || !chave) {
  console.error("Faltam NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY.");
  process.exit(1);
}

const db = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await db.from("ipd_notes_notas").select("dono").is("na_lixeira_em", null).limit(5000);
if (error) {
  console.error("Não consegui listar os cadernos.");
  process.exit(1);
}
const donos = [...new Set((data ?? []).map((l) => l.dono as string).filter(Boolean))];
const porCasa = new Map<string, number>();
let movidas = 0;
let falhas = 0;

for (const dono of donos) {
  const notas = new ArmazemSupabase(db, dono);
  const lista = await notas.listar();
  for (const nota of lista) {
    const pasta = destinoImportado(nota.caminho);
    if (!pasta || pasta === nota.pasta) continue;
    try {
      await notas.mover(nota.caminho, pasta);
      movidas++;
      porCasa.set(pasta.split("/")[0], (porCasa.get(pasta.split("/")[0]) ?? 0) + 1);
    } catch {
      falhas++;
    }
  }
}

console.log(JSON.stringify({ cadernos: donos.length, movidas, falhas, casas: Object.fromEntries(porCasa) }));
