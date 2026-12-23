// A regra de ouro das reuniões: o app nunca sobrescreve uma nota que a pessoa editou.
// Testado com o armazém local de verdade (mesmas regras de nome, hash e conflito do online).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArmazemLocal } from "@/core/armazem-local";
import { Cofre } from "@/core/cofre";
import { modeloPorId } from "@/reunioes/modelos";
import { corpoDaNota } from "@/reunioes/nota";
import { acharNota, escreverNota, garantirNota, renomearFalantesNaNota, renomearNota, type ReuniaoComNota } from "@/reunioes/nota-no-armazem";
import { normalizarResumo } from "@/reunioes/resumo";

const padrao = modeloPorId("padrao");
const vendas = modeloPorId("vendas");
const ID = "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e";

let base: string;
let cofre: Cofre;
let notas: ArmazemLocal;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-reunioes-"));
  cofre = new Cofre(path.join(base, "notas"), path.join(base, "cache", "indice.sqlite"));
  notas = new ArmazemLocal(cofre);
});

afterEach(() => {
  cofre.fechar();
  fs.rmSync(base, { recursive: true, force: true });
});

function reuniao(mudancas: Partial<ReuniaoComNota> = {}): ReuniaoComNota {
  const r = normalizarResumo({ resumo: ["Pessoa 1 quer fechar na sexta"], proximos_passos: [{ tarefa: "Enviar proposta", responsavel: "Pessoa 1" }] }, padrao);
  return {
    id: ID,
    titulo: "Padaria do Carlos",
    data: "2026-11-18",
    duracao_seg: 70,
    participantes: ["Pessoa 1", "Pessoa 2"],
    resumo: { titulo: null, secoes: r.secoes },
    resumo_erro: null,
    falas: [
      { inicio: 0, fim: 7, falante: "Pessoa 1", texto: "Oi, tudo bem?" },
      { inicio: 8, fim: 14, falante: "Pessoa 2", texto: "Tudo, Pessoa 1." },
    ],
    nota_caminho: null,
    nota_hash: null,
    ...mudancas,
  };
}

const ligada = (r: ReuniaoComNota, lig: { caminho: string; hash: string | null }): ReuniaoComNota => ({ ...r, nota_caminho: lig.caminho, nota_hash: lig.hash });

describe("nota da reunião no armazém", () => {
  it("cria a nota em Reuniões/, com a data no nome, a tag e a ligação no cabeçalho", async () => {
    const lig = await escreverNota(notas, reuniao(), padrao);
    expect(lig).toMatchObject({ caminho: "Reuniões/2026/11/2026-11-18 Padaria do Carlos.md", criada: true });
    const nota = await notas.ler(lig.caminho);
    expect(nota.reuniao).toBe(ID);
    expect(nota.tags).toContain("reuniao");
    expect(nota.hash).toBe(lig.hash);
    expect(nota.corpo).toBe(corpoDaNota(reuniao(), padrao));
    expect(nota.corpo).toContain("- [ ] Enviar proposta — **Pessoa 1**");
    // é uma nota como as outras: a busca acha
    expect((await notas.buscar("proposta")).map((n) => n.caminho)).toContain(lig.caminho);
  });

  it("nota intacta: resumir de novo troca o texto na mesma nota", async () => {
    const r1 = reuniao({ resumo: null, resumo_erro: "sem chave de IA" });
    const primeira = await escreverNota(notas, r1, padrao);
    expect((await notas.ler(primeira.caminho)).corpo).toContain("Resumo pendente");

    const segunda = await escreverNota(notas, ligada(reuniao(), primeira), vendas);
    expect(segunda).toMatchObject({ caminho: primeira.caminho, criada: false });
    expect(segunda.hash).not.toBe(primeira.hash);
    const nota = await notas.ler(primeira.caminho);
    expect(nota.corpo).toBe(corpoDaNota(reuniao(), vendas));
    expect(nota.reuniao).toBe(ID); // o cabeçalho continua lá
    expect(nota.tags).toContain("reuniao");
    expect((await notas.listar()).length).toBe(1);
  });

  it("nota editada pela pessoa: NÃO sobrescreve; o novo resumo vai para outra nota", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    const original = await notas.ler(primeira.caminho);
    const editada = await notas.salvar({ caminho: primeira.caminho, corpo: `${original.corpo}\nMinha anotação: ligar na segunda.\n`, baseHash: original.hash });

    const segunda = await escreverNota(notas, ligada(reuniao(), primeira), vendas);
    expect(segunda).toMatchObject({ caminho: "Reuniões/2026/11/2026-11-18 Padaria do Carlos (novo resumo).md", criada: true });
    const intocada = await notas.ler(primeira.caminho);
    expect(intocada.hash).toBe(editada.hash);
    expect(intocada.corpo).toContain("Minha anotação: ligar na segunda.");
    expect((await notas.ler(segunda.caminho)).corpo).toBe(corpoDaNota(reuniao(), vendas));

    // dali em diante a reunião aponta para a nota nova, que está intacta e pode ser atualizada
    const terceira = await escreverNota(notas, ligada(reuniao(), segunda), padrao);
    expect(terceira).toMatchObject({ caminho: segunda.caminho, criada: false });
    expect((await notas.listar()).length).toBe(2);
  });

  it("só fixar ou pôr tag também conta como edição (na dúvida, não sobrescreve)", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    await notas.salvar({ caminho: primeira.caminho, fixada: true, baseHash: primeira.hash! });
    const segunda = await escreverNota(notas, ligada(reuniao(), primeira), vendas);
    expect(segunda.criada).toBe(true);
    expect(segunda.caminho).toContain("(novo resumo)");
  });

  it("título já usado por outra nota: ganha (2), sem tocar na nota que já existia", async () => {
    await notas.criar({ titulo: "2026-11-18 Padaria do Carlos", corpo: "Nota minha, de antes.\n" });
    const lig = await escreverNota(notas, reuniao(), padrao);
    expect(lig.caminho).toBe("Reuniões/2026/11/2026-11-18 Padaria do Carlos (2).md");
    expect((await notas.ler("2026-11-18 Padaria do Carlos.md")).corpo).toBe("Nota minha, de antes.\n");
  });

  it("ponto no título não vira extensão na hora de numerar", async () => {
    await notas.criar({ titulo: "2026-11-18 Conversa com Dr. Carlos", corpo: "x\n" });
    const lig = await escreverNota(notas, reuniao({ titulo: "Conversa com Dr. Carlos" }), padrao);
    expect(lig.caminho).toBe("Reuniões/2026/11/2026-11-18 Conversa com Dr. Carlos (2).md");
  });

  it("nota apagada: cria de novo com o nome normal", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    await notas.jogarNaLixeira(primeira.caminho);
    const r = ligada(reuniao(), primeira);
    expect(await acharNota(notas, r)).toBeNull();
    const segunda = await escreverNota(notas, r, padrao);
    expect(segunda).toMatchObject({ caminho: primeira.caminho, criada: true });
  });

  it("nota movida ou renomeada pela pessoa: é achada pelo id e atualizada onde está", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    const movida = await notas.mover(primeira.caminho, "Clientes");
    const { nota: renomeada } = await notas.renomear(movida.caminho, "Padaria - primeira conversa");
    const r = ligada(reuniao(), primeira);
    const localizar = async () => renomeada.caminho; // no online, isto é uma consulta pelo id no cabeçalho

    expect((await acharNota(notas, r, localizar))?.caminho).toBe("Clientes/Padaria - primeira conversa.md");
    const segunda = await escreverNota(notas, r, vendas, localizar);
    expect(segunda).toMatchObject({ caminho: "Clientes/Padaria - primeira conversa.md", criada: false });
    expect((await notas.listar()).length).toBe(1);
  });

  it("outra nota no caminho guardado não é confundida com a da reunião", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    await notas.jogarNaLixeira(primeira.caminho);
    await notas.criar({ titulo: "2026-11-18 Padaria do Carlos", pasta: "Reuniões/2026/11", corpo: "Outra coisa, sem ligação com a reunião.\n" });
    const segunda = await escreverNota(notas, ligada(reuniao(), primeira), padrao);
    expect(segunda.caminho).toBe("Reuniões/2026/11/2026-11-18 Padaria do Carlos (2).md");
    expect((await notas.ler(primeira.caminho)).corpo).toBe("Outra coisa, sem ligação com a reunião.\n");
  });

  it("garantir a nota: cria só se não existe; nota editada fica como está", async () => {
    const criada = await garantirNota(notas, reuniao(), padrao);
    expect(criada.criada).toBe(true);
    const nota = await notas.ler(criada.caminho);
    await notas.salvar({ caminho: criada.caminho, corpo: `${nota.corpo}\nEditei.\n`, baseHash: nota.hash });
    const depois = await garantirNota(notas, ligada(reuniao(), criada), vendas);
    expect(depois).toEqual({ caminho: criada.caminho, hash: criada.hash, criada: false });
    expect((await notas.ler(criada.caminho)).corpo).toContain("Editei.");
    expect((await notas.listar()).length).toBe(1);
  });
});

describe("dar nome a quem falou", () => {
  const comNomes = (r: ReuniaoComNota): ReuniaoComNota => ({
    ...r,
    participantes: ["Marina", "Pessoa 2"],
    falas: r.falas.map((f) => ({ ...f, falante: f.falante === "Pessoa 1" ? "Marina" : f.falante, texto: f.texto.replace("Pessoa 1", "Marina") })),
    resumo: JSON.parse(JSON.stringify(r.resumo).replaceAll("Pessoa 1", "Marina")),
  });

  it("nota intacta: é gerada de novo com os nomes e continua intacta", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    const r = comNomes(ligada(reuniao(), primeira));
    const lig = await renomearFalantesNaNota(notas, r, [["Pessoa 1", "Marina"]], padrao);
    const nota = await notas.ler(primeira.caminho);
    expect(lig).toEqual({ caminho: primeira.caminho, hash: nota.hash, criada: false });
    expect(nota.corpo).toBe(corpoDaNota(r, padrao));
    expect(nota.corpo).not.toContain("Pessoa 1");
    expect(nota.corpo).toContain("**Marina:** Oi, tudo bem?");
  });

  it("nota editada: troca só os nomes e preserva o que a pessoa escreveu", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    const original = await notas.ler(primeira.caminho);
    await notas.salvar({ caminho: primeira.caminho, corpo: `${original.corpo}\nLembrar: Pessoa 1 prefere WhatsApp. Pessoa 10 não existe.\n`, baseHash: original.hash });

    const r = comNomes(ligada(reuniao(), primeira));
    const lig = await renomearFalantesNaNota(notas, r, [["Pessoa 1", "Marina"]], padrao);
    expect(lig).toEqual({ caminho: primeira.caminho, hash: primeira.hash, criada: false }); // continua valendo como editada
    const nota = await notas.ler(primeira.caminho);
    expect(nota.corpo).toContain("Lembrar: Marina prefere WhatsApp. Pessoa 10 não existe.");
    expect(nota.corpo).toContain("- `00:00:00` **Marina:** Oi, tudo bem?");
    expect(nota.hash).not.toBe(primeira.hash);
    expect((await notas.listar()).length).toBe(1);
  });

  it("sem nota, não faz nada", async () => {
    expect(await renomearFalantesNaNota(notas, reuniao(), [["Pessoa 1", "Marina"]], padrao)).toBeNull();
  });
});

describe("mudar o título da reunião", () => {
  it("renomeia a nota sem mudar o texto (continua intacta) e leva os links junto", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    await notas.criar({ titulo: "Clientes", corpo: "Ver [[2026-11-18 Padaria do Carlos]].\n" });
    const r = { ...ligada(reuniao(), primeira), titulo: "Padaria: encomendas de festa" };
    const lig = await renomearNota(notas, r);
    expect(lig).toEqual({ caminho: "Reuniões/2026/11/2026-11-18 Padaria encomendas de festa.md", hash: primeira.hash, criada: false });
    expect((await notas.ler(lig!.caminho)).hash).toBe(primeira.hash);
    expect((await notas.ler("Clientes.md")).corpo).toBe("Ver [[2026-11-18 Padaria encomendas de festa]].\n");
    // repetir com o mesmo título não muda nada
    expect(await renomearNota(notas, { ...r, nota_caminho: lig!.caminho })).toEqual(lig);
  });

  it("mantém o sufixo de novo resumo e desvia de nome ocupado", async () => {
    const primeira = await escreverNota(notas, reuniao(), padrao);
    const original = await notas.ler(primeira.caminho);
    await notas.salvar({ caminho: primeira.caminho, corpo: `${original.corpo}\nEditei.\n`, baseHash: original.hash });
    const segunda = await escreverNota(notas, ligada(reuniao(), primeira), padrao);
    await notas.criar({ titulo: "2026-11-18 Fechamento (novo resumo)", corpo: "ocupado\n" });
    const lig = await renomearNota(notas, { ...ligada(reuniao(), segunda), titulo: "Fechamento" });
    expect(lig?.caminho).toBe("Reuniões/2026/11/2026-11-18 Fechamento (novo resumo) (2).md");
  });
});
