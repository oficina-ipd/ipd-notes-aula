/**
 * npm run exportar -- [pasta de destino]
 * Copia a biblioteca para uma pasta nova, como arquivos Markdown comuns.
 * Sem destino: Downloads/ipd-notes-AAAA-MM-DD.
 */
import os from "node:os";
import path from "node:path";
import { carregarAmbiente, silenciarAvisoDoSqlite } from "./ambiente";

silenciarAvisoDoSqlite();
carregarAmbiente();
const { Cofre } = await import("../src/core/cofre");
const { arquivoDoIndice, pastaDasNotas } = await import("../src/core/config");
const { dataLocal, nomeLivre } = await import("../src/core/nomes");
const fs = await import("node:fs");

const pasta = pastaDasNotas();
const informado = process.argv[2];
const destino = informado
  ? path.resolve(informado)
  : nomeLivre(path.join(os.homedir(), "Downloads", `ipd-notes-${dataLocal()}`), (p) => fs.existsSync(p));
const cofre = new Cofre(pasta, arquivoDoIndice(pasta));
try {
  const r = cofre.exportarPasta(destino);
  console.log(`Pronto: ${r.arquivos} arquivos copiados para ${r.pasta}`);
} catch (e) {
  console.error(`Não deu para exportar: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
} finally {
  cofre.fechar();
}
