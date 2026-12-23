const TIPOS_DE_LINK = new Set(["magiclink", "signup", "email", "invite", "recovery"]);

/** O link do Supabase volta com `type` no fragmento da página. */
export function aberturaPeloLinkDoEmail(hash: string): boolean {
  const tipo = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash).get("type");
  return !!tipo && TIPOS_DE_LINK.has(tipo);
}
