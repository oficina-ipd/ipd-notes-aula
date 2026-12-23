/** npm run reindexar — apaga o índice de busca e lê todas as notas de novo. Nenhuma nota é alterada. */
import { carregarAmbiente, silenciarAvisoDoSqlite } from "./ambiente";

silenciarAvisoDoSqlite();
carregarAmbiente();
const { Cofre } = await import("../src/core/cofre");
const { arquivoDoIndice, pastaDasNotas } = await import("../src/core/config");

const pasta = pastaDasNotas();
const cofre = new Cofre(pasta, arquivoDoIndice(pasta));
const inicio = Date.now();
const r = cofre.reconstruirIndice();
cofre.fechar();
console.log(`Índice refeito: ${r.total} notas lidas de ${pasta} em ${Date.now() - inicio} ms.`);
