/** Configuração do modo online (variáveis de ambiente). No modo local nada disso é usado. */
export function modo(): "local" | "online" {
  return process.env.IPD_NOTES_MODO === "online" ? "online" : "local";
}

export function configOnline() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const chavePublica = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  const chaveSecreta = process.env.SUPABASE_SECRET_KEY?.trim() ?? "";
  const emails = (process.env.IPD_NOTES_EMAILS ?? "")
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return { url, chavePublica, chaveSecreta, emails };
}

/** Só e-mails da lista entram. Lista vazia = ninguém entra (evita deixar aberto por engano). */
export function emailPermitido(email: string | null | undefined): boolean {
  const { emails } = configOnline();
  return !!email && emails.includes(email.toLowerCase());
}

export function faltasDaConfig(): string[] {
  const c = configOnline();
  const faltas: string[] = [];
  if (!c.url) faltas.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!c.chavePublica) faltas.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  if (!c.chaveSecreta) faltas.push("SUPABASE_SECRET_KEY");
  if (!c.emails.length) faltas.push("IPD_NOTES_EMAILS");
  return faltas;
}
