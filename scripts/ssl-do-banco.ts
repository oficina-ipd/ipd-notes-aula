import fs from "node:fs";
import path from "node:path";
import { RAIZ_DO_PROJETO } from "./ambiente";

/**
 * A raiz "Supabase Root 2021 CA" não está na trust store do Node.
 * O arquivo é público, baixado do link que o painel mostra em Database → SSL.
 * Sem ele, o driver aceitaria qualquer certificado.
 */
export function sslDoBanco(): { ca: string; rejectUnauthorized: true } {
  const ca = fs.readFileSync(path.join(RAIZ_DO_PROJETO, "supabase", "prod-ca-2021.crt"), "utf8");
  return { ca, rejectUnauthorized: true };
}
