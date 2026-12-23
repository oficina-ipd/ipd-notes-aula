"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

/** Cliente do Supabase no navegador (só no modo online). A sessão fica nos cookies. */
export function supabaseNoNavegador(url: string, chavePublica: string): SupabaseClient {
  cliente ??= createBrowserClient(url, chavePublica);
  return cliente;
}

export type ConfigPublica = { modo: "local" | "online"; supabaseUrl?: string; chavePublica?: string; faltas?: string[]; entrou?: boolean };

export async function configPublica(): Promise<ConfigPublica> {
  const r = await fetch("/api/saude", { cache: "no-store" });
  return r.json();
}
