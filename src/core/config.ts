import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

/** Pasta onde ficam as notas. Padrão: Documentos/ipd-notes. Troque com IPD_NOTES_DIR no .env. */
export function pastaDasNotas(): string {
  const definida = process.env.IPD_NOTES_DIR?.trim();
  if (definida) return path.resolve(expandirCasa(definida));
  return path.join(os.homedir(), "Documents", "ipd-notes");
}

/**
 * O índice fica fora da pasta de notas, na pasta de cache do sistema, para não ser
 * copiado por iCloud, Dropbox ou Google Drive (bancos SQLite se corrompem com sincronização).
 */
export function arquivoDoIndice(raiz: string): string {
  const definida = process.env.IPD_NOTES_INDEX_DIR?.trim();
  const pasta = definida ? path.resolve(expandirCasa(definida)) : pastaDeCache();
  const id = crypto.createHash("sha1").update(path.resolve(raiz)).digest("hex").slice(0, 12);
  return path.join(pasta, `indice-${id}.sqlite`);
}

function pastaDeCache(): string {
  const casa = os.homedir();
  if (process.platform === "darwin") return path.join(casa, "Library", "Caches", "ipd-notes");
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA ?? path.join(casa, "AppData", "Local"), "ipd-notes");
  }
  return path.join(process.env.XDG_CACHE_HOME ?? path.join(casa, ".cache"), "ipd-notes");
}

function expandirCasa(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}
