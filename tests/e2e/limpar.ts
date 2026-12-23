import fs from "node:fs";

/** Apaga a pasta de notas temporária usada pelo teste de ponta a ponta. */
export default function limpar() {
  const pasta = process.env.IPD_E2E_DIR;
  if (pasta && pasta.includes("ipd-notes-e2e-")) fs.rmSync(pasta, { recursive: true, force: true });
}
