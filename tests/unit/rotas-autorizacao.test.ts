import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * O middleware deixa passar, sem sessão, qualquer pedido com "Authorization: Bearer …"
 * e as rotas públicas. Então cada rota de app/api precisa conferir quem pede por conta própria.
 * Este teste falha quando aparece uma rota nova sem essa conferência.
 */
const RAIZ = path.resolve(__dirname, "../..");
const API = path.join(RAIZ, "app", "api");

const CONFERE_QUEM_PEDE = /\b(armazem|armazemDoPedido|usuarioDaSessao|donoDoPedido)\s*\(/;

// Rotas que não usam sessão nem chave pessoal, e por quê.
const SEM_SESSAO: Record<string, RegExp> = {
  // Telas de conta: código do e-mail, resposta igual para qualquer e-mail e limite de tentativas.
  "conta/route.ts": /depsDoPrimeiroAcesso\(req\)/,
  "conta/codigo/route.ts": /depsDoPrimeiroAcesso\(req\)/,
  "conta/senha/route.ts": /depsDoPrimeiroAcesso\(req\)/,
  "cron/manutencao/route.ts": /segredoCron/, // CRON_SECRET
  "cron/versao/route.ts": /CRON_SECRET/,
  "eventos/route.ts": /status: 204/, // online não serve nada; local só atende este computador
  // Um segredo por porta (src/servidor/segredos.ts).
  "mcp/route.ts": /autorizaMcp\(req\)/,
  "webhooks/diario/route.ts": /autorizaDiario\(req\)/,
  "webhooks/assemblyai/route.ts": /autorizaAssemblyAI\(req\)/,
  "webhooks/recall/route.ts": /autorizaRecall\(req/,
  "recortes/[token]/route.ts": /obterRecorte/, // link público assinado de um recorte
};

function rotas(pasta: string): string[] {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(pasta, e.name);
    if (e.isDirectory()) return rotas(p);
    return e.name === "route.ts" ? [path.relative(API, p).split(path.sep).join("/")] : [];
  });
}

describe("rotas da API conferem quem pede", () => {
  const todas = rotas(API);

  it("acha as rotas", () => {
    expect(todas.length).toBeGreaterThan(20);
  });

  it.each(todas)("%s", (rota) => {
    const codigo = fs.readFileSync(path.join(API, rota), "utf8");
    const excecao = SEM_SESSAO[rota];
    if (excecao) {
      expect(codigo, `${rota} deveria conferir o próprio segredo`).toMatch(excecao);
    } else {
      expect(codigo, `${rota} não confere a sessão nem a chave pessoal`).toMatch(CONFERE_QUEM_PEDE);
    }
  });

  it("a lista de exceções não tem rota que já sumiu", () => {
    for (const rota of Object.keys(SEM_SESSAO)) expect(todas).toContain(rota);
  });
});
