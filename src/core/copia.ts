import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

/**
 * Cópia das notas online no computador. A lógica mora em desktop/copia.js (JavaScript puro, porque o app
 * de Mac é empacotado sem o resto do projeto); aqui ficam só os tipos e a pasta usada pelo `npm run backup`.
 */
type ResultadoDaCopia = { arquivos: number; gravados: number; removidos: number; versaoNova: boolean; pasta: string };
type Modulo = {
  pastaPadrao(casa: string): string;
  pastaAntiga(documentos: string): string;
  aplicarCopia(zip: Uint8Array, destino: string, manter?: number): ResultadoDaCopia;
  trazerVersoes(antiga: string, destino: string, manter?: number): Promise<{ trazidas: number; faltaram: number }>;
};
const modulo = createRequire(import.meta.url)("../../desktop/copia.js") as Modulo;
export const { aplicarCopia, trazerVersoes } = modulo;

/** Pasta da cópia: IPD_NOTES_COPIA_DIR ou a padrão, direto na pasta pessoal (fora do iCloud e do OneDrive). */
export function pastaDaCopia(casa = os.homedir()): string {
  const definida = process.env.IPD_NOTES_COPIA_DIR?.trim();
  if (definida) return path.resolve(definida.replace(/^~(?=$|[\\/])/, casa));
  return modulo.pastaPadrao(casa);
}

/** Pasta usada até a versão 0.4.0 (em Documentos), só para trazer as versões dela. Null com pasta escolhida. */
export function pastaAnterior(casa = os.homedir()): string | null {
  return process.env.IPD_NOTES_COPIA_DIR?.trim() ? null : modulo.pastaAntiga(path.join(casa, "Documents"));
}
