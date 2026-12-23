/**
 * npm run doctor — confere se a máquina está pronta para o ipd-notes e explica o que falta.
 * Com --silencioso, só fala quando há problema (usado pelo npm run local).
 */
import fs from "node:fs";
import path from "node:path";
import { carregarAmbiente, silenciarAvisoDoSqlite } from "./ambiente";

silenciarAvisoDoSqlite();
carregarAmbiente();
const silencioso = process.argv.includes("--silencioso");

const { pastaDasNotas, arquivoDoIndice } = await import("../src/core/config");

type Item = { ok: boolean; texto: string; dica?: string };
const itens: Item[] = [];

const [maior, menor] = process.versions.node.split(".").map(Number);
const nodeOk = maior > 22 || (maior === 22 && menor >= 13);
itens.push({
  ok: nodeOk,
  texto: `Node.js ${process.versions.node}`,
  dica: "Instale o Node.js 22.13 ou mais novo em https://nodejs.org (versão LTS).",
});

let sqliteOk = false;
try {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE VIRTUAL TABLE t USING fts5(a, tokenize='unicode61 remove_diacritics 2')");
  db.close();
  sqliteOk = true;
} catch {
  /* sem SQLite embutido */
}
itens.push({ ok: sqliteOk, texto: "Busca (SQLite embutido no Node)", dica: "Atualize o Node.js para 22.13 ou mais novo." });

const pasta = pastaDasNotas();
let pastaOk = false;
try {
  fs.mkdirSync(pasta, { recursive: true });
  const teste = path.join(pasta, `.ipd-notes-teste-${process.pid}`);
  fs.writeFileSync(teste, "ok");
  fs.rmSync(teste);
  pastaOk = true;
} catch {
  /* sem permissão */
}
itens.push({ ok: pastaOk, texto: `Pasta das notas: ${pasta}`, dica: "Sem permissão para gravar aí. Escolha outra pasta com IPD_NOTES_DIR no arquivo .env." });

const indice = arquivoDoIndice(pasta);
let indiceOk = false;
try {
  fs.mkdirSync(path.dirname(indice), { recursive: true });
  indiceOk = true;
} catch {
  /* sem permissão */
}
itens.push({ ok: indiceOk, texto: `Índice de busca: ${indice}`, dica: "Sem permissão para gravar aí. Defina IPD_NOTES_INDEX_DIR no .env." });

const problemas = itens.filter((i) => !i.ok);
if (!silencioso || problemas.length) {
  console.log("\nipd-notes · verificação\n");
  for (const i of itens) {
    console.log(`  ${i.ok ? "✓" : "✗"} ${i.texto}`);
    if (!i.ok && i.dica) console.log(`      → ${i.dica}`);
  }
  console.log(problemas.length ? "\nArrume os itens com ✗ e rode de novo.\n" : "\nTudo pronto. Rode: npm run local\n");
}
process.exit(problemas.length ? 1 : 0);
