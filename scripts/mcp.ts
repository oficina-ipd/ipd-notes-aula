/**
 * npm run mcp — servidor MCP por stdio para agentes de IA.
 * Não precisa do app aberto: lê e grava direto na pasta de notas.
 * Nada pode ir para o stdout além do protocolo; mensagens vão para o stderr.
 */
import { carregarAmbiente, silenciarAvisoDoSqlite } from "./ambiente";

silenciarAvisoDoSqlite();
carregarAmbiente();

const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
const { criarServidorMcp } = await import("../src/mcp/servidor");

// Com IPD_NOTES_URL e IPD_NOTES_TOKEN: notas online (Supabase), pela chave pessoal.
// Sem eles: a pasta local de arquivos .md.
const url = process.env.IPD_NOTES_URL?.trim();
const token = process.env.IPD_NOTES_TOKEN?.trim();
let fechar = () => {};
let armazem;
if (url && token) {
  const { ArmazemRemoto } = await import("../src/online/armazem-remoto");
  armazem = new ArmazemRemoto(url, token);
  console.error(`ipd-notes MCP pronto · online: ${url}`);
} else {
  const { Cofre } = await import("../src/core/cofre");
  const { ArmazemLocal } = await import("../src/core/armazem-local");
  const { arquivoDoIndice, pastaDasNotas } = await import("../src/core/config");
  const pasta = pastaDasNotas();
  const cofre = new Cofre(pasta, arquivoDoIndice(pasta));
  cofre.sincronizar();
  armazem = new ArmazemLocal(cofre);
  fechar = () => cofre.fechar();
  console.error(`ipd-notes MCP pronto · pasta: ${pasta}`);
}

const servidor = criarServidorMcp(armazem);
await servidor.connect(new StdioServerTransport());

const encerrar = () => {
  fechar();
  process.exit(0);
};
process.on("SIGINT", encerrar);
process.on("SIGTERM", encerrar);
process.stdin.on("close", encerrar);
