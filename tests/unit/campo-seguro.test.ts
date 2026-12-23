import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  acharCamposSeguros,
  blocoDoCampo,
  cifraValida,
  lerConteudoDoCampo,
  limparRotulo,
  marcadorDoCampo,
  redigirCamposSeguros,
  restaurarCamposSeguros,
  temCampoSeguro,
} from "@/core/campo-seguro";
import {
  chaveBaseDaFrase,
  chaveDoSal,
  cifrar,
  cifrarComFrase,
  decifrar,
  decifrarComFrase,
  deBase64url,
  ErroDeFrase,
  novoSal,
  paraBase64url,
  salDaCifra,
} from "@/core/campo-seguro-cripto";
import { derivar } from "@/core/derivar";
import { Cofre } from "@/core/cofre";
import { ArmazemLocal } from "@/core/armazem-local";
import { criarServidorMcp } from "@/mcp/servidor";
import { chamar } from "@/organizar/ia";
import { buscarNaCopia } from "@/offline/busca";

// Cifras falsas, só no formato (não são de nenhuma frase).
const CIFRA_A = "v1:c2FsLWRlLXRlc3RlLTE2Yg:aXYtZGUtMTJieXRl:Y2lmcmEtZmFsc2EtcGFyYS10ZXN0ZS1kZS1mb3JtYXRv";
const CIFRA_B = "v1:b3V0cm8tc2FsLWRlLTE2Yg:b3V0cm8taXYtMTJi:b3V0cmEtY2lmcmEtZmFsc2EtcGFyYS10ZXN0ZQ";
const bloco = (cifra: string, rotulo?: string) => blocoDoCampo({ rotulo: rotulo ?? null, cifra });

describe("formato do campo seguro", () => {
  it("monta e lê o bloco, com e sem rótulo", () => {
    expect(bloco(CIFRA_A, "Senha do roteador")).toBe("```ipd-seguro\nrotulo: Senha do roteador\n" + CIFRA_A + "\n```");
    expect(bloco(CIFRA_A)).toBe("```ipd-seguro\n" + CIFRA_A + "\n```");
    expect(lerConteudoDoCampo("rotulo: Senha do roteador\n" + CIFRA_A)).toEqual({ rotulo: "Senha do roteador", cifra: CIFRA_A });
    expect(lerConteudoDoCampo(CIFRA_A + "\n")).toEqual({ rotulo: null, cifra: CIFRA_A });
  });

  it("recusa o que não está no formato", () => {
    expect(cifraValida("v1:curto:aXYtZGUtMTJieXRl:abc")).toBe(false);
    expect(cifraValida("v2" + CIFRA_A.slice(2))).toBe(false);
    expect(lerConteudoDoCampo("senha123")).toBeNull();
    expect(lerConteudoDoCampo("nome: x\n" + CIFRA_A)).toBeNull();
    expect(lerConteudoDoCampo("rotulo:  dois espaços\n" + CIFRA_A)).toBeNull();
    expect(lerConteudoDoCampo("a\nb\n" + CIFRA_A)).toBeNull();
    expect(() => bloco("texto claro")).toThrow();
  });

  it("limpa o rótulo para não fechar o bloco nem quebrar linha", () => {
    expect(limparRotulo("  Token ```da\nAPI  ")).toBe("Token da API");
    expect(limparRotulo("x".repeat(300))).toHaveLength(120);
    expect(limparRotulo("   ")).toBeNull();
    expect(bloco(CIFRA_A, "a`b")).toContain("rotulo: a b\n");
  });

  it("acha blocos em lista, citação, mal formados e sem fechamento, e ignora os de dentro de outro código", () => {
    const md = [
      "# Nota",
      "- item",
      "  ```ipd-seguro",
      "  " + CIFRA_A,
      "  ```",
      "> ```ipd-seguro",
      "> rotulo: Na citação",
      "> " + CIFRA_B,
      "> ```",
      "````md",
      "```ipd-seguro",
      CIFRA_A,
      "```",
      "````",
      "```ipd-seguro",
      "senha-em-claro-que-alguém-colou",
      "```",
      "fim",
      "~~~ipd-seguro",
      "sem fechamento",
    ].join("\n");
    const achados = acharCamposSeguros(md);
    expect(achados.map((a) => [a.linhaInicial, a.linhaFinal, a.prefixo])).toEqual([
      [2, 4, "  "],
      [5, 8, "> "],
      [14, 16, ""],
      [18, 19, ""],
    ]);
    expect(achados[0].campo).toEqual({ rotulo: null, cifra: CIFRA_A });
    expect(achados[1].campo).toEqual({ rotulo: "Na citação", cifra: CIFRA_B });
    expect(achados[2].campo).toBeNull();
    expect(achados[3].campo).toBeNull();
    expect(temCampoSeguro(md)).toBe(true);
    expect(temCampoSeguro("```ts\nipd-seguro\n```")).toBe(false);
  });
});

describe("redação: nada do campo sai da nota", () => {
  const nota = ["Wi-fi de casa:", "", bloco(CIFRA_A, "Senha do [roteador]"), "", "- conta", "  " + bloco(CIFRA_B).split("\n").join("\n  "), "", "```ipd-seguro", "colado-em-claro", "```"].join(
    "\n",
  );

  it("troca cada bloco, válido ou não, por um marcador com o rótulo", () => {
    const r = redigirCamposSeguros(nota);
    expect(r).toBe(["Wi-fi de casa:", "", "[campo seguro: Senha do roteador]", "", "- conta", "  [campo seguro]", "", "[campo seguro]"].join("\n"));
    expect(r).not.toContain("v1:");
    expect(r).not.toContain("colado-em-claro");
    expect(redigirCamposSeguros("sem campo")).toBe("sem campo");
    expect(marcadorDoCampo("x", 2)).toBe("[campo seguro 2: x]");
  });

  it("devolve os blocos no lugar dos marcadores numerados", () => {
    const paraOAgente = redigirCamposSeguros(nota, { numerar: true });
    expect(paraOAgente).toContain("[campo seguro 1: Senha do roteador]");
    expect(paraOAgente).toContain("  [campo seguro 2]");
    const editado = "Título novo\n\n" + paraOAgente.replace("Wi-fi de casa:", "Rede de casa:");
    expect(restaurarCamposSeguros(editado, nota)).toBe("Título novo\n\n" + nota.replace("Wi-fi de casa:", "Rede de casa:"));
    // Pode mudar o recuo (mover para dentro de uma lista).
    const movido = restaurarCamposSeguros("- a\n  [campo seguro 1]\n[campo seguro 2]\n[campo seguro 3]", nota);
    expect(movido.split("\n").slice(0, 5)).toEqual(["- a", "  ```ipd-seguro", "  rotulo: Senha do [roteador]", "  " + CIFRA_A, "  ```"]);
  });

  it("recusa quando um campo some ou o número não existe", () => {
    const paraOAgente = redigirCamposSeguros(nota, { numerar: true });
    expect(() => restaurarCamposSeguros(paraOAgente.replace("[campo seguro 1: Senha do roteador]", ""), nota)).toThrow(/Nada foi gravado/);
    expect(() => restaurarCamposSeguros(paraOAgente + "\n[campo seguro 9]", nota)).toThrow(/campo seguro 9/);
    expect(restaurarCamposSeguros("texto livre", "nota sem campo")).toBe("texto livre");
  });
});

describe("cifra (WebCrypto)", () => {
  let chave: CryptoKey;
  let sal: Uint8Array<ArrayBuffer>;
  let cifra: string;
  const frase = "cavalo correto bateria grampo";
  const valor = "s3nh@ çom acento e 🔑";

  beforeAll(async () => {
    sal = novoSal();
    chave = await chaveDoSal(await chaveBaseDaFrase(frase), sal);
    cifra = await cifrar(chave, sal, valor);
  });

  it("ida e volta com a mesma frase; a cifra é válida e não contém o valor", async () => {
    expect(cifraValida(cifra)).toBe(true);
    expect(cifra).not.toContain(valor);
    expect(salDaCifra(cifra)).toBe(paraBase64url(sal));
    expect(await decifrar(chave, cifra)).toBe(valor);
    expect(await decifrarComFrase(frase, cifra)).toBe(valor);
    const outra = await cifrar(chave, sal, valor);
    expect(outra).not.toBe(cifra); // IV novo a cada gravação
    expect(lerConteudoDoCampo(cifra)).toEqual({ rotulo: null, cifra });
  });

  it("frase errada dá ErroDeFrase, sem texto parcial", async () => {
    await expect(decifrarComFrase("cavalo correto bateria grampO", cifra)).rejects.toBeInstanceOf(ErroDeFrase);
  });

  it("cifra alterada é detectada", async () => {
    const partes = cifra.split(":");
    const ct = deBase64url(partes[3]);
    ct[0] ^= 1;
    await expect(decifrar(chave, [...partes.slice(0, 3), paraBase64url(ct)].join(":"))).rejects.toBeInstanceOf(ErroDeFrase);
    const iv = deBase64url(partes[2]);
    iv[3] ^= 0x80;
    await expect(decifrar(chave, [partes[0], partes[1], paraBase64url(iv), partes[3]].join(":"))).rejects.toBeInstanceOf(ErroDeFrase);
    await expect(decifrar(chave, cifra.slice(0, -4))).rejects.toBeInstanceOf(ErroDeFrase);
    await expect(decifrar(chave, "v1:lixo")).rejects.toBeInstanceOf(ErroDeFrase);
  });

  it("cifrarComFrase gera sal novo por padrão", async () => {
    const c = await cifrarComFrase(frase, "x");
    expect(salDaCifra(c)).not.toBe(paraBase64url(sal));
  });
});

const notaComSegredo = ["Acesso ao painel da loja.", "", bloco(CIFRA_A, "Senha do painel"), "", "Ligar para [[Fornecedor]] #loja"].join("\n");

describe("lugares que mandam texto para fora", () => {
  it("derivar: resumo e texto de busca sem a cifra; links e tags continuam", () => {
    const d = derivar("Painel.md", "```ipd-seguro\n" + CIFRA_B + "\n```\n\n" + notaComSegredo);
    expect(d.resumo).not.toContain("v1:");
    expect(d.resumo).not.toContain("ipd-seguro");
    expect(d.textoParaBusca).not.toContain(CIFRA_A);
    expect(d.textoParaBusca).toContain("[campo seguro: Senha do painel]");
    expect(d.tags).toEqual(["loja"]);
    expect(d.links.map((l) => l.titulo)).toEqual(["Fornecedor"]);
  });

  it("busca na cópia do aparelho não mostra a cifra no trecho", () => {
    const r = buscarNaCopia([{ caminho: "Painel.md", titulo: "Painel", pasta: "", corpo: notaComSegredo, diario: false }], "painel");
    expect(r).toHaveLength(1);
    expect(r[0].trecho).not.toContain("v1:");
    expect(buscarNaCopia([{ caminho: "Painel.md", titulo: "Painel", pasta: "", corpo: notaComSegredo, diario: false }], "c2FsLWRl")).toEqual([]);
  });

  it("IA do organizador recebe só o marcador", async () => {
    process.env.ANTHROPIC_API_KEY = "chave-de-teste";
    let corpo = "";
    const pedir = (async (_url: string, init: RequestInit) => {
      corpo = String(init.body);
      return new Response(JSON.stringify({ content: [{ type: "tool_use", input: { ok: true } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      await chamar("sistema", `Nota:\n${notaComSegredo}`, { name: "responder", description: "x", input_schema: { type: "object" } } as never, 100, pedir);
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
    }
    expect(corpo).toContain("[campo seguro: Senha do painel]");
    expect(corpo).not.toContain("v1:");
    expect(corpo).not.toContain("c2FsLWRl");
  });
});

describe("modo local: índice e MCP", () => {
  let base: string;
  let cofre: Cofre;
  let cliente: Client;
  const mcp = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await cliente.callTool({ name, arguments: args });
    // O conteúdo de nota vem depois do aviso do MCP; o último bloco é sempre o dado.
    const texto = (r.content as Array<{ text: string }>).at(-1)!.text;
    return { erro: r.isError === true, texto, json: () => JSON.parse(texto) };
  };

  beforeEach(async () => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-campo-"));
    cofre = new Cofre(path.join(base, "notas"), path.join(base, "indice.sqlite"));
    const [a, b] = InMemoryTransport.createLinkedPair();
    await criarServidorMcp(new ArmazemLocal(cofre)).connect(a);
    cliente = new Client({ name: "teste", version: "1" });
    await cliente.connect(b);
    cofre.criar({ titulo: "Painel", corpo: notaComSegredo });
    cofre.criar({ titulo: "Fornecedor", corpo: "Quem vende.\n\nVer [[Painel]] " + "\n\n" + bloco(CIFRA_B, "Pix") });
  });

  afterEach(async () => {
    await cliente.close();
    cofre.fechar();
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("o arquivo guarda a cifra, mas a busca não acha nem mostra a cifra", () => {
    expect(fs.readFileSync(path.join(base, "notas", "Painel.md"), "utf8")).toContain(CIFRA_A);
    expect(cofre.buscar("c2FsLWRlLXRlc3RlLTE2Yg")).toEqual([]);
    const r = cofre.buscar("painel");
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) expect(x.trecho).not.toContain("v1:");
    expect(cofre.buscar("senha").map((x) => x.titulo)).toEqual(["Painel"]); // o rótulo é buscável
  });

  it("MCP: buscar, ler e listar só mostram marcadores", async () => {
    const busca = await mcp("buscar_notas", { consulta: "painel" });
    expect(busca.texto).not.toContain("v1:");
    const nota = (await mcp("ler_nota", { titulo: "Painel" })).json();
    expect(nota.texto).toContain("[campo seguro 1: Senha do painel]");
    expect(JSON.stringify(nota)).not.toContain("v1:");
    const lista = await mcp("listar_notas", {});
    expect(lista.texto).not.toContain("v1:");
    const fornecedor = await mcp("ler_nota", { titulo: "Fornecedor" });
    expect(fornecedor.texto).not.toContain("v1:");
  });

  it("MCP: substituir_texto devolve o campo intacto ou recusa sem gravar", async () => {
    const nota = (await mcp("ler_nota", { titulo: "Painel" })).json() as { caminho: string; versao: string; texto: string };
    const ok = await mcp("substituir_texto", { caminho: nota.caminho, versao: nota.versao, texto: nota.texto.replace("Acesso ao painel", "Entrada no painel") });
    expect(ok.erro).toBe(false);
    const arquivo = fs.readFileSync(path.join(base, "notas", "Painel.md"), "utf8");
    expect(arquivo).toContain("Entrada no painel");
    expect(arquivo).toContain(bloco(CIFRA_A, "Senha do painel"));

    const relida = (await mcp("ler_nota", { titulo: "Painel" })).json() as { caminho: string; versao: string; texto: string };
    const recusa = await mcp("substituir_texto", { caminho: relida.caminho, versao: relida.versao, texto: "Tudo apagado pelo agente." });
    expect(recusa.erro).toBe(true);
    expect(recusa.texto).toContain("Nada foi gravado");
    expect(fs.readFileSync(path.join(base, "notas", "Painel.md"), "utf8")).toBe(arquivo);
  });
});

describe("frase aberta na aba", () => {
  it("abre só com a frase certa, cifra e decifra, e tranca", async () => {
    const { abrirCofre, cifrarCampo, cofreAberto, revelarCampo, trancarCofre, ouvirCofre } = await import("@/ui/chave-dos-campos");
    const amostra = await cifrarComFrase("frase certa do cofre", "valor antigo");
    let avisos = 0;
    const parar = ouvirCofre(() => avisos++);

    await expect(abrirCofre("frase errada do cofre", amostra)).rejects.toBeInstanceOf(ErroDeFrase);
    expect(cofreAberto()).toBe(false);
    await expect(revelarCampo(amostra)).rejects.toBeInstanceOf(ErroDeFrase);

    await abrirCofre("frase certa do cofre", amostra);
    expect(cofreAberto()).toBe(true);
    expect(await revelarCampo(amostra)).toBe("valor antigo");
    const nova = await cifrarCampo("valor novo");
    expect(salDaCifra(nova)).toBe(salDaCifra(amostra)); // reaproveita a chave já derivada
    expect(await decifrarComFrase("frase certa do cofre", nova)).toBe("valor novo");

    trancarCofre();
    expect(cofreAberto()).toBe(false);
    await expect(cifrarCampo("x")).rejects.toThrow(/trancado/);
    expect(avisos).toBe(2);
    parar();
  });
});
