/**
 * Abre o app Terminal com o instalar já escrito.
 * Não lê a saída do Terminal e não imprime o .env.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abrirTerminal } from "./instalar-logica";

function lerOpcoes(argv: string[]): { pasta?: string; email?: string; org?: string; escopo?: string } {
  const opcoes: { pasta?: string; email?: string; org?: string; escopo?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    const item = argv[i];
    const valor = (nome: string) => (item.startsWith(`${nome}=`) ? item.slice(nome.length + 1) : argv[++i]);
    if (item === "--pasta" || item.startsWith("--pasta=")) opcoes.pasta = valor("--pasta");
    else if (item === "--email" || item.startsWith("--email=")) opcoes.email = valor("--email");
    else if (item === "--org" || item.startsWith("--org=")) opcoes.org = valor("--org");
    else if (item === "--scope" || item.startsWith("--scope=")) opcoes.escopo = valor("--scope");
  }
  return opcoes;
}

function negouAutomacao(texto: string): boolean {
  return /not authorized|(-1743)|1002|assistive access|não autorizado/i.test(texto);
}

function principal() {
const opcoes = lerOpcoes(process.argv.slice(2));
let comando;
try {
  comando = abrirTerminal(opcoes.pasta ?? "", opcoes.email ?? "", opcoes.org, opcoes.escopo);
} catch (erro) {
  console.error(erro instanceof Error ? erro.message : "Não deu para montar o comando.");
  process.exit(1);
}

if (process.platform !== "darwin") {
  console.log("Este atalho abre o Terminal só no Mac. Cole esta linha no Terminal:");
  console.log(comando.planoB);
  process.exit(0);
}

const filho = spawn("osascript", ["-e", comando.apple], { stdio: ["ignore", "inherit", "pipe"] });
let erro = "";
filho.stderr.on("data", (bloco) => {
  erro += String(bloco);
});
filho.on("error", () => {
  console.log("Não consegui abrir o Terminal. Cole esta linha no Terminal:");
  console.log(comando.planoB);
  process.exit(0);
});
filho.on("close", (code) => {
  if (code === 0) {
    console.log("O Terminal abriu. Clique em Autorizar no Supabase e na Vercel. Não leio o que aparecer lá.");
    return;
  }
  if (negouAutomacao(erro)) {
    console.log("O Mac negou o controle do Terminal. Cole esta única linha no Terminal:");
  } else {
    console.log("Não consegui abrir o Terminal. Cole esta única linha no Terminal:");
  }
  console.log(comando.planoB);
});
}

const chamadoDireto = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (chamadoDireto) principal();
